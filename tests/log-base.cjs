const {test}=require('node:test');
const assert=require('node:assert/strict');
const {app,plain}=require('./precision-v2-fixtures.cjs');

test('two-point log calibration is independent of base, including reversed and segmented axes',()=>{
  const axis={p1:100,p2:0,v1:1,v2:256,type:'log'};
  for(const base of [undefined,10,2,Math.E,.5]){
    const cal={...axis,base};
    assert.equal(app.measuredAxisValue(50,cal),16);
    assert.equal(app.measuredAxisValue(0,cal),256);
    assert.equal(app.measuredAxisValue(50,{...cal,segments:[
      {start:0,end:100,...axis},{start:110,end:210,p1:110,p2:210,v1:1,v2:8}
    ]}),16);
  }
  for(const base of [1,0,-1,Infinity,NaN])assert.throws(()=>app.measuredAxisValue(50,{...axis,base}),/底数/);
});

for(const kind of ['scatter_1','line_1','line_smooth_1','area_1','barv_1','barh_1','histogram_v_1']){
  test(kind+' preserves custom log scales and omits the default base',()=>{
    const p=app.defaultProject(kind);
    if(kind==='area_1')p.rows=[1,2].map(x=>({x,y:x+2,baseline:1,series:p.series[0].name,_seriesKey:p.series[0].key}));
    if(kind==='histogram_v_1')p.rows=[{bin_start:1,bin_end:2,value:4,series:p.series[0].name,_seriesKey:p.series[0].key}];
    const axes=app.requiredAxes(p);
    for(const a of axes)Object.assign(p.axes[a],{type:'log',v1:1});
    const original=plain(app.makeSpec(p));
    for(const a of axes)p.axes[a].base=10;
    assert.deepEqual(plain(app.makeSpec(p)),original);
    for(const a of axes)p.axes[a].base=a==='x'?2:Math.E;
    const gt=plain(app.makeSpec(p));
    for(const a of axes)assert.deepEqual(gt.encoding[a].scale,{type:'log',base:p.axes[a].base});
    assert.deepEqual(gt.data,original.data);
    assert.deepEqual(plain(app.makeSpec(app.importSpec(gt))),gt);
  });
}
test('left and right Y have independent bases, including reciprocal tick preview',()=>{
  const p=app.defaultProject('scatter_n');
  p.dualYAxis=true;
  p.series.forEach((s,i)=>s.yAxis=i?'right':'left');
  Object.assign(p.axes.y,{type:'log',v1:1,base:2});
  p.axes.r={...p.axes.y,base:.25};
  const gt=plain(app.makeSpec(p)),view=app.renderSpec(gt,p);
  assert.equal(gt.encoding.y.scale.base,2);
  assert.equal(gt.layer[1].encoding.y.scale.base,.25);
  assert.equal(view.layer[1].encoding.y.scale.base,4);
  assert.deepEqual(plain(app.makeSpec(app.importSpec(gt))),gt);
});

test('segment calibration bases are independent and GT only encodes a shared base',()=>{
  const p=app.defaultProject('scatter_1');
  const segments=[{start:0,end:100,p1:0,p2:100,v1:1,v2:16,base:2},
    {start:110,end:210,p1:110,p2:210,v1:100,v2:10000,base:10}];
  Object.assign(p.axes.x,{type:'log',base:3,segments,calibrated:true});
  assert.equal(app.measuredAxisValue(50,p.axes.x),4);
  assert.equal(app.measuredAxisValue(160,p.axes.x),1000);
  assert.deepEqual(plain(app.makeSpec(p)).encoding.x.scale,{type:'log'});
  segments[1].base=2;
  assert.deepEqual(plain(app.makeSpec(p)).encoding.x.scale,{type:'log',base:2});
  segments[1].base=1;
  assert.throws(()=>app.measuredAxisValue(160,p.axes.x),/底数/);
  segments.forEach(s=>delete s.base);
  assert.deepEqual(plain(app.makeSpec(p)).encoding.x.scale,{type:'log',base:3});
});

for(const kind of ['barv_waterfall_1','barh_waterfall_1','barv_stack_percent','barh_stack_percent']){
  test(kind+' log axis round trip',()=>{
    const p=app.defaultProject(kind),axis=app.requiredAxes(p)[0];
    Object.assign(p.axes[axis],{type:'log',base:2});
    p.rows.forEach((row,i)=>row.value=kind.includes('waterfall')?[12,-4,8][i]:i<3?40:60);
    const gt=plain(app.makeSpec(p));
    assert.deepEqual(gt.encoding[axis].scale,{type:'log',base:2});
    assert.deepEqual(plain(app.makeSpec(app.importSpec(gt))),gt);
    if(kind.includes('waterfall')){
      const preview=app.renderSpec(gt,p);
      assert.ok(preview.data.values[0].start>0);
      assert.equal(gt.data.values[0].start,0);
    }
  });
}

test('heatmap continuous axes keep default and custom log bases',()=>{
  const p=app.importSpec({data:{values:[{x:1,x2:2,y:1,y2:3,value:5}]},mark:{type:'rect'},
    encoding:{x:{type:'quantitative',field:'x',scale:{type:'log'}},x2:{field:'x2'},
      y:{type:'quantitative',field:'y',scale:{type:'log',base:3}},y2:{field:'y2'},
      color:{type:'quantitative',field:'value'}}});
  const gt=plain(app.makeSpec(p));
  assert.deepEqual(gt.encoding.x.scale,{type:'log'});
  assert.deepEqual(gt.encoding.y.scale,{type:'log',base:3});
});
