const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
const ctx=vm.createContext({console,performance,structuredClone,setTimeout,clearTimeout});
for(const token of ['.vega={}', '.vegaLite={}'])vm.runInContext(scripts.find(script=>script.includes(token)),ctx);
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  'globalThis.api={defaultProject,makeSpec,importSpec,renderSpec,validate,migrateMosaicCalibration,recalculateMosaic,mosaicLengths};',ctx);
const {api,vega,vegaLite}=ctx;
const {exportTables}=require('../vendor/vega-lite-table-export.js');
const plain=value=>JSON.parse(JSON.stringify(value));
const fixture=name=>JSON.parse(fs.readFileSync('examples/mosaic/'+name+'.gt.json','utf8'));
const close=(a,b)=>Math.abs(a-b)<1e-10;
for(const name of ['horizontal','vertical','both-percent','both-absolute','dual-absolute']){
  test(name+' round-trips and renders an independent mosaic view',async()=>{
    const gt=fixture(name),p=api.importSpec(gt);
    assert.equal(p.kind,gt.encoding.x.field==='value'?'mosaic_h':'mosaic_v');
    assert.deepEqual(plain(api.makeSpec(p)),gt);
    const preview=api.renderSpec(gt,p);
    assert.deepEqual(gt,fixture(name));
    assert.equal(preview.mark.type,'rect');
    const view=new vega.View(vega.parse(vegaLite.compile(preview).spec),{renderer:'none'});
    await view.runAsync();
    const rects=[];
    function visit(scene){
      for(const item of scene.items??[]){
        if(scene.role==='mark'&&scene.marktype==='rect')rects.push(item);
        if(item.items)visit(item);
      }
    }
    visit(view.scenegraph().root);
    assert.equal(rects.length,gt.data.values.length);
    assert(rects.every(rect=>rect.width>0&&rect.height>0));
    const svg=await view.toSVG();
    for(const category of new Set(gt.data.values.map(row=>row.category)))assert(svg.includes('>'+category+'</text>'));
    if(process.env.STUDIO_MOSAIC_RENDER)fs.writeFileSync('examples/mosaic/'+name+'.svg',svg+'\n');
    view.finalize();
  });
}
test('preview counts each primary total once and retains local series order and lengths',()=>{
  const gt=fixture('horizontal'),rows=api.renderSpec(gt).data.values;
  assert.deepEqual(plain(rows.map(r=>r.series)),['S1','S2','S2','S1','S3']);
  assert(close(rows[0]._y2,.5));
  assert(close(rows[2]._y,.5)&&close(rows[2]._y2,5/6));
  assert(close(rows[0]._x2,.6)&&close(rows[2]._x2,.25)&&close(rows[4]._x2,1));
  const other=fixture('vertical'),rects=api.renderSpec(other).data.values;
  assert(close(rects[0]._x2,.601/.999)&&close(rects[2]._x,.601/.999));
  assert(close(rects[1]._y,181/300));
  assert(!Object.keys(other.data.values[0]).some(k=>k.startsWith('_')));
});
test('optional scientific fields, missing companions, zero, and raw text reach the observation table',()=>{
  const gt=fixture('both-percent');
  gt.data.values[0].absolute_value=0;
  delete gt.data.values[1].category_absolute_value;
  const p=api.importSpec(gt);
  assert.deepEqual(plain(api.makeSpec(p)),gt);
  assert(api.validate(p).some(issue=>issue.severity==='warning'&&issue.message.includes('100%')));
  const [table,...rest]=exportTables(gt);
  assert.equal(rest.length,0);
  assert.match(table.csv,/category_absolute_value|absolute_value/);
  assert.match(table.csv,/<1% of total/);
  const [header,data]=table.csv.replace(/^\uFEFF/,'').split(/\r?\n/).map(line=>line.split(','));
  assert.equal(data[header.indexOf('absolute_value')],'0');
  assert.equal(data[header.indexOf('total_share')],'0.56259');
});
test('both percent guides and exact manual decimal values use existing percentage rules',()=>{
  const gt=fixture('both-percent');
  gt.encoding.x.axis.format='.3%';
  gt.encoding.y.axis.format='.5~p';
  gt.data.values[0].category_value=gt.data.values[1].category_value=.5700000000000001;
  gt.data.values[0].value=.9871234567891234;
  assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
});
test('logical split positions exclude half of a uniform interior gap from each adjacent rectangle',()=>{
  assert.deepEqual(plain(api.mosaicLengths([0,100],[30,60],8)),[26,22,36]);
  assert.throws(()=>api.mosaicLengths([0,100],[30,60],60),/正长度/);
});
test('automatic primary and secondary ratios respect manual labels, gaps and fallback precision',()=>{
  const p=api.importSpec(fixture('both-percent'));
  p.mosaic.modes={primary:'dualPercent',secondary:'dualPercent'};
  p.mosaic.gaps={primary:4,secondary:10};
  p.mosaic.bounds=[{x:0,y:0},{x:100,y:100}];
  p.categoryObjects[1].manual=false;
  p.rows[0].manual=false;
  p.rows[0].absolute_value=0;
  const [a,b]=p.categoryObjects;
  p.mosaic.primary={keys:[a.key,b.key],points:[{x:20,y:60}]};
  p.mosaic.secondary[a.key]={keys:p.rows.slice(0,2).map(row=>row._mosaicKey),points:[{x:65,y:20}]};
  api.recalculateMosaic(p);
  const rows=api.makeSpec(p).data.values;
  assert.deepEqual(plain(rows.map(row=>row.category_value)),[.57,.57,.3958]);
  assert.deepEqual(plain(rows.map(row=>row.value)),[.6667,.0126,1]);
  assert.equal(rows[0].absolute_value,0);
  assert.equal(rows[1].value_label,'<1% of total');
  assert.equal(rows[1].total_share,.0072);
  p.rows[1].manual=false;
  p.mosaic.gaps.secondary=0;
  p.mosaic.secondary[a.key].points[0].x=.00001;
  api.recalculateMosaic(p);
  assert(api.makeSpec(p).data.values[0].value>0);
});
test('inconsistent primary values, unsupported layout and null optional fields are rejected',()=>{
  for(const update of [
    gt=>gt.data.values[1].category_value=55,
    gt=>gt.data.values[1].absolute_value=null,
    gt=>gt.data.values[1].total_share=1.5,
    gt=>gt.data.values[1].value='<1%',
    gt=>gt.data.values[1]._x=.1,
    gt=>gt.transform=[]
  ]){
    const gt=fixture('horizontal');update(gt);
    assert.throws(()=>api.importSpec(gt));
  }
});

