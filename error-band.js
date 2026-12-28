const bandFields=['y','upper','lower'];
const bandNames={_barSide:'误差形式',y:'中心值 y',upper:'上界 upper',lower:'下界 lower'};
const bandFilter='isValid(datum.upper) && isValid(datum.lower)';

const sideLabels={both:'双侧',upper:'仅上侧',lower:'仅下侧',none:'无误差棒'};
const barSide=row=>row._barSide??'both';
function requiredBounds(project,row){
  if(!row||!seriesLineError(project,identity(row)))return [];
  if(!hasLineBars(project)||barSide(row)==='both')return ['upper','lower'];
  return barSide(row)==='none'?[]:[barSide(row)];
}
function syncLineBounds(project){
  for(const row of project.rows){
    if(!seriesLineError(project,identity(row)))continue;
    const side=barSide(row);
    if(side==='none'){delete row.lower;delete row.upper;}
    if(side==='upper')row.lower=row.y;
    if(side==='lower')row.upper=row.y;
  }
}
function linePointDone(project,row){
  return finite(row?.y)&&(project.errorFlow==='centers'||
    requiredBounds(project,row).every(field=>finite(row[field])));
}

function validateLineErrors(project,issue){
  const positions=smoothCategoryPositions(project),paths=new Map();
  const bars=hasLineBars(project);
  if(bars&&project.series.some(series=>series.errorBand))issue('error','同一张图不能同时使用误差棒和误差带');
  if(!bars&&!project.rows.some(row=>seriesLineError(project,identity(row))))
    issue('error','请为启用误差带的系列添加采样记录');
  for(const [index,row] of project.rows.entries()){
    const key=identity(row),prefix='第 '+(index+1)+' 行：';
    if(requiredBounds(project,row).length){
      if(!finite(row.lower)||!finite(row.upper))issue('error',prefix+(bars?'请补充误差棒所需的边界':'请填写完整的误差带上下界'));
      else if(finite(row.y)&&row.lower<=row.upper){
        const round=value=>quantizeMeasurement(value,{percent:percentLabels(project,measurementAxis(project,key)),computed:true});
        if(round(row.y)<round(row.lower)||round(row.y)>round(row.upper))
          issue('warning',prefix+'中心值超出误差区间，请核对原图和舍入误差');
      }
    }
    if(bars||freeSmoothRow(project,row))continue;
    if(!paths.has(key))paths.set(key,[]);
    paths.get(key).push(row);
  }
  for(const path of paths.values()){
    if(path.every(row=>finite(row.path_order)))path.sort((left,right)=>left.path_order-right.path_order);
    let previous,direction=0;
    for(const row of path){
      let position;
      try{position=smoothRowPosition(project,row,positions);}catch{continue;}
      if(!finite(position))continue;
      const step=Math.sign(position-previous);
      if(step&&direction&&step!==direction){
        issue('error','误差带暂不支持 X 方向回走，请核对 '+row.series+' 的采样顺序');
        break;
      }
      if(step)direction=step;
      previous=position;
    }
  }
}

function makeLineErrorSpec(project,observation){
  const spec=unitSpec(project,(row,source)=>{
    if(requiredBounds(project,source).length){
      row.lower=source.lower;
      row.upper=source.upper;
    }else{delete row.lower;delete row.upper;}
    return observation(orderRow(row),source);
  });
  const bars=hasLineBars(project);
  if(hasSeriesAxes(project)){
    if(!spec.layer.some(b=>(b.data??spec.data).values.some(r=>finite(r.lower))))return spec;
    for(const branch of spec.layer){
      const rows=(branch.data??spec.data).values;
      if(!rows.some(row=>finite(row.lower)))continue;
      const line={mark:branch.mark};
      delete branch.mark;
      const interval=bars?{mark:{type:'errorbar'},encoding:{y:{field:'lower',type:'quantitative'},y2:{field:'upper'}}}:
        {mark:{...line.mark,type:'area'},encoding:{y:{field:'upper',type:'quantitative',stack:null},y2:{field:'lower'}}};
      delete interval.mark.point;
      branch.layer=bars?[line,interval]:[interval,line];
    }
    return spec;
  }
  if(bars&&!spec.data.values.some(row=>finite(row.lower)))return spec;
  const {y,...shared}=spec.encoding;
  const curve=isSmoothLine(project)?{interpolate:'monotone'}:{};
  const order=spec.mark.order===false?{order:false}:{};
  spec.encoding=shared;
  spec.layer=bars?[
    {mark:{type:'line',...curve,...order},encoding:{y}},
    {mark:{type:'errorbar'},encoding:{y:{field:'lower',type:'quantitative'},y2:{field:'upper'}}}
  ]:[
    {mark:{type:'area',...curve,...order},
      encoding:{y:{...y,field:'upper',stack:null},y2:{field:'lower'}}},
    {mark:{type:'line',...curve,...order,...(spec.mark.point?{point:true}:{})},
      encoding:{y:{field:'y',type:'quantitative'}}}
  ];
  delete spec.mark;
  return spec;
}

