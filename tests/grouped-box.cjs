const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {test}=require('node:test');
const html=fs.readFileSync('index.html','utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(match=>match[1]);
const context=vm.createContext({console,performance,structuredClone,setTimeout,clearTimeout});
for(const token of ['.vega={}', '.vegaLite={}'])vm.runInContext(scripts.find(script=>script.includes(token)),context);
vm.runInContext(html.split('<script type="module">')[1].split('const $=id=>')[0]+
  'globalThis.api={makeSpec,importSpec,renderSpec,compileStudioVega,defaultProject,ensureIdentities,applyObjectNames,validate};',context);
const {api,vega,vegaLite}=context;
const tableExport=require('../vendor/vega-lite-table-export.js');
const plain=object=>JSON.parse(JSON.stringify(object));

function example(kind){
  const p=api.defaultProject(kind);
  p.rows=[['B','Z'],['A','D'],['B','D']].map(([category,series],i)=>({
    category,series,lower:1,q1:2,median:3,q3:4,upper:5,outliers:i?[0,7]:[]
  }));
  return api.ensureIdentities(p);
}

for(const [kind,c] of [['boxplot_v_n','x'],['boxplot_h_n','y']]){
  test(kind+' sparse groups, compact round trip, tables and native alignment',async()=>{
    const p=example(kind),gt=plain(api.makeSpec(p));
    assert.doesNotMatch(JSON.stringify(gt),/"transform":/);
    assert.equal(gt.encoding[c].field,'category');
    assert.deepEqual(gt.encoding[c+'Offset'],{field:'series',type:'nominal',sort:['Z','D']});
    assert.deepEqual(gt.encoding.color,gt.encoding[c+'Offset']);
    assert.deepEqual(gt.data.values.map(r=>[r.category,r.series]),[['A','D'],['B','Z'],['B','D']]);
    assert.equal(gt.layer[3].data.values.length,4);
    const restored=api.importSpec(gt);
    assert.equal(restored.kind,kind);
    assert.deepEqual(plain(api.makeSpec(restored)),gt);
    const tables=tableExport.exportTables(gt);
    assert.deepEqual(tables.map(t=>t.rows.length),[3,4]);
    for(const t of tables){
      assert.match(t.csv,/series/);
      assert.match(t.markdown,/series/);
    }
    for(const spec of [gt,api.renderSpec(gt,p)]){
      const view=new vega.View(vega.parse(vegaLite.compile(spec).spec),{renderer:'none'});
      await view.toSVG();
      const marks=[];
      function visit(node){
        for(const item of node.items??[]){
          if(node.role==='mark')marks.push(item);
          if(item.items)visit(item);
        }
      }
      visit(view.scenegraph().root);
      const centers=new Map();
      assert.equal(marks.length,13);
      for(const item of marks){
        const key=item.datum.category+item.datum.series;
        const center=item[c]+(item[c==='x'?'width':'height']??0)/2;
        if(centers.has(key))assert.ok(Math.abs(center-centers.get(key))<1e-6,key+' has misaligned marks');
        centers.set(key,center);
      }
      assert.ok(centers.get('BZ')<centers.get('BD'));
      view.finalize();
    }
  });
}

test('duplicate labels retain pair identities across both tables',()=>{
  const p=example('boxplot_v_n');
  for(const obj of [...p.series,...p.categoryObjects])obj.name='same';
  for(const r of p.rows)r.category=r.series='same';
  const gt=plain(api.makeSpec(p));
  assert.equal(gt.encoding.x.field,'category_id');
  assert.equal(gt.encoding.xOffset.field,'series_id');
  assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
  gt.layer[3].data.values[0].series_id='S1';
  assert.throws(()=>api.importSpec(gt),/离群点/);
});

test('empty outliers, percent format and duplicate pair validation',()=>{
  const p=example('boxplot_h_n');
  p.valueFormat='.1%';
  for(const r of p.rows)r.outliers=[];
  const gt=plain(api.makeSpec(p));
  assert.equal(gt.layer[0].encoding.x.axis.format,'.1%');
  assert.deepEqual(gt.layer[3].data.values,[]);
  assert.deepEqual(plain(api.makeSpec(api.importSpec(gt))),gt);
  p.rows.push({...p.rows[0]});
  assert.ok(api.validate(p).some(issue=>issue.message.includes('同一类别和系列')));
});

test('apply series first, skip pending and absent boxes, preserve actual zeros',()=>{
  const p=api.defaultProject('boxplot_v_n');
  api.applyObjectNames(p,'series','Control\nDrug');
  api.applyObjectNames(p,'category','A\nB');
  assert.equal(p.rows.length,4);
  Object.assign(p.rows[0],{lower:0,q1:0,median:0,q3:0,upper:0});
  Object.assign(p.rows[1],{lower:1,outliers:[9]});
  assert.throws(()=>api.makeSpec(p),/q1/);
  p.rows[1]._boxAbsent=true;
  const gt=plain(api.makeSpec(p));
  assert.deepEqual(gt.data.values,[{category:'A',series:'Control',lower:0,q1:0,median:0,q3:0,upper:0}]);
  assert.deepEqual(gt.layer[3].data.values,[]);
  assert.deepEqual(plain(api.renderSpec(gt,p).encoding.color.scale.domain),['Control']);
  assert.doesNotMatch(JSON.stringify(gt),/transform|_boxAbsent|boxGrid/);
  p.rows[0]._boxAbsent=true;
  assert.throws(()=>api.makeSpec(p),/至少/);
});
