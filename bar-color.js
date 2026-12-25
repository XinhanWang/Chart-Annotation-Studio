// Only transcription is stored in row.color. Pixel evidence follows the live calibration.
function newBarColor(){
  return {enabled:true,title:'',type:'linear',calibration:newColorCalibration()};
}
function barColorObservation(project,index){
  const row=project.rows[index],sample=project.evidence?.[index]?.barColor;
  if(finite(row.color))return {value:row.color,source:'手填'};
  const result=readColorSample(project,sample);
  return {...result,source:finite(result.value)?(sample.manual?'重取匹配':'自动匹配'):'待补充'};
}

function sampleBarInterior(read,project,point,key){
  const axis=valueAxis(project),cross=axis==='x'?'y':'x';
  const end=point[axis],scale=pixelCalibration(end,project.axes[measurementAxis(project,key)]);
  const low=Math.min(scale.v1,scale.v2),high=Math.max(scale.v1,scale.v2);
  const baseline=valueToPixel(Math.max(low,Math.min(high,0)),scale);
  const value=pixelToValue(end,scale);
  const direction=-Math.sign((scale.v2-scale.v1)/(scale.p2-scale.p1))*Math.sign(value);
  if(!direction)return {problem:'零长度柱，请重取颜色或手填'};
  // For truncated axes a tick may lie inside the bar, or beyond the clicked end.
  const span=(baseline-end)*direction;
  const length=span>0?span:low>0||high<0?12:0;
  if(length<3)return {problem:'柱子太短，请重取颜色或手填'};
  const pixel=(depth,side)=>({[axis]:end+direction*depth,[cross]:point[cross]+side});
  const depths=[...new Set([2,4,7,...[.16,.32,.52,.72].map(t=>Math.round(t*length))]
    .filter(d=>d<=length-1))];
  // Sample away from the central whisker on bars with error intervals.
  const sides=project.errorBars?[-1,1,-2,2,-3,3,-4,4,-5,5]:[0,-1,1,-2,2,-4,4];
  const background=sampleColorRegion(read,sides.map(side=>pixel(-3,side)));
  const candidates=[];
  for(const depth of depths){
    const points=sides.map(side=>pixel(depth,side));
    const patch=sampleColorRegion(read,points);
    if(!patch)continue;
    if(background?.agreement>=.65&&deltaE76(patch.lab,background.lab)<4)continue;
    if(patch.agreement>=.65)candidates.push(patch.pixel);
  }
  const unstable={problem:'柱内颜色不稳定，请重取颜色或手填'};
  if(candidates.length>=2){
    const sample=sampleColorRegion(read,candidates);
    return sample?.agreement>=.65?{...sample,manual:false}:unstable;
  }
  // A narrow bar can have more background than fill in the cross section.
  for(const offset of (project.errorBars?[-2,2,-1,1]:[0,-1,1])){
    const strip=sampleColorRegion(read,depths.map(d=>pixel(d,offset)));
    if(!strip||strip.samples<3||strip.agreement<.8)continue;
    if(background&&deltaE76(strip.lab,background.lab)<4)continue;
    const neighbors=[-1,1].some(step=>{
      const other=sampleColorRegion(read,depths.map(d=>pixel(d,offset+step)));
      return other?.agreement>=.65&&deltaE76(strip.lab,other.lab)<5;
    });
    if(neighbors)return {...strip,manual:false};
  }
  return unstable;
}

function captureBarColor(row,evidence,point,manual=false){
  if(!barColorActive(p)||!image||!manual&&(finite(row.color)||evidence.barColor?.manual))return;
  try{
    const read=imagePixelReader(image);
    evidence.barColor=manual?sampleBubbleColor(read,point,0,true):sampleBarInterior(read,p,point,identity(row));
  }catch(error){
    evidence.barColor={problem:'无法可靠取色，请重新取色或手填'};
  }
}

function barColorCell(index){
  const {value,source,warning}=barColorObservation(p,index);
  return `<td><input aria-label="第 ${index+1} 行 颜色数值" data-i="${index}" data-key="color"
    inputmode="decimal" value="${esc(value)}"><small title="${esc(warning??'')}">${source}</small></td>`;
}
function editBarColor(index,input){
  const raw=input.value.trim(),percent=printedPercent(raw),value=raw===''?null:percent??Number(raw);
  if(value!==null&&!finite(value)){toast('请输入有效颜色数值');table();return;}
  change(()=>{
    const row=p.rows[index];
    clearMeasuredField(row,'color');
    if(value===null)delete row.color;
    else row.color=value;
    if(percent!==null)(p.percentLabels??={}).color=true;
  });
}

function syncBarColorControls(){
  const supported=supportsBarColor(p),enabled=barColorActive(p);
  $('barColorSetup').hidden=!supported;
  $('enableBarColor').checked=enabled;
  const panel=$('bubbleColorCalibration');
  if(supported){
    if(panel.parentElement!==$('barColorSetup'))$('barColorSetup').append(panel);
    panel.hidden=!enabled;
    if(enabled)syncBubbleColorControls();
  }else if(panel.parentElement!==$('bubbleControls')){
    $('bubbleColorHome').after(panel);
    panel.hidden=true;
  }
}
function toggleBarColor(){
  const enabled=$('enableBarColor').checked;
  // Keep the calibration independent of undoing the enable switch.
  p.barColor??={...newBarColor(),enabled:false};
  change(()=>{
    p.barColor.enabled=enabled;
    if(enabled)for(const [i,row] of p.rows.entries()){
      const evidence=p.evidence?.[i];
      if(evidence?.pixel&&!evidence.barColor)captureBarColor(row,evidence,evidence.pixel);
    }
    if(tool==='bubble-color'){bubbleColorCapture=null;setTool('select');}
  },{form:true});
}
