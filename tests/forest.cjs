const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const ctx=vm.createContext({console,performance,structuredClone,setTimeout,clearTimeout});
for(const token of ['.vega={}', '.vegaLite={}'])vm.runInContext(scripts.find(s=>s.includes(token)),ctx);
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  'globalThis.api={defaultProject,makeSpec,importSpec,renderSpec,validate,forestTableSpec};',ctx);
const {api,vega,vegaLite}=ctx;
const {exportTables}=require('../vendor/vega-lite-table-export.js');
const clone=value=>JSON.parse(JSON.stringify(value));
const dir='examples/forest/';
const fixture=name=>JSON.parse(fs.readFileSync(dir+name+'.gt.json','utf8'));
const close=(a,b)=>Math.abs(a-b)<1e-8;

for(const [name,kind] of Object.entries({
  ordinary:'forest_1',pooled:'forest_pooled',grouped:'forest_grouped',
  'multi-series':'forest_n','identity-percent':'forest_1'
})){
  test(name+' round-trips through Studio and exports one observation table',async()=>{
    const gt=fixture(name),p=api.importSpec(gt);
    assert.equal(p.kind,kind);
    assert.deepEqual(clone(api.makeSpec(p)),gt);
    const [table,...more]=exportTables(gt);
    assert.equal(more.length,0);
    assert.equal(table.id,'data');
    assert.match(table.csv,/category/);
    assert.equal(table.csv.trimEnd().split('\n').length,gt.data.values.length+1);
    assert.deepEqual(Object.keys(gt).at(-1),'usermeta');
    const spec=api.renderSpec(gt,p);
    assert.deepEqual(gt,fixture(name));
    const compiled=vegaLite.compile(spec).spec;
    const view=new vega.View(vega.parse(compiled),{renderer:'none'});
    await view.runAsync();
    const svg=await view.toSVG();
    assert.match(svg,/<svg/);
    if(process.env.STUDIO_FOREST_RENDER&&name!=='identity-percent')fs.writeFileSync(dir+name+'.svg',svg+'\n');
    view.finalize();
  });
}

test('pooled and grouped summary vertices use endpoints and center; group headers consume a preview row',async()=>{
  const gt=fixture('grouped'), spec=api.renderSpec(gt,api.importSpec(gt));
  const diamond=spec.layer.find(layer=>layer.mark.type==='line');
  const vertices=diamond.data.values.filter(row=>row.role==='subtotal');
  assert.deepEqual(clone(vertices.map(({_x})=>_x)),[.05,.4,.72,.4,.05]);
  const [left,top,right,bottom]=vertices.map(({_y})=>_y);
  assert(left===right&&top<left&&left<bottom&&close(left-top,bottom-left));
  assert.equal(left,3);
  assert.equal(diamond.encoding.y.axis.labelExpr,'["Group A","Study A1","Subtotal A","Group B","Study B1","Overall"][datum.value - 1]');
  const view=new vega.View(vega.parse(vegaLite.compile(spec).spec),{renderer:'none'});
  const svg=await view.toSVG();
  assert.match(svg,/mark-line[\s\S]+<path[^>]+d="M[^"]+L[^"]+"[^>]+fill="#315c88"/);
  view.finalize();
  const pooled=fixture('pooled'), preview=api.renderSpec(pooled);
  assert.equal(preview.layer.filter(layer=>!layer.encoding.y).length,2);
  assert(preview.layer.filter(layer=>!layer.encoding.y).every(layer=>layer.data.values.length===1));
  assert(preview.layer.some(layer=>layer.encoding.size?.field==='weight'));
});

test('reversed log arrows use the known plot bounds and keep original endpoints in GT',()=>{
  const gt=fixture('multi-series'), spec=api.renderSpec(gt);
  const arcs=spec.layer.filter(layer=>layer.mark.shape?.startsWith('triangle'));
  assert.deepEqual(clone(arcs.map(layer=>[layer.mark.shape,layer.data.values[0]._x])),[
    ['triangle-right',.5],['triangle-left',5]
  ]);
  for(const layer of spec.layer)assert.deepEqual(clone(layer.encoding.x.scale),
    {type:'log',reverse:true,domain:[.5,5],nice:false});
  assert.deepEqual(gt.data.values.slice(2).map(({lower,upper})=>[lower,upper]),[[null,1.25],[1.4,7.8]]);
  const points=spec.layer.find(layer=>layer.mark.type==='point'&&!layer.mark.shape).data.values;
  assert(points[0]._y<1&&points[1]._y>1);
  assert(points[2]._y<2&&points[3]._y>3);
});