function importLineErrorSpec(spec,flags){
  const bars=lineBarGT(spec),line=spec.layer[bars?0:1],interval=spec.layer[bars?1:0];
  if(spec.transform||line.transform||interval.data||line.data||spec.resolve?.scale?.y==='independent'||
     interval.transform&&(bars||interval.transform.length!==1||interval.transform[0].filter!==bandFilter)||
     !bars&&(interval.mark.interpolate??'linear')!==(line.mark.interpolate??'linear')||
     !['linear','monotone'].includes(line.mark.interpolate??'linear')||
     interval.encoding.y.stack!=null||interval.encoding.y.aggregate||line.encoding.y.aggregate||
     interval.encoding.x||interval.encoding.x2||interval.encoding.y2.aggregate)
    throw Error('折线和误差区间须共享采样记录、X 轴和单个 Y 轴');
  const center=copy(spec);
  delete center.layer;
  center.mark={type:'line',...(line.mark.interpolate?{interpolate:line.mark.interpolate}:{})};
  const {stack,...axis}=interval.encoding.y;
  center.encoding.y={...axis,...line.encoding.y};
  for(const row of center.data.values){delete row.lower;delete row.upper;}
  if(!smoothGT(center))center.mark.order=false;
  const project=baseImport(center,undefined,flags);
  const enabled=new Set();
  project.rows.forEach((row,index)=>{
    const source=spec.data.values[index];
    if(!('lower' in source||'upper' in source)){
      if(bars)row._barSide='none';
      return;
    }
    if(bars&&(!finite(source.lower)||!finite(source.upper)))throw Error('误差棒记录需要完整的 lower 和 upper');
    if(bars)row._barSide=source.lower===source.upper?'both':
      source.lower===source.y?'upper':source.upper===source.y?'lower':'both';
    row.lower=source.lower;
    row.upper=source.upper;
    enabled.add(identity(row));
  });
  if(!enabled.size&&!bars)throw Error('缺少误差带上下界');
  for(const series of project.series)series[bars?'errorBar':'errorBand']=enabled.has(series.key);
  return project;
}

function bandTableSpec(spec){
  const table=copy(spec);
  for(const channel of [table.encoding.x,table.encoding.color,table.layer[0].encoding.y]){
    if(!channel)continue;
    delete channel.title;
    if(channel.axis)delete channel.axis.title;
    if(channel.legend)delete channel.legend.title;
  }
  return table;
}

function styleLineBarPreview(spec){
  const [line,bars]=spec.layer;
  line.mark.point=true;
  bars.mark.ticks=true;
  spec.encoding.x.title??=null;
  line.encoding.y.title??=null;
  bars.encoding.y.title=line.encoding.y.title;
  if(line.mark.interpolate==='monotone')
    styleSmoothPreview({...spec,mark:line.mark,encoding:{...spec.encoding,y:line.encoding.y}});
  return spec;
}

function styleBandPreview(spec){
  const [area,line]=spec.layer;
  if(spec.data.values.some(row=>!finite(row.upper)||!finite(row.lower))){
    area.transform=[{filter:bandFilter}];
    const {x}=spec.encoding;
    if(x.type==='nominal'&&x.sort===null)
      x.scale={...x.scale,domain:unique(spec.data.values.map(row=>row[x.field]))};
  }
  area.mark.opacity=0.3;
  spec.encoding.x.title??=null;
  area.encoding.y.title??=null;
  line.encoding.y.title=area.encoding.y.title;
  if(line.mark.interpolate==='monotone'){
    const center={...spec,mark:line.mark,encoding:{...spec.encoding,y:line.encoding.y}};
    styleSmoothPreview(center);
  }
  return spec;
}