test('absolute-primary companions are optional, preserve zero and use separate percentage fields',()=>{
  const gt=fixture('dual-absolute'),p=api.importSpec(gt);
  assert.deepEqual(plain(p.mosaic.modes),{primary:'dualAbsolute',secondary:'dualAbsolute'});
  assert.deepEqual(plain(api.makeSpec(p)),gt);
  const [table]=exportTables(gt);
  assert.match(table.csv,/category_share/);
  assert.match(table.csv,/share/);
  p.mosaic.modes={primary:'absolute',secondary:'absolute'};
  assert(api.makeSpec(p).data.values.every(row=>!('category_share' in row)&&!('share' in row)));
});
test('old workspaces with companion values migrate to the appropriate dual modes',()=>{
  const gt=fixture('both-percent'),p=api.importSpec(gt);
  delete p.mosaic.calibration;
  p.mosaic.modes={primary:'percent',secondary:'auto'};
  api.migrateMosaicCalibration(p);
  assert.deepEqual(plain(p.mosaic.modes),{primary:'dualPercent',secondary:'dualPercent'});
  assert.deepEqual(plain(api.makeSpec(p)),gt);
});
test('two absolute scales independently measure segment differences with gaps and reversed points',()=>{
  const p=api.importSpec(fixture('both-absolute'));
  p.mosaic.modes={primary:'autoAbsolute',secondary:'dualAbsolute'};
  p.mosaic.bounds=[{x:10,y:15},{x:110,y:115}];
  const [a,b]=p.categoryObjects;
  p.mosaic.primary={keys:[a.key,b.key],points:[{x:50,y:25}]};
  p.mosaic.secondary[a.key]={keys:p.rows.slice(0,2).map(row=>row._mosaicKey),points:[{x:35,y:65}]};
  p.mosaic.gaps={primary:10,secondary:20};
  p.mosaic.calibration.primary={points:[{x:10,y:15},{x:60,y:15}],spanValue:100};
  p.mosaic.calibration.secondary[a.key]={points:[{x:10,y:115},{x:10,y:15}],spanValue:400};
  p.mosaic.calibration.secondary[b.key]={points:[{x:10,y:15},{x:10,y:115}],spanValue:300};
  for(const item of [...p.categoryObjects,...p.rows])item.manual=false;
  p.rows[0].share=0;
  api.recalculateMosaic(p);
  const rows=api.makeSpec(p).data.values;
  assert.deepEqual(plain(rows.map(row=>[row.category_value,row.value])),[[70,160],[70,160],[110,300]]);
  assert.equal(rows[0].share,0);
  assert(!('share' in rows[1]));
  assert(!api.makeSpec(p).encoding.x.axis&&!api.makeSpec(p).encoding.y.axis);
});


test('old continuous ticks migrate to span amounts and independent secondary drafts',()=>{
  const p=api.importSpec(fixture('both-absolute'));
  const [a,b]=p.categoryObjects;
  p.mosaic.calibration={
    primary:{points:[{x:10,y:15},{x:60,y:15}],values:[100,200]},
    secondary:{points:[{x:10,y:115},{x:10,y:15}],values:[1000,600]}
  };
  api.migrateMosaicCalibration(p);
  assert.equal(p.mosaic.calibration.primary.spanValue,100);
  assert.equal(p.mosaic.calibration.secondary[a.key].spanValue,400);
  p.mosaic.calibration.secondary[a.key].spanValue=100;
  assert.equal(p.mosaic.calibration.secondary[b.key].spanValue,400);
  assert.deepEqual(plain(api.makeSpec(p)),fixture('both-absolute'));
});
