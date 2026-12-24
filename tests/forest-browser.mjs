import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInPage} from './browser-runner.mjs';

async function run(fixtures){
  const checks=[], $=id=>document.getElementById(id),snapshot=()=>chartStudio.snapshot();
  const project=()=>snapshot().project,gt=()=>snapshot().lastSpec;
  const edit=(el,value)=>{el.value=String(value);el.dispatchEvent(new Event('change',{bubbles:true}));};
  const cell=(i,key)=>document.querySelector(`[data-i="${i}"][data-key="${key}"]`);
  const tool=name=>document.querySelector(`[data-tool="${name}"]`).click();
  const check=(condition,label)=>{
    if(!condition)throw Error(label+' '+JSON.stringify({target:$('targetHint').textContent,toast:$('toast').textContent,issues:$('issues').textContent,render:$('renderState').textContent}));
    checks.push(label);
  };
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  async function settle(fn){
    for(let i=0;i<100;i++){
      if(fn())return;
      await new Promise(resolve=>setTimeout(resolve,45));
    }
    check(false,'preview did not settle');
  }
  async function upload(id,data){
    const input=$(id),dt=new DataTransfer();
    dt.items.add(new File([JSON.stringify(data)],'forest.json',{type:'application/json'}));
    input.files=dt.files;
    await input.onchange({target:input});
  }
  function point(x,y){
    const canvas=$('canvas'),rect=canvas.getBoundingClientRect(),size=snapshot().imageSize;
    for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:1,
      clientX:rect.left+x*rect.width/size.width,clientY:rect.top+y*rect.height/size.height}));
  }
  function tick(field){
    return $('axisFields').querySelector(`[data-axis="x"][data-field="${field}"]`);
  }
  function resize(n){$('forestCount').value=String(n);$('forestSetCount').click();}
  function groups(names){$('forestGroups').value=names;$('forestApplyGroups').click();}
  const groupOptions=i=>[...cell(i,'group').options].map(option=>option.value);
  window.confirm=()=>true;
  await $('demo').onclick();
  edit($('family'),'forest');
  check([...$('kind').options].map(o=>o.value).join()==='forest_1,forest_pooled,forest_grouped,forest_n,forest_v_1,forest_v_pooled,forest_v_grouped,forest_v_n',
    'forest family exposes four configurations in each orientation');
  check(!document.querySelector('[data-axis="y"]')&&!$('forestSetup').hidden,'forest calibrates X only');
  resize(2);
  check(project().rows.length===2&&project().rows.every(r=>r.category==='null'),'record count creates unnamed category positions');
  edit(cell(0,'category'),'Factor A');edit(cell(1,'category'),'Factor B');
  edit(tick('p1'),80);edit(tick('p2'),560);edit(tick('v1'),10);edit(tick('v2'),0);
  check(project().axes.x.calibrated&&$('forestReverse').checked,'X ticks detect a reversed scale');
  tool('point');
  point(320,130);point(224,130);point(416,130);
  check(same(['value','lower','upper'].map(k=>project().rows[0][k]),[5,3,7])&&snapshot().selected===1,
    'three clicks sort reversed numerical endpoints and advance to the next center');
  point(368,210);cell(1,'lower_clipped').click();point(272,210);
  check(project().rows[1].lower===null&&project().rows[1].upper===6,'checked clipped endpoint advances without making the border a value');
  edit(cell(0,'weight'),'25%');
  edit(cell(0,'value'),'5.125');
  edit($('forestMin'),0);edit($('forestMax'),10);$('forestSetDomain').click();
  edit($('forestReferenceValue'),1);$('forestAddReference').click();
  tool('forest-reference');point(176,120);
  await settle(()=>snapshot().renderOk&&gt()?.layer.length===4);
  const measured=gt();
  check(measured.data.values[0].weight===.25&&measured.data.values[0].value===5.125&&
    measured.data.values[1].lower_clipped&&measured.encoding.x.scale.reverse&&
    same(measured.layer.slice(2).map(layer=>layer.encoding.x.datum),[1,8]),'manual edits, weights, clipping and both reference methods export');
  $('addRow').click();
  check(project().rows.length===3,'manual row addition');
  $('deleteRow').click();
  check(project().rows.length===2,'manual row deletion');

  edit($('kind'),'forest_v_1');resize(2);
  const yTick=field=>$('axisFields').querySelector(`[data-axis="y"][data-field="${field}"]`);
  check(!tick('type')&&yTick('type')&&$('forestReverseAxis').textContent==='Y','Y-only calibration');
  edit(yTick('p1'),400);edit(yTick('p2'),100);edit(yTick('v1'),0);edit(yTick('v2'),10);
  check(project().axes.y.calibrated&&!$('forestReverse').checked,'increasing numeric Y runs upwards');
  tool('point');
  point(160,250);point(142,190);point(180,310);
  const ev=project().evidence[0];
  check(same(['value','lower','upper'].map(k=>project().rows[0][k]),[5,3,7])&&snapshot().selected===1&&
    ev.upperPixel.x===160&&ev.lowerPixel.x===160,'vertical endpoints use only Y and lock X');
  point(340,220);point(305,280);point(330,160);
  tool('forest-reference');point(320,370);
  await settle(()=>snapshot().renderOk&&gt()?.layer[2]?.encoding?.y?.datum===1);
  check(gt().encoding.x.field==='category_id'&&gt().encoding.y.field==='value'&&
    gt().layer[1].encoding.y2.field==='upper','vertical reference and interval channels');
  edit(yTick('v2'),20);
  check(project().rows[0].upper===14&&project().forest.references[0].value===2,'recalibrate intervals and horizontal references');
  $('undoCalibration').click();
  check(project().rows[0].upper===7&&project().forest.references[0].value===1,'undo Y calibration');
  cell(0,'value').click();edit($('forestMeasureField'),'value');tool('point');point(170,250);
  check(project().evidence[0].lowerPixel.x===170&&project().evidence[0].upperPixel.x===170,'retake center moves endpoint positions');
  await upload('projectInput',chartStudio.bundle);
  check(project().kind==='forest_v_1'&&project().evidence[0].pixel.x===170,'vertical project restore');
  edit(yTick('v1'),10);edit(yTick('v2'),0);
  check($('forestReverse').checked&&project().rows[0].lower===3&&project().rows[0].upper===7,'reversed Y sorts endpoints');
  edit($('kind'),'forest_v_n');
  edit($('seriesNames'),'Alpha\nBeta');$('applySeriesNames').click();resize(1);
  $('forestOffset').click();
  for(const i of [0,1])for(const [k,n] of Object.entries({value:5,lower:3,upper:7}))edit(cell(i,k),n+i);
  await settle(()=>snapshot().renderOk&&gt()?.encoding?.xOffset?.field==='series');
  check(gt().encoding.y.type==='quantitative'&&!gt().encoding.yOffset,'series offset is horizontal');
  cell(0,'forestStatus').click();
  await settle(()=>snapshot().renderOk&&gt()?.data.values.length===1);
  check(gt().data.values[0].series==='Beta'&&!gt().encoding.xOffset&&!cell(0,'value'),
    'vertical absent series omits only its observation and redundant offset');
  $('undo').click();
  check(cell(0,'value')?.value==='5','undo restores the original forest values');
  $('redo').click();
  check(cell(0,'forestStatus').checked,'redo restores the absent marker');
  cell(0,'forestStatus').click();
  check(cell(0,'value').value==='5'&&cell(0,'lower').value==='3','unmarking preserves the interval');
  edit($('kind'),'forest_grouped');resize(4);
  for(const [i,name] of ['Study A','Sub A','Study B','Overall'].entries())edit(cell(i,'category'),name);
  groups(' Group A \n\nGroup B\nGroup A');
  check(!$('forestGroupSettings').hidden&&same(groupOptions(0),['','Group A','Group B']),
    'grouped rows offer a dropdown with unique names from a pasted list');
  for(const [i,name] of ['Group A','Group A','Group B'].entries())edit(cell(i,'group'),name);
  groups('Group C');
  check(same(groupOptions(0),['','Group C','Group A','Group B'])&&cell(2,'group').value==='Group B',
    'applying a new name list preserves groups assigned to records');
  edit(cell(2,'group'),'');
  check(!('group' in project().rows[2]),'the unassigned choice clears the group');
  edit(cell(2,'group'),'Group B');
  edit(cell(1,'role'),'subtotal');edit(cell(3,'role'),'overall');
  for(let i=0;i<4;i++)for(const [key,value] of Object.entries({value:i,lower:i-.2,upper:i+.3}))edit(cell(i,key),value);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[1]?.role==='subtotal');
  check(same(gt().data.values.map(r=>r.role),['study','subtotal','study','overall'])&&
    !gt().data.values[3].group&&$('preview').textContent.includes('Group B'),'grouped annotations retain subtotal and overall order');

  edit($('kind'),'forest_n');
  edit($('seriesNames'),'Model A\nModel B');
  groups('Draft group');
  check($('seriesNames').value==='Model A\nModel B','editing group names preserves drafted series');
  $('applySeriesNames').click();
  resize(2);
  check(project().rows.map(r=>r.series).join()==='Model A,Model B,Model A,Model B'&&
    project().rows[0]._categoryKey===project().rows[1]._categoryKey,'multi-series plan advances by category and series');
  cell(1,'value').click();$('forestSkip').click();
  check(project().rows.length===4&&cell(1,'forestStatus').checked&&$('targetHint').textContent.includes('第 3 行'),
    'skipped series retains its slot and advances measurement');

  check(same([...cell(0,'role').options].map(option=>option.value),['study','subtotal','overall'])&&
    cell(0,'group')&&cell(0,'series'),'new multi-series rows offer all three roles alongside group and series');
  groups('Group A\nSpare group');
  $('addCategory').click();
  check($('seriesNames').value==='Model A\nModel B'&&project().rows[1].series==='Model B'&&cell(1,'forestStatus').checked,
    'applied group names preserve series and missing status');
  edit(cell(3,'category'),project().categoryObjects.at(-1).key);
  for(const [i,name] of ['Study','Subtotal','Overall'].entries()){
    const key=project().categoryObjects[i].key;
    edit(document.querySelector(`[data-category="${key}"]`),name);
    const index=[0,2,3][i];
    edit(cell(index,'group'),'Group A');
    for(const [field,value] of Object.entries({value:i+1,lower:i+.75,upper:i+1.5}))edit(cell(index,field),value);
  }
  edit(cell(0,'role'),'study');edit(cell(2,'role'),'subtotal');edit(cell(3,'role'),'overall');
  await settle(()=>snapshot().renderOk&&gt()?.data.values[2]?.role==='overall');
  check(same(gt().data.values.map(({role,group,series})=>[role,group??null,series]),[
    ['study','Group A','Model A'],['subtotal','Group A','Model A'],['overall',null,'Model B']
  ])&&$('preview').textContent.includes('Group A')&&
    $('preview').querySelectorAll('.mark-line.role-mark path').length===2,
    'multi-series summaries export their roles and series and preview as diamonds');
  const groupedModels=gt();
  await upload('projectInput',chartStudio.bundle);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[2]?.role==='overall');
  check(same(groupOptions(0),['','Group A','Spare group'])&&same(gt(),groupedModels)&&
    !JSON.stringify(gt()).includes('Spare group'),'workspace restores all group names and compact GT keeps only assigned groups');
  check(cell(1,'forestStatus').checked&&project().rows.length===4&&gt().data.values.length===3,
    'project preserves the absent row and GT excludes it');
  await upload('specInput',groupedModels);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[2]?.role==='overall');
  check(same(groupOptions(0),['','Group A'])&&cell(1,'group').value==='Group A',
    'GT import populates the dropdown with groups assigned in an existing chart');

  const blobs=[];
  const create=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{blobs.push(blob);return create(blob);};
  await upload('specInput',fixtures['multi-series']);
  await settle(()=>snapshot().renderOk&&gt()?.title==='Adjusted models');
  check(same(gt().data.values,fixtures['multi-series'].data.values)&&
    $('preview').querySelectorAll('[aria-roledescription="point"]').length>=4,'compact GT imports and renders the log/reverse fixture');
  const imported=gt();
  $('reviewed').click();
  await $('exportGT').onclick();
  await $('exportTables').onclick();
  check(same(JSON.parse(await blobs[0].text()),imported),'JSON download keeps compact data and mappings');
  const zip=await blobs[1].text();
  check(zip.includes('data.csv')&&zip.includes('Factor A')&&zip.includes('lower_clipped'),'table ZIP contains the forest observation CSV');
  $('withSchema').checked=true;
  await $('exportGT').onclick();
  const annotated=JSON.parse(await blobs[2].text());
  check(Object.keys(annotated).at(0)==='$schema'&&Object.keys(annotated).at(-1)==='usermeta',
    'optional schema leaves forest metadata at the end');
  const saved=chartStudio.bundle;
  await upload('projectInput',saved);
  await settle(()=>snapshot().renderOk&&gt()?.title==='Adjusted models');
  check(same(gt(),imported)&&project().reviewed,'project restore retains the compact GT and review state');
  await $('batchExport').onclick();
  check((await blobs[3].text()).includes('"status": "exported"'),'batch ZIP compiles the forest preview and exports the reviewed GT');
  await upload('specInput',fixtures['identity-percent']);
  await settle(()=>snapshot().renderOk&&gt()?.encoding?.y?.field==='category_id');
  check($('preview').textContent.match(/Same/g)?.length===2&&$('preview').textContent.includes('%')&&
    !$('preview').textContent.includes('null'),'identity and percentage axis labels render without field-name titles');
  await upload('specInput',fixtures['vertical-multi-series']);
  await settle(()=>snapshot().renderOk&&gt()?.encoding?.xOffset?.field==='series');
  check(project().kind==='forest_v_n'&&yTick('type').checked&&$('forestReverse').checked,
    'vertical grouped offsets and reversed log Y import');
  $('withSchema').checked=false;
  if(!project().reviewed)$('reviewed').click();
  const first=blobs.length;
  await $('exportGT').onclick();
  await $('exportTables').onclick();
  await $('batchExport').onclick();
  check(same(JSON.parse(await blobs[first].text()),gt())&&(await blobs[first+1].text()).includes('Factor A'),
    'vertical JSON and table downloads');
  check((await blobs[first+2].text()).includes('"status": "exported"'),'vertical batch export');
  return checks;
}

const fixtures=Object.fromEntries(await Promise.all(['multi-series','identity-percent','vertical-multi-series'].map(async name=>
  [name,JSON.parse(await readFile(new URL('../examples/forest/'+name+'.gt.json',import.meta.url),'utf8'))])));
const checks=await runInPage(`(${run.toString()})(${JSON.stringify(fixtures)})`,process.argv[2]);
assert.equal(checks.length,46);
console.log(JSON.stringify(checks,null,2));
