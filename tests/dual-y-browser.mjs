import {runInPage} from './browser-runner.mjs';

const task=async()=>{
  const $=id=>document.getElementById(id),snap=()=>chartStudio.snapshot(),p=()=>snap().project;
  const checks=[];
  const check=(ok,message)=>{
    if(!ok)throw Error(message+' '+JSON.stringify({tool:snap().tool,rows:p().rows,issues:$('issues').textContent,toast:$('toast').textContent}));
    checks.push(message);
  };
  const change=(el,value)=>{
    if(typeof el==='string')el=$(el);
    if(el.type==='checkbox')el.checked=value;else el.value=value;
    el.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const selector=css=>document.querySelector(css);
  const selectSeries=i=>change('activeSeries',p().series[i].key);
  const side=(i,value)=>change(selector('[data-prop="yAxis"][data-series="'+i+'"]'),value);
  const field=(axis,value)=>selector('[data-axis="'+axis+'"][data-field="'+value+'"]');
  const cell=(i,key='y')=>selector('[data-i="'+i+'"][data-key="'+key+'"]');
  const tool=kind=>selector('[data-tool="'+kind+'"]').click();
  const wait=async test=>{
    for(let i=0;i<45;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,80));}
    check(false,'Expected rendered chart or validation message');
  };
  const fire=(event,x,y)=>{
    const canvas=$('canvas'),r=canvas.getBoundingClientRect(),size=snap().imageSize;
    canvas.dispatchEvent(new PointerEvent(event,{clientX:r.left+x*r.width/size.width,clientY:r.top+y*r.height/size.height,
      pointerId:1,bubbles:true,button:0,altKey:event==='pointerdown'&&snap().tool==='point'}));
  };
  const point=(x,y)=>{fire('pointerdown',x,y);fire('pointerup',x,y);};
  const tick=(axis,n,pixel,value)=>{
    selector('[data-tick="'+axis+n+'"]').click();
    point(axis==='x'?pixel:axis==='r'?560:80,axis==='x'?400:pixel);
    change(field(axis,'v'+n),value);
  };
  const yTicks=(axis,high=100,low=0)=>{tick(axis,1,400,low);tick(axis,2,50,high);};
  const xTicks=(a=0,b=100)=>{tick('x',1,100,a);tick('x',2,500,b);};
  const load=async (id,value)=>{
    const input=$(id),files=new DataTransfer();
    files.items.add(new File([JSON.stringify(value)],'dual-y.json',{type:'application/json'}));
    input.files=files.files;await input.onchange({target:input});
  };
  const ys=()=>p().rows.map(row=>row.y).join();
  const nativeConfirm=window.confirm;window.confirm=()=>true;
  try{
    await $('demo').onclick();
    check($('dualAxisFields').hidden,'single scatter has no double-axis control');
    change('kind','scatter_n');
    xTicks(); yTicks('y');
    change('dualYAxis',true);
    check(p().series.every(series=>series.yAxis==='left')&&!p().axes.r.calibrated&&
      !p().axes.r.point1&&selector('[data-axis-status="r"]').parentElement.textContent.includes('右 Y 轴'),
      'enabling dual axes uses left defaults and never copies left calibration');
    $('addSeries').click();
    check(p().series[2].yAxis==='left','new series use the left axis');
    tool('point');point(200,225);
    check(ys()==='50','left series can be measured before the right calibration exists');
    await wait(()=>$('issues').textContent.includes('各需要至少一个'));
    check(!snap().renderOk,'a chart with observations only on one side cannot export');
    side(0,'right');
    check(p().series[0].yAxis==='left'&&ys()==='50'&&$('toast').textContent.includes('右 Y 轴'),
      'assignment to an uncalibrated destination rejects dependent observations');
    side(1,'right');selectSeries(1);point(200,225);
    check(ys()==='50','measuring an uncalibrated right series leaves observations alone');
    yTicks('r',1000);tool('point');point(200,225);
    check(ys()==='50,500','coincident scatter observations use their own axis');
    fire('pointermove',200,225);
    check(snap().projectionInfo.values.y===500&&snap().projectionInfo.baseX===560,
      'projection coordinates and hover values use the active right axis');
    change('yTitle','Left');change('rightYTitle','Right (%)');
    await wait(()=>snap().renderOk);
    check($('preview').textContent.includes('Left')&&$('preview').textContent.includes('Right (%)')&&
      !snap().lastSpec.layer[1].encoding.y.axis,'axis titles alone do not imply percent labels');

    change(field('r','v2'),2000);
    check(ys()==='50,1000','recalibrating R changes only right Y');
    $('undoCalibration').click();check(ys()==='50,500','calibration undo uses each observation axis');
    $('redoCalibration').click();check(ys()==='50,1000','calibration redo restores only the right values');
    change(field('y','v2'),200);check(ys()==='100,1000','recalibrating left Y leaves right values unchanged');
    change(field('x','v2'),200);
    check(ys()==='100,1000'&&p().rows.every(row=>row.x===50),'recalibrating X changes both series X only');

    selectSeries(0);tool('select');cell(1).click();fire('pointerdown',200,225);
    fire('pointermove',200,190);fire('pointerup',200,190);
    check(ys()==='100,1200','drag edits the selected right point even with the left series active');
    $('canvas').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',ctrlKey:true,bubbles:true}));
    check(p().rows[1].y>1200&&p().rows[0].y===100,'nudge recomputes using selected row calibration');
    $('undo').click();check(ys()==='100,1200','data undo restores the pre-nudge right value');
    $('redo').click();check(p().rows[1].y>1200,'data redo reapplies nudge');

    selectSeries(1);$('addRow').click();
    change(cell(2,'x'),75);change(cell(2),'123.456789123');
    side(1,'left');
    check(ys()==='100,120.57,123.456789123'&&!p().evidence[2].pixel,'changing sides remeasures pixels and retains manual Y precision');
    $('undo').click();check(p().series[1].yAxis==='right'&&p().rows[1].y>1200,'axis assignment can be undone');
    $('redo').click();check(p().series[1].yAxis==='left'&&p().rows[1].y===120.57,'axis assignment can be redone');
    side(1,'right');
    change('dualYAxis',false);check(p().series[1].yAxis==='right'&&p().rows[1].y===120.57,'disabling recalculates on left and keeps the assignment');
    $('undo').click();check(p().dualYAxis&&p().rows[1].y>1200,'dual-mode toggle can be undone');
    $('redo').click();change('dualYAxis',true);
    check(p().series[1].yAxis==='right'&&p().rows[1].y>1200&&!('r' in p().rows[1]),'reenabling restores right assignment and always writes row.y');

    change(selector('[data-percent-scale="r"]'),true);
    change(cell(2),'12.3456789123%');
    await wait(()=>snap().lastSpec?.layer[1].encoding.y.axis?.format&&
      snap().lastSpec.layer[1].data.values.some(row=>row.y===0.123456789123));
    check(!snap().lastSpec.encoding.y.axis&&p().rows[2].y===12.3456789123,'right percentage input and guide are independent of left');
    const backup=structuredClone(chartStudio.bundle),expected=snap().lastSpec;
    await load('projectInput',backup);
    check(p().series[1].yAxis==='right'&&p().axes.r.calibrated&&p().evidence[1].pixel&&
      p().series[1].key===backup.current.project.series[1].key,'workspace restores stable identity, right-axis calibration and evidence');

    let downloaded;
    const click=HTMLAnchorElement.prototype.click,url=URL.createObjectURL;
    URL.createObjectURL=blob=>{downloaded=blob;return 'blob:test';};
    HTMLAnchorElement.prototype.click=function(){};
    let exported;
    try{
      change('reviewed',true);await $('exportGT').onclick();
      exported=JSON.parse(await downloaded.text());
      check(JSON.stringify(exported.data)===JSON.stringify(expected.data)&&
        JSON.stringify(exported.layer)===JSON.stringify(expected.layer),'reviewed GT download includes both unchanged tables');
      await $('exportTables').onclick();
      const bytes=await downloaded.text();
      check(['left_y.csv','right_y.csv','left_y.md','right_y.md'].every(name=>bytes.includes(name)),
        'table download includes Markdown and CSV for both axes');
    }finally{HTMLAnchorElement.prototype.click=click;URL.createObjectURL=url;}
    await load('specInput',exported);
    await wait(()=>snap().renderOk&&snap().lastSpec?.layer[1].data.values.length===2);
    check(!p().evidence[1].pixel&&!p().axes.r.calibrated&&p().series[1].yAxis==='right'&&
      JSON.stringify(snap().lastSpec)===JSON.stringify(expected),'imported GT reconstructs both axes and re-exports identically');
    xTicks();yTicks('r',100);
    const rightIndex=p().rows.findIndex(row=>row._seriesKey===p().series[1].key);
    tool('select');cell(rightIndex).click();tool('series-retake');point(300,225);
    check(p().rows[rightIndex].y===50&&p().rows[rightIndex].x===50&&p().evidence[rightIndex].pixel,
      'an imported manual row can be retaken against its recalibrated right axis');

    const legacy=structuredClone(backup);
    for(const item of [legacy.current,...legacy.queue]){
      const project=item.project;
      if(project.kind!=='scatter_n')continue;
      delete project.dualYAxis;delete project.axes.r;
      for(const series of project.series)delete series.yAxis;
    }
    legacy.version=1;
    await load('projectInput',legacy);
    check(!p().dualYAxis&&p().series.every(series=>series.yAxis==='left'),'version 1 project with no series axis data restores to left defaults');

    change('family','line');change('kind','line_n');
    change('yType','nominal');change('dualYAxis',true);
    check(!p().dualYAxis&&!$('dualYAxis').checked,'dual mode declines nominal Y and keeps the existing single-axis mode');
    change('xType','nominal');change('dualYAxis',true);side(1,'right');
    check(!field('x','p1')&&$('yType').options.length===1,'discrete X only shows left and right required calibration');
    $('categories').value='A';$('applyCategoryNames').click();
    yTicks('r',800);selectSeries(1);tool('point');point(250,225);
    check(p().rows[0]?.y===400&&typeof p().rows[0].x==='string','ordinary nominal line can use right Y before left calibration');
    yTicks('y');selectSeries(0);tool('point');point(250,260);
    await wait(()=>snap().lastSpec?.encoding.x.type==='nominal'&&snap().renderOk);
    check(snap().lastSpec.data.values[0].y===40&&snap().lastSpec.layer[1].data.values[0].y===400,
      'ordinary nominal line exports both sides with a shared category encoding');

    change('kind','line_smooth_n');change('xType','nominal');change('dualYAxis',true);side(1,'right');
    $('categories').value='A\nSkipped\nC';$('applyCategoryNames').click();
    yTicks('y');yTicks('r',1000);
    for(const [i,pixel] of [100,200,380].entries()){
      change('activeCategory',p().categoryObjects[i].key);$('pickCategory').click();point(pixel,170);
    }
    tool('point');point(100,225);$('smoothSkipTarget').click();point(380,260);
    point(100,155);$('smoothSkipTarget').click();point(380,190);
    check(ys()==='50,40,700,600','fixed smooth points resolve each automatically advanced series axis');
    $('smoothFreePhase').click();selectSeries(1);point(150,225);
    check(p().rows[4].x===null&&p().rows[4].y===500,'free smooth samples use the current right axis');
    selectSeries(0);tool('select');cell(4).click();fire('pointerdown',150,225);
    fire('pointermove',155,190);fire('pointerup',155,190);
    check(p().rows[4].y===600&&p().rows[4]._curvePosition===.55,'dragging a free sample uses the row axis and updates position');
    change(field('r','v2'),2000);
    check(ys()==='50,40,1400,1200,1200','smooth recalibration updates fixed and free samples on the right');
    change(field('y','v2'),200);
    check(ys()==='100,80,1400,1200,1200','smooth left recalibration remains independent');
    await wait(()=>snap().lastSpec?.layer?.[1]?.data.values.length===3);
    check(snap().lastSpec.usermeta.x_labels[0].label==='Skipped'&&
      $('preview').querySelectorAll('g.mark-line path').length===2,'smooth preview renders both monotone paths and the missing category');

    change('xType','temporal');
    xTicks('2025-01','2025-05');yTicks('r',1000);
    selectSeries(1);tool('point');point(100,225);point(300,190);
    check(p().rows[0]?.x.startsWith('2025-01')&&p().rows[1].x.startsWith('2025-03')&&ys()==='500,600',
      'temporal X is shared and a right sample still needs only its own Y calibration');
    yTicks('y');selectSeries(0);tool('point');point(100,260);point(300,190);
    await wait(()=>snap().lastSpec?.encoding.x.type==='temporal'&&snap().renderOk);
    check(snap().lastSpec.layer.every(layer=>layer.mark.interpolate==='monotone')&&
      $('preview').querySelectorAll('g.mark-line path').length===2,'temporal smooth preview renders both Y scales');
    change('xType','nominal');
    check(p().rows.length===5&&p().axes.r.v2===2000&&p().series[1].yAxis==='right',
      'switching X modes restores each line mode’s axis state and observations');

    change('kind','line_1');check($('dualAxisFields').hidden,'single ordinary line has no dual-axis switch');
    change('kind','line_smooth_1');check($('dualAxisFields').hidden,'single smooth curve has no dual-axis switch');
    change('family','scatter');change('kind','scatter_bubble_n');
    check($('dualAxisFields').hidden,'multi-series bubbles have no dual-axis switch');
  }finally{window.confirm=nativeConfirm;}
  return {passed:true,checks};
};
console.log(JSON.stringify(await runInPage('('+task.toString()+')()',process.argv[2]||'--headless'),null,2));