test('no titles or reference lines are synthesized, and repeated and missing labels retain their positions',()=>{
  const ordinary=fixture('ordinary'), preview=api.renderSpec(ordinary);
  assert(!('title' in ordinary)&&!('title' in preview));
  assert(preview.layer.every(layer=>layer.encoding.x.title===null&&layer.encoding.y.title===null));
  const repeated=fixture('identity-percent'), spec=api.renderSpec(repeated);
  assert(spec.layer.every(layer=>layer.encoding.x.axis.format==='.1%'));
  assert(spec.layer.some(layer=>layer.encoding.y?.axis.labelExpr==='["Same","Same",""][datum.value - 1]'));
  assert.match(exportTables(repeated)[0].csv,/null,0.4,,0.6,C3,true/);
});

test('invalid intervals, log values and non-truncated nulls fail locally',()=>{
  for(const [name,edit,error] of [
    ['ordinary',r=>r[0].lower=null,/lower/],
    ['ordinary',r=>r[0].upper=.1,/lower ≤ value ≤ upper/],
    ['multi-series',r=>r[0].lower=0,/lower/],
    ['pooled',r=>r[0].weight=-1,/权重/],
    ['multi-series',r=>r[0].upper_clipped='true',/true/]
  ]){
    const gt=fixture(name);edit(gt.data.values);assert.throws(()=>api.importSpec(gt),error);
  }
  const gt=fixture('multi-series');gt.layer[2].encoding.x.datum=0;
  assert.throws(()=>api.importSpec(gt),/参考线/);
});

test('supports shape only, same position, hybrid roles/series, and groups without any summaries',()=>{
  const gt=fixture('grouped');
  gt.data.values=gt.data.values.filter(row=>row.role==='study');
  gt.data.values.forEach(row=>delete row.role);
  assert.deepEqual(clone(api.makeSpec(api.importSpec(gt))),gt);
  const multi=fixture('multi-series');
  delete multi.encoding.color;delete multi.encoding.yOffset;
  multi.encoding.shape={field:'series',type:'nominal',sort:null};
  multi.data.values[0].group=multi.data.values[1].group='A';
  multi.data.values[0].role=multi.data.values[1].role=multi.data.values[2].role='study';
  multi.data.values[3].role='overall';
  assert.deepEqual(clone(api.makeSpec(api.importSpec(multi))),multi);
  const preview=api.renderSpec(multi), point=preview.layer.find(layer=>layer.encoding.shape);
  assert.equal(point.data.values[0]._y,point.data.values[1]._y);
  assert.equal(point.encoding.shape.field,'series');
});

test('percentage rules, domains and observations preserve exact fractions',()=>{
  const gt=fixture('identity-percent'), unusual=.3141592653589793;
  gt.data.values[1].value=unusual;
  gt.layer[2].encoding.x.datum=unusual;
  gt.encoding.x.scale.domain[1]=.6500000000000001;
  assert.deepEqual(clone(api.makeSpec(api.importSpec(gt))),gt);
});

test('an early missing series does not reverse observed series order within a category',()=>{
  const gt=fixture('multi-series');
  gt.data.values.unshift({category:'Preceding factor',value:2,lower:1.5,upper:3,series:'Model B'});
  const preview=api.renderSpec(gt), point=preview.layer.find(layer=>layer.mark.type==='point'&&!layer.mark.shape);
  const paired=point.data.values.filter(row=>row.category==='Factor A');
  assert.deepEqual(clone(point.encoding.color.scale.domain),['Model A','Model B']);
  assert(paired[0]._y<2&&paired[1]._y>2);
  assert.deepEqual(clone(api.makeSpec(api.importSpec(gt))),gt);
});

