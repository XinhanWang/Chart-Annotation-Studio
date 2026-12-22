const bandFields=['y','upper','lower'];
const bandNames={y:'中心值 y',upper:'上界 upper',lower:'下界 lower'};
const bandFilter='isValid(datum.upper) && isValid(datum.lower)';

function validateBands(project,issue){
  const positions=smoothCategoryPositions(project),paths=new Map();
  if(!project.rows.some(row=>seriesBand(project,identity(row))))
    issue('error','请为启用误差带的系列添加采样记录');
  for(const [index,row] of project.rows.entries()){
    const key=identity(row),prefix='第 '+(index+1)+' 行：';
    if(seriesBand(project,key)){
      if(!finite(row.lower)||!finite(row.upper))issue('error',prefix+'请填写完整的误差带上下界');
      else if(finite(row.y)&&row.lower<=row.upper){
        const round=value=>quantizeMeasurement(value,{percent:percentLabels(project,'y'),computed:true});
        if(round(row.y)<round(row.lower)||round(row.y)>round(row.upper))
          issue('warning',prefix+'中心值超出误差带，请核对原图和舍入误差');
      }
    }
    if(freeSmoothRow(project,row))continue;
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

function makeBandSpec(project,observation){
  const spec=unitSpec(project,(row,source)=>{
    if(seriesBand(project,identity(source))){
      row.lower=source.lower;
      row.upper=source.upper;
    }else{delete row.lower;delete row.upper;}
    return observation(orderRow(row),source);
  });
  const {y,...shared}=spec.encoding;
  const curve=isSmoothLine(project)?{interpolate:'monotone'}:{};
  const order=spec.mark.order===false?{order:false}:{};
  spec.encoding=shared;
  spec.layer=[
    {mark:{type:'area',...curve,...order},
      encoding:{y:{...y,field:'upper',stack:null},y2:{field:'lower'}}},
    {mark:{type:'line',...curve,...order,...(spec.mark.point?{point:true}:{})},
      encoding:{y:{field:'y',type:'quantitative'}}}
  ];
  delete spec.mark;
  return spec;
}

function importBandSpec(spec,flags){
  const [area,line]=spec.layer;
  if(spec.transform||line.transform||area.data||line.data||spec.resolve?.scale?.y==='independent'||
     area.transform&&(area.transform.length!==1||area.transform[0].filter!==bandFilter)||
     (area.mark.interpolate??'linear')!==(line.mark.interpolate??'linear')||
     !['linear','monotone'].includes(line.mark.interpolate??'linear')||
     area.encoding.y.stack!=null||area.encoding.y.aggregate||line.encoding.y.aggregate)
    throw Error('误差带须共享采样记录、单个 Y 轴和相同的线型');
  const center=copy(spec);
  delete center.layer;
  center.mark={type:'line',...(line.mark.interpolate?{interpolate:line.mark.interpolate}:{})};
  const {stack,...axis}=area.encoding.y;
  center.encoding.y={...axis,...line.encoding.y};
  for(const row of center.data.values){delete row.lower;delete row.upper;}
  if(!smoothGT(center))center.mark.order=false;
  const project=baseImport(center,undefined,flags);
  const enabled=new Set();
  project.rows.forEach((row,index)=>{
    const source=spec.data.values[index];
    if(!('lower' in source||'upper' in source))return;
    row.lower=source.lower;
    row.upper=source.upper;
    enabled.add(identity(row));
  });
  if(!enabled.size)throw Error('缺少误差带上下界');
  for(const series of project.series)series.errorBand=enabled.has(series.key);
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

function syncBandForm(){
  $('bandSettings').hidden=!canBand(p);
  $('dualYAxis').disabled=!!hasBands(p);
  if(!canBand(p))return;
  $('bandSeries').innerHTML=p.series.map((series,index)=>
    `<label class="check"><input type="checkbox" data-band-series="${index}" ${series.errorBand?'checked':''}>启用误差带${p.kind.endsWith('_n')?' · '+esc(series.name)+' ('+(index+1)+')':''}</label>`).join('');
  if(hasBands(p))$('tableNote').textContent='lower / upper 填实际下界和上界。选中记录后可单独重取中心或边界。';
}

function syncBandRow(position){
  const row=p.rows[position],enabled=seriesBand(p,identity(row));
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

function toggleBand(index,enabled){
  change(()=>{
    const series=p.series[index];
    series.errorBand=enabled;
    p.rows.forEach((row,position)=>{
      if(identity(row)===series.key)syncBandRow(position);
    });
    selectedHandle='pixel';
  },{form:true});
  if(tool.startsWith('band-'))setTool('select');
}

function bandTask(){
  if(tool.startsWith('band-'))return {index:selected,field:tool.slice(5)};
  const target=assist();
  if(!seriesBand(p,target.series))return null;
  const fixed=lineCategoryAxis(p)&&!freeSmoothPhase(p);
  const index=fixed?targetIndex(target):p.rows.findLastIndex((row,position)=>
    identity(row)===target.series&&(!discreteSmooth(p)||freeSmoothRow(p,row))&&
    finite(row.y)&&(!finite(row.upper)||!finite(row.lower))&&
    (p.evidence?.[position]?.pixel||finite(p.evidence?.[position]?.xPixel)));
  const row=p.rows[index],field=bandFields.find(name=>!finite(row?.[name]));
  return {index:field?index:-1,field:field??'y'};
}

function syncBandAssist(){
  $('bandControls').hidden=!hasBands(p);
  if(!hasBands(p))return;
  const task=bandTask(),row=p.rows[selected];
  for(const button of $('bandControls').querySelectorAll('button'))
    button.disabled=!image||!row||!seriesBand(p,identity(row));
  const label=task?(task.index>=0?'第 '+(task.index+1)+' 行 · ':'')+bandNames[task.field]:'当前系列仅测中心值';
  $('bandTarget').textContent=label;
  if(task&&(tool==='point'||tool.startsWith('band-'))){
    $('hint').textContent='点击原图：'+label+(task.field==='y'?'':'（已锁定中心 X）');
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

function alignBandPixels(evidence){
  for(const handle of ['lowerPixel','upperPixel'])
    if(evidence[handle]&&evidence.pixel)evidence[handle].x=evidence.pixel.x;
}

function editBandHandle(index,handle,point){
  const row=p.rows[index],evidence=(p.evidence??=[])[index]??={};
  if(handle==='pixel'){
    delete evidence.xPixel;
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
    requireAxisCalibration('y');
    const field=handle==='upperPixel'?'upper':'lower';
    const locked=bandPoint(index,point);
    row[field]=measureProjectAxis(p,'y',locked.y);
    clearMeasuredField(row,field);
    evidence[handle]=locked;
  }
  evidence.source='pixel_measurement';
}

function measureBand(raw){
  const task=bandTask();
  if(!task)return false;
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
    });
    return true;
  }
  const row=p.rows[index];
  if(!row||!seriesBand(p,identity(row)))throw Error('请选择带误差带的记录');
  const handle=field==='y'?'pixel':field+'Pixel';
  const point=field==='y'&&lineCategoryAxis(p)&&!freeSmoothRow(p,row)?bandPoint(index,raw):raw;
  const ok=change(()=>{
    editBandHandle(index,handle,point);
    selected=index;selectedHandle=handle;
    if(!retake&&row._categoryKey&&bandFields.every(name=>finite(row[name]))&&assist().sequence!=='manual')nextTarget();
  });
  if(ok&&retake)setTool('select');
  return true;
}

function editBandCell(index,field,raw,scale){
  const row=p.rows[index];
  change(()=>{
    const evidence=(p.evidence??=[])[index]??={};
    const complete=bandFields.every(name=>finite(row[name]));
    recordTablePercent(row,field,scale);
    row[field]=raw.trim()===''?null:Number(raw);
    if(field==='y'){
      if(evidence.pixel)evidence.xPixel=evidence.pixel.x;
      delete evidence.pixel;
    }else delete evidence[field+'Pixel'];
    evidence.role='transcribed';evidence.source='manual_edit';
    if(!complete&&row._categoryKey&&bandFields.every(name=>finite(row[name]))&&
       targetIndex(assist())===index&&assist().sequence!=='manual')nextTarget();
  });
}
