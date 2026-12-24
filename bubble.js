// Pixel geometry and calibration live in the project. Compact rows carry only observations.
const bubbleField=p=>p.bubble.mode==='relative'?'size_relative':'size';
function newBubbleSettings(){
  return {mode:'manual',method:'center',title:'',legend:true,calibration:{bounds:[],references:[{},{}]}};
}
const bubbleValue=value=>finite(value)&&value>=0;
const bubbleDistance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);

function fitBubble(points,method,maxRadius=Infinity){
  const [a,b,c]=points;
  if(method==='center')return {center:a};
  if(method==='center-edge'){
    const radius=bubbleDistance(a,b);
    if(!(radius>0))throw Error('圆心与边缘不能重合');
    return {center:a,radius};
  }
  const u={x:b.x-a.x,y:b.y-a.y},v={x:c.x-a.x,y:c.y-a.y};
  const uu=u.x*u.x+u.y*u.y,vv=v.x*v.x+v.y*v.y,det=u.x*v.y-u.y*v.x;
  const longest=Math.max(uu,vv,(u.x-v.x)**2+(u.y-v.y)**2);
  if(!longest||Math.abs(det)<longest*0.025)throw Error('圆周点共线或圆弧太短，请选择分散的可见圆周点');
  const center={x:a.x+(uu*v.y-vv*u.y)/(2*det),y:a.y+(vv*u.x-uu*v.x)/(2*det)};
  const radius=bubbleDistance(a,center);
  if(!finite(radius)||radius<=0||radius>maxRadius)throw Error('拟合圆尺寸异常，请核对圆周点');
  return {center,radius};
}

function bubblePlotArea(bounds){
  if(bounds?.length!==2)return null;
  const [a,b]=bounds;
  const area=Math.abs((a.x-b.x)*(a.y-b.y));
  return finite(area)&&area>0?area:null;
}
function bubbleSizeMapping(references){
  const [first,last]=references.filter(ref=>bubbleValue(ref?.value)&&finite(ref.radius)&&ref.radius>0);
  if(!first)throw Error('请测量至少一个参考气泡并填写已知大小');
  if(!last){
    if(first.value<=0)throw Error('单参考气泡的已知大小必须为正数');
    return {first};
  }
  if(Math.abs(first.radius-last.radius)<Math.max(0.5,Math.max(first.radius,last.radius)*0.001))
    throw Error('两个参考半径过于接近，请选尺寸差距更大的参考气泡');
  const slope=(last.value-first.value)/(last.radius**2-first.radius**2);
  const intercept=first.value-slope*first.radius**2;
  if(!finite(slope)||slope<=0||!finite(intercept))
    throw Error('参考气泡大小须随面积递增，请复核大小数值或圆周位置');
  return {slope,intercept,first,last};
}

function bubbleObservation(p,row,evidence){
  const out=Object.fromEntries(bubblePositionAxes(p).map(axis=>[axis,row[axis]]));
  if(evidence?.pixel)for(const axis of bubbleNumericAxes(p)){
    if(!finite(out[axis])&&p.axes[axis].calibrated){
      try{out[axis]=measureProjectAxis(p,axis,evidence.pixel[axis]);}
      catch{out[axis]=null;} // Axis validation reports invalid calibration separately.
    }
  }
  const field=bubbleField(p),radius=evidence?.bubbleRadius;
  if(p.bubble.mode==='relative'&&finite(radius)){
    const area=bubblePlotArea(p.bubble.calibration.bounds);
    if(area)out[field]=quantizeMeasurement(Math.PI*radius**2/area,{computed:true});
    else out.problem='请先标定有效的绘图区边界';
  }else if(bubbleValue(row[field]))out[field]=row[field];
  else if(p.bubble.mode==='calibrated'&&finite(radius)){
    try{
      const {slope,intercept,first,last}=bubbleSizeMapping(p.bubble.calibration.references);
      const raw=radius===first.radius?first.value:!last?first.value*(radius/first.radius)**2:
        radius===last.radius?last.value:slope*radius**2+intercept;
      if(!bubbleValue(raw))throw Error('参考气泡外推得到无效大小，请手动输入或重新校准');
      out[field]=quantizeMeasurement(raw,{percent:percentLabels(p,'size'),computed:true});
      if(last){
        const tolerance=8*Number.EPSILON*Math.max(radius,first.radius,last.radius);
        if(radius<Math.min(first.radius,last.radius)-tolerance||radius>Math.max(first.radius,last.radius)+tolerance)
          out.warning='大小超出参考气泡范围，已外推，请复核';
      }
    }catch(error){out.problem=error.message;}
  }
  if(bubbleColorActive(p)){
    out.color=row.color;
    if(!finite(row.color)&&evidence?.bubbleColor){
      const color=readColorSample(p,evidence.bubbleColor);
      out.color=color.value;out.colorProblem=color.warning;
    }
  }
  return out;
}

function validateBubbles(p,issue){
  const field=bubbleField(p);
  for(const axis of bubbleNominalAxes(p))
    if(!p.bubble.categories[axis].every(category=>bubbleLabel(category.name)))
      issue('error',axis.toUpperCase()+' 类别名称需要非空字符串');
  const validTitle=title=>typeof title==='string'||Array.isArray(title)&&title.every(part=>typeof part==='string');
  if(!validTitle(p.bubble.color.title))issue('error','色标标题需要文字');
  if(typeof p.bubble.title!=='string'&&!(Array.isArray(p.bubble.title)&&p.bubble.title.every(s=>typeof s==='string')))
    issue('error','大小指标名称需要文字');
  if(p.rows.length&&!p.rows.some(row=>!row._bubbleAbsent))issue('error','气泡图至少需要一条有效记录');
  for(const [i,row] of p.rows.entries()){
    if(row._bubbleAbsent)continue;
    const prefix=`第 ${i+1} 行：`,observed=bubbleObservation(p,row,p.evidence?.[i]);
    if(row.needs_review)issue('error',prefix+'气泡标记为 needs_review，请复核后确认或移除该记录');
    for(const axis of bubbleNumericAxes(p)){
      if(!finite(observed[axis])||p.axes[axis].type==='log'&&observed[axis]<=0)
        issue('error',prefix+axis.toUpperCase()+' 圆心坐标需为有效数值');
    }
    for(const axis of bubbleNominalAxes(p))
      if(!bubbleCategory(p,axis,row[bubbleAxisKey(axis)]))
        issue('error',prefix+'请选择 '+axis.toUpperCase()+' 类别');
    if(bubbleColorActive(p)&&(!finite(observed.color)||p.bubble.color.type==='log'&&observed.color<=0))
      issue('error',prefix+(observed.colorProblem||'请填写或测量有效颜色数值；对数色标要求正数'));
    if(!bubbleValue(observed[field]))issue('error',prefix+(observed.problem??'请填写或测量有效的气泡大小'));
    if(observed.warning)issue('warning',prefix+observed.warning);
  }
}

