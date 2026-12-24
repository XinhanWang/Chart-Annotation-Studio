import {runInPage} from './browser-runner.mjs';
const task=async()=>{
  const $=id=>document.getElementById(id),snap=()=>chartStudio.snapshot(),project=()=>snap().project;
  const checks=[];
  function check(ok,message){
    if(!ok)throw Error(message+' '+JSON.stringify({tool:snap().tool,issues:$('issues').textContent,toast:$('toast').textContent}));
    checks.push(message);
  }
  const change=(element,value)=>{
    element.value=value;
    element.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const waitFor=async test=>{
    for(let i=0;i<40;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,100));}
    check(false,'Expected updated preview state');
  };
  const clickTool=tool=>document.querySelector(`[data-tool="${tool}"]`).click();
  const point=(x,y,end)=>{
    const canvas=$('canvas'),rect=canvas.getBoundingClientRect(),image=snap().imageSize;
    canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:1,
      clientX:rect.left+x*rect.width/image.width,clientY:rect.top+y*rect.height/image.height}));
    if(end)canvas.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,buttons:1,
      clientX:rect.left+end[0]*rect.width/image.width,clientY:rect.top+end[1]*rect.height/image.height}));
    canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));
  };
  const load=async (id,data)=>{
    const input=$(id),files=new DataTransfer();
    files.items.add(new File([JSON.stringify(data)],'error-band.json',{type:'application/json'}));
    input.files=files.files;await input.onchange({target:input});
  };
  const tick=(axis,n,pixel,value)=>{
    document.querySelector(`[data-tick="${axis}${n}"]`).click();
    point(axis==='x'?pixel:100,axis==='y'?pixel:300);
    const field=document.querySelector(`[data-axis="${axis}"][data-field="v${n}"]`);
    change(field,String(value));
  };
  const band=index=>{
    const select=document.querySelector('[data-band-series="'+index+'"]');
    change(select,select.value==='band'?'none':'band');
  };
  const drawSample=(left,top)=>{
    point(left,top);point(left+18,top-30);point(left-12,top+10);
  };
  const rendered=async()=>{
    await new Promise(resolve=>setTimeout(resolve,200));
    await waitFor(()=>snap().renderOk);
    return snap().lastSpec;
  };
  const select=index=>$('tableBody').rows[index].cells[0].click();
  const coordinates=index=>{
    const proof=project().evidence[index];
    return ['pixel','upperPixel','lowerPixel'].map(key=>Math.round(proof[key].x)).join();
  };
  const canvasMarks=()=>{
    const ctx=$('canvas').getContext('2d'),arc=ctx.arc,marks=[];
    ctx.arc=function(x,y,...args){marks.push(Math.round(x)+','+Math.round(y));return arc.call(this,x,y,...args);};
    try{$('overlay').onchange();}finally{ctx.arc=arc;}
    return marks;
  };
  window.confirm=()=>true;
  await $('demo').onclick();
  change($('family'),'line');
  check(![...$('xType').options].some(option=>option.value==='temporal'),'ordinary line axes unchanged');
  change($('kind'),'line_n');
  tick('x',1,100,0);tick('x',2,400,300);tick('y',1,400,0);tick('y',2,100,300);
  band(0);
  check($('dualYAxis').disabled,'no dual Y');
  clickTool('point');
  point(120,300);point(180,260);
  check(project().rows.length===1&&project().rows[0].upper===140,'second click is upper');
  await load('projectInput',chartStudio.bundle);
  clickTool('point');point(240,315);
  check(coordinates(0)==='120,120,120'&&project().rows[0].lower===85,'restore pending sample with locked X');
  drawSample(220,240);
  change($('activeSeries'),project().series[1].key);
  point(160,250);point(280,290);
  check(project().rows.length===4&&!('upper' in project().rows[2]),'unbanded series unchanged');
  const second=canvasMarks();
  check(second.includes('160,250')&&!second.includes('120,300')&&!second.includes('120,260'),'hide other series center and band');
  clickTool('select');point(120,260,[145,240]);
  check(project().rows[0].upper===140,'hidden bounds cannot be dragged');
  select(0);
  const first=canvasMarks();
  check(first.includes('120,300')&&first.includes('120,260')&&!first.includes('160,250'),'row selection restores only its series');
  const compact=await rendered();
  check($('preview').querySelectorAll('.mark-area path').length===1&&
    $('preview').querySelectorAll('.mark-line path').length===2,'mixed native paths');
  check(!/transform|opacity/.test(JSON.stringify(compact)),'preview filter and opacity not exported');
  const files=[];
  URL.createObjectURL=blob=>{files.push(blob);return 'blob:stub';};
  HTMLAnchorElement.prototype.click=()=>{};
  $('reviewed').click();
  await $('exportGT').onclick();
  check(JSON.stringify(JSON.parse(await files.at(-1).text()))===JSON.stringify(compact),'single GT download');
  await $('batchExport').onclick();
  const batch=await files.at(-1).text();
  check(batch.includes('"lower"')&&batch.includes('"upper"')&&!/"(opacity|transform)"/.test(batch),'batch GT download');
  await $('exportTables').onclick();
  const tables=await files.at(-1).text();
  check(['.csv','.md','lower','upper'].every(token=>tables.includes(token)),'table downloads');
  select(0);clickTool('band-y');point(150,290);
  check(coordinates(0)==='150,150,150'&&project().rows[0].x===50,'center retake shifts boundaries');
  clickTool('band-upper');point(250,220);
  check(coordinates(0)==='150,150,150'&&project().rows[0].upper===180,'upper retake locked');
  $('undo').click();check(project().rows[0].upper===140,'undo');
  $('redo').click();check(project().rows[0].upper===180,'redo');
  select(0);
  $('canvas').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',ctrlKey:true,bubbles:true}));
  check(coordinates(0)==='151,151,151','nudge center shifts boundaries');
  clickTool('select');point(151,290,[160,285]);
  check(coordinates(0)==='160,160,160'&&project().rows[0].y===115,'drag center aligns boundaries');
  point(160,220,[190,230]);
  check(coordinates(0)==='160,160,160'&&project().rows[0].upper===170,'drag upper locks X');
  change(document.querySelector('[data-i="0"][data-key="lower"]'),'84.123');
  check(project().rows[0].lower===84.123&&project().evidence[0].upperPixel,'manual boundary keeps other evidence');
  clickTool('point');point(330,255);
  change(document.querySelector('[data-i="4"][data-key="y"]'),'145.25');
  point(370,230);point(310,280);
  check(project().rows[4].y===145.25&&project().rows[4].lower===120&&
    project().evidence[4].upperPixel.x===330&&project().evidence[4].lowerPixel.x===330,'manual center preserves locked X');
  band(0);
  const plain=await rendered();
  check(plain.mark.type==='line'&&!plain.layer&&plain.data.values.every(row=>!('lower' in row||'upper' in row)),'disable restores ordinary GT');
  band(0);
  check(project().rows[0].lower===84.123,'toggle restores observations');
  await load('specInput',compact);
  check(JSON.stringify(await rendered())===JSON.stringify(compact),'import mixed band GT');
  for(const kind of ['line_1','line_smooth_1']){
    change($('kind'),kind);change($('xType'),'nominal');band(0);
    $('categories').value='A\nA\nC';$('applyCategoryNames').click();
    tick('y',1,400,0);tick('y',2,100,300);
    if(kind==='line_1'){
      $('pickCategories').click();point(100,200);
      $('canvas').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      check(snap().tool==='point'&&$('activeCategory').value===project().categoryObjects[1].key,'stop and keep first anchor');
      $('pickCategories').click();point(200,200);
      $('undoCalibration').click();
      check($('activeCategory').value===project().categoryObjects[1].key,'undo during tick sequence');
      point(200,200);point(380,200);
      check(snap().tool==='point'&&Object.values(project().assist.categoryPixels).join()==='100,200,380','resume repeated category ticks');
    }
    if(kind==='line_smooth_1'){
      for(const [index,left] of [100,200,380].entries()){
        change($('activeCategory'),project().categoryObjects[index].key);
        $('pickCategory').click();point(left,200);
      }
    }
    clickTool('point');
    for(const [index,left] of [100,200,380].entries()){
      point(left,300);
      check(project().assist.category===project().categoryObjects[index].key,'wait for bounds before advancing');
      point(left+30,270);point(left-10,320);
      check(project().rows[index].lower===80&&project().rows[index].upper===130,'nominal complete');
    }
    if(kind==='line_smooth_1'){
      $('smoothFreePhase').click();clickTool('point');drawSample(150,280);
      check((await rendered()).data.values.some(row=>row.x===null&&row.x_id===.5&&row.upper===150),'normalized in-between sample');
    }
    check((await rendered()).encoding.x.field==='x_id','duplicate category identities');
  }
  change($('xType'),'temporal');
  if(!project().series[0].errorBand)band(0);
  tick('x',1,100,'2024-01-01');tick('x',2,400,'2024-01-04');
  tick('y',1,400,0);tick('y',2,100,300);
  clickTool('point');drawSample(200,240);drawSample(300,200);
  const time=await rendered();
  check(time.data.values[0].x==='2024-01-02'&&time.data.values[1].x==='2024-01-03','temporal interpolation');
  band(0);
  const smooth=await rendered();
  check(!smooth.layer&&smooth.mark.interpolate==='monotone'&&!('upper' in smooth.data.values[0]),'disable restores smooth GT');
  band(0);
  check(JSON.stringify(await rendered())===JSON.stringify(time),'restore temporal band');
  select(0);$('deleteRow').click();check(project().rows.length===1,'delete whole sample');
  $('undo').click();check(project().rows.length===2&&coordinates(0)==='200,200,200','undo delete');
  const type=(i,value)=>change(document.querySelector('[data-band-series="'+i+'"]'),value);
  const side=(i,value)=>change(document.querySelector('[data-i="'+i+'"][data-key="_barSide"]'),value);
  const bulk=value=>{change($('bulkBarSide'),value);$('applyBarSide').click();};
  for(const mode of ['band','bar']){
    change($('kind'),'line_1');
    tick('x',1,100,0);tick('x',2,400,300);tick('y',1,400,0);tick('y',2,100,300);
    clickTool('point');point(120,300);point(180,260);point(240,230);
    type(0,mode);
    const focused=(i,field)=>snap().tool==='point'&&snap().selected===i&&
      $('tableBody').rows[i].classList.contains('selected')&&
      $('bandTarget').textContent.includes('第 '+(i+1)+' 行')&&$('bandTarget').textContent.includes(field);
    check(project().errorFlow==='fill'&&focused(0,'upper'),mode+' starts on first pre-existing center');
    clickTool('band-upper');point(180,270);
    check(focused(0,'lower'),mode+' upper retake resumes lower');
    clickTool('band-lower');point(240,330);
    check(focused(1,'upper')&&coordinates(0)==='120,120,120',mode+' lower retake advances row and locked X');
    point(110,240);point(110,280);
    check(focused(2,'upper')&&coordinates(1)==='180,180,180',mode+' normal clicks continue forward');
    point(140,200);point(140,250);point(170,270);
    check(project().rows.length===3&&coordinates(2)==='240,240,240'&&$('bandTarget').textContent.includes('没有待补充'),
      mode+' completed pass does not append centers');
    change($('errorFlow'),'point');select(0);clickTool('band-lower');point(220,310);
    check(snap().tool==='select'&&project().rows[0].lower===90,mode+' completed one-off retake stays independent');
    change($('kind'),'line_smooth_1');
  }
  type(0,'band');
  tick('x',1,100,0);tick('x',2,400,300);tick('y',1,400,0);tick('y',2,100,300);
  change($('errorFlow'),'centers');point(120,310);point(220,210);
  check(project().rows.length===2&&!$('errorFlowLabel').hidden,'band centers first');
  select(0);change($('errorFlow'),'fill');point(190,280);point(195,340);
  check(snap().selected===1&&$('bandTarget').textContent.includes('第 2 行'),'smooth band fill advances');
  point(210,170);point(210,240);
  check((await rendered()).data.values.length===2,'smooth band fill exports');
  change($('kind'),'line_n');
  tick('x',1,100,0);tick('x',2,400,300);tick('y',1,400,0);tick('y',2,100,300);
  type(0,'bar');
  check(document.querySelector('[data-band-series="1"] option[value="band"]').disabled,'disable mixed band and bar');
  const arrow=(key,code,extra={},target=$('canvas'))=>target.dispatchEvent(
    new KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true,...extra}));
  clickTool('point');point(120,290);
  arrow('ArrowRight','ArrowRight',{},document.querySelector('[data-i="0"][data-key="y"]'));
  check(project().rows[0]._barSide!=='none','preserve input arrow keys');
  arrow('6','Numpad6');
  check(project().rows[0]._barSide==='none'&&$('bandTarget').textContent==='中心值 y','numpad skip');
  arrow('4','Numpad4');
  check(project().rows[0].y===110&&$('bandTarget').textContent.includes('upper'),'numpad return');
  point(160,270);arrow('ArrowRight','Numpad6');arrow('ArrowLeft','Numpad4');
  check(project().rows[0].upper===130&&$('bandTarget').textContent.includes('lower'),'restore upper after skip');
  arrow('ArrowRight','ArrowRight');
  check(project().rows[0]._barSide==='none'&&!('upper' in project().rows[0]),'arrow skip');
  arrow('ArrowLeft','ArrowLeft');$('skipLineBar').click();
  point(150,270);side(1,'upper');point(190,220);
  check(project().rows[1].lower===130&&project().rows[1].upper===180&&project().evidence[1].upperPixel.x===150,'upper only');
  point(210,240);side(2,'lower');point(180,310);
  check(project().rows[2].upper===160&&project().rows[2].lower===90,'lower only');
  drawSample(250,210);
  check(coordinates(3)==='250,250,250','two sided sequential');
  arrow('ArrowRight','ArrowRight');
  check(project().rows[3].lower===180,'skip never clears completed point');
  arrow('ArrowLeft','ArrowLeft');
  check($('bandTarget').textContent.includes('第 4 行')&&$('bandTarget').textContent.includes('中心值'),'return to previous center');
  point(250,210);
  check(project().rows.length===4&&project().rows[3].upper===220,'remeasure previous center in place');
  arrow('ArrowDown','ArrowDown');
  check(!canvasMarks().includes('250,210')&&!canvasMarks().includes('250,180'),'keyboard switch hides bar points');
  arrow('ArrowUp','ArrowUp');
  check(canvasMarks().includes('250,210')&&canvasMarks().includes('250,180'),'restore bar points');
  const barGT=await rendered();
  check(barGT.layer[1].mark.type==='errorbar'&&barGT.data.values.length===4&&!('lower' in barGT.data.values[0]),'partial bar GT');
  check($('preview').querySelectorAll('[aria-roledescription="errorbar"]').length===3,'native errorbars');
  select(1);clickTool('band-y');point(160,260);
  check(project().rows[1].lower===140&&project().rows[1].upper===180&&project().evidence[1].upperPixel.x===160,'retake single side');
  point(160,260,[170,250]);
  check(project().rows[1].lower===150&&project().rows[1].upper===180&&project().evidence[1].upperPixel.x===170,'drag center');
  change(document.querySelector('[data-i="1"][data-key="x"]'),'75');
  check(project().evidence[1].upperPixel.x===175&&project().rows[1].upper===180,'edit x moves measured bounds');
  change(document.querySelector('[data-i="1"][data-key="y"]'),'125');
  check(project().rows[1].lower===125&&project().rows[1].upper===180,'edit center');
  await load('projectInput',chartStudio.bundle);
  check(project().rows[1]._barSide==='upper','restore side');
  bulk('none');
  check(!(await rendered()).layer,'all none removes layer');
  $('undo').click();check(project().rows[2].lower===90,'undo bulk');
  $('redo').click();check(!('lower' in project().rows[2]),'redo bulk');
  bulk('both');
  check(project().rows.every(row=>row._barSide==='both'),'all both');
  await load('specInput',barGT);
  check(JSON.stringify(await rendered())===JSON.stringify(barGT),'bar GT import');
  $('reviewed').click();await $('exportGT').onclick();
  check(JSON.stringify(JSON.parse(await files.at(-1).text()))===JSON.stringify(barGT),'single bar GT');
  await $('batchExport').onclick();check((await files.at(-1).text()).includes('"errorbar"'),'batch bar GT');
  await $('exportTables').onclick();
  const zip=await files.at(-1).text();
  check(zip.includes('x,y,series,lower,upper')&&zip.includes('20,110,Series 1,,')&&zip.includes('.md'),'bar tables');
  change($('kind'),'line_smooth_1');
  tick('x',1,100,0);tick('x',2,400,300);tick('y',1,400,0);tick('y',2,100,300);
  type(0,'bar');change($('errorFlow'),'centers');
  point(120,310);point(160,260);point(220,210);point(280,180);
  check(project().rows.length===4&&project().rows.every(row=>!('upper' in row)),'center first');
  side(1,'none');side(2,'lower');side(3,'upper');
  select(0);change($('errorFlow'),'fill');
  arrow('6','Numpad6');
  check($('bandTarget').textContent.includes('第 3 行'),'skip to next pending bar');
  arrow('4','Numpad4');
  check($('bandTarget').textContent.includes('第 1 行'),'return to skipped fill point');
  point(200,280);
  await load('projectInput',chartStudio.bundle);clickTool('point');
  check(project().errorFlow==='fill'&&$('bandTarget').textContent.includes('lower'),'restore pending lower');
  point(200,350);
  check($('bandTarget').textContent.includes('第 3 行'),'skip missing');
  point(180,260);point(210,130);
  check(coordinates(0)==='120,120,120'&&project().rows[2].lower===140&&project().rows[3].upper===270,'fill required only');
  point(220,180);
  check(project().rows.length===4&&(await rendered()).layer[0].mark.interpolate==='monotone','no extra point');
  change($('errorFlow'),'point');$('smoothInsertPoint').click();point(190,240);
  check(project().rows[2]._barSide==='none'&&(await rendered()).data.values.length===5,'optional insertion');
  type(0,'none');check(!(await rendered()).layer,'disable bar');
  check($('queueSummary').textContent.includes('1/1'),'current image index');
  change($('kind'),'line_1');change($('xType'),'nominal');type(0,'bar');
  $('categories').value='A\nA\nC';$('applyCategoryNames').click();
  tick('y',1,400,0);tick('y',2,100,300);clickTool('point');
  point(100,260);arrow('ArrowRight','ArrowRight');
  check(project().assist.category===project().categoryObjects[1].key,'skip advances category');
  arrow('ArrowLeft','ArrowLeft');
  check(project().assist.category===project().categoryObjects[0].key,'return restores category');
  arrow('ArrowRight','ArrowRight');
  point(200,230);side(1,'upper');point(210,180);
  drawSample(320,220);
  check(project().rows.length===3&&coordinates(2)==='320,320,320'&&(await rendered()).encoding.x.field==='x_id','category advance after skip and single side');
  change($('kind'),'line_n');change($('xType'),'nominal');
  $('categories').value='A\nB';$('applyCategoryNames').click();
  tick('y',1,400,0);tick('y',2,100,300);
  type(0,'band');type(1,'band');change($('errorFlow'),'centers');
  point(100,300);point(200,280);point(100,260);point(200,240);
  check(project().rows.length===4&&project().rows[2]._seriesKey===project().series[1].key,'nominal centers advance across series');
  select(0);change($('errorFlow'),'fill');point(110,270);point(110,320);
  check(snap().selected===1&&project().assist.category===project().categoryObjects[1].key,'fill follows category');
  point(210,250);point(210,310);
  check(snap().selected===2&&project().assist.series===project().series[1].key&&project().assist.category===project().categoryObjects[0].key,'fill follows series');
  point(100,240);await load('projectInput',chartStudio.bundle);clickTool('point');
  check(snap().selected===2&&$('bandTarget').textContent.includes('lower'),'restored band resumes unfinished side');
  point(100,270);point(200,220);point(200,260);
  check((await rendered()).data.values.length===4,'all nominal bounds exported');
  const bundle=chartStudio.bundle;
  bundle.queue=[0,1,2].map(i=>({...bundle.queue[0],id:'item-'+i,name:'sample'+i+'.png'}));
  bundle.activeId='item-1';bundle.current.name='sample1.png';
  await load('projectInput',bundle);
  check($('queueSummary').textContent.includes('2/3'),'current image index in project');
  $('queueSearch').value='sample2';$('queueSearch').oninput();
  check($('queueSummary').textContent.includes('2/3'),'index independent of filter');
  $('queue').querySelector('[data-queue]').click();
  await waitFor(()=>$('queueSummary').textContent.includes('3/3'));
  return checks.length;
};
console.log('PASS',await runInPage('('+task.toString()+')()',process.argv[2]),'line error browser checks');
