const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
const context=vm.createContext({console,performance,structuredClone,setTimeout,clearTimeout});
for(const token of ['.vega={}', '.vegaLite={}'])vm.runInContext(scripts.find(script=>script.includes(token)),context);
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  'globalThis.api={defaultProject,addObject,makeSpec,importSpec,renderSpec,requiredAxes,measurementAxis,fieldScale,validate};',context);
const {api,vega,vegaLite}=context;
const tableExport=require('../vendor/vega-lite-table-export.js');
const plain=value=>JSON.parse(JSON.stringify(value));
const paths=[{id:'left_y',path:'/data/values'},{id:'right_y',path:'/layer/1/data/values'}];
const tables=spec=>[spec.data.values,spec.layer[1].data.values];
function project(kind,sides,xType='quantitative'){
  const p=api.defaultProject(kind);
  p.series=[];
  p.rows=[];
  p.dualYAxis=true;
  p.xType=xType;
  p.categoryObjects=[];
  if(xType==='nominal')for(const name of ['A','B','A','Missing'])api.addObject(p,'category',name);
  sides.forEach((side,index)=>{
    const series=api.addObject(p,'series',index<2?'Same':'Group '+index);
    series.yAxis=side;
    for(let i=0;i<3;i++){
      const category=p.categoryObjects[i];
      const x=xType==='temporal'?'2025-0'+(i+1):xType==='nominal'?category.name:i+1;
      p.rows.push({x,y:(side==='left'?10:1000)*(i+1)+index,
        _seriesKey:series.key,series:series.name,...(category?{_categoryKey:category.key}:{})});
    }
  });
  return p;
}
function roundTrip(p){
  const gt=plain(api.makeSpec(p)),restored=api.importSpec(gt);
  assert.equal(restored.kind,p.kind);
  assert.equal(restored.dualYAxis,true);
  assert.equal(new Set(restored.series.map(series=>series.key)).size,p.series.length);
  assert.deepEqual(plain(api.makeSpec(restored)),gt);
  return gt;
}
async function svg(gt,p){
  const spec={...api.renderSpec(gt,p),width:200,height:160};
  const compiled=vegaLite.compile(spec).spec;
  const axes=compiled.axes.filter(axis=>axis.orient==='left'||axis.orient==='right');
  assert.equal(new Set(axes.map(axis=>axis.scale)).size,2);
  assert.ok(axes.some(axis=>axis.orient==='left')&&axes.some(axis=>axis.orient==='right'));
  const [left,right]=[gt.encoding.y,gt.layer[1].encoding.y];
  for(const [definition,orient] of [[left,'left'],[right,'right']]){
    const axis=axes.find(axis=>axis.orient===orient&&axis.labels!==false);
    const scale=compiled.scales.find(scale=>scale.name===axis.scale);
    assert.equal(scale.type,definition.scale?.type??'linear');
    assert.equal(!!scale.reverse,!!definition.scale?.reverse);
    assert.equal(axis.format,definition.axis?.format);
  }
  const view=new vega.View(vega.parse(compiled),{renderer:'none'});
  try{return await view.toSVG();}finally{view.finalize();}
}

for(const sides of [['left','right'],['left','right','left','left'],['right','left','right','right']]){
  test('continuous line keeps global ID and paths with '+sides.join('/'),()=>{
    const p=project('line_n',sides);
    p.rows[1].x=5;
    const gt=roundTrip(p);
    assert.equal(tables(gt)[0].length,sides.filter(side=>side==='left').length*3);
    assert.equal(tables(gt)[1].length,sides.filter(side=>side==='right').length*3);
    assert.deepEqual(gt.resolve,{scale:{y:'independent'}});
    assert.equal(gt.encoding.order.field,'path_order');
    assert.equal(gt.encoding.color.field,'series_id');
    const ids=tables(gt).map(rows=>new Set(rows.map(row=>row.series_id)));
    assert.ok([...ids[1]].every(id=>!ids[0].has(id)));
    assert.ok(tables(gt).flat().every(row=>!Object.hasOwn(row,'yAxis')&&Number.isInteger(row.path_order)));
    assert.deepEqual(gt.usermeta.table_export.tables,paths);
    assert.deepEqual(tableExport.exportTables(gt).map(table=>table.rows),tables(gt));
  });
}

test('shared order and x_id survive a discrete line with missing positions and a backtrack',async()=>{
  const p=project('line_n',['left','right'],'nominal');
  p.rows.splice(1,1);
  [p.rows[0],p.rows[1]]=[p.rows[1],p.rows[0]];
  assert.deepEqual(plain(api.requiredAxes(p)),['y','r']);
  const gt=roundTrip(p);
  assert.equal(gt.encoding.x.field,'x_id');
  assert.deepEqual(gt.encoding.x.sort,['X1','X2','X3']);
  assert.deepEqual(gt.data.values.map(row=>row.path_order),[0,1]);
  assert.match(await svg(gt,p),/>A<\/text>/);
});