function checkBubbleProject(p){
  const b=p.bubble,c=b?.calibration;
  if(!['manual','calibrated','relative'].includes(b?.mode)||!Object.hasOwn(bubbleSteps,b?.method)||
      b.mode!=='manual'&&b.method==='center'||!Array.isArray(c?.bounds)||
      !Array.isArray(c?.references)||c.references.length!==2||bubbleKind(b.axisTypes)!==p.kind||
      !Object.values(b.axisTypes).every(type=>['nominal','quantitative'].includes(type))||
      Object.keys(b.axisTypes).some(axis=>!bubbleAxes.includes(axis))||
      !['none','series','continuous'].includes(b.color.mode)||!['linear','log'].includes(b.color.type)||
      !Array.isArray(b.color.calibration?.ramp)||!Array.isArray(b.color.calibration?.anchors)||
      !Array.isArray(b.color.calibration?.bounds))
    throw Error('气泡工程缺少有效的大小模式或测量配置');
}

function styleBubblePreview(spec,p){
  spec.mark={type:'point',filled:true,shape:'circle'};
  const size=spec.encoding.size;
  if(size.field==='size_relative'){
    // Vega's circle uses a diameter of sqrt(symbol size), so multiply area by 4 / π.
    spec.encoding.size={value:{expr:'datum.size_relative * width * height * 4 / PI'}};
  }else size.title??=null;
  for(const axis of bubbleAxes){
    const def=spec.encoding[axis];
    if(!def)continue;
    def.title??=null;
    if(def.type==='nominal'){
      def.scale??={};
      def.scale.domain??=def.sort??unique(spec.data.values.map(row=>row[def.field]));
      if(def.field!==axis&&def.axis?.labelExpr){
        const labels={...Object.fromEntries(def.scale.domain.map(key=>[key,key])),...bubbleAxisLabels(def.axis.labelExpr)};
        for(const row of spec.data.values)labels[row[def.field]]=row[axis];
        def.axis.labelExpr=JSON.stringify(labels)+'[datum.value]';
      }
    }
  }
  const color=spec.encoding.color;
  if(color?.type==='nominal'&&p&&isBubble(p)){
    const palette=new Map();
    bubbleSpec(p,(out,row)=>{
      palette.set(out[color.field],p.series.find(series=>series.key===identity(row))?.color??'#008b7e');
      return out;
    });
    color.scale={domain:[...palette.keys()],range:[...palette.values()]};
    color.legend=p.legend?{...color.legend,title:null}:null;
  }else if(color?.type==='quantitative'){
    color.title??=null;
    const ramp=p?.bubble?.color?.calibration?.ramp??[];
    if(ramp.length>1){
      const stride=Math.max(1,Math.floor(ramp.length/32));
      const stops=ramp.filter((_,i)=>i%stride===0||i===ramp.length-1).sort((a,b)=>a.value-b.value);
      const percent=percentLabels(p,'color');
      color.scale={...color.scale,zero:false,domain:stops.map(stop=>percent?shiftDecimal(stop.value,-2):stop.value),
        range:stops.map(stop=>colorHex(stop.rgb))};
    }
  }
  return spec;
}

const bubbleSteps={center:['圆心'],'center-edge':['圆心','边缘'],circumference:['圆周点 1','圆周点 2','圆周点 3']};
function bubbleComplete(index,value=bubbleObservation(p,p.rows[index],p.evidence?.[index])){
  return bubbleNumericAxes(p).every(axis=>finite(value[axis])&&
    (p.axes[axis].type!=='log'||value[axis]>0))&&
    bubbleNominalAxes(p).every(axis=>bubbleLabel(value[axis]))&&bubbleValue(value[bubbleField(p)])&&
    (!bubbleColorActive(p)||finite(value.color)&&(p.bubble.color.type!=='log'||value.color>0));
}
function bubbleTarget(point){
  const row=p.rows[selected],series=assist().series;
  const matches=(item,i)=>!item._bubbleAbsent&&(!bubbleUsesSeries(p)||identity(item)===series||
    item._bubbleSeed&&!bubbleRowEdited(item,p.evidence?.[i]));
  if(row&&matches(row,selected)&&(row.needs_review||p.evidence?.[selected]?.bubbleRetake||!bubbleComplete(selected)))return selected;
  const targets=bubbleNominalAxes(p).map(axis=>[bubbleAxisKey(axis),bubblePointCategory(p,axis,point)?.key])
    .filter(([,key])=>key);
  return p.rows.findIndex((item,i)=>matches(item,i)&&!item.needs_review&&!bubbleComplete(i)&&
    targets.every(([ref,key])=>!item[ref]||item[ref]===key));
}
function appendBubble(series=assist().series,positions={}){
  const index=p.rows.length;
  p.rows.push({...Object.fromEntries(bubblePositionAxes(p).map(axis=>[axis,null])),series:seriesName(p,series),
    _seriesKey:series,...positions});
  (p.evidence??=[])[index]={role:'transcribed',source:'manual_entry'};
  return index;
}
function fillBubbleCategoryRows(){
  const axes=bubbleNominalAxes(p);
  const groups=['y','x'].filter(axis=>axes.includes(axis)).map(axis=>p.bubble.categories[axis].map(category=>({
    [axis]:category.name,[bubbleAxisKey(axis)]:category.key
  })));
  if(!groups.length||groups.some(group=>!group.length))return;
  if(groups.reduce((count,group)=>count*group.length,1)>10000)
    throw Error('类别组合超过数据表的 10000 条记录上限');
  const key=row=>JSON.stringify(axes.map(axis=>row[bubbleAxisKey(axis)]));
  const existing=new Set(p.rows.map(key));
  const cells=groups.reduce((combinations,group)=>
    combinations.flatMap(positions=>group.map(category=>({...positions,...category}))),[{}]);
  const missing=cells.filter(positions=>!existing.has(key(positions)));
  if(p.rows.length+missing.length>10000)throw Error('自动建行将超过数据表的 10000 条记录上限');
  for(const positions of missing)appendBubble(assist().series,{...positions,_bubbleSeed:true});
}
function bubbleRowEdited(row,evidence){
  return row.needs_review||['x','y','size','size_relative','color'].some(k=>finite(row[k]))||
    evidence?.pixel||evidence?.bubblePoints?.length||evidence?.bubbleColor;
}
function advanceBubble(index){
  selected=-1;
  if(!bubbleNominalAxes(p).length)for(let offset=1;offset<=p.rows.length;offset++){
    const i=(index+offset)%p.rows.length;
    if(i!==index&&!p.rows[i]._bubbleAbsent&&!p.rows[i].needs_review&&!bubbleComplete(i)){
      selected=i;assist().series=identity(p.rows[i]);break;
    }
  }
  selectedHandle='pixel';
}
const bubbleMaxRadius=()=>Math.hypot(image.width,image.height)*2;

