const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
const context=vm.createContext({console,performance,structuredClone,setTimeout,clearTimeout});
for(const token of ['.vega={}', '.vegaLite={}'])vm.runInContext(scripts.find(script=>script.includes(token)),context);
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  'globalThis.api={makeSpec,importSpec,renderSpec,compileStudioVega,defaultProject,measuredSmoothTime,parseSmoothTime,validate};',context);
const {api,vega,vegaLite}=context;
const tableExport=require('../vendor/vega-lite-table-export.js');
const plain=object=>JSON.parse(JSON.stringify(object));
async function svgFor(gt,project){
  const vl={...api.renderSpec(gt,project),width:200,height:140};
  const vegaSpec=plain(api.compileStudioVega(vl,vegaLite));
  const view=new vega.View(vega.parse(vegaSpec),{renderer:'none'});
  try{return await view.toSVG();}finally{view.finalize();}
}
function project(kind,axis='x'){
  const p=api.defaultProject(kind);
  p[axis+'Type']='temporal';
  const other=axis==='x'?'y':'x';
  p[other+'Type']=kind.startsWith('scatter_category')?'nominal':'quantitative';
  p.rows=[];
  return p;
}
function add(p,x,y,i=0,extra={}){
  const s=p.series[i];
  p.rows.push({x,y,series:s.name,_seriesKey:s.key,...extra});
}
async function verify(p,axis='x'){
  const gt=plain(api.makeSpec(p)),raw=JSON.stringify(gt);
  assert.equal(gt.encoding[axis].type,'temporal');
  assert.equal(gt.encoding[axis].field,axis);
  assert.doesNotMatch(raw,/2000-|timeUnit|_smoothTime|timestamp|time_family/);
  assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
  const svg=await svgFor(gt,p);
  assert.doesNotMatch(svg,/NaN|2000-|Invalid Date/);
  assert.match(svg,/aria-roledescription="(point|area mark|symbol mark)"/);
  assert.equal(JSON.stringify(gt),raw);
  for(const table of tableExport.exportTables(gt)){
    assert.ok(table.csv.includes(table.rows[0][axis])&&table.markdown.includes(table.rows[0][axis]));
    assert.doesNotMatch(table.csv+table.markdown,/2000-/);
  }
  return gt;
}
for(const axis of ['x','y'])for(const count of [1,2]){
  test('scatter '+axis+' time, repeated observations, reversed screen order, series '+count,async()=>{
    const p=project(count===1?'scatter_1':'scatter_n',axis);
    p.axes[axis].reverse=true;
    for(const [t,v,i] of [['Mar 15',10,0],['Mar 15',30,0],['Apr',10,count-1]])
      add(p,axis==='x'?t:v,axis==='x'?v:t,i);
    const gt=await verify(p,axis);
    assert.deepEqual(gt.data.values.map(r=>r[axis]),axis==='x'?['04','03-15','03-15']:['03-15','04','03-15']);
    if(axis==='x')assert.deepEqual(gt.data.values.map(r=>r.y),[10,30,10]);
  });
  test('category scatter '+axis+' time, repeated category and time, series '+count,async()=>{
    const p=project(count===1?'scatter_category_1':'scatter_category_n',axis);
    p.categoryObjects.forEach(c=>c.name='设备');
    for(const j of [0,0,1]){
      const t=j?'1:30 PM':'8:30';
      add(p,axis==='x'?t:'设备',axis==='x'?'设备':t,j?count-1:0,{_categoryKey:p.categoryObjects[j].key});
    }
    const gt=await verify(p,axis);
    assert.equal(gt.data.values.filter(r=>r[axis]==='08:30').length,2);
    assert.equal(gt.data.values.at(-1)[axis],'13:30');
    assert.equal(gt.encoding[axis==='x'?'y':'x'].field,axis==='x'?'y_id':'x_id');
  });
}
for(const kind of ['area_1','area_n','area_stack','area_smooth_1','area_smooth_n','area_smooth_stack'])test(kind+' temporal vertical boundaries, shared baselines and independent samples',async()=>{
  const p=project(kind);
  for(const x of ['2024年3月','2023年','2024-01-01','2024']){
    add(p,x,30,0,{baseline:0});
    if(!kind.endsWith('_1')&&x!=='2024')add(p,x,55,1,{baseline:30});
  }
  const gt=await verify(p);
  assert.deepEqual(gt.data.values.filter(r=>r.y===30).map(r=>r.x),['2023','2024-01-01','2024','2024-03']);
  assert.equal(gt.encoding.y.stack,null);
  assert.equal(gt.encoding.y2.field,'baseline');
  if(kind.endsWith('_stack')){
    assert.ok(!api.validate(p).some(i=>i.message.includes('未对齐')));
    p.rows[1].baseline=31;
    assert.ok(api.validate(p).some(i=>i.message.includes('未对齐')));
  }
});
test('dual Y scatter shared clock',async()=>{
  const p=project('scatter_n');p.dualYAxis=true;p.axes.r={...p.axes.y};
  p.series[0].yAxis='left';p.series[1].yAxis='right';
  add(p,'08:30',1);add(p,'08:30',3);add(p,'09:30:45',4,1);
  const gt=await verify(p);
  assert.equal(gt.resolve.scale.y,'independent');
});
for(const mode of ['straight','linear','monotone'])test('scatter and '+mode+' share time',async()=>{
  const p=project('scatter_line'),l=p.layerPeer;
  add(p,'一月',3);add(p,'一月',4);add(p,'三月',8);
  l.xType='temporal';l.series[0].curveType=mode;
  add(l,'Jan',3);if(mode!=='straight')add(l,'Feb',4);add(l,'Mar',8);
  const gt=await verify(p);
  assert.ok(gt.layer.every(layer=>!layer.encoding?.x));
  if(mode==='monotone'){add(l,'Mar',7);assert.throws(()=>api.makeSpec(p),/重合/);}
});
test('precision separates distinct time positions while keeping true ties',async()=>{
  const p=project('scatter_1');
  const labels=['01','03'],[v1,v2]=labels.map(t=>api.parseSmoothTime(t).time);
  Object.assign(p.axes.x,{timeLabels:labels,v1,v2,p1:0,p2:600,calibrated:true});
  for(const x of [300,300,301])add(p,'01',1,0,api.measuredSmoothTime(p,'x',x));
  const gt=await verify(p);
  assert.deepEqual(gt.data.values.map(r=>r.x),['01-31T00:00','01-31T00:00','01-31T02:24']);
  p.yType='temporal';assert.throws(()=>api.makeSpec(p),/一条时间轴/);
});
test('area clock, percent and reversed time preserve the science fields',async()=>{
  const p=project('area_stack');p.percentLabels={y:true};p.axes.x.reverse=true;
  for(const x of ['10:00','08:30']){
    add(p,x,30,0,{baseline:0});
    add(p,x,55,1,{baseline:30});
  }
  const gt=await verify(p);
  assert.deepEqual(gt.data.values.map(r=>[r.x,r.y,r.baseline]),[
    ['08:30',.3,0],['08:30',.55,.3],['10:00',.3,0],['10:00',.55,.3]]);
  assert.equal(gt.encoding.x.scale.reverse,true);
});
test('calendar crosses New Year but partial dates and clocks never invent higher fields',()=>{
  const p=project('scatter_1');
  for(const [start,end,pixel,expected] of [
    ['2023-12-31','2024-01-02',50,'2024-01-01'],
    ['12-30','12-31',200,null],['22:00','23:00',210,null]
  ]){
    const timeLabels=[start,end],[v1,v2]=timeLabels.map(t=>api.parseSmoothTime(t).time);
    Object.assign(p.axes.x,{timeLabels,v1,v2,p1:0,p2:100,calibrated:true});
    if(expected)assert.equal(api.measuredSmoothTime(p,'x',pixel).x,expected);
    else assert.throws(()=>api.measuredSmoothTime(p,'x',pixel),/超出/);
  }
});