test('left log and reverse, right reverse linear and different guides round-trip independently',async()=>{
  const p=project('line_n',['left','right']);
  p.yTitle='Left metric';
  p.rightYTitle='Right metric (%)';
  p.axes.y.type='log';
  p.axes.y.reverse=true;
  p.axes.y.domain=[1,100];
  p.axes.y.tickValues=[1,10,100];
  p.axes.x.reverse=true;
  p.axes.r={...p.axes.y,type:'linear',domain:undefined,tickValues:undefined};
  p.percentLabels={r:true};
  p.percentGuides={r:{format:'.2%',domain:[0,40],values:[0,10,20,30,40]}};
  p.rows[3].y=0;
  const gt=roundTrip(p);
  assert.deepEqual(gt.encoding.y.scale,{type:'log',reverse:true,domain:[1,100]});
  assert.deepEqual(gt.encoding.y.axis,{values:[1,10,100]});
  assert.equal(gt.encoding.x.scale.reverse,true);
  assert.equal(gt.layer[1].encoding.y.scale.reverse,true);
  assert.equal(gt.layer[1].encoding.y.axis.format,'.2%');
  assert.deepEqual(gt.layer[1].encoding.y.axis.values,[0,10,20,30,40]);
  assert.equal(gt.layer[1].data.values[0].y,0);
  const rendered=await svg(gt,p);
  assert.match(rendered,/Left metric/);
  assert.match(rendered,/Right metric/);
});

for(const x of ['quantitative','nominal','temporal']){
  test('monotone curve with '+x+' X preserves independent axes, samples and labels',async()=>{
    const p=project('line_smooth_n',['right','left'],x);
    p.axes.r={...p.axes.y,type:'log',reverse:true};
    if(x==='nominal'){
      p.rows.splice(4,1);
      const series=p.series[1];
      p.rows.push({x:null,y:21,_seriesKey:series.key,series:series.name,_curvePosition:1.5});
      p.smoothPositioned=true;
    }
    const gt=roundTrip(p);
    assert.ok(gt.layer.every(layer=>layer.mark.interpolate==='monotone'));
    assert.deepEqual(plain(api.requiredAxes(p)),x==='nominal'?['y','r']:['x','y','r']);
    if(x==='nominal'){
      assert.ok(gt.data.values.some(row=>row.x_id===1.5&&row.x===null));
      assert.deepEqual(gt.usermeta.x_labels,[{position:3,label:'Missing'}]);
    }
    if(x==='temporal')assert.ok(tables(gt).flat().every(row=>/^2025-0[1-3]$/.test(row.x)));
    const rendered=await svg(gt,p);
    assert.equal([...rendered.matchAll(/line mark" d="[^"]*C/g)].length,2);
    if(x==='nominal')assert.match(rendered,/>Missing<\/text>/);
  });
}

test('scatter preserves overlaps, right reverse log, independent percentages and CSV/Markdown',async()=>{
  const p=project('scatter_n',['right','left','right','right']);
  p.axes.r={...p.axes.y,type:'log',reverse:true};
  p.percentLabels={y:true,r:true};
  p.percentGuides={y:{format:'.1%'},r:{format:'.3~p'}};
  p.rows[0].y=0.0013415146046782038;
  p.rows[0].x=p.rows[1].x;
  p.rows.push({...p.rows[0]});
  const gt=roundTrip(p);
  assert.equal(gt.encoding.y.axis.format,'.1%');
  assert.equal(gt.layer[1].encoding.y.axis.format,'.3~p');
  assert.deepEqual(gt.layer[1].encoding.y.scale,{type:'log',reverse:true});
  assert.equal(gt.layer[1].data.values.filter(row=>row.y<0.0001).length,2);
  const tablesOut=tableExport.exportTables(gt);
  assert.deepEqual(tablesOut.map(table=>table.id),['left_y','right_y']);
  assert.ok(tablesOut.every(table=>table.csv.includes('series_id')&&table.markdown.includes('series_id')));
  assert.match(await svg(gt,p),/role="graphics-symbol"/);
});

test('single-axis GT or stale right-axis assignment retains the old output when disabled',()=>{
  for(const kind of ['line_n','line_smooth_n','scatter_n']){
    const p=project(kind,['left','right']);
    p.dualYAxis=false;
    const gt=plain(api.makeSpec(p));
    assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
    assert.equal(api.measurementAxis(p,p.series[1].key),'y');
    assert.equal(api.fieldScale(p,p.rows.at(-1),'y'),'y');
    assert.equal(gt.layer,undefined);
  }
});
test('incomplete and unrelated layer shapes, cross-axis series and nonpositive log rows are rejected',()=>{
  const p=project('scatter_n',['left','right']);
  p.axes.r={...p.axes.y,type:'log'};
  const gt=roundTrip(p);
  for(const mutate of [
    gt=>{gt.resolve.scale.y='shared';},
    gt=>{gt.layer[1].encoding.x=gt.encoding.x;},
    gt=>{gt.layer[1].transform=[];},
    gt=>{gt.layer[1].data.values[0].series_id=gt.data.values[0].series_id;},
    gt=>{gt.layer[1].data.values[0].y=0;},
    gt=>{gt.layer[0].mark.type='bar';},
    gt=>{gt.encoding.y.type='nominal';}
  ]){
    const invalid=structuredClone(gt);
    mutate(invalid);
    assert.throws(()=>api.importSpec(invalid));
  }
  p.series[1].yAxis='left';
  assert.throws(()=>api.makeSpec(p),/各需要至少一个/);
});

test('dual-axis imports retain hidden legends and anonymous series',()=>{
  for(const kind of ['line_n','line_smooth_n','scatter_n']){
    const p=project(kind,['right','left']);
    p.legend=false;
    const gt=roundTrip(p);
    assert.equal(gt.encoding.color.legend,null);
    assert.deepEqual(gt.data.values.map(row=>row.series),['Series 1','Series 1','Series 1']);
    assert.deepEqual(gt.layer[1].data.values.map(row=>row.series),['Series 2','Series 2','Series 2']);
  }
});