function setBubbleCenter(row,evidence,point){
  for(const axis of bubbleNumericAxes(p))pixelCalibration(point[axis],p.axes[axis]);
  Object.assign(row,bubbleMeasureCategories(p,row,point));
  for(const axis of bubbleNumericAxes(p)){row[axis]=null;clearMeasuredField(row,axis);}
  evidence.pixel={...point};
}

function findOrAppendBubble(point){
  const index=bubbleTarget(point);
  if(index>=0)return index;
  const targets=bubbleNominalAxes(p).map(axis=>[bubbleAxisKey(axis),bubblePointCategory(p,axis,point)?.key]);
  const matches=row=>targets.every(([ref,key])=>row[ref]===key);
  if(selected>=0&&p.rows[selected]?._bubbleAbsent||targets.length&&targets.every(([,key])=>key)&&
      p.rows.some(row=>row._bubbleAbsent&&matches(row))&&!p.rows.some(row=>!row._bubbleAbsent&&matches(row)))
    throw Error('该记录已标记为空，请先取消空缺或手动添加记录');
  if(p.kind==='bubble_n'&&!targets[0]?.[1])throw Error('已有类别已处理完毕。请选择类别或添加记录。');
  return appendBubble();
}

function prepareBubbleMeasurement(index){
  const row=p.rows[index],evidence=(p.evidence??=[])[index]??={};
  if(bubbleUsesSeries(p)&&row._bubbleSeed&&!bubbleRowEdited(row,evidence)){
    row._seriesKey=assist().series;
    row.series=seriesName(p,row._seriesKey);
  }
  return evidence;
}

function applyBubbleGeometry(index,geometry){
  const row=p.rows[index],evidence=p.evidence[index];
  setBubbleCenter(row,evidence,geometry.center);
  delete row.needs_review;
  Object.assign(evidence,{role:'observation',source:'pixel_measurement'});
  if(geometry.radius!==undefined)evidence.bubbleRadius=geometry.radius;
  else delete evidence.bubbleRadius;
  captureBubbleColor(row,evidence,geometry.center);
  selected=index;selectedHandle='pixel';
  if(bubbleComplete(index))advanceBubble(index);
}

function bubbleWillMatchPosition(){
  return bubbleNominalAxes(p).some(axis=>!p.bubble.targets[axis]&&bubbleCanMatchPosition(p,axis));
}

function recordBubblePoint(point){
  calibrated();
  change(()=>{
    const settings=p.bubble,fitCircle=settings.method==='circumference';
    const row=p.rows[selected];
    const hasSelected=row&&!row._bubbleAbsent&&(row.needs_review||
      p.evidence?.[selected]?.bubbleRetake||!bubbleComplete(selected));
    const matchFit=fitCircle&&!hasSelected&&bubbleWillMatchPosition();
    if(matchFit){
      // The first rim point can be closer to an adjacent category than the fitted center.
      const points=(settings.positionFitPoints??=[]);
      points.push(point);
      if(points.length<3)return;
      delete settings.positionFitPoints;
      let geometry;
      try{geometry=fitBubble(points,settings.method,bubbleMaxRadius());}
      catch(error){toast(error.message);return;}
      const index=findOrAppendBubble(geometry.center);
      prepareBubbleMeasurement(index);
      applyBubbleGeometry(index,geometry);
      return;
    }
    delete settings.positionFitPoints;
    const index=findOrAppendBubble(fitCircle?undefined:point);
    selected=index;selectedHandle='pixel';
    const target=p.rows[index],evidence=prepareBubbleMeasurement(index);
    const points=(evidence.bubblePoints??=[]);
    points.push(point);
    if(points.length<bubbleSteps[settings.method].length)return;
    delete evidence.bubblePoints;
    delete evidence.bubbleRetake;
    let geometry;
    try{geometry=fitBubble(points,settings.method,bubbleMaxRadius());}
    catch(error){target.needs_review=true;toast(error.message);return;}
    applyBubbleGeometry(index,geometry);
  });
}

function recordBubbleCalibration(point){
  const calibration=p.bubble.calibration,draft=calibration.capture;
  if(!draft)return;
  change(()=>{
    draft.points.push(point);
    if(draft.target==='bounds'){
      if(draft.points.length<2)return;
      if(!bubblePlotArea(draft.points)){draft.points.pop();toast('绘图区需有有效宽度和高度');return;}
      calibration.bounds=draft.points;
    }else{
      if(draft.points.length<bubbleSteps[p.bubble.method].length)return;
      let geometry;
      try{geometry=fitBubble(draft.points,p.bubble.method,bubbleMaxRadius());}
      catch(error){draft.points=[];toast(error.message);return;}
      Object.assign(calibration.references[draft.target],geometry,{points:draft.points});
    }
    delete calibration.capture;
    setTool('select');
  },{scope:'size'});
}