function sideOptions(side){
  return Object.entries(sideLabels).map(([key,label])=>
    `<option value="${key}" ${side===key?'selected':''}>${label}</option>`).join('');
}
function lineBarCell(row,index){
  if(!seriesLineError(p,identity(row)))return '<td>—</td>';
  return `<td><select aria-label="第 ${index+1} 行误差形式" data-i="${index}" data-key="_barSide">${sideOptions(barSide(row))}</select></td>`;
}
function setBarSides(indices,side){
  change(()=>{
    for(const index of indices){
      const row=p.rows[index];
      if(!row||!seriesLineError(p,identity(row)))continue;
      const previous=requiredBounds(p,row);
      row._barSide=side;
      for(const field of ['lower','upper']){
        if(previous.includes(field)&&requiredBounds(p,row).includes(field))continue;
        delete row[field];
        clearMeasuredField(row,field);
        if(p.evidence?.[index])delete p.evidence[index][field+'Pixel'];
      }
      if(index===selected)selectedHandle='pixel';
    }
    const row=p.rows[selected];
    if(indices.length===1&&indices[0]===selected&&row?._categoryKey&&linePointDone(p,row)&&
       targetIndex(assist())===selected&&assist().sequence!=='manual'&&p.errorFlow!=='fill')nextTarget();
  });
}
function bindLineErrorControls(){
  $('bandSeries').onchange=event=>(canScatterErrors(p)?setScatterMode:toggleBand)(Number(event.target.dataset.bandSeries),event.target.value);
  $('bulkBarSide').innerHTML=sideOptions('both');
  $('applyBarSide').onclick=()=>setBarSides(p.rows.map((_,i)=>i),$('bulkBarSide').value);
  $('skipLineBar').onclick=()=>hasScatterErrors(p)?change(()=>scatterAxes(p).forEach(a=>setScatterSide(selected,a,'none'))):setBarSides([selected],'none');
  $('errorFlow').onchange=()=>{
    const mode=$('errorFlow').value;
    change(()=>{
      p.errorFlow=mode;
      if(mode==='fill'&&!canScatterErrors(p))focusPendingBound();
    });
    if(image)setTool('point');
  };
}
function syncBandForm(){
  $('bandSettings').hidden=!canLineError(p);
  $('dualYAxis').disabled=false;
  const help=$('errorHelp');
  help.dataset.original??=help.textContent;
  help.textContent=canScatterErrors(p)?'先测中心点，再按提示测量绝对边界。可在表格逐点选择单侧或双侧。':help.dataset.original;
  if(canScatterErrors(p))return syncScatterErrorForm();
  if(!canLineError(p))return;
  $('lineBarBulk').hidden=!hasLineBars(p);
  $('bandSeries').innerHTML=p.series.map((series,index)=>{
    const others=p.series.filter(other=>other!==series);
    return `<label>${p.kind.endsWith('_n')?esc(series.name)+' ('+(index+1)+')':'当前系列'}
      <select data-band-series="${index}">
      <option value="none">无误差</option>
      <option value="bar" ${series.errorBar?'selected':''} ${others.some(s=>s.errorBand)?'disabled':''}>误差棒（Error Bar）</option>
      <option value="band" ${series.errorBand?'selected':''} ${others.some(s=>s.errorBar)?'disabled':''}>误差带（Error Band）</option>
      </select></label>`;
  }).join('');
  if(hasLineErrors(p))$('tableNote').textContent='lower / upper 填实际下界和上界。选中记录后可单独重取中心或边界。';
}

function syncBandRow(position){
  const row=p.rows[position],enabled=seriesLineError(p,identity(row));
  const evidence=(p.evidence??=[])[position]??={};
  for(const field of ['lower','upper']){
    const handle=field+'Pixel';
    if(enabled){
      if(row._bandDraft?.[field]!==undefined)row[field]=row._bandDraft[field];
      if(evidence.bandDraft?.[handle])evidence[handle]=evidence.bandDraft[handle];
    }else{
      if(present(row[field]))(row._bandDraft??={})[field]=row[field];
      if(evidence[handle])(evidence.bandDraft??={})[handle]=evidence[handle];
      delete row[field];delete evidence[handle];
    }
  }
  if(enabled){
    delete row._bandDraft;delete evidence.bandDraft;
    alignBandPixels(evidence);
  }
}