function verticalFixture(name){
  const gt=fixture(name);
  const {x,y,yOffset,...other}=gt.encoding;
  gt.encoding={x:y,y:x,...(yOffset?{xOffset:yOffset}:{}),...other};
  for(const layer of gt.layer)if(layer.encoding?.x){
    const {x,x2}=layer.encoding;
    layer.encoding={y:x,...(x2?{y2:x2}:{})};
  }
  return gt;
}
for(const [name,kind] of Object.entries({ordinary:'forest_v_1',pooled:'forest_v_pooled',
  grouped:'forest_v_grouped','multi-series':'forest_v_n','identity-percent':'forest_v_1'})){
  test(kind+' '+name+' vertical GT, preview, import and table export',async()=>{
    const gt=verticalFixture(name),p=api.importSpec(gt);
    assert.equal(p.kind,kind);
    assert.equal(p.xType,'nominal');
    assert.equal(p.yType,'quantitative');
    assert.deepEqual(clone(api.makeSpec(p)),gt);
    const [table]=exportTables(gt);
    assert.equal(table.rows.length,gt.data.values.length);
    assert.match(table.markdown,/lower/);
    const preview=api.renderSpec(gt,p);
    const intervals=preview.layer.find(l=>l.encoding.y2);
    assert.equal(intervals.encoding.x.scale.reverse,false);
    assert.equal(intervals.encoding.y.field,'_lower');
    assert.equal(intervals.encoding.y2.field,'_upper');
    if(name==='multi-series'){
      const marks=preview.layer.filter(l=>l.mark.shape?.startsWith('triangle-'));
      assert.deepEqual(clone(marks.map(l=>l.mark.shape)),['triangle-up','triangle-down']);
      const positions=intervals.data.values.map(row=>row._y);
      assert.ok(positions[0]<positions[1]);
    }
    if(name==='pooled'||name==='grouped'){
      const diamond=preview.layer.find(l=>l.mark.type==='line');
      assert.equal(diamond.encoding.y.field,'_x');
      assert.equal(diamond.encoding.x.field,'_y');
    }
    if(name==='identity-percent'){
      assert.equal(intervals.encoding.y.axis.format,'.1%');
      assert.equal(p.rows[0].value,25);
    }
    for(const spec of [gt,preview]){
      const view=new vega.View(vega.parse(vegaLite.compile(clone(spec)).spec),{renderer:'none'});
      try{
        const svg=await view.toSVG();
        // Native Vega-Lite describes absent weights as NaN in errorbar aria labels.
        assert.doesNotMatch(spec===gt?svg.replace(/aria-label="[^"]*"/g,label=>label.replace('weight: NaN','')):svg,/NaN|Infinity/);
        assert.match(svg,/role-mark/);
      }finally{view.finalize();}
    }
    assert.deepEqual(gt,verticalFixture(name));
  });
}

test('vertical percentage references, custom domain, extra values and table headings',async()=>{
  const gt=verticalFixture('identity-percent');
  gt.layer[2].encoding.y.datum=.3141592653589793;
  gt.encoding.y.scale.domain[1]=.6500000000000001;
  gt.data.values[1].extra_value='12 mg';
  gt.layer.push({mark:{type:'text'},encoding:{text:{field:'extra_value',type:'nominal',title:'Dose'}}});
  const p=api.importSpec(gt),out=clone(api.makeSpec(p));
  assert.deepEqual(out,gt);
  const [table]=exportTables(api.forestTableSpec(out));
  for(const text of [table.csv,table.markdown]){
    assert.match(text,/Dose/);
    assert.match(text,/12 mg/);
  }
  const spec=api.renderSpec(out,p);
  const view=new vega.View(vega.parse(vegaLite.compile(spec).spec),{renderer:'none'});
  try{assert.match(await view.toSVG(),/12 mg/);}finally{view.finalize();}
});

for(const name of ['multi-series','vertical-multi-series']){
  test(name+' omits marked rows but exports actual zeros',()=>{
    const gt=fixture(name);
    delete gt.encoding[name==='multi-series'?'x':'y'].scale;
    Object.assign(gt.data.values[0],{value:0,lower:0,upper:0});
    const p=api.importSpec(gt);
    for(const row of p.rows.slice(1))row._forestAbsent=true;
    const out=clone(api.makeSpec(p));
    assert.deepEqual(out.data.values,[gt.data.values[0]]);
    const [table]=exportTables(api.forestTableSpec(out));
    for(const text of [table.csv,table.markdown]){
      assert.match(text,/Model A/);
      assert.doesNotMatch(text,/Model B|Factor B|Factor C|_forestAbsent/);
    }
    p.rows[0]._forestAbsent=true;
    assert.throws(()=>api.makeSpec(p),/至少需要一行/);
  });
}