function syncBubbleControls(){
  const panel=$('bubbleControls');
  panel.hidden=!isBubble(p);
  if(panel.hidden)return;
  const settings=p.bubble,cal=settings.calibration,relative=settings.mode==='relative',manual=settings.mode==='manual';
  $('bubbleMode').value=settings.mode;
  options($('bubbleMethod'),[
    ...(manual?[['center','仅取圆心']]:[]),
    ['center-edge','圆心＋边缘'],['circumference','三点定圆']
  ],settings.method);
  $('bubbleSizeSemantics').hidden=relative;
  $('bubbleTitle').value=settings.title;
  $('bubblePercent').checked=percentLabels(p,'size');
  $('bubbleBounds').hidden=!relative;
  $('bubbleReferences').hidden=settings.mode!=='calibrated';
  const area=bubblePlotArea(cal.bounds);
  $('bubbleBoundsStatus').textContent=area?'绘图区面积 '+area.toPrecision(6)+' px²':'待标定绘图区';
  for(const [i,ref] of cal.references.entries()){
    $('bubbleRefValue'+i).value=ref.value??'';
    $('bubbleRefStatus'+i).textContent=ref.radius>0?'半径 '+ref.radius.toPrecision(5)+' px':'待测量';
  }
  let status='';
  if(settings.mode==='calibrated'){
    try{const result=bubbleSizeMapping(cal.references);status=result.last?'大小校准有效 · 双参考':
      '大小校准有效 · 单参考，默认气泡面积与数值成正比';}
    catch(error){status=error.message;}
  }
  $('bubbleScaleStatus').textContent=status;
  syncBubbleLayoutControls();
  syncBubbleColorControls();
  $('bubbleCount').value=p.rows.length;
  $('bubbleRetake').disabled=!p.rows[selected]||!!p.rows[selected]._bubbleAbsent;
  $('bubbleReview').disabled=!!p.rows[selected]?._bubbleAbsent;
  $('bubbleReview').textContent=p.rows[selected]?.needs_review?'清除当前复核标记':'标记需要复核';
  if(tool==='bubble-size'&&cal.capture){
    const {target,points}=cal.capture;
    $('hint').textContent=target==='bounds'?(points.length?'点击绘图区的对角':'点击绘图区的一个角'):
      '参考气泡 '+(target+1)+' · 取'+bubbleSteps[settings.method][points.length];
    return;
  }
  if(tool!=='point')return;
  const index=bubbleTarget(),points=settings.positionFitPoints??p.evidence?.[index]?.bubblePoints??[];
  const missingSize=manual&&index>=0&&p.evidence?.[index]?.pixel&&!bubbleValue(p.rows[index].size)&&!points.length;
  const match=(index<0||index!==selected)&&bubbleWillMatchPosition();
  const target=match?'按已标定位置匹配':index<0?'新气泡':`第 ${index+1} 条记录`;
  $('hint').textContent=missingSize?'请在表格填写当前气泡的大小。':'点击原图取'+bubbleSteps[settings.method][points.length]+' · '+target;
  $('targetTop').textContent=$('targetHint').textContent+=' · '+target;
}

function drawBubbleGuides(mark){
  const cal=p.bubble.calibration;
  drawBubbleColorGuides(mark);
  if(tool==='bubble-category'||tool==='point')for(const axis of bubbleNominalAxes(p)){
    for(const [i,category] of p.bubble.categories[axis].entries())if(finite(category.pixel)){
      const point=axis==='x'?{x:category.pixel,y:image.height-10}:{x:10,y:category.pixel};
      mark(point,'#168179',canvasCategoryLabel(category.name,axis.toUpperCase()+(i+1)));
    }
  }
  function circle(point,radius,color){
    if(!point||!finite(radius))return;
    ctx.strokeStyle=color;ctx.lineWidth=1.7/zoom;
    ctx.beginPath();ctx.arc(point.x,point.y,radius,0,Math.PI*2);ctx.stroke();
  }
  if(tool==='point')p.bubble.positionFitPoints?.forEach((point,i)=>mark(point,'#ffae00',String(i+1)));
  for(const [i,row] of p.rows.entries()){
    if(row._bubbleAbsent)continue;
    const evidence=p.evidence?.[i],color=row.needs_review?'#e85b35':p.series.find(s=>s.key===identity(row))?.color;
    circle(evidence?.pixel,evidence?.bubbleRadius,color||'#008b7e');
    evidence?.bubblePoints?.forEach((pt,j)=>mark(pt,'#ffae00',String(j+1)));
  }
  if(p.bubble.mode==='relative'&&bubblePlotArea(cal.bounds)){
    const [a,b]=cal.bounds;
    ctx.save();ctx.setLineDash([5/zoom,4/zoom]);ctx.strokeStyle='#168179';ctx.lineWidth=1.4/zoom;
    ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.restore();
  }
  if(tool!=='point'&&p.bubble.mode==='calibrated')cal.references.forEach((ref,i)=>{
    circle(ref.center,ref.radius,'#e85b35');mark(ref.center,'#e85b35','R'+(i+1));
    ref.points?.forEach((point,j)=>{
      if(point.x!==ref.center?.x||point.y!==ref.center?.y)mark(point,'#e85b35',`${i+1}.${j+1}`);
    });
  });
  if(tool==='bubble-size')cal.capture?.points.forEach((pt,i)=>mark(pt,'#ffae00',String(i+1)));
}
function cancelBubbleCapture(){
  if(tool==='bubble-color'){
    bubbleColorCapture=null;setTool('select');return true;
  }
  if(!isBubble(p))return false;
  if(tool==='bubble-size'){
    change(()=>{delete p.bubble.calibration.capture;setTool('select');},{scope:'size'});return true;
  }
  if(tool==='bubble-category'){
    calibrateChange(()=>{delete p.bubble.categoryCapture;setTool('select');});return true;
  }
  if(p.bubble.positionFitPoints?.length){
    change(()=>{delete p.bubble.positionFitPoints;setTool('select');});return true;
  }
  const evidence=p.evidence?.[bubbleTarget()];
  if(!evidence?.bubblePoints?.length)return false;
  change(()=>{delete evidence.bubblePoints;delete evidence.bubbleRetake;setTool('select');});
  return true;
}

function editBubbleCell(index,key,input){
  if(bubbleNominalAxes(p).includes(key)){
    change(()=>{
      const row=p.rows[index],category=bubbleCategory(p,key,input.value);
      row[bubbleAxisKey(key)]=category?.key;
      row[key]=category?.name??null;
    });
    return;
  }
  const raw=input.value.trim(),percent=key==='size_relative'?null:printedPercent(raw);
  const value=raw===''?null:percent??Number(raw);
  if(value!==null&&(!finite(value)||key.startsWith('size')&&value<0)){
    toast('请输入有效数值，大小须为非负数');table();return;
  }
  change(()=>{
    const row=p.rows[index],complete=bubbleComplete(index);
    row[key]=value;
    if(key==='x'||key==='y')recordTablePercent(row,key,percent!==null?key:undefined);
    else clearMeasuredField(row,key);
    if(percent!==null&&['size','color'].includes(key)){
      (p.percentLabels??={})[key]=true;
      if(key==='size')p.bubble.legend=true;
    }
    if(!row.needs_review&&!complete&&bubbleComplete(index)&&selected===index)advanceBubble(index);
  });
}

