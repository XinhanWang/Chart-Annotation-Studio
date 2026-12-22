const assert=require('node:assert/strict');
const {test}=require('node:test');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const {exportTables}=require('../vendor/vega-lite-table-export.js');
const html=readFileSync('index.html','utf8');
const context=vm.createContext({console,performance,setTimeout,clearTimeout,structuredClone,TextEncoder});
for(const [,code] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)){
  if(code.includes('.vega={}')||code.includes('.vegaLite={}'))vm.runInContext(code,context);
}
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  ';globalThis.api={makeSpec,renderSpec,importSpec,defaultProject,validate,addObject};',context);
const {api,vega,vegaLite}=context;
const plain=value=>JSON.parse(JSON.stringify(value));

function fixture(smooth,type,multi){
  const project=api.defaultProject((smooth?'line_smooth_':'line_')+(multi?'n':'1'));
  if(multi)api.addObject(project,'series','Experiment');
  project.xType=type;
  project.xTitle='Sample';
  project.yTitle='Response';
  project.percentLabels={y:true};
  project.rows=[];
  for(const [index,series] of project.series.entries()){
    series.errorBand=index!==2;
    if(index<2)series.name='Mean';
    for(const [position,category] of project.categoryObjects.entries()){
      if(index===1&&position===1)continue;
      const x=type==='nominal'?category.name:type==='temporal'?'2024-01-0'+(position+1):position+index/10;
      const y=20+position*10+index;
      project.rows.push({x,y,_seriesKey:series.key,series:series.name,
        ...(type==='nominal'?{_categoryKey:category.key}:{}),
        ...(series.errorBand?{lower:position?y-8:y,upper:position?y+1:y}:{})});
    }
  }
  return project;
}

async function paths(spec){
  const view=new vega.View(vega.parse(vegaLite.compile(plain(spec)).spec),{renderer:'none'});
  try{
    const svg=await view.toSVG();
    return [...svg.matchAll(/<path [^>]*aria-roledescription="(area|line) mark"[^>]*>/g)].map(([tag,type])=>({
      type,path:tag.match(/ d="([^"]+)"/)?.[1],color:tag.match(/(?:fill|stroke)="(#[^"]+)"/)?.[1]
    })).filter(mark=>mark.path);
  }finally{view.finalize();}
}

for(const smooth of [false,true])for(const type of smooth?['quantitative','nominal','temporal']:['quantitative','nominal']){
  for(const multi of [false,true])test([smooth?'smooth':'line',type,multi?'partial':'single'].join(' '),async()=>{
    const project=fixture(smooth,type,multi),gt=plain(api.makeSpec(project));
    const [area,line]=gt.layer;
    assert.equal(gt.encoding.x.type,type);
    assert.equal(area.encoding.y.stack,null);
    assert.equal(area.encoding.y.title,'Response');
    assert.match(area.encoding.y.axis.format,/p$/);
    assert.deepEqual(line.encoding.y,{field:'y',type:'quantitative'});
    for(const layer of gt.layer)assert.equal(layer.mark.interpolate,smooth?'monotone':undefined);
    assert.deepEqual(gt.data.values.slice(0,1).map(row=>[row.lower,row.y,row.upper]),[[.2,.2,.2]]);
    if(multi){
      assert.equal(gt.encoding.color.field,'series_id');
      assert.ok(gt.data.values.filter(row=>row.series==='Experiment').every(row=>!('lower' in row||'upper' in row)));
    }
    const preview=plain(api.renderSpec(gt,project));
    assert.equal(preview.layer[0].mark.opacity,.3);
    assert.ok(!/transform|opacity|chartType|baseline|strokeWidth|aggregate/.test(JSON.stringify(gt)));
    if(multi){
      const legacy=plain(gt);
      legacy.layer[0].transform=[{filter:'isValid(datum.upper) && isValid(datum.lower)'}];
      assert.deepEqual(plain(api.makeSpec(api.importSpec(legacy))),gt);
    }
    const marks=await paths(gt),areas=marks.filter(mark=>mark.type==='area'),lines=marks.filter(mark=>mark.type==='line');
    assert.equal(areas.length,multi?2:1);
    assert.equal(lines.length,multi?3:1);
    for(const band of areas){
      const center=lines.find(mark=>mark.color===band.color);
      assert.ok(center);
      assert.equal(band.path.split(/[LC]/)[0],center.path.split(/[LC]/)[0]);
      assert.ok(!band.path.includes('NaN'));
    }
    assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
    const tables=exportTables(gt);
    assert.equal(tables.length,1);
    for(const field of ['x','y','lower','upper',...(multi?['series']:[])])assert.ok(tables[0].fields.includes(field));
    assert.match(tables[0].csv,/0\.2/);assert.match(tables[0].markdown,/0\.2/);
  });
}

test('a line-only first category stays before the first area sample',async()=>{
  const project=fixture(false,'nominal',true);
  project.rows=project.rows.filter(row=>row.upper===undefined||row.x!=='A');
  const gt=plain(api.makeSpec(project)),marks=await paths(gt);
  const left=mark=>Number(mark.path.match(/^M([^,]+)/)[1]);
  const area=marks.find(mark=>mark.type==='area');
  assert.ok(marks.filter(mark=>mark.type==='line').some(mark=>left(mark)<left(area)));
  const imported=plain(api.makeSpec(api.importSpec(gt)));
  assert.deepEqual(imported.encoding,gt.encoding);
  for(const id of new Set(gt.data.values.map(row=>row.series_id))){
    const path=spec=>spec.data.values.filter(row=>row.series_id===id);
    assert.deepEqual(path(imported),path(gt));
  }
});

test('vertical segments retain adjacency; backtracking, incomplete and invalid intervals fail',async()=>{
  const project=fixture(false,'quantitative',false),rows=project.rows;
  rows[1].x=0;
  const gt=api.makeSpec(project);
  assert.deepEqual(plain(gt.data.values.map(row=>row.y)),[.2,.3,.4]);
  assert.ok(gt.layer.every(layer=>layer.mark.order===false));
  for(const mark of await paths(gt)){
    const xs=Array.from(mark.path.matchAll(/[ML]([^,]+),/g),match=>Number(match[1]));
    assert.equal(xs[0],xs[1]);
    assert.ok(xs[2]>xs[1]);
  }
  rows[1].x=3;
  assert.throws(()=>api.makeSpec(project),/回走/);
  rows[1].x=1;delete rows[1].upper;
  assert.throws(()=>api.makeSpec(project),/上下界/);
  rows[1].upper=0;
  assert.throws(()=>api.makeSpec(project),/lower/);
  rows[1].upper=29;
  assert.ok(api.validate(project).some(issue=>issue.severity==='warning'&&issue.message.includes('中心值')));
  assert.equal(api.makeSpec(project).data.values[1].y,.3);
});

for(const smooth of [true,false])test('duplicate labels and normalized samples '+smooth,async()=>{
  const project=fixture(smooth,'nominal',false);
  project.categoryObjects[1].name='A';
  project.categoryObjects[2].name='';
  if(smooth){
    project.smoothPositioned=true;
    project.rows.push({...project.rows[1],x:null,_categoryKey:undefined,_curvePosition:.5});
  }
  const gt=plain(api.makeSpec(project));
  assert.equal(gt.encoding.x.field,'x_id');
  assert.equal(new Set(gt.data.values.map(row=>row.x_id)).size,project.rows.length);
  assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
  assert.equal((await paths(api.renderSpec(gt,project))).length,2);
});
