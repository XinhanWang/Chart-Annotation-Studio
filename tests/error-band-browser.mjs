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
  const band=index=>document.querySelector('[data-band-series="'+index+'"]').click();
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
  return checks.length;
};
console.log('PASS',await runInPage('('+task.toString()+')()',process.argv[2]),'error band browser checks');