function bindBubbleTools(){
  function changeSetup(fn){
    change(()=>{
      fn();
      delete p.bubble.positionFitPoints;
      for(const evidence of p.evidence??[])if(evidence)delete evidence.bubblePoints;
      if(tool==='bubble-size')setTool('select');
    });
  }
  bindBubbleLayoutTools();
  bindBubbleColorTools();
  $('bubbleMode').onchange=()=>{
    const mode=$('bubbleMode').value;
    changeSetup(()=>{
      p.bubble.mode=mode;
      if(mode!=='manual'&&p.bubble.method==='center')p.bubble.method='center-edge';
    });
  };
  $('bubbleMethod').onchange=()=>changeSetup(()=>{p.bubble.method=$('bubbleMethod').value;});
  $('bubbleTitle').onchange=()=>change(()=>{p.bubble.title=$('bubbleTitle').value;});
  $('bubblePercent').onchange=()=>change(()=>{
    (p.percentLabels??={}).size=$('bubblePercent').checked;
    if(p.percentLabels.size)p.bubble.legend=true;
  });
  $('bubbleSetCount').onclick=()=>{
    const count=$('bubbleCount').valueAsNumber;
    if(!Number.isSafeInteger(count)||count<1||count>10000){toast('记录数须为 1 至 10000 的整数');return;}
    if(count<p.rows.length&&!confirm('缩减记录数将删除末尾记录及其测量证据。继续？'))return;
    change(()=>{
      const series=assist().series;
      while(p.rows.length<count)appendBubble(series);
      p.rows.splice(count);p.evidence?.splice(count);
      if(selected>=count)selected=-1;
    });
  };
  function capture(target){
    if(!image){toast('请先添加原图');return;}
    change(()=>{
      p.bubble.calibration.capture={target,points:[]};
      setTool('bubble-size');
    },{scope:'size'});
    canvas.focus({preventScroll:true});
  }
  $('bubblePickBounds').onclick=()=>capture('bounds');
  for(let i=0;i<2;i++){
    $('bubbleRefPick'+i).onclick=()=>capture(i);
    $('bubbleRefClear'+i).onclick=()=>change(()=>{
      p.bubble.calibration.references[i]={};
      if(p.bubble.calibration.capture?.target===i){delete p.bubble.calibration.capture;setTool('select');}
    },{scope:'size'});
    const input=$('bubbleRefValue'+i);
    input.onchange=()=>{
      const raw=input.value.trim(),percent=printedPercent(raw),value=raw===''?null:percent??Number(raw);
      if(value!==null&&!bubbleValue(value)){toast('参考大小须为非负数');syncBubbleControls();return;}
      change(()=>{
        p.bubble.calibration.references[i].value=value;
        if(percent!==null){(p.percentLabels??={}).size=true;p.bubble.legend=true;}
      },{scope:'size'});
    };
  }
  $('bubbleRetake').onclick=()=>{
    if(!p.rows[selected])return;
    change(()=>{
      (p.evidence??=[])[selected]??={};
      p.evidence[selected].bubbleRetake=true;
      delete p.evidence[selected].bubblePoints;
      assist().series=identity(p.rows[selected]);
      setTool('point');
    });
  };
  $('bubbleReview').onclick=()=>{
    change(()=>{
      const index=selected>=0?selected:bubbleTarget();
      const i=index>=0?index:appendBubble(),row=p.rows[i],evidence=p.evidence?.[i];
      selected=i;
      if(row.needs_review)delete row.needs_review;
      else{
        row.needs_review=true;
        if(evidence){delete evidence.bubblePoints;delete evidence.bubbleRetake;}
        advanceBubble(i);
      }
    });
  };
}

let bubbleColorCapture=null;
const bubbleAxisLabel=axis=>axis.toUpperCase()+' 轴';

function syncBubbleForm(){
  $('bubblePositionSetup').hidden=!isBubble(p);
  if(!isBubble(p))return;
  const nominal=bubbleNominalAxes(p);
  $('bubbleOrientationLabel').hidden=!['bubble_n','bubble_nq'].includes(p.kind);
  $('bubbleOrientation').value=nominal[0]??'x';
  for(const axis of bubbleAxes){
    $(axis+'Title').closest('label').hidden=!bubblePositionAxes(p).includes(axis);
    $('bubbleCategorySetup'+axis).hidden=!nominal.includes(axis);
    $('bubbleCategoryNames'+axis).value=p.bubble.categories[axis].map(category=>category.name).join('\n');
  }
  $('seriesSection').hidden=$('activeSeries').closest('label').hidden=!bubbleUsesSeries(p);
  $('legend').closest('label').hidden=!bubbleUsesSeries(p);
  $('calibrationPanel').hidden=!bubbleNumericAxes(p).length;
  document.querySelector('[data-tool="calibrate"]').hidden=!bubbleNumericAxes(p).length;
  $('tableNote').textContent=p.kind==='bubble_n'?'默认按类别顺序标注，可手动选择类别。使用行首箭头调整记录顺序，无气泡的行可标记为空。':
    '应用类别名称后生成待标注记录。无气泡的行可标记为空；使用行首箭头调整记录顺序。';
}

function bubbleCategoryCell(project,row,index,axis){
  const selected=row[bubbleAxisKey(axis)];
  return `<td><select data-i="${index}" data-key="${axis}" aria-label="第 ${index+1} 行 ${axis.toUpperCase()} 类别"${row._bubbleAbsent?' disabled':''}>
    <option value="">请选择类别</option>${project.bubble.categories[axis].map((category,j)=>
    `<option value="${esc(category.key)}"${selected===category.key?' selected':''}>${esc(category.name)}（${j+1}）</option>`).join('')}</select></td>`;
}

function syncBubbleLayoutControls(){
  const capture=p.bubble.categoryCapture;
  const matching=p.bubble.matchCalibratedPosition;
  $('bubbleMatchPositionLabel').hidden=!['bubble_nq','bubble_nn'].includes(p.kind);
  $('bubbleMatchPosition').checked=!!matching;
  for(const axis of bubbleAxes){
    const visible=bubbleNominalAxes(p).includes(axis),panel=$('bubbleCategoryControls'+axis);
    panel.hidden=!visible;
    if(!visible)continue;
    const categories=p.bubble.categories[axis],target=bubbleCategory(p,axis,p.bubble.targets[axis]);
    const list=categories.map((category,i)=>[category.key,`${category.name}（${i+1}）${finite(category.pixel)?' ✓':''}`]);
    options($('bubbleCategoryTarget'+axis),[['',bubbleCanMatchPosition(p,axis)?'按已标定位置匹配':'按记录顺序'],...list],
      capture?.axis===axis&&tool==='bubble-category'?capture.keys[0]:target?.key??'');
    $('bubbleCategoryPick'+axis).hidden=$('bubbleCategoryRun'+axis).hidden=p.kind==='bubble_n';
    $('bubbleCategoryPick'+axis).disabled=!target;
    $('bubbleCategoryRun'+axis).disabled=!categories.length;
    $('bubbleCategoryUp'+axis).disabled=!target||target===categories[0];
    $('bubbleCategoryDown'+axis).disabled=!target||target===categories.at(-1);
  }
  if(tool==='bubble-category'&&capture){
    const {axis,keys,continuous}=capture;
    const category=bubbleCategory(p,axis,keys[0]);
    if(category)$('hint').textContent=`点击 ${bubbleAxisLabel(axis)}「${category.name}」的原图刻度位置`+
      (continuous?` · ${axis==='x'?'从左到右':'从上到下'} · 剩余 ${keys.length} 项`:'');
  }
}