function toggleBand(index,type){
  change(()=>{
    const series=p.series[index];
    if(p.series.some(other=>other!==series&&(type==='band'&&other.errorBar||type==='bar'&&other.errorBand)))
      throw Error('请先关闭其他系列的误差类型');
    series.errorBand=type==='band';
    series.errorBar=type==='bar';
    if(!hasLineErrors(p))delete p.errorFlow;
    p.rows.forEach((row,position)=>{
      if(identity(row)!==series.key)return;
      if(series.errorBar&&(freeSmoothRow(p,row)||p.evidence?.[position]?.role==='curve_sample'))
        row._barSide??='none';
      syncBandRow(position);
    });
    selectedHandle='pixel';
    // Existing centers need a forward pass, not a new center or a reverse scan.
    if(type!=='none'&&p.errorFlow!=='centers'){
      const first=p.rows.findIndex(row=>identity(row)===series.key&&finite(row.y)&&!linePointDone(p,row));
      if(first>=0){
        p.errorFlow='fill';
        selected=first;
        focusPendingBound();
      }
    }
  },{form:true});
  if(tool.startsWith('band-'))setTool('select');
}

function pendingLineBound(){
  let fallback=null;
  for(let offset=0;offset<p.rows.length;offset++){
    const index=(Math.max(selected,0)+offset)%p.rows.length,row=p.rows[index];
    if(!finite(row.y))continue;
    const field=requiredBounds(p,row).find(name=>!finite(row[name]));
    if(!field)continue;
    if(selected>=0||visibleLinePoint(index))return {index,field};
    fallback??={index,field};
  }
  return fallback;
}
function focusPendingBound(){
  const task=pendingLineBound();
  if(!task)return;
  selected=task.index;
  selectedHandle='pixel';
  const row=p.rows[selected],target=assist();
  target.series=identity(row);
  if(row._categoryKey)target.category=row._categoryKey;
}
let previousBarPoint=null;
function lineBarShortcut(event){
  const right=event.key==='ArrowRight'||event.code==='Numpad6';
  const left=event.key==='ArrowLeft'||event.code==='Numpad4';
  if(!(left||right)||event.shiftKey||tool!=='point'||!hasLineBars(p)||!image)return false;
  if(event.repeat||drag)return true;
  const task=bandTask(),history=annotationHistory.data.past,last=history.at(-1);
  if(left&&last?.barSkip?.selected===selected&&last.barSkip.target===task?.index){
    navigateHistory('data');
    return true;
  }
  if(!task)return false;
  if(right){
    const index=p.errorFlow==='centers'?selected:task.index;
    const row=p.rows[index];
    if(!finite(row?.y)||!visibleLinePoint(index))return true;
    if(!requiredBounds(p,row).length){
      previousBarPoint=null;
      syncAssist();draw();
      return true;
    }
    previousBarPoint=null;
    selected=index;
    setBarSides([index],'none');
    const entry=history.at(-1);
    if(entry&&entry!==last)entry.barSkip={selected,target:bandTask()?.index};
    return true;
  }
  const start=task.index>=0?task.index-1:selected;
  for(let i=start;i>=0;i--){
    const row=p.rows[i];
    if(!finite(row.y)||identity(row)!==assist().series)continue;
    previousBarPoint=row;
    selected=i;selectedHandle='pixel';
    if(row._categoryKey)assist().category=row._categoryKey;
    table();syncAssist();draw();
    $('tableBody').querySelector('tr.selected')?.scrollIntoView({block:'nearest'});
    break;
  }
  return true;
}

function bandTask(){
  if(tool.startsWith('band-'))return {index:selected,field:tool.slice(5)};
  if(previousBarPoint&&p.rows[selected]===previousBarPoint&&identity(previousBarPoint)===assist().series)
    return {index:selected,field:'y'};
  if(p.errorFlow==='fill')return pendingLineBound();
  const target=assist();
  if(!seriesLineError(p,target.series))return null;
  const fixed=lineCategoryAxis(p)&&!freeSmoothPhase(p);
  const index=fixed?targetIndex(target):p.rows.findLastIndex((row,position)=>
    identity(row)===target.series&&(!discreteSmooth(p)||freeSmoothRow(p,row))&&
    finite(row.y)&&!linePointDone(p,row)&&
    (p.evidence?.[position]?.pixel||finite(p.evidence?.[position]?.xPixel)));
  const row=p.rows[index];
  if(!row||linePointDone(p,row))return {index:-1,field:'y'};
  return {index,field:!finite(row.y)?'y':requiredBounds(p,row).find(name=>!finite(row[name]))};
}

