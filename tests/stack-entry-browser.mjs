import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInPage} from './browser-runner.mjs';

async function run(fixture){
  const checks=[], $=id=>document.getElementById(id);
  const snapshot=()=>chartStudio.snapshot(),project=()=>snapshot().project,gt=()=>snapshot().lastSpec;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const edit=(el,value)=>{
    if(el.type==='checkbox')el.checked=Boolean(value);else el.value=String(value);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const cell=(i,key)=>document.querySelector(`[data-i="${i}"][data-key="${key}"]`);
  const check=(condition,label)=>{
    if(!condition)throw Error(label+' '+JSON.stringify({status:$('stackEntryStatus').textContent,
      toast:$('toast').textContent,issues:$('issues').textContent,render:$('renderState').textContent}));
    checks.push(label);
  };
  async function settle(fn){
    for(let i=0;i<80;i++){
      if(fn())return;
      await new Promise(resolve=>setTimeout(resolve,45));
    }
    check(false,'preview did not settle');
  }
  async function upload(id,data){
    const input=$(id),dt=new DataTransfer();
    dt.items.add(new File([JSON.stringify(data)],'stack.json',{type:'application/json'}));
    input.files=dt.files;
    await input.onchange({target:input});
  }
  function point(x,y){
    const canvas=$('canvas'),rect=canvas.getBoundingClientRect(),size=snapshot().imageSize;
    for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:1,
      clientX:rect.left+x*rect.width/size.width,clientY:rect.top+y*rect.height/size.height}));
  }
  const history=action=>document.querySelector(`[data-history-scope="data"][data-history-action="${action}"]`).click();
  function setCount(){
    $('stackEntryCount').value='3';
    $('stackEntrySetCount').click();
  }
  function setup(kind,single=true){
    edit($('kind'),kind);
    if(single)edit($('stackEntrySingle'),true);
    setCount();
  }
  window.confirm=()=>true;
  await $('demo').onclick();
  edit($('family'),'bar');
  const kindsBefore=[...$('kind').options].map(o=>o.value);
  check(project().stackEntry===undefined&&kindsBefore.includes('barh_stack_ratio')&&kindsBefore.includes('barv_stack_ratio'),
    'two axisless subtypes are selectable under the bar family');
  for(const kind of ['barh_stack','barv_stack','barh_stack_percent','barv_stack_percent']){
    edit($('kind'),kind);
    if(!$('stackEntrySetup').hidden||$('calibrationPanel').hidden||project().stackEntry)
      throw Error('legacy stacked subtype changed '+kind);
  }
  check(true,'all four legacy stack subtypes retain their original controls');
  setup('barh_stack_ratio');
  check(project().series.length===3&&$('calibrationPanel').hidden&&$('categoryLabel').hidden&&
    $('stackEntryMode').value==='percent'&&!$('stackEntryStart').closest('[hidden]')&&
    !$('stackEntryTotal').closest('[hidden]'),'ratio setup uses the specified segment count and omits the category axis');
  $('stackEntryStart').click();
  point(85,200);
  check($('stackEntryStatus').textContent.includes('整柱终点'),'ratio capture requests the whole endpoint before the shared boundaries');
  point(485,200);point(135,200);
  check($('stackEntryStatus').textContent.includes('第 2 个段间边界'),'one boundary click advances the current item');
  history('undo');
  check($('stackEntryStatus').textContent.includes('第 1 个段间边界'),'undo restores the preceding shared boundary target');
  history('redo');point(445,200);
  await settle(()=>snapshot().renderOk&&gt()?.data.values.length===3);
  check(same(gt().data.values.map(row=>row.value),[.125,.775,.1])&&
    !gt().encoding.y&&gt().data.values.every(row=>!('category' in row)&&!('absolute_value' in row)),
    'an unknown total yields relative proportions and genuine category-free GT');
  edit(cell(0,'value'),'12.6%');
  edit($('stackEntryMode'),'dual');edit($('stackEntryTotal'),400);
  edit(cell(0,'absolute_value'),0);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.absolute_value===0);
  check(same(gt().data.values.map(row=>[row.value,row.absolute_value]),[[.126,0],[.775,310],[.1,40]])&&
    $('issues').textContent.includes('100%'),'handwritten rounded percentages and zero amounts retain priority');
  $('stackEntryStart').click();point(85,200);point(485,200);point(165,200);point(445,200);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[1]?.absolute_value===280);
  check(gt().data.values[0].value===.126&&gt().data.values[0].absolute_value===0&&
    $('preview').textContent.includes('12.6% · 0'),'both manual fields survive a retake and preview contains the actual values');
  edit($('stackEntryTotal'),'');
  await settle(()=>snapshot().renderOk&&!('absolute_value' in gt().data.values[1]));
  check(gt().data.values[0].absolute_value===0&&$('preview').textContent.includes('12.6% · 0'),
    'removing the total omits unprinted companion values and keeps printed ones');
  const manualDual=gt();
  const previousWorkspace=chartStudio.bundle;
  previousWorkspace.current.project.kind='barh_stack';
  for(const item of previousWorkspace.queue)if(item.project.kind==='barh_stack_ratio')item.project.kind='barh_stack';
  await upload('projectInput',previousWorkspace);
  await settle(()=>snapshot().renderOk&&same(gt(),manualDual));
  check(project().kind==='barh_stack_ratio'&&project().stackEntry.calibration==='ratio'&&project().evidence[0].absoluteOverride,
    'a previous ratio workspace migrates to the subtype and restores its manual overrides');

  setup('barv_stack_ratio');
  edit($('stackEntryMode'),'absolute');
  $('stackEntryStart').click();point(250,400);point(250,100);point(250,350);point(250,150);
  await settle(()=>project().rows.length===3);
  check(project().rows.every(row=>row.value===null),'absolute capture leaves values pending when the total is unknown');
  edit($('stackEntryTotal'),300);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[1]?.value===200);
  check(same(gt().data.values.map(row=>row.value),[50,200,50])&&!gt().encoding.x&&
    !gt().encoding.y.axis&&gt().data.values.every(row=>!('absolute_value' in row)),
    'vertical ratio uses bottom-to-top measurement and exports only absolute values');

  setup('barv_stack_ratio');
  edit($('stackEntryMode'),'absolute');
  $('addRow').click();edit(cell(0,'value'),78);
  $('addRow').click();edit(cell(1,'value'),518);
  $('addRow').click();edit(cell(2,'value'),22);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.value===78);
  check(!Object.keys(project().stackEntry.geometry).length&&same(gt().data.values.map(row=>row.value),[78,518,22]),
    'absolute data can be entered without a total or pixel clicks');

  setup('barh_stack_ratio',false);
  const [firstCategory,secondCategory]=project().categoryObjects.map(category=>category.key);
  const second=project().series[1].key;
  edit($('activeCategory'),firstCategory);
  $('stackEntryStart').click();point(80,130);point(480,130);point(180,130);
  check($('activeSeries').value===second&&!$('skipPercentStack').disabled,
    'multi-bar capture selects the next series and enables skipping if it is absent');
  $('skipPercentStack').click();
  await settle(()=>snapshot().renderOk&&gt()?.data.values.length===2);
  check(same(gt().data.values.map(row=>[row.category,row.series,row.value,row.stack_order]),[
    ['A','Series 1',.25,0],['A','Series 3',.75,2]
  ])&&$('activeCategory').value===secondCategory,
    'skipping the current series preserves the existing shared boundary, omits the row and advances to the next bar');
  history('undo');
  check(project().rows.length===0&&$('activeCategory').value===firstCategory&&
    $('stackEntryStatus').textContent.includes('第 2 个段间边界'),'undo restores the skipped series and the in-progress capture');
  history('redo');
  $('stackEntryStart').click();point(80,220);point(480,220);point(180,220);point(380,220);
  await settle(()=>snapshot().renderOk&&gt()?.data.values.length===5);
  check(gt().data.values.some(row=>row.category==='B'&&row.series==='Series 2')&&
    !gt().data.values.some(row=>row.category==='A'&&row.series==='Series 2'),'a skip applies only to the selected category');
  for(const key of [firstCategory,secondCategory])
    edit(document.querySelector(`[data-category="${key}"]`),'');
  await settle(()=>snapshot().renderOk&&gt()?.encoding.y?.field==='category_id');
  check(same(gt().data.values.map(row=>row.category_id),['C1','C1','C2','C2','C2'])&&
    gt().data.values.every(row=>row.category==='null'),
    'multiple unlabeled bars retain separate identities and the skipped-series gap');
  const multiple=gt();
  await upload('specInput',multiple);
  await settle(()=>snapshot().renderOk&&same(gt(),multiple));
  check(project().kind==='barh_stack_ratio'&&$('calibrationPanel').hidden,'categorized GT re-imports in the selected axisless subtype');

  edit($('kind'),'barh_stack');
  const oldAxisProject=chartStudio.bundle;
  oldAxisProject.current.project.stackEntry={mode:'dual',calibration:'axis',totals:{},geometry:{},draft:null};
  await upload('projectInput',oldAxisProject);
  setCount();
  edit($('stackEntrySingle'),true);
  const tick=field=>$('axisFields').querySelector(`[data-axis="x"][data-field="${field}"]`);
  for(const [field,value] of Object.entries({p1:80,p2:560,v1:0,v2:480}))edit(tick(field),value);
  $('stackEntryStart').click();point(80,200);point(140,200);point(380,200);point(560,200);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.absolute_value===60);
  check(same(gt().data.values.map(row=>[row.value,row.absolute_value]),[[.125,60],[.5,240],[.375,180]]),
    'previous workspaces with dual entry retain their existing numeric-axis calibration');
  edit(cell(1,'absolute_value'),0);edit(tick('v2'),960);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.absolute_value===120);
  check(same(gt().data.values.map(row=>[row.value,row.absolute_value]),[[.125,120],[.5,0],[.375,360]]),
    'axis recalibration updates measured amounts and preserves the manual absolute value');

  await upload('specInput',fixture);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[2]?.absolute_value===22);
  const downloads=[];
  const create=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{downloads.push(blob);return create(blob);};
  $('reviewed').click();
  await $('exportGT').onclick();
  await $('exportTables').onclick();
  check(!gt().encoding.y&&same(gt().data.values,fixture.data.values)&&
    same(JSON.parse(await downloads[0].text()),gt()),'imported single-bar dual GT is editable and downloadable');
  check((await downloads[1].text()).includes('absolute_value'),'table ZIP includes companion observations');
  return checks;
}
const fixture=JSON.parse(await readFile(new URL('../examples/stack-entry/horizontal-dual.gt.json',import.meta.url),'utf8'));
const checks=await runInPage(`(${run.toString()})(${JSON.stringify(fixture)})`,process.argv[2]);
assert.equal(checks.length,24);
console.log(JSON.stringify(checks,null,2));
