const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {test}=require('node:test');
const {exportTables}=require('../vendor/vega-lite-table-export.js');

const html=readFileSync(path.join(__dirname,'../index.html'),'utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const ctx=vm.createContext({console,setTimeout,clearTimeout,performance,structuredClone,TextEncoder});
for(const script of scripts.filter(s=>s.includes('.vega={}')||s.includes('.vegaLite={}')))vm.runInContext(script,ctx);
const app=scripts.find(s=>s.includes('function baseSpec('));
vm.runInContext(app.split('const $=id=>')[0]+
  ';globalThis.api={defaultProject,makeSpec,importSpec,renderSpec,renameObject,setObjectNames,newBarColor,sampleBarInterior,buildColorRamp,matchColorRamp,barColorObservation};',ctx);
const {defaultProject,makeSpec,importSpec,renderSpec,renameObject,setObjectNames}=ctx.api;
const plain=value=>JSON.parse(JSON.stringify(value));
const ids=count=>Array.from({length:count},(_,i)=>'C'+(i+1));

function fixture(kind,labels){
  const p=defaultProject(kind);
  setObjectNames(p,'category',labels);
  p.rows=p.categoryObjects.flatMap((c,i)=>p.series.map((s,j)=>({
    category:c.name,_categoryKey:c.key,series:s.name,_seriesKey:s.key,value:20+i*5+j*8,
    ...(p.errorBars?{lower:19+i*5+j*8,upper:22+i*5+j*8}:{}),
    ...(kind.includes('_stack')&&!kind.endsWith('_percent')?{stack_order:j+1}:{})
  })));
  if(kind.endsWith('_percent'))p.percentLabels={[kind.startsWith('barh')?'x':'y']:true};
  return p;
}

async function rendered(gt,cat){
  const spec=renderSpec(gt),view=new ctx.vega.View(ctx.vega.parse(ctx.vegaLite.compile(spec).spec),{renderer:'none'});
  try{
    await view.runAsync();
    const bars=[],labels=[],stacks=new Map();
    const visit=node=>{
      for(const item of node.items||[]){
        if(node.role==='axis-label'&&/^C[0-9]+$/.test(item.datum.value))labels.push(item.text);
        if(node.role==='mark'&&node.marktype==='rect'){
          const {category_id:id,value_start:start,value_end:end}=item.datum;
          bars.push(id);
          if(start!==undefined){
            if(!stacks.has(id))stacks.set(id,[]);
            stacks.get(id).push([start,end]);
          }
        }
        if(item.items)visit(item);
      }
    };
    visit(view.scenegraph().root);
    return {domain:plain(view.scale(cat).domain()),labels,bars,stacks};
  }finally{view.finalize();}
}

for(const [cat,prefix] of [['x','barv'],['y','barh']]){
  for(const variant of ['1','n','stack','stack_percent','1_error','n_error']){
    const kind=prefix+'_'+variant;
    test(kind+' keeps positions, labels, numeric fields and compact round trips',async()=>{
      const ordinary=plain(makeSpec(fixture(kind,['A','B','C'])));
      assert.equal(ordinary.encoding[cat].field,'category');
      assert(ordinary.data.values.every(row=>!('category_id' in row)));
      const oneBlank=fixture(kind,['A','','C']);
      assert.equal(makeSpec(oneBlank).data.values.find(r=>r.category==='null').category_id,'C2');
      const repeated=makeSpec(fixture(kind,['A','A','C']));
      assert(repeated.data.values.every(row=>row.category_id));
      const labels=['A','null','null','A','E','null','G','H','I','J','K'];
      const project=fixture(kind,labels);
      project[cat+'Title']='Category title';
      const gt=plain(makeSpec(project)),observations=gt.data.values;
      assert.deepEqual(gt.encoding[cat],{field:'category_id',type:'nominal',title:'Category title',sort:null});
      assert(!JSON.stringify(gt).includes('labelExpr'));
      const expectedIDs=ids(labels.length);
      for(const [i,id] of expectedIDs.entries()){
        const rows=observations.filter(row=>row.category_id===id);
        assert.equal(rows.length,project.series.length);
        assert(rows.every(row=>row.category===labels[i]));
      }
      const imported=importSpec(gt);
      assert.deepEqual(plain(imported.categoryObjects.map(c=>c.name)),labels);
      assert.deepEqual(plain(makeSpec(imported)),gt);
      const once=await rendered(gt,cat);
      assert.deepEqual(once.domain,expectedIDs);
      assert.deepEqual(once.labels.filter(Boolean),labels.filter(label=>label!=='null'));
      assert.deepEqual(once.bars.slice().sort(),observations.map(row=>row.category_id).sort());
      if(variant.startsWith('stack')){
        for(const id of expectedIDs){
          const segments=once.stacks.get(id).sort((a,b)=>a[0]-b[0]);
          assert.equal(segments[0][0],0);
          assert.equal(segments[1][0],segments[0][1]);
          assert.equal(segments[1][1],observations.filter(row=>row.category_id===id).reduce((sum,row)=>sum+row.value,0));
        }
      }
      const shuffled=plain(gt);
      shuffled.data.values.sort((a,b)=>a.category_id.localeCompare(b.category_id));
      assert.deepEqual((await rendered(shuffled,cat)).domain,expectedIDs);
      assert.deepEqual(plain(makeSpec(importSpec(shuffled))),gt);
    });
  }
}

test('shared exporter keeps both formats in observation order, including sparse grouped series',()=>{
  for(const name of ['single','grouped','stacked']){
    const gt=JSON.parse(readFileSync(path.join(__dirname,'../examples/bar-positions',name+'.gt.json'),'utf8'));
    const [table]=exportTables(gt);
    assert.deepEqual(table.rows,gt.data.values);
    const categoryID=table.fields.indexOf('category_id'),category=table.fields.indexOf('category'),value=table.fields.indexOf('value');
    const csv=table.csv.trim().split(/\r\n/).slice(1).map(line=>line.split(','));
    const md=table.markdown.split('\n').slice(2).map(line=>line.slice(2,-2).split(' | '));
    const expected=gt.data.values.map(row=>[row.category_id,row.category,String(row.value)]);
    for(const data of [csv,md])assert.deepEqual(data.map(row=>[row[categoryID],row[category],row[value]]),expected);
    assert.deepEqual(plain(makeSpec(importSpec(gt))),gt);
  }
});

test('editing blank and legacy numeric bar names still exports strings',()=>{
  const p=defaultProject('barv_1');
  renameObject(p,'category',p.categoryObjects[0].key,'  ');
  renameObject(p,'category',p.categoryObjects[1].key,1993);
  const gt=plain(makeSpec(p));
  assert.deepEqual(gt.data.values.map(r=>r.category),['null','1993','C']);
});

for(const [cat,prefix] of [['x','barv'],['y','barh']])for(const variant of ['1','n','1_error','n_error']){
  const kind=prefix+'_'+variant,grouped=variant.startsWith('n'),errors=variant.endsWith('error');
  test(kind+' continuous color, grouping, missing positions, GT and native interval alignment',async()=>{
    const project=fixture(kind,['A','','A']);
    if(grouped){
      project.series.forEach(s=>s.name='same');
      project.rows.splice(1,1);
    }
    const baseline=plain(makeSpec(project)),axis=cat==='x'?'y':'x';
    project.barColor=ctx.api.newBarColor();
    assert.throws(()=>makeSpec(project),/颜色数值/);
    project.rows.forEach((row,i)=>row.color=1.23456789+i);
    const unformatted=plain(makeSpec(project));
    assert.deepEqual((errors?unformatted.layer[0]:unformatted).encoding.color,{field:'color',type:'quantitative'});
    assert.equal(unformatted.data.values[0].color,1.23456789);
    project.barColor.title='p.adjust';project.barColor.type='log';
    project.percentLabels={color:true};
    assert.equal(makeSpec(project).data.values[0].value,20);
    project.percentLabels={[axis]:true};
    assert.equal(makeSpec(project).data.values[0].color,1.23456789);
    project.percentLabels.color=true;
    const gt=plain(makeSpec(project)),color=(errors?gt.layer[0]:gt).encoding.color;
    assert.equal(color.title,'p.adjust');
    assert.deepEqual(color.scale,{type:'log'});
    assert.match(color.legend.format,/p$/);
    assert.equal(gt.data.values[0].color,.0123456789);
    assert.equal(gt.data.values[0].value,.2);
    assert.equal(gt.encoding[cat].field,'category_id');
    if(grouped)assert.deepEqual(gt.encoding[cat+'Offset'],{field:'series_id',type:'nominal',sort:null});
    if(errors)assert.ok(!gt.encoding.color&&!gt.layer[1].encoding.color);
    assert.ok(!/barColor|calibration|color_source|color_rgb|scheme|domain|range/.test(JSON.stringify(gt)));
    assert.equal(importSpec(gt).kind,project.kind);
    assert.deepEqual(plain(makeSpec(importSpec(gt))),gt);
    const tables=exportTables(gt);
    assert.equal(tables.length,1);
    assert.ok(tables[0].fields.includes('color'));
    assert.match(tables[0].csv,/0\.0123456789/);
    assert.match(tables[0].markdown,/0\.0123456789/);
    const preview=renderSpec(gt,project),spec=ctx.vegaLite.compile(plain(preview)).spec;
    const view=new ctx.vega.View(ctx.vega.parse(spec),{renderer:'none'});
    try{
      assert.match(await view.toSVG(),/p\.adjust/);
      const rects=[],rules=[];
      function visit(node){
        for(const item of node.items??[]){
          if(node.role==='mark'&&node.marktype==='rect')rects.push(item);
          if(node.role==='mark'&&node.marktype==='rule')rules.push(item);
          if(item.items)visit(item);
        }
      }
      visit(view.scenegraph().root);
      assert.equal(rects.length,project.rows.length);
      assert.equal(rules.length,errors?rects.length:0);
      assert.ok(new Set(rects.map(r=>r.fill)).size>1);
      for(const rule of rules){
        const rect=rects.find(r=>r.datum.color===rule.datum.color);
        assert.ok(Math.abs(rect[cat]+rect[cat==='x'?'width':'height']/2-rule[cat])<1e-6);
      }
    }finally{view.finalize();}
    project.barColor.enabled=false;delete project.percentLabels[axis];
    assert.deepEqual(plain(makeSpec(project)),baseline);
  });
}

test('interior sampling follows the value axis across reversal, log, truncation and negative values',()=>{
  for(const kind of ['barv_1','barh_1'])for(const reverse of [false,true])
    for(const [v1,v2,value,type] of [[0,100,80,'linear'],[-100,100,-80,'linear'],[800,1600,1400,'linear'],[1,100,10,'log']]){
      const p=defaultProject(kind),axis=kind==='barh_1'?'x':'y',cross=axis==='x'?'y':'x';
      const p1=reverse?200:0,p2=200-p1;
      p.axes[axis]={p1,p2,v1,v2,type,calibrated:true};
      const end=type==='log'?100:p1+(p2-p1)*(value-v1)/(v2-v1);
      const direction=Math.sign((p1-p2)*value);
      const read=(x,y)=>{
        const pos={x,y},d=(pos[axis]-end)*direction;
        if(d<1||d>88||Math.abs(pos[cross]-40)>7)return [255,255,255];
        if(pos[cross]===40||d===7)return [0,0,0];
        return [100,55,192];
      };
      assert.deepEqual(plain(ctx.api.sampleBarInterior(read,p,{[axis]:end,[cross]:40}).rgb),[100,55,192]);
    }
});

test('thin bars require a stable interior and very short bars stay pending',()=>{
  const p=defaultProject('barh_1');
  p.axes.x={p1:0,p2:100,v1:0,v2:100,type:'linear',calibrated:true};
  const sample=(x,fill)=>ctx.api.sampleBarInterior((i,j)=>i>=x||Math.abs(j-40)>1?
    [255,255,255]:fill(i),p,{x,y:40});
  assert.deepEqual(plain(sample(70,()=>[60,10,192]).rgb),[60,10,192]);
  assert.ok(sample(2,()=>[60,10,192]).problem);
  assert.ok(sample(70,i=>[i*3,100,200-i*2]).problem);
});

test('reversed vertical log ramp, extrapolation and unreliable matches',()=>{
  const {buildColorRamp,matchColorRamp}=ctx.api;
  const ramp=buildColorRamp((x,y)=>[2*y,40,240-2*y],[{x:0,y:0},{x:10,y:100}],
    [{point:{x:5,y:20.5},value:100},{point:{x:5,y:80.5},value:1}],'log');
  assert.ok(ramp[0].value>100&&ramp.at(-1).value<1);
  assert.equal(matchColorRamp(ramp,ramp[50]).value,10);
  for(const sample of [{lab:[100,100,100],agreement:1},{...ramp[50],agreement:.2}]){
    const result=matchColorRamp(ramp,sample);
    assert.ok(result.warning&&!('value' in result));
  }
  const ambiguous=matchColorRamp([...ramp,{...ramp[50],t:1}],ramp[50]);
  assert.ok(ambiguous.warning&&!('value' in ambiguous));
});