function syncBandAssist(){
  $('errorFlow').querySelector('[value="centers"]').textContent=hasScatterErrors(p)?'先标中心点':'先标中心线';
  if(hasScatterErrors(p))return syncScatterErrorAssist();
  for(const b of $('bandControls').querySelectorAll('[data-tool]')){
    b.hidden=b.dataset.tool.startsWith('band-x_');
    if(b.dataset.tool==='band-upper')b.textContent='重取上界';
    if(b.dataset.tool==='band-lower')b.textContent='重取下界';
  }
  $('bandControls').hidden=!hasLineErrors(p);
  if(!hasLineErrors(p))return;
  const task=bandTask(),row=p.rows[selected],bars=hasLineBars(p);
  $('errorFlowLabel').hidden=false;
  $('errorFlow').querySelector('[value="fill"]').textContent=bars?'补充误差棒':'补充误差带';
  $('skipLineBar').hidden=!bars;
  $('errorFlow').value=p.errorFlow??'point';
  const bounds=visibleLinePoint(selected)?requiredBounds(p,row):[];
  $('skipLineBar').disabled=!bounds.length;
  for(const button of $('bandControls').querySelectorAll('[data-tool]')){
    const field=button.dataset.tool.slice(5);
    button.disabled=!image||!row||!visibleLinePoint(selected)||!seriesLineError(p,identity(row))||
      field!=='y'&&(!finite(row.y)||!bounds.includes(field));
  }
  const label=task?(task.index>=0?'第 '+(task.index+1)+' 行 · ':'')+bandNames[task.field]:
    p.errorFlow==='fill'?(bars?'没有待补充的误差棒':'没有待补充的误差带'):'当前系列仅测中心值';
  $('bandTarget').textContent=label;
  if(tool==='point'&&p.errorFlow==='fill'&&task&&task.index===selected)
    $('tableBody').querySelector('tr.selected')?.scrollIntoView({block:'nearest',inline:'nearest',container:'nearest'});
  if(tool==='point'||tool.startsWith('band-')){
    $('hint').textContent=(task?'点击原图：':'')+label+(task&&task.field!=='y'?'（已锁定中心 X）':'');
    $('targetTop').textContent=$('targetHint').textContent+' · '+label;
  }
}

function bandPoint(index,raw){
  const row=p.rows[index],evidence=p.evidence?.[index];
  let x=evidence?.pixel?.x??evidence?.fixedX?.pixel??evidence?.xPixel;
  if(!finite(x)&&lineCategoryAxis(p)){
    const category=p.categoryObjects.find(item=>item.key===row._categoryKey);
    x=category?.curvePixel??assist().categoryPixels[JSON.stringify([row._categoryKey])]??
      evidence?.upperPixel?.x??evidence?.lowerPixel?.x??raw.x;
  }
  if(!finite(x)){
    requireAxisCalibration('x');
    const value=smoothTimeAxis(p)?parseSmoothTime(row.x).time:row.x;
    if(!finite(value))throw Error('请先确定中心 X');
    x=valueToPixel(value,p.axes.x);
  }
  return bounded({x,y:raw.y});
}

function moveLineBarX(p,index){
  const row=p.rows[index],evidence=p.evidence?.[index];
  if(!evidence)return;
  delete evidence.xPixel;
  delete evidence.fixedX;
  let x;
  if(p.axes.x.calibrated&&present(row.x)){
    const value=smoothTimeAxis(p)?parseSmoothTime(row.x).time:row.x;
    try{x=valueToPixel(value,p.axes.x);}catch{}
  }
  for(const handle of ['pixel','lowerPixel','upperPixel']){
    if(!evidence[handle])continue;
    if(finite(x))evidence[handle].x=x;
    else delete evidence[handle];
  }
  evidence.manualX=true;
}
function alignBandPixels(evidence){
  for(const handle of ['lowerPixel','upperPixel'])
    if(evidence[handle]&&evidence.pixel)evidence[handle].x=evidence.pixel.x;
}

