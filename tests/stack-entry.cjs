const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const ctx=vm.createContext({console,performance,structuredClone,setTimeout,clearTimeout});
for(const token of ['.vega={}', '.vegaLite={}'])vm.runInContext(scripts.find(s=>s.includes(token)),ctx);
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  'globalThis.api={defaultProject,makeSpec,importSpec,renderSpec,validate,migrateAxislessStack,switchStackEntryMode,recalculateStackEntry};',ctx);
const {api,vega,vegaLite}=ctx;
const {exportTables}=require('../vendor/vega-lite-table-export.js');
const plain=value=>JSON.parse(JSON.stringify(value));
const fixture=name=>JSON.parse(fs.readFileSync('examples/stack-entry/'+name+'.gt.json','utf8'));
const names=['horizontal-absolute','vertical-absolute','horizontal-percent','vertical-percent','horizontal-dual'];
for(const name of names)test(name+' round-trips and renders stacked bars with scientific labels',async()=>{
  const gt=fixture(name),project=api.importSpec(gt);
  assert.equal(project.kind,name.startsWith('horizontal')?'barh_stack_ratio':'barv_stack_ratio');
  assert.deepEqual(plain(api.makeSpec(project)),gt);
  const preview=api.renderSpec(gt,project), [chart,labels]=preview.vconcat;
  assert(chart.encoding[name.startsWith('horizontal')?'x':'y'].axis===null);
  assert.equal(chart.encoding.color.legend,null);
  const dual=name.endsWith('-dual');
  const expected=dual?'党员及预备党员 · 12.6% · 78':name.endsWith('-percent')?'党员及预备党员 · 12.6%':'党员及预备党员 · 78';
  assert.equal(labels.data.values[0]._label,expected);
  const view=new vega.View(vega.parse(vegaLite.compile(preview).spec),{renderer:'none'});
  await view.runAsync();
  const svg=await view.toSVG();
  assert(svg.includes(expected));
  const bars=[];
  function visit(scene){
    for(const item of scene.items??[]){
      if(scene.role==='mark'&&scene.marktype==='rect')bars.push(item);
      if(item.items)visit(item);
    }
  }
  visit(view.scenegraph().root);
  assert.equal(bars.length,3);
  assert(bars.every(bar=>bar.width>0&&bar.height>0),'all segments have nonzero visible area');
  const horizontal=name.startsWith('horizontal');
  bars.sort((a,b)=>horizontal?a.x-b.x:b.y2-a.y2);
  assert.deepEqual(bars.map(bar=>bar.datum.stack_order),[0,1,2]);
  view.finalize();
  if(process.env.STUDIO_STACK_ENTRY_RENDER)fs.writeFileSync('examples/stack-entry/'+name+'.svg',svg+'\n');
});

test('zero and missing companion amounts round-trip in a single observation table',()=>{
  const gt=fixture('horizontal-dual');
  gt.data.values[0].absolute_value=0;
  delete gt.data.values[1].absolute_value;
  gt.data.values[2].value=.035;
  const p=api.importSpec(gt);
  assert(api.validate(p).some(issue=>issue.severity==='warning'&&issue.message.includes('100%')));
  assert.deepEqual(plain(api.makeSpec(p)),gt);
  assert.match(exportTables(gt)[0].csv,/value,absolute_value,stack_order,series[\r\n]+0.126,0,0,/);
  assert.match(exportTables(gt)[0].csv,/0.838,,1,/);
  for(const invalid of [null,'', '78']){
    gt.data.values[1].absolute_value=invalid;
    assert.throws(()=>api.importSpec(gt),/absolute_value/);
  }
});
test('categorized dual stacks share the original category channel and keep precision',()=>{
  const gt=fixture('horizontal-dual');
  gt.encoding.y={field:'category',type:'nominal',sort:null};
  gt.encoding.x.axis.format='.2%';
  gt.data.values.forEach(row=>row.category='Group A');
  gt.data.values[1].value=.8381234567891234;
  const p=api.importSpec(gt,'barh_stack');
  assert.deepEqual(plain(api.makeSpec(p)),gt);
  assert.equal(api.renderSpec(gt,p).vconcat[1].data.values[0]._label,'Group A · 党员及预备党员 · 12.6% · 78');
});
test('measured ratios, known totals and independent manual overrides use shared precision',()=>{
  const p=api.importSpec(fixture('vertical-percent'));
  const cat=p.categoryObjects[0].key;
  p.evidence=p.rows.map(()=>({}));
  p.stackEntry.geometry[cat]={calibration:'ratio',series:p.rows.map(r=>r._seriesKey),
    points:[100,87.4,3.6,0].map(y=>({x:25,y}))};
  api.switchStackEntryMode(p,'dual');
  api.recalculateStackEntry(p);
  assert.deepEqual(plain(api.makeSpec(p)).data.values.map(r=>r.value),[.126,.838,.036]);
  assert(!api.makeSpec(p).data.values.some(r=>'absolute_value' in r));
  p.stackEntry.totals[cat]=618;
  p.evidence[0]={valueOverride:true,absoluteOverride:true};
  p.rows[0].value=12.55;p.rows[0].absolute_value=0;
  api.recalculateStackEntry(p);
  assert.deepEqual(plain(api.makeSpec(p)).data.values.map(r=>[r.value,r.absolute_value]),[
    [.1255,0],[.838,517.88],[.036,22.25]
  ]);
  api.switchStackEntryMode(p,'absolute');
  assert.deepEqual(plain(api.makeSpec(p)).data.values.map(r=>r.value),[0,517.88,22.25]);
  assert(!api.makeSpec(p).data.values.some(r=>'absolute_value' in r));
  api.switchStackEntryMode(p,'dual');
  assert.equal(api.makeSpec(p).data.values[0].value,.1255);
  assert.equal(api.makeSpec(p).data.values[0].absolute_value,0);
});


test('categorized compact GT uses the selected axisless subtype without changing its table',()=>{
  const gt=fixture('vertical-percent');
  gt.encoding.x={field:'category',type:'nominal',sort:null};
  gt.data.values.forEach(row=>row.category='A');
  const p=api.importSpec(gt,'barv_stack_ratio');
  assert.equal(p.kind,'barv_stack_ratio');
  assert.equal(p.stackEntry.calibration,'ratio');
  assert.deepEqual(plain(api.makeSpec(p)),gt);
  assert.equal(api.renderSpec(gt,p).vconcat[0].encoding.x.axis,null);
});
test('legacy ratio workspace migration preserves stored ranks and measured rows',()=>{
  const gt=fixture('horizontal-percent');
  gt.data.values.forEach((row,i)=>row.stack_order=i*2);
  const p=api.importSpec(gt);
  p.kind='barh_stack_percent';
  const series=p.series[0].key,draftKey=JSON.stringify(['B',series]),missingKey=JSON.stringify(['C',series]);
  p.stackEntry.draft={category:'B',series:[series],points:[{x:10,y:20}],calibration:'ratio'};
  p.assist={skippedPercentSegments:{[draftKey]:true,[missingKey]:true}};
  api.migrateAxislessStack(p);
  assert.equal(p.kind,'barh_stack_ratio');
  assert.deepEqual(plain(p.assist.skippedStackSegments),{[missingKey]:true});
  assert.deepEqual(plain(p.stackEntry.draft.points),[{x:10,y:20}]);
  assert.deepEqual(plain(api.makeSpec(p)),gt);
});