function recordBubbleCategory(point){
  const capture=p.bubble.categoryCapture;
  if(!capture)return;
  const {axis,keys,continuous}=capture,key=keys[0],category=bubbleCategory(p,axis,key);
  if(!category)return;
  calibrateChange(()=>{
    const position=point[axis],categories=p.bubble.categories[axis];
    const earlier=categories.slice(0,categories.indexOf(category)).filter(item=>finite(item.pixel));
    if(continuous&&earlier.length&&position<earlier.at(-1).pixel+1)
      throw Error(axis==='x'?'请从左到右沿 X 轴依次标定':'请从上到下沿 Y 轴依次标定');
    if(categories.some(other=>other!==category&&!keys.slice(1).includes(other.key)&&
        finite(other.pixel)&&Math.abs(other.pixel-position)<1))
      throw Error('两个类别的位置至少相隔一个原图像素');
    category.pixel=position;
    keys.shift();
    if(!keys.length){delete p.bubble.categoryCapture;setTool('select');}
  });
}

function bubbleRowStateCell(row,index,observation){
  const state=row._bubbleAbsent?'已标记为空':row.needs_review?'待复核':bubbleComplete(index,observation)?'已完成标注':'尚未标注';
  const action=row._bubbleAbsent?'取消空缺':'标记为空';
  return `<td><span>${state}</span> <button type="button" class="small" data-bubble-absent="${index}"
    aria-label="第 ${index+1} 行 ${action}">${action}</button></td>`;
}

function bubbleRowOrderButtons(index){
  return [[-1,'上移','↑'],[1,'下移','↓']].map(([delta,label,arrow])=>
    `<button type="button" class="small" data-bubble-move="${delta}" data-index="${index}"
      aria-label="${label}第 ${index+1} 行"${p.rows[index+delta]?'':' disabled'}>${arrow}</button> `).join('');
}

function bindBubbleLayoutTools(){
  $('bubbleMatchPosition').onchange=()=>change(()=>{
    p.bubble.matchCalibratedPosition=$('bubbleMatchPosition').checked;
    delete p.bubble.positionFitPoints;
  });
  $('tableBody').addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!isBubble(p)||!button)return;
    const {bubbleAbsent,bubbleMove,index}=button.dataset;
    if(bubbleAbsent!==undefined)change(()=>{
      const row=p.rows[+bubbleAbsent];
      if(row._bubbleAbsent)delete row._bubbleAbsent;
      else{row._bubbleAbsent=true;if(selected===+bubbleAbsent)selected=-1;}
    });
    if(bubbleMove!==undefined){
      const i=Number(index),j=i+Number(bubbleMove);
      if(!p.rows[j])return;
      change(()=>{
        [p.rows[i],p.rows[j]]=[p.rows[j],p.rows[i]];
        p.evidence??=[];
        [p.evidence[i],p.evidence[j]]=[p.evidence[j]??{},p.evidence[i]??{}];
        p.bubble.manualRowOrder=true;
        selected=j;
      });
    }
  });
  $('bubbleOrientation').onchange=()=>{
    const nominal=$('bubbleOrientation').value;
    if(bubbleAxisType(p,nominal)==='nominal')return;
    change(()=>{
      const settings=p.bubble;
      const next={};
      for(const axis of bubblePositionAxes(p))next[axis==='x'?'y':'x']=bubbleAxisType(p,axis);
      settings.axisTypes=next;
      [settings.categories.x,settings.categories.y]=[settings.categories.y,settings.categories.x];
      [settings.targets.x,settings.targets.y]=[settings.targets.y,settings.targets.x];
      [p.xTitle,p.yTitle]=[p.yTitle,p.xTitle];
      for(const axis of bubbleAxes){
        for(const category of settings.categories[axis])delete category.pixel;
        const scale=p.axes[axis];
        scale.calibrated=false;scale.reverse=false;
        delete scale.point1;delete scale.point2;
      }
      [p.axes.x.type,p.axes.y.type]=[p.axes.y.type,p.axes.x.type];
      for(const flags of [p.percentLabels,p.percentGuides])if(flags)[flags.x,flags.y]=[flags.y,flags.x];
      for(const row of p.rows){
        [row.x,row.y]=[row.y,row.x];
        [row._bubbleX,row._bubbleY]=[row._bubbleY,row._bubbleX];
        for(const flags of [row._exactFractions,row._percentData])if(flags){
          [flags.x,flags.y]=[flags.y,flags.x];
          for(const axis of bubbleAxes)if(!flags[axis])delete flags[axis];
        }
        for(const axis of bubbleAxes){
          if(!bubbleAxisType(p,axis))delete row[axis];
          if(row._percentData?.[axis])row._percentData[axis]=axis;
        }
      }
      delete p.bubble.categoryCapture;
      delete p.bubble.positionFitPoints;
      setTool('select');
    },{form:true});
  };
  for(const axis of bubbleAxes){
    $('bubbleApplyCategories'+axis).onclick=()=>{
      const names=parseObjectNames($('bubbleCategoryNames'+axis).value);
      if(!names.length){toast('请至少输入一个类别');return;}
      const categories=p.bubble.categories[axis],ref=bubbleAxisKey(axis);
      const removed=new Set(categories.slice(names.length).map(category=>category.key));
      const targets=p.rows.map((row,i)=>({row,evidence:p.evidence?.[i]}));
      const discard=({row,evidence})=>removed.has(row[ref])&&row._bubbleSeed&&!bubbleRowEdited(row,evidence);
      if(targets.some(entry=>removed.has(entry.row[ref])&&!discard(entry))&&
          !confirm('这些类别已用于标注。移除类别，并保留对应记录以重新分配？'))return;
      change(()=>{
        p.bubble.categories[axis]=names.map((name,i)=>({...categories[i],name,key:categories[i]?.key??newKey('category')}));
        if(removed.size){
          const retained=targets.filter(entry=>!discard(entry));
          p.rows=retained.map(entry=>entry.row);
          p.evidence=retained.map(entry=>entry.evidence??{});
          for(const row of p.rows)if(removed.has(row[ref])){delete row[ref];row[axis]=null;}
          if(removed.has(p.bubble.targets[axis]))delete p.bubble.targets[axis];
          selected=-1;
        }
        if(p.bubble.categoryCapture?.axis===axis){delete p.bubble.categoryCapture;setTool('select');}
        resolveBubbleCategories(p);
        fillBubbleCategoryRows();
      },{form:true});
    };
    $('bubbleCategoryTarget'+axis).onchange=()=>{
      const value=$('bubbleCategoryTarget'+axis).value;
      if(tool==='bubble-category'){
        calibrateChange(()=>{delete p.bubble.categoryCapture;setTool('select');});
      }
      p.bubble.targets[axis]=value;
      delete p.bubble.positionFitPoints;
      selected=-1;
      refresh();
    };
    for(const [id,delta] of [['Up',-1],['Down',1]])$('bubbleCategory'+id+axis).onclick=()=>change(()=>{
      const categories=p.bubble.categories[axis],i=categories.findIndex(category=>category.key===p.bubble.targets[axis]);
      const j=i+delta;
      if(i>=0&&categories[j])[categories[i],categories[j]]=[categories[j],categories[i]];
    },{form:true});
    function start(continuous){
      if(!image){toast('请先添加原图');return;}
      const categories=p.bubble.categories[axis];
      const keys=continuous?categories.map(category=>category.key):[p.bubble.targets[axis]];
      if(!keys[0])return;
      calibrateChange(()=>{
        p.bubble.categoryCapture={axis,keys,continuous};
        if(continuous)delete p.bubble.targets[axis];
        setTool('bubble-category');
      });
      canvas.focus({preventScroll:true});
    }
    $('bubbleCategoryPick'+axis).onclick=()=>start(false);
    $('bubbleCategoryRun'+axis).onclick=()=>start(true);
  }
}

