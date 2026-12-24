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
  const point=(x,y)=>{
    const canvas=$('canvas'),rect=canvas.getBoundingClientRect(),image=snap().imageSize;
    canvas.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:1,
      clientX:rect.left+x*rect.width/image.width,clientY:rect.top+y*rect.height/image.height}));
    canvas.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1}));
  };
  const load=async (id,data)=>{
    const input=$(id),files=new DataTransfer();
    files.items.add(new File([JSON.stringify(data)],'boxes.json',{type:'application/json'}));
    input.files=files.files;await input.onchange({target:input});
  };
  const tick=(axis,n,pixel,value)=>{
    document.querySelector(`[data-tick="${axis}${n}"]`).click();
    point(axis==='x'?pixel:100,axis!=='x'?pixel:300);
    const field=document.querySelector(`[data-axis="${axis}"][data-field="v${n}"]`);
    change(field,String(value));
  };
  window.confirm=()=>true;
  await $('demo').onclick();
  change($('family'),'boxplot');
  for(const axis of ['y','x']){
    const kind=axis==='y'?'boxplot_v_n':'boxplot_h_n';
    change($('kind'),kind);
    check(project().kind===kind&&!$('seriesSection').hidden,'grouped settings');
    $('categories').value='A\nB';$('applyCategoryNames').click();
    $('seriesNames').value='Control\nDrug';$('applySeriesNames').click();
    check($('targetGrid').children.length===4,'category and series targets');
    const empty=i=>document.querySelector('[data-box-empty="'+i+'"]');
    check($('tableBody').rows.length===4&&document.querySelectorAll('[data-key="median"]').length===4,'prefilled rows');
    empty(1).click();
    check(project().rows[1]._boxAbsent&&!document.querySelector('[data-i="1"][data-key="lower"]'),'mark blank');
    $('undo').click();check(!project().rows[1]._boxAbsent,'undo blank');
    $('redo').click();check(project().rows[1]._boxAbsent,'redo blank');
    tick(axis,1,400,0);tick(axis,2,100,300);clickTool('point');
    const sample=(v,c)=>axis==='y'?point(c,400-v):point(400-v,c);
    for(const c of [120,160])for(const v of [20,40,60,80,100])sample(v,c);
    const rows=project().rows;
    check(rows.length===4&&rows[0].upper===100&&rows[1].upper===null&&rows[2].upper===100,'auto advance '+JSON.stringify(rows));
    document.querySelector('[data-row="0"] td').click();
    change($('boxField'),'outliers');sample(130,120);
    check(project().rows[0].outliers.length===1&&!project().rows[1].outliers.length,'isolated outliers');
    $('undo').click();check(!project().rows[0].outliers.length,'undo');
    $('redo').click();check(project().rows[0].outliers.length===1,'redo');
    change($('outlierTarget'),'0');sample(140,120);
    check($('outlierTarget').value==='new'&&project().rows[0].outliers[0]===140,'retake once');
    sample(145,120);
    check(project().rows[0].outliers.join(',')==='140,145','append after retake');
    change($('outlierTarget'),'0');change($('boxField'),'median');change($('boxField'),'outliers');
    check($('outlierTarget').value==='new','default on re-entry');
    change($('outlierTarget'),'1');clickTool('select');clickTool('point');
    check($('outlierTarget').value==='new','default on point mode');
    $('undo').click();$('undo').click();
    empty(0).click();
    await waitFor(()=>snap().lastSpec?.data.values.length===1&&snap().lastSpec.data.values[0].category==='B');
    check(snap().lastSpec.layer[3].data.values.length===0,'marked outliers omitted');
    empty(0).click();
    check(project().rows[0].outliers[0]===130,'unmark restores');
    const saved=chartStudio.bundle;
    for(const [key,value] of Object.entries({lower:1,q1:2,median:3,q3:4,upper:5})){
      change(document.querySelector('[data-i="3"][data-key="'+key+'"]'),value);
    }
    check(project().rows[3].median===3,'manual summary');
    $('seriesNames').value='Control\nDrug\nNew';$('applySeriesNames').click();
    check(project().rows.length===6&&project().rows[3].median===3&&project().rows[1]._boxAbsent,'expand and preserve');
    await load('projectInput',saved);
    check(project().rows.length===4&&project().rows[1]._boxAbsent&&project().rows[0].outliers.length===1,'project restore');
    await waitFor(()=>snap().lastSpec?.encoding?.[axis==='x'?'yOffset':'xOffset']&&snap().lastSpec?.data.values.length===2&&snap().lastSpec?.layer?.[3]?.data.values.length===1);
    await load('specInput',snap().lastSpec);
    check(project().kind===kind&&project().rows[0].outliers.length===1,'GT restore '+kind+' '+project().kind+JSON.stringify(project().rows));
  }
  change($('kind'),'boxplot_v');
  $('categories').value='A\nB';$('applyCategoryNames').click();
  check($('tableBody').rows.length===2&&!document.querySelector('[data-box-empty]'),'single prefill');
  tick('y',1,400,0);tick('y',2,100,300);clickTool('point');
  document.querySelector('[data-add-outlier="0"]').click();
  check($('outlierTarget').value==='new','single add defaults to continuous');
  point(120,270);point(120,260);
  check(project().rows[0].outliers.join(',')==='130,140','fill manual slot and continue');
  change($('outlierTarget'),'0');
  change($('activeCategory'),project().categoryObjects[1].key);
  check($('outlierTarget').value==='new','reset for next category');
  return checks.length;
};
console.log('PASS',await runInPage('('+task.toString()+')()',process.argv[2]),'grouped box checks');
