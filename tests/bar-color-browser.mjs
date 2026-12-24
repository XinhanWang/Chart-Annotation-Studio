import {runInPage} from './browser-runner.mjs';

async function run(){
  const $=id=>document.getElementById(id),snap=()=>chartStudio.snapshot(),project=()=>snap().project;
  let checks=0;
  function check(ok,text){
    if(!ok)throw Error(text+' '+JSON.stringify({tool:snap().tool,toast:$('toast').textContent,
      issues:$('issues').textContent,reading:$('bubbleColorReading').textContent}));
    checks++;
  }
  const edit=(element,value)=>{
    element.value=String(value);
    element.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const upload=async(id,data)=>{
    const input=$(id),transfer=new DataTransfer();
    transfer.items.add(new File([JSON.stringify(data)],'color.json',{type:'application/json'}));
    input.files=transfer.files;await input.onchange({target:input});
  };
  function point(x,y){
    const canvas=$('canvas'),rect=canvas.getBoundingClientRect();
    for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,{
      bubbles:true,pointerId:1,button:0,clientX:rect.left+x*rect.width/640,clientY:rect.top+y*rect.height/460}));
  }
  const cell=(i,key='color')=>document.querySelector(`[data-i="${i}"][data-key="${key}"]`);
  const pick=()=>document.querySelector('[data-tool="point"]').click();
  const select=i=>$('tableBody').rows[i].cells[0].click();
  async function render(){
    await new Promise(resolve=>setTimeout(resolve,280));
    for(let i=0;i<30&&!snap().renderOk;i++)await new Promise(resolve=>setTimeout(resolve,50));
    check(snap().renderOk,'render');
    return snap().lastSpec;
  }
  window.confirm=()=>true;
  await $('demo').onclick();
  const axes=project().axes;
  edit($('family'),'bar');
  for(const prefix of ['barv','barh'])for(const suffix of ['1','n','1_error','n_error']){
    edit($('kind'),prefix+'_'+suffix);
    check(!$('barColorSetup').hidden&&!$('enableBarColor').checked&&$('bubbleColorCalibration').hidden,'default off');
    $('enableBarColor').click();
    check(!$('bubbleColorCalibration').hidden&&$('barColorSetup').contains($('bubbleColorBox')),'shared controls');
    $('enableBarColor').click();
    check($('bubbleColorCalibration').hidden&&!$('tableHead').textContent.includes('颜色数值'),'disabled');
  }
  for(const kind of ['barv_stack','barh_stack_percent','barv_waterfall_1']){
    edit($('kind'),kind);
    check($('barColorSetup').hidden,kind+' excluded');
  }
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=460;
  const ctx=canvas.getContext('2d');
  const paint=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  const rgb=i=>'rgb('+i*2+',40,'+(240-i*2)+')';
  paint(0,0,640,460,'white');
  for(let i=0;i<100;i++)paint(400+i,20,1,18,rgb(i));
  for(const [x,i] of [[120,25],[240,75]]){
    paint(x-16,190,32,210,'black');
    paint(x-15,191,30,209,rgb(i));
    paint(x,170,1,60,'black');paint(x-16,250,32,1,'gray');
  }
  async function setup(kind){
    edit($('kind'),kind);
    const bundle=structuredClone(chartStudio.bundle);
    bundle.current.image=canvas.toDataURL();
    bundle.current.project.axes=axes;
    await upload('projectInput',bundle);
    $('enableBarColor').click();
  }
  await setup('barv_n_error');
  edit($('bubbleColorTitle'),'p.adjust');
  $('bubbleColorBox').click();point(400,20);point(500,38);
  for(const [i,x,v] of [[0,410.5,10],[1,490.5,90]]){
    $('bubbleColorPick'+i).click();point(x,24);edit($('bubbleColorValue'+i),v);
  }
  check($('bubbleColorStatus').textContent.includes('已校准'),'calibrated');
  pick();point(120,190);
  check(+cell(0).value===25,'auto color on endpoint');
  const evidence=JSON.stringify(project().evidence[0].barColor);
  point(195,170);point(198,210);
  check(evidence===JSON.stringify(project().evidence[0].barColor),'interval clicks do not resample');
  point(240,190);point(244,170);point(245,210);
  check(+cell(1).value===75,'second endpoint');
  const original=await render();
  check(!original.encoding.color&&original.layer[0].encoding.color.title==='p.adjust'&&
    original.encoding.xOffset.field==='series','layer and offset');
  check($('preview').querySelector('.role-legend')&&$('preview').textContent.includes('p.adjust'),'continuous legend');
  select(0);$('bubbleColorRetake').click();point(245,270);
  check(+cell(0).value===75&&JSON.stringify((await render()).data.values[0])===
    JSON.stringify({...original.data.values[0],color:75}),'retake preserves value, interval and identity');
  $('undo').click();check(+cell(0).value===25,'undo retake');
  $('redo').click();check(+cell(0).value===75,'redo retake');
  edit(cell(0),'0.0123456789');
  $('undo').click();check(+cell(0).value===75,'undo manual input');
  $('redo').click();check(cell(0).value==='0.0123456789','redo manual input');
  edit(cell(0,'value'),'61');
  check(cell(0).value==='0.0123456789','manual bar value preserves manual color');
  edit($('bubbleColorValue1'),170);
  check(cell(0).value==='0.0123456789'&&+cell(1).value===140,'recalibration preserves manual color');
  $('bubbleColorCalibration').querySelector('[data-history-action="undo"]').click();
  check(+cell(1).value===75,'color history');
  $('bubbleColorAddReference').click();
  $('bubbleColorPick2').click();point(450.5,25);edit($('bubbleColorValue2'),70);
  check(+cell(1).value===82.5,'segmented');
  $('bubbleColorReferences').querySelector('[data-color-remove="2"]').click();
  check(+cell(1).value===75,'remove anchor');
  $('bubbleColorPercent').click();
  check((await render()).data.values[1].color===.75,'percent independent of value');
  await upload('projectInput',chartStudio.bundle);
  check(+cell(1).value===75&&cell(0).value==='0.0123456789','project restore');
  const files=[];
  URL.createObjectURL=blob=>{files.push(blob);return 'blob:download';};
  HTMLAnchorElement.prototype.click=()=>{};
  $('reviewed').click();await $('exportGT').onclick();
  const gt=JSON.parse(await files.at(-1).text());
  check(gt.data.values[1].color===.75&&!JSON.stringify(gt).includes('calibration'),'single export');
  await $('batchExport').onclick();
  check((await files.at(-1).text()).includes('"color": 0.75'),'batch export');
  await $('exportTables').onclick();
  const zip=await files.at(-1).text();
  check(zip.includes('color')&&zip.includes('.csv')&&zip.includes('.md'),'table export');
  await upload('specInput',gt);
  check(JSON.stringify(await render())===JSON.stringify(gt),'import');
  await setup('barv_1');
  pick();point(320,190);
  check(project().rows[0].value===60&&cell(0).value===''&&$('bubbleColorReading').textContent.includes('待复核'),'unreliable sample keeps value');
  edit(cell(0),'0');
  check((await render()).data.values[0].color===0,'manual zero without calibration');
  edit(cell(0),'0.000123456789');
  check((await render()).data.values[0].color===.000123456789,'manual without calibration');
  $('enableBarColor').click();
  const plain=await render();
  check(!plain.encoding.color&&!('color' in plain.data.values[0]),'disabled GT');
  edit($('family'),'bubble');edit($('kind'),'bubble_qq');
  edit($('bubbleColorMode'),'continuous');
  check($('bubbleControls').contains($('bubbleColorCalibration'))&&!$('bubbleColorCalibration').hidden,'bubble controls restored');
  const bubble=structuredClone(chartStudio.bundle);
  bubble.current.project.axes=axes;
  await upload('projectInput',bubble);
  edit($('bubbleMode'),'relative');
  $('bubblePickBounds').click();point(80,50);point(560,400);
  $('bubbleColorBox').click();point(400,20);point(500,38);
  for(const [i,x,v] of [[0,410.5,10],[1,490.5,90]]){
    $('bubbleColorPick'+i).click();point(x,24);edit($('bubbleColorValue'+i),v);
  }
  check($('bubbleColorStatus').textContent.includes('已校准'),'bubble calibration after bar');
  $('bubbleCount').value='1';$('bubbleSetCount').click();
  pick();point(120,300);point(130,300);
  check((await render()).data.values[0].color===25,'bubble sampling after bar');
  return checks;
}
console.log('PASS',await runInPage('('+run.toString()+')()',process.argv[2]),'bar color browser checks');
