import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInPage} from './browser-runner.mjs';

async function run(fixture){
  const checks=[], $=id=>document.getElementById(id),snapshot=()=>chartStudio.snapshot();
  const project=()=>snapshot().project,gt=()=>snapshot().lastSpec;
  const edit=(el,value)=>{
    if(el.type==='checkbox')el.checked=Boolean(value);else el.value=String(value);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const group=(i,key)=>document.querySelector(`[data-mosaic-group="${i}"][data-mosaic-field="${key}"]`);
  const cell=(i,key)=>$('tableBody').rows[i].querySelector(`[data-key="${key}"]`);
  const tool=name=>document.querySelector(`[data-tool="${name}"]`).click();
  const history=action=>document.querySelector(`[data-history-scope="data"][data-history-action="${action}"]`).click();
  const check=(condition,label)=>{
    if(!condition)throw Error(label+' '+JSON.stringify({toast:$('toast').textContent,
      issues:$('issues').textContent,target:$('targetHint').textContent,render:$('renderState').textContent}));
    checks.push(label);
  };
  async function settle(fn){
    for(let i=0;i<100;i++){
      if(fn())return;
      await new Promise(resolve=>setTimeout(resolve,45));
    }
    check(false,'preview did not settle');
  }
  async function upload(id,data){
    const input=$(id),dt=new DataTransfer();
    dt.items.add(new File([JSON.stringify(data)],'mosaic.json',{type:'application/json'}));
    input.files=dt.files;
    await input.onchange({target:input});
  }
  function pointer(type,x,y){
    const canvas=$('canvas'),rect=canvas.getBoundingClientRect(),size=snapshot().imageSize;
    canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,button:0,pointerId:1,
      clientX:rect.left+x*rect.width/size.width,clientY:rect.top+y*rect.height/size.height}));
  }
  function point(x,y){pointer('pointerdown',x,y);pointer('pointerup',x,y);}
  function groups(names,counts){
    $('mosaicCategoryCount').value=String(names.length);$('mosaicApplyCategoryCount').click();
    for(const [i,name] of names.entries()){
      edit(group(i,'name'),name);
      edit($('mosaicActiveGroup'),project().categoryObjects[i].key);
      $('mosaicSeriesCount').value=String(counts[i]);$('mosaicApplySeriesCount').click();
    }
    edit($('mosaicActiveGroup'),project().categoryObjects[0].key);
  }
  window.confirm=()=>true;
  await $('demo').onclick();
  edit($('family'),'mosaic');
  check([...$('kind').options].map(o=>o.value).join()==='mosaic_h,mosaic_v'&&
    $('calibrationPanel').hidden&&$('heatmapStructure').hidden,'two mosaic subtypes use their own interface and no numeric axis calibration');
  groups(['A','B'],[2,3]);
  edit($('mosaicPrimaryMode'),'dualPercent');edit($('mosaicSecondaryMode'),'dualPercent');
  edit($('mosaicPrimaryGap'),20);edit($('mosaicSecondaryGap'),20);
  edit(group(0,'category_value'),'41.25%');
  edit(group(0,'category_absolute_value'),300);
  for(const [i,name] of ['Foo','Bar','Bar','Baz','Foo'].entries())edit(cell(i,'series'),name);
  edit(cell(1,'value'),'60.125%');
  edit(cell(1,'absolute_value'),0);
  edit($('mosaicExtras'),true);
  edit(cell(1,'total_share'),'0.72%');
  edit(cell(1,'value_label'),'<1% of total');
  tool('point');point(80,60);point(480,360);
  check($('targetHint').textContent.includes('从上到下'),'horizontal primary measures height after one pair of corner clicks');
  point(110,180);
  check($('targetHint').textContent.includes('A')&&$('targetHint').textContent.includes('从左到右'),
    'horizontal secondary inherits the full width and starts with the first group');
  point(240,110);point(200,240);
  check($('targetHint').textContent.includes('B')&&$('targetHint').textContent.includes('第 2 个分界'),
    'each group advances according to its own number of rectangles');
  history('undo');
  check($('targetHint').textContent.includes('第 1 个分界'),'undo restores the previous shared boundary state');
  history('redo');point(360,240);
  await settle(()=>snapshot().renderOk&&gt()?.data.values.length===5);
  check(same(gt().data.values.map(row=>row.category_value),[.4125,.4125,.6071,.6071,.6071])&&
    same(gt().data.values.map(row=>row.value),[.3947,.60125,.3056,.3889,.3055])&&
    project().mosaic.bounds.length===2&&$('issues').textContent.includes('100%'),
    'gap deductions and independent automatic ratios preserve original manually printed percentages');
  check(gt().data.values[1].absolute_value===0&&gt().data.values[1].total_share===.0072&&
    gt().data.values[1].value_label==='<1% of total'&&gt().data.values[0].category_absolute_value===300&&
    !('absolute_value' in gt().data.values[0]),'optional zero, total share and censored labels remain scientific data');
  tool('select');pointer('pointerdown',240,110);pointer('pointermove',280,110);pointer('pointerup',280,110);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.value===.5);
  check(gt().data.values[1].value===.60125,'editing one measured boundary does not replace a manually entered neighbour');
  history('undo');
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.value===.3947);
  check(project().mosaic.secondary[project().categoryObjects[0].key].points[0].x===240,'measured boundary drag is undoable');
  const measured=gt();
  await upload('projectInput',chartStudio.bundle);
  await settle(()=>snapshot().renderOk&&same(gt(),measured));
  check(project().mosaic.modes.primary==='dualPercent'&&project().mosaic.gaps.secondary===20,
    'workspace restores both measurement choices and evidence');

  edit($('kind'),'mosaic_v');groups(['X','Y'],[1,2]);
  edit($('mosaicPrimaryMode'),'auto');
  for(const [i,name] of ['S1','S2','S1'].entries())edit(cell(i,'series'),name);
  edit(cell(0,'value'),'20');
  edit(cell(1,'value'),'32.123456789');
  edit(cell(2,'value'),'42');
  tool('point');point(80,60);point(480,360);point(360,150);
  await settle(()=>snapshot().renderOk&&gt()?.encoding.x.field==='category_value');
  check(same(gt().data.values.map(row=>[row.category_value,row.value]),[[.7,20],[.3,32.123456789],[.3,42]])&&
    gt().encoding.x.axis.format.includes('p')&&!gt().encoding.y.axis,
    'vertical primary measures width and preserves exact manually entered secondary amounts');
  edit($('mosaicPrimaryMode'),'absolute');edit(group(0,'category_value'),300);edit(group(1,'category_value'),200);
  edit($('mosaicSecondaryMode'),'dualPercent');
  check($('targetHint').textContent.includes('Y')&&$('targetHint').textContent.includes('从上到下'),
    'vertical secondary skips a single-cell group and measures height inside the next group');
  point(400,135);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.category_value===300&&gt()?.data.values[1]?.value===.25);
  check(same(gt().data.values.map(row=>[row.category_value,row.value,row.absolute_value]),[
    [300,1,20],[200,.25,32.123456789],[200,.75,42]
  ])&&!gt().encoding.x.axis&&gt().encoding.y.axis.format.includes('p'),
    'switching to ratios keeps exact absolute labels and reuses the existing whole bounds');

  edit($('kind'),'mosaic_h');
  $('mosaicPrimaryNames').value=' North \n\nSouth';
  $('mosaicSecondaryNames').value='S1\n S2 \nS3\nS1';
  $('mosaicApplySecondaryNames').click();$('mosaicApplyPrimaryNames').click();
  check($('mosaicNames').closest('aside')&&same(project().categoryObjects.map(item=>item.name),['North','South'])&&
    same([...$('tableBody').rows].map(row=>row.querySelector('[data-key="series"]').value),['S1','S2','S3','S1','S2','S3']),
    'sidebar bulk lists create groups and fill each one with deduplicated secondary names');
  edit(group(0,'category_value'),100);edit(group(1,'category_value'),200);
  edit($('mosaicSecondaryMode'),'auto');
  edit(cell(3,'missing'),true);edit(cell(4,'value'),0);
  check(cell(3,'value').disabled&&cell(3,'value').value===''&&cell(4,'value').value==='0',
    'marking a slot missing displays it empty and keeps a real zero distinct');
  tool('point');point(80,60);point(480,360);point(180,110);
  check($('targetHint').textContent.includes('North')&&$('targetHint').textContent.includes('第 2 个分界'),
    'three planned entries initially request two shared boundaries');
  edit(cell(2,'missing'),true);
  check($('targetHint').textContent.includes('South')&&$('mosaicActiveGroup').value===project().categoryObjects[1].key&&
    project().mosaic.secondary[project().categoryObjects[0].key].points.length===1,
    'skipping the absent final entry keeps the shared boundary and advances measurement to the next group');
  history('undo');
  check(!cell(2,'missing').checked&&$('targetHint').textContent.includes('North'),'undo restores the missing slot and its prior capture');
  history('redo');point(180,240);
  await settle(()=>snapshot().renderOk&&gt()?.data.values.length===4);
  check(same(gt().data.values.map(row=>[row.category,row.series,row.value]),[
    ['North','S1',.25],['North','S2',.75],['South','S2',0],['South','S3',.75]
  ])&&gt().data.values.every(row=>!('missing' in row)),
    'only the observed cells participate in ratios and compact GT export');
  const sparse=gt();
  await upload('projectInput',chartStudio.bundle);
  await settle(()=>snapshot().renderOk&&same(gt(),sparse));
  check(cell(2,'missing').checked&&cell(3,'missing').checked&&
    $('mosaicSecondaryNames').value==='S1\nS2\nS3','workspace recovery retains the sidebar list and missing cells');
  $('mosaicPrimaryNames').value='South\nNorth';$('mosaicApplyPrimaryNames').click();
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.category==='South');
  check(same(gt().data.values.map(row=>[row.category,row.category_value]),[
    ['South',200],['South',200],['North',100],['North',100]
  ]),'reapplying existing names in a new order keeps each group and its data together');

  edit($('kind'),'mosaic_v');edit($('kind'),'mosaic_h');
  groups(['Alpha','Beta'],[2,1]);
  for(const [i,name] of ['S1','S2','S1'].entries())edit(cell(i,'series'),name);
  edit($('mosaicPrimaryMode'),'dualAbsolute');edit($('mosaicSecondaryMode'),'autoAbsolute');
  const cal=level=>document.querySelector(`[data-mosaic-calibration="${level}"] [data-mosaic-cal-value]`);
  const pickCal=(level,index)=>document.querySelector(`[data-mosaic-calibration="${level}"] [data-mosaic-cal-point="${index}"]`).click();
  check(!$('mosaicCalibration').hidden&&document.querySelector('[data-mosaic-calibration="primary"] legend').textContent.includes('Y')&&
    document.querySelector('[data-mosaic-calibration="secondary"] legend').textContent.includes('X'),
    'absolute modes expose independent calibration panels for their respective dimensions');
  const [alpha,beta]=project().categoryObjects.map(({key})=>key);
  tool('point');point(90,60);point(90,160);
  check($('targetHint').textContent.includes('填写两点间距对应的值')&&!project().mosaic.bounds.length&&
    $('mosaicCalibration').querySelector('[data-mosaic-calibration="primary"]').querySelectorAll('input').length===1,
    'two reference points request one span amount before geometry capture');
  edit(cal('primary'),100);
  check($('targetHint').textContent.includes('整体左上角'),'primary span calibration advances to the shared geometry');
  point(80,60);point(480,360);point(110,180);
  pickCal('secondary',0);point(80,70);point(280,70);
  edit(cal('secondary'),100);point(200,100);
  check($('mosaicActiveGroup').value===beta&&$('targetHint').textContent.includes('Beta')&&cal('secondary').value==='',
    'the next subgroup requests its own calibration span and starts empty');
  point(90,250);point(290,250);edit(cal('secondary'),50);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[0]?.value===60);
  check(same(gt().data.values.map(row=>[row.category_value,row.value]),[[120,60],[120,140],[180,100]])&&
    !gt().encoding.x.axis&&!gt().encoding.y.axis&&gt().data.values.every(row=>!('category_share' in row)&&!('share' in row)),
    'absolute measurements use independent subgroup scales with empty companions');
  edit($('mosaicActiveGroup'),alpha);
  edit(group(0,'category_share'),'0%');
  edit($('mosaicSecondaryMode'),'dualAbsolute');
  edit(cell(0,'share'),'30.123%');
  edit(cell(0,'value'),27.123456789);
  edit(cal('secondary'),200);
  await settle(()=>snapshot().renderOk&&gt()?.data.values[1]?.value===280);
  check(same(gt().data.values.map(row=>row.value),[27.123456789,280,100])&&
    gt().data.values[0].category_share===0&&gt().data.values[0].share===.30123&&
    !('share' in gt().data.values[1])&&!('category_share' in gt().data.values[2]),
    'recalibration updates only the primary metric and keeps manual values and optional shares');
  history('undo');
  await settle(()=>snapshot().renderOk&&gt()?.data.values[1]?.value===140);
  check(gt().data.values[0].share===.30123&&project().mosaic.calibration.secondary[alpha].spanValue===100,
    'undo restores the previous scale and keeps the optional percentage');
  history('redo');
  await settle(()=>snapshot().renderOk&&gt()?.data.values[1]?.value===280);
  const calibrated=gt();
  await upload('projectInput',chartStudio.bundle);
  await settle(()=>snapshot().renderOk&&same(gt(),calibrated));
  check(project().mosaic.calibration.secondary[alpha].spanValue===200&&
    project().mosaic.calibration.secondary[beta].spanValue===50,'workspace restores each subgroup span calibration and measured data');
  edit($('mosaicSecondaryMode'),'autoAbsolute');
  await settle(()=>snapshot().renderOk&&!('share' in gt().data.values[0]));
  check(gt().data.values[0].value===27.123456789,'single absolute mode exports only its numeric data');
  edit($('mosaicSecondaryMode'),'dualAbsolute');
  await settle(()=>snapshot().renderOk&&gt().data.values[0].share===.30123);
  edit($('mosaicPrimaryMode'),'auto');
  await settle(()=>snapshot().renderOk&&gt()?.encoding.y.axis?.format);
  check(gt().data.values.every(row=>!('category_absolute_value' in row)&&!('category_share' in row))&&
    $('mosaicCalibration').querySelector('[data-mosaic-calibration="primary"]').hidden,
    'single percentage mode exports only its percentage and deactivates absolute calibration at that level');

  await upload('specInput',fixture);
  await settle(()=>snapshot().renderOk&&gt()?.title==='Estimated composition by group');
  check(project().kind==='mosaic_h'&&$('heatmapStructure').hidden&&
    same(gt().data.values,fixture.data.values),'compact rect GT reopens as mosaic and keeps all original row ordering');
  const restored=gt();
  const downloads=[],create=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{downloads.push(blob);return create(blob);};
  $('reviewed').click();
  await $('exportGT').onclick();await $('exportTables').onclick();
  check(same(JSON.parse(await downloads[0].text()),restored),'JSON download uses only the compact two-level structure');
  check((await downloads[1].text()).includes('category_value')&&(await downloads[1].text()).includes('absolute_value'),
    'table ZIP includes values from both levels and the optional fields');
  await $('batchExport').onclick();
  check((await downloads[2].text()).includes('"status": "exported"'),'batch export compiles the dedicated preview and includes the GT');
  edit($('family'),'scatter');
  check($('mosaicSetup').hidden&&$('mosaicMeasure').hidden&&$('mosaicNames').hidden&&!$('targetProgress').hidden,'leaving mosaic restores shared workbench controls');
  return checks;
}
const fixture=JSON.parse(await readFile(new URL('../examples/mosaic/horizontal.gt.json',import.meta.url),'utf8'));
const checks=await runInPage(`(${run.toString()})(${JSON.stringify(fixture)})`,process.argv[2]);
assert.equal(checks.length,36);
console.log(JSON.stringify(checks,null,2));