function sampleBubbleColor(read,center,radius,manual=false){
  const spread=manual||!finite(radius)||radius<3?0:Math.min(10,radius*.4);
  const points=[center];
  if(spread)for(const proportion of [.5,1])for(let i=0;i<8;i++){
    const angle=i*Math.PI/4,r=spread*proportion;
    points.push({x:center.x+Math.cos(angle)*r,y:center.y+Math.sin(angle)*r});
  }
  const sample=sampleColorRegion(read,points);
  return {...sample,center,spread,manual};
}

function captureBubbleColor(row,evidence,center,manual=false){
  if(!bubbleColorActive(p)||!image||!manual&&(finite(row.color)||evidence.bubbleColor?.manual))return;
  evidence.bubbleColor=sampleBubbleColor(imagePixelReader(image),center,evidence.bubbleRadius,manual);
}

function updateBubbleColorRamp(){
  const settings=continuousColorSettings(p),cal=settings.calibration;
  cal.ramp=[];
  delete cal.problem;
  try{
    if(!image)throw Error('请先添加原图');
    cal.ramp=buildColorRamp(imagePixelReader(image),cal.bounds,cal.anchors,settings.type);
  }catch(error){cal.problem=error.message;}
}

function recordBubbleColorClick(point){
  if(!bubbleColorCapture)return;
  const {target,index}=bubbleColorCapture,cal=continuousColorSettings(p).calibration;
  if(target==='sample'){
    change(()=>{
      const row=p.rows[index],evidence=(p.evidence??=[])[index]??={};
      delete row.color;clearMeasuredField(row,'color');
      if(barColorActive(p))captureBarColor(row,evidence,point,true);
      else captureBubbleColor(row,evidence,point,true);
      bubbleColorCapture=null;setTool('select');
    });
    return;
  }
  if(target==='bounds'&&!bubbleColorCapture.start){
    bubbleColorCapture.start=point;syncBubbleColorControls();draw();
    return;
  }
  const bounds=target==='bounds'?[bubbleColorCapture.start,point]:cal.bounds;
  const geometry=colorStripGeometry(bounds);
  if(target!=='bounds'&&bubbleAxes.some(axis=>point[axis]<geometry[axis][0]||point[axis]>=geometry[axis][1]))
    throw Error('请在已框选色条内部点击参考位置');
  change(()=>{
    if(target==='bounds'){cal.bounds=bounds;cal.anchors=cal.anchors.map(({value})=>({value}));}
    else cal.anchors[target].point=point;
    updateBubbleColorRamp();
    bubbleColorCapture=null;setTool('select');
  },{scope:'color'});
}

function finishColorBox(event){
  if(tool!=='bubble-color'||bubbleColorCapture?.target!=='bounds'||!bubbleColorCapture.start||!image)return;
  const point=coords(event);
  if(bubbleDistance(bubbleColorCapture.start,point)<3)return;
  try{recordBubbleColorClick(point);}catch(error){toast(error.message);}
}

function drawBubbleColorGuides(mark){
  if(tool==='point'||!barColorActive(p)&&!bubbleColorActive(p))return;
  const {bounds,anchors}=continuousColorSettings(p).calibration;
  const start=tool==='bubble-color'?bubbleColorCapture?.start:null;
  const [a,b]=start&&hover?[start,hover]:bounds;
  if(a&&b){
    ctx.save();ctx.strokeStyle='#168179';ctx.lineWidth=1.5/zoom;
    ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);ctx.restore();
  }
  if(start)mark(start,'#168179','色条');
  anchors.forEach((anchor,i)=>mark(anchor.point,'#e85b35','色'+(i+1)));
}

