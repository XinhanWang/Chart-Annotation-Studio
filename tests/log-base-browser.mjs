import {runInPage} from './browser-runner.mjs';

async function run(){
  const $=id=>document.getElementById(id),snapshot=()=>chartStudio.snapshot();
  const field=(axis,key='base')=>document.querySelector(`[data-axis="${axis}"][data-field="${key}"]`);
  const change=(element,value)=>{
    if(element.type==='checkbox')element.checked=value;
    else element.value=value;
    element.dispatchEvent(new Event('change',{bubbles:true}));
  };
  let checks=0;
  function check(ok,message){
    if(!ok)throw Error(message+' '+$('toast').textContent+' '+$('issues').textContent);
    checks++;
  }
  const upload=async(id,data)=>{
    const input=$(id),files=new DataTransfer();
    files.items.add(new File([JSON.stringify(data)],'log.json',{type:'application/json'}));
    input.files=files.files;await input.onchange({target:input});
  };
  window.confirm=()=>true;
  await $('demo').onclick();
  $('calibrationPanel').open=true;
  check(!field('x')&&!field('y'),'linear axes have no base');
  const toggle=axis=>field(axis,'type');
  for(const axis of ['x','y']){
    check(toggle(axis).type==='checkbox'&&!toggle(axis).checked&&toggle(axis).closest('#calibrationPanel')&&
      toggle(axis).getClientRects().length,axis+' visible calibration checkbox');
  }
  change(field('x','v1'),1);
  change(field('x','type'),true);
  check(field('x')?.value==='10'&&!field('y'),'default only for X');
  change(field('x'),2);
  check(snapshot().project.axes.x.base===2,'custom base');
  $('undoCalibration').click();check(field('x').value==='10','undo');
  $('redoCalibration').click();check(field('x').value==='2','redo');
  for(const value of ['0','1','-2','bad']){
    change(field('x'),value);
    check(field('x').value==='2'&&snapshot().project.axes.x.base===2,'invalid '+value);
  }
  change(field('x','type'),false);check(!field('x'),'hidden on linear');
  change(field('x','type'),true);check(field('x').value==='2','return to log');
  const segment=(i,key='base')=>document.querySelector(`[data-axis="x"][data-segment="${i}"][data-field="${key}"]`);
  change(field('x','segmented'),true);
  check(segment(0).value==='2'&&segment(1).value==='2','inherit existing calibration');
  change(segment(0),3);change(segment(1),'');
  check(segment(0).value==='3'&&segment(1).value==='10','independent base with default override');
  change(segment(1),'e');change(segment(0),1);
  check(segment(0).value==='3'&&+segment(1).value===Math.E,'invalid base rejected locally');
  $('undoCalibration').click();check(segment(1).value==='10','undo segment');
  $('redoCalibration').click();check(+segment(1).value===Math.E,'redo segment');
  change(field('x','type'),false);check(!field('x'),'segmented linear hides all bases');
  change(field('x','type'),true);check(segment(0).value==='3'&&+segment(1).value===Math.E,'restore per segment');
  for(const [i,range] of [
    {start:10,end:100,p1:10,p2:100,v1:1,v2:9},
    {start:110,end:210,p1:110,p2:210,v1:100,v2:10000}
  ].entries())for(const [key,value] of Object.entries(range))change(segment(i,key),value);
  check(snapshot().project.axes.x.calibrated,'two valid ranges with separate bases');
  change(field('x','count'),3);
  check(segment(2).value==='2'&&segment(0).value==='3','add range');
  change(field('x','count'),2);
  change(field('x','segmented'),false);check(field('x').value==='2','ordinary base isolated');
  change(field('y','v1'),1);change(field('y','type'),true);change(field('y'),'e');
  await upload('projectInput',chartStudio.bundle);
  check(+field('y').value===Math.E&&field('x').value==='2','independent bases restored');
  change(field('x','segmented'),true);
  check(segment(0).value==='3'&&+segment(1).value===Math.E&&snapshot().project.axes.x.calibrated,'project preserves both ranges');
  const gt={data:{values:[{x:1,y:1},{x:2,y:8},{x:8,y:16}]},mark:{type:'point'},
    encoding:{x:{field:'x',type:'quantitative',scale:{type:'log',base:2}},
      y:{field:'y',type:'quantitative',scale:{type:'log'}}}};
  await upload('specInput',gt);
  await new Promise(resolve=>setTimeout(resolve,500));
  check(field('x').value==='2'&&field('y').value==='10','GT import');
  check(snapshot().renderOk&&snapshot().lastSpec.encoding.x.scale.base===2&&
    !('base' in snapshot().lastSpec.encoding.y.scale),'preview and compact default');
  change(field('x'),'');check(field('x').value==='10','clear restores default');
  change($('xType'),'temporal');check(!field('x')&&!field('x','type'),'time calibration stays separate');
  check(toggle('y')?.type==='checkbox','numeric Y next to temporal X');
  change($('family'),'line');change($('kind'),'line_smooth_n');
  for(const type of ['nominal','temporal']){
    change($('xType'),type);
    check(!toggle('x')&&toggle('y'),type+' X');
    change($('xType'),'quantitative');change($('yType'),type);
    check(!toggle('y')&&toggle('x'),type+' Y');
    change($('yType'),'quantitative');
  }
  change($('dualYAxis'),true);
  toggle('r').click();change(field('r'),4);
  check(!field('y')&&field('r').value==='4','dual Y independent');
  change($('family'),'histogram');change(field('x','type'),true);
  check(field('x')?.value==='10','histogram switch');
  change($('family'),'radar');
  for(const kind of ['radar_1','polar_bar_1','polar_bar_n','polar_bar_stack']){
    change($('kind'),kind);
    check($('radarScaleType').closest('#calibrationPanel')&&$('radarScaleType').getClientRects().length,kind+' radial calibration panel');
    $('radarScaleType').click();
    check(!$('radarScaleLabel').hidden&&!$('radarBaseLabel').hidden&&!$('radarDomainMin').disabled,kind+' log controls');
    change($('radarBase'),3);change($('radarDomainMin'),1);
    check(snapshot().project.radar.base===3&&$('radarZero').disabled,kind+' independent base');
    change($('radarScaleType'),false);
    check($('radarBaseLabel').hidden,kind+' linear');
  }
  return checks;
}
console.log('PASS',await runInPage('('+run.toString()+')()',process.argv[2]),'log base UI checks');