function editBandHandle(index,handle,point){
  const row=p.rows[index],evidence=(p.evidence??=[])[index]??={};
  if(handle==='pixel'){
    delete evidence.xPixel;delete evidence.manualX;delete evidence.manualY;
    if(freeSmoothRow(p,row))editSmoothFreePoint(index,point);
    else{
      const data=measureAt(point,index);
      if(!lineCategoryAxis(p))Object.assign(row,data);
      else row.y=data.y;
      if(smoothTimeAxis(p))refreshSmoothTime(p);
      evidence.pixel=point;
    }
    clearMeasuredField(row,'y');clearMeasuredField(row,'x');
    alignBandPixels(evidence);
  }else{
    const axis=measurementAxis(p,identity(row));
    requireAxisCalibration(axis);
    const field=handle==='upperPixel'?'upper':'lower';
    const locked=bandPoint(index,point);
    row[field]=measureProjectAxis(p,axis,locked.y);
    clearMeasuredField(row,field);
    evidence[handle]=locked;
  }
  evidence.source='pixel_measurement';
}

function measureBand(raw){
  const task=bandTask();
  if(!task)return p.errorFlow==='fill';
  const {index,field}=task,retake=tool.startsWith('band-');
  if(index<0&&!retake){
    if(isSmoothLine(p))return false;
    const target=assist(),axis=lineCategoryAxis(p);
    if(axis&&!target.category)throw Error('请先选择类别');
    if(axis&&targetIndex(target)>=0&&target.sequence!=='manual')throw Error('当前目标已完成，请选行重取');
    const point=constrainAdd(raw),data=measureAt(point);
    change(()=>{
      const row={...data,_seriesKey:target.series,series:seriesName(p,target.series)};
      const evidence={pixel:point,role:$('role').value,source:'pixel_measurement'};
      if(axis){
        row._categoryKey=target.category;
        target.categoryPixels[anchorKey()]??=point.x;
      }else if(target.lockX)evidence.fixedX={pixel:point.x,value:target.fixedXValue};
      appendLinePathRank(p,row);
      appendSmoothSample(row,evidence);
      if(axis&&linePointDone(p,row)&&target.sequence!=='manual')nextTarget();
    });
    return true;
  }
  const row=p.rows[index];
  if(!row||!seriesLineError(p,identity(row)))throw Error('请选择具有误差区间的记录');
  if(field!=='y'&&!requiredBounds(p,row).includes(field))throw Error('当前点无需测量此边界');
  const handle=field==='y'?'pixel':field+'Pixel';
  const point=field==='y'&&lineCategoryAxis(p)&&!freeSmoothRow(p,row)?bandPoint(index,raw):raw;
  const resume=retake&&(p.errorFlow==='fill'||field!=='y'&&!finite(row[field]));
  previousBarPoint=null;
  const ok=change(()=>{
    if(resume&&p.errorFlow!=='fill'&&(p.errorFlow==='centers'||p.rows.some(other=>other!==row&&finite(other.y)&&!linePointDone(p,other))))
      p.errorFlow='fill';
    editBandHandle(index,handle,point);
    selected=index;selectedHandle=handle;
    if((!retake||resume)&&p.errorFlow!=='fill'&&row._categoryKey&&linePointDone(p,row)&&assist().sequence!=='manual')nextTarget();
  });
  if(ok&&retake)setTool(resume?'point':'select');
  return true;
}

function editBandCell(index,field,raw,scale){
  const row=p.rows[index];
  change(()=>{
    const evidence=(p.evidence??=[])[index]??={};
    const complete=linePointDone(p,row);
    recordTablePercent(row,field,scale);
    row[field]=raw.trim()===''?null:Number(raw);
    if(field==='x')moveLineBarX(p,index);
    else if(field==='y'){
      if(evidence.pixel)evidence.xPixel=evidence.pixel.x;
      delete evidence.pixel;
    }else delete evidence[field+'Pixel'];
    evidence.role='transcribed';evidence.source='manual_edit';
    if(!complete&&p.errorFlow!=='fill'&&row._categoryKey&&linePointDone(p,row)&&
       targetIndex(assist())===index&&assist().sequence!=='manual')nextTarget();
  });
}