function syncBubbleColorControls(){
  const bar=barColorActive(p),active=bar||bubbleColorActive(p),settings=continuousColorSettings(p),cal=settings.calibration;
  if(!bar)$('bubbleColorMode').value=settings.mode;
  $('bubbleColorRetake').textContent=bar?'重取选中柱子颜色':'重取选中气泡颜色';
  $('bubbleColorCalibration').hidden=!active;
  if(!active)return;
  $('bubbleColorTitle').value=settings.title;
  $('bubbleColorScale').value=settings.type;
  $('bubbleColorPercent').checked=percentLabels(p,'color');
  $('bubbleColorRetake').disabled=!p.rows[selected]||!!p.rows[selected]._bubbleAbsent;
  const used=cal.anchors.filter(anchor=>anchor.point&&finite(anchor.value)).length;
  const pending=cal.anchors.length-used;
  $('bubbleColorStatus').textContent=cal.ramp.length?
    `色标已校准 · ${used} 个参考点 · ${cal.ramp.length} 个采样位置`+(pending?` · ${pending} 个参考点待补全`:''):
    cal.problem??'框选完整色条后，在条内选取至少两个已知数值位置。';
  const list=$('bubbleColorReferences');
  if(list.childElementCount!==cal.anchors.length)list.innerHTML=cal.anchors.map((_,i)=>`<div class="assist-controls">
    <button id="bubbleColorPick${i}" data-color-pick="${i}" type="button">定位参考 ${i+1}</button>
    <label>参考 ${i+1} 数值<input id="bubbleColorValue${i}" data-color-value="${i}" inputmode="decimal"></label>
    <small id="bubbleColorAnchor${i}"></small>
    ${cal.anchors.length>2?`<button type="button" class="small" data-color-remove="${i}">删除参考 ${i+1}</button>`:''}
  </div>`).join('');
  for(const [i,anchor] of cal.anchors.entries()){
    const field=$('bubbleColorValue'+i);
    if(document.activeElement!==field)field.value=anchor.value??'';
    $('bubbleColorPick'+i).disabled=cal.bounds.length!==2;
    $('bubbleColorAnchor'+i).textContent=anchor.point?
      `(${anchor.point.x.toFixed(1)}, ${anchor.point.y.toFixed(1)}) px`:'待定位';
  }
  const evidence=p.evidence??[];
  const key=bar?'barColor':'bubbleColor';
  const index=evidence[selected]?.[key]||bar&&p.rows[selected]?selected:evidence.findLastIndex(entry=>entry?.[key]);
  const sample=evidence[index]?.[key],record=p.rows[index];
  const matched=sample?readColorSample(p,sample):null;
  const swatch=rgb=>{
    const hex=colorHex(rgb);
    return hex?`<span aria-hidden="true" style="display:inline-block;width:1em;height:1em;border:1px solid #8c98a1;background:${hex}"></span> ${hex}`:'—';
  };
  const position=matched?.match?.pixel,value=finite(record?.color)?record.color:matched?.estimate;
  $('bubbleColorReading').innerHTML=sample?`第 ${index+1} 行 · 原图 ${swatch(sample.rgb)} · 色条 ${swatch(matched?.match?.rgb)}${
    position?` · (${position.x}, ${position.y}) px`:''}${
    bar&&finite(matched?.distance)?` · ΔE76 ${matched.distance.toFixed(1)}`:''} · 数值 ${esc(value??'—')}${
    finite(value)&&percentLabels(p,'color')?'%':''}${finite(record?.color)?'（手填）':''}${
    matched?.warning&&!finite(record?.color)?' · 待复核 · '+esc(matched.warning):''}`:'';
  if(bar&&record&&!sample)$('bubbleColorReading').textContent=finite(record.color)?
    `第 ${index+1} 行 · ${record.color}（手填）`:`第 ${index+1} 行 · 待补充，请重新取色或手填`;
  if(tool==='bubble-color'&&bubbleColorCapture){
    const {target,start}=bubbleColorCapture;
    $('hint').textContent=target==='bounds'?(start?'拖到或点击色条的另一角。':'拖框选择色条内部，排除边框与文字。'):
      target==='sample'?(bar?'点击选中柱子内未被遮挡的位置。':'点击选中气泡内未被遮挡的颜色位置。'):'点击色条内第 '+(target+1)+' 个已知数值的位置。';
  }
}

function bindBubbleColorTools(){
  $('bubbleColorMode').onchange=()=>{
    const mode=$('bubbleColorMode').value;
    change(()=>{
      p.bubble.color.mode=mode;
      if(mode==='series')p.legend=true;
      if(mode==='continuous'&&image)for(const [i,evidence] of (p.evidence??[]).entries()){
        if(evidence?.pixel&&!evidence.bubbleColor)captureBubbleColor(p.rows[i],evidence,evidence.pixel);
      }
      if(tool==='bubble-color'){bubbleColorCapture=null;setTool('select');}
    },{form:true});
  };
  $('bubbleColorTitle').onchange=()=>change(()=>{continuousColorSettings(p).title=$('bubbleColorTitle').value;});
  $('bubbleColorScale').onchange=()=>change(()=>{
    continuousColorSettings(p).type=$('bubbleColorScale').value;
    updateBubbleColorRamp();
  },{scope:'color'});
  $('bubbleColorPercent').onchange=()=>change(()=>{
    (p.percentLabels??={}).color=$('bubbleColorPercent').checked;
  },{scope:'color'});
  function pick(target){
    if(!image){toast('请先添加原图');return;}
    bubbleColorCapture={target,index:selected};
    setTool('bubble-color');canvas.focus({preventScroll:true});
  }
  $('bubbleColorBox').onclick=()=>pick('bounds');
  $('bubbleColorRetake').onclick=()=>{if(p.rows[selected])pick('sample');};
  $('bubbleColorAddReference').onclick=()=>change(()=>{
    continuousColorSettings(p).calibration.anchors.push({});
  },{scope:'color'});
  const list=$('bubbleColorReferences');
  list.onclick=event=>{
    const {colorPick,colorRemove}=event.target.dataset;
    if(colorPick!==undefined){pick(+colorPick);return;}
    if(colorRemove===undefined)return;
    change(()=>{
      const anchors=continuousColorSettings(p).calibration.anchors;
      if(anchors.length<=2)return;
      anchors.splice(+colorRemove,1);
      if(typeof bubbleColorCapture?.target==='number'){
        bubbleColorCapture=null;
        setTool('select');
      }
      updateBubbleColorRamp();
    },{scope:'color'});
  };
  list.onchange=event=>{
    const index=event.target.dataset.colorValue;
    if(index===undefined)return;
    const field=event.target,raw=field.value.trim(),percent=printedPercent(raw);
    const value=raw===''?null:percent??Number(raw);
    const anchor=continuousColorSettings(p).calibration.anchors[+index];
    if(value!==null&&!finite(value)){toast('请输入有效参考数值');field.value=anchor.value??'';return;}
    change(()=>{
      anchor.value=value;
      if(percent!==null)(p.percentLabels??={}).color=true;
      updateBubbleColorRamp();
    },{scope:'color'});
    field.value=value??'';
  };
}
