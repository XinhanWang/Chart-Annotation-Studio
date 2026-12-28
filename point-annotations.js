// Optional observations on plain/grouped bars and standalone scatter plots.
const supportsBarSamples=q=>!q.layerPeer&&['barh_1','barh_n','barv_1','barv_n'].includes(q.kind)&&
  !q.rows?.some(row=>present(row.start)||present(row.end));
const hasBarSamples=q=>supportsBarSamples(q)&&q.rows.some(r=>r.samples?.length);
const canScatterErrors=q=>!q.layerPeer&&isScatterPoint(q);
const scatterAxes=q=>['y','x'].filter(axis=>axis!==lineCategoryAxis(q));
const scatterMode=s=>s?.scatterErrors??'none';
const scatterEnabled=(q,s,axis)=>scatterAxes(q).includes(axis)&&scatterMode(s).includes(axis);
const hasScatterErrors=q=>canScatterErrors(q)&&q.series.some(s=>scatterAxes(q).some(axis=>scatterEnabled(q,s,axis)));
const scatterFields={x:['x_upper','x_lower'],y:['upper','lower']};
const scatterAxis=field=>field.startsWith('x_')?'x':'y';
const scatterSide=(row,axis)=>row['_'+axis+'Side']??'both';
const scatterFieldNames={x_upper:'X 上界',x_lower:'X 下界',upper:'Y 上界',lower:'Y 下界'};
const scatterBound=key=>Object.hasOwn(scatterFieldNames,key);
const scatterEditorKey=key=>scatterBound(key)||key==='_xSide'||key==='_ySide';
function scatterBounds(q,row,axis){
  const s=q.series.find(s=>s.key===identity(row));
  if(!scatterEnabled(q,s,axis))return [];
  const side=scatterSide(row,axis);
  return scatterFields[axis].filter(key=>side==='both'||key.endsWith(side));
}
function syncScatterSides(q){
  for(const row of q.rows)for(const axis of scatterAxes(q)){
    const fields=scatterBounds(q,row,axis);
    if(fields.length===1)for(const key of scatterFields[axis])if(key!==fields[0])row[key]=row[axis];
  }
}
function scatterNumber(q,axis,value){
  if(smoothTimeAxis(q)!==axis||!present(value))return value;
  try{return parseSmoothTime(value).time;}catch{return NaN;}
}
function validatePointAnnotations(q,issue){
  if(supportsBarSamples(q))for(const [i,row] of q.rows.entries()){
    if(row.samples===undefined)continue;
    if(!Array.isArray(row.samples)||!row.samples.every(finite))issue('error','第 '+(i+1)+' 行样本需要有限数值');
    else if(q.axes[measurementAxis(q,identity(row))]?.type==='log'&&row.samples.some(v=>v<=0))
      issue('error','对数轴样本必须大于零');
  }
  if(!hasScatterErrors(q))return;
  for(const [i,row] of q.rows.entries())for(const axis of scatterAxes(q)){
    const fields=scatterBounds(q,row,axis);
    if(!fields.length)continue;
    const cal=q.axes[numericChannelAxis(q,axis,identity(row))];
    const prefix='第 '+(i+1)+' 行 '+axis.toUpperCase()+' 误差棒';
    const center=scatterNumber(q,axis,row[axis]);
    for(const key of fields){
      const value=scatterNumber(q,axis,row[key]);
      if(!finite(value))issue('error',prefix+'缺少有效的 '+key);
      else if(cal?.type==='log'&&value<=0)issue('error',prefix+'对数轴端点必须大于零');
      else if(key.endsWith('upper')?value<center:value>center)issue('error',prefix+'应满足下界 ≤ 中心值 ≤ 上界');
    }
  }
}

// Keep the projected bar keys, including generated IDs and hidden-legend names.
const barSampleKeys=row=>Object.fromEntries(['category','category_id','series','series_id']
  .filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
const sampleLayer=node=>markType(node?.mark)==='point'&&['x','y'].some(a=>node.encoding?.[a]?.field==='sample');
const scatterInterval=node=>markType(node?.mark)==='errorbar';
const pointBranches=spec=>spec.resolve?.scale?.y==='independent'?spec.layer:[spec];
function pointAnnotationsGT(spec){
  if(!Array.isArray(spec?.layer)||!spec.encoding?.x||!spec.encoding?.y)return false;
  const {x,y}=spec.encoding;
  const bar=x.field==='value'||y.field==='value';
  const scatter=['x','x_id'].includes(x.field)&&['y','y_id'].includes(y.field);
  if(!bar&&!scatter)return false;
  return pointBranches(spec).some(branch=>{
    const layers=branch?.layer;
    return Array.isArray(layers)&&(bar&&layers.some(sampleLayer)&&layers.some(n=>markType(n.mark)==='bar')||
      scatter&&layers.some(scatterInterval)&&layers.some(n=>markType(n.mark)==='point'&&!n.data)&&!layers.some(n=>markType(n.mark)==='bar'));
  });
}
function pointAnnotationSpec(q,observe){
  const bars=hasBarSamples(q),sources=new Map();
  const spec=unitSpec(q,(row,source)=>{
    if(!bars)for(const axis of scatterAxes(q)){
      const fields=scatterBounds(q,source,axis);
      if(!fields.length)continue;
      for(const key of [...scatterFields[axis]].reverse())row[key]=fields.includes(key)?source[key]:source[axis];
    }
    const out=observe(row,source);
    sources.set(out,source);
    return out;
  });
  for(const branch of pointBranches(spec)){
    const rows=(branch.data??spec.data).values;
    if(bars){
      const values=rows.flatMap(row=>{
        const source=sources.get(row);
        return (source.samples??[]).map((sample,index)=>observe({...barSampleKeys(row),sample},source,index));
      });
      if(!values.length)continue;
      if(branch.mark){
        branch.layer=[{mark:branch.mark}];delete branch.mark;
      }
      branch.layer.push({data:{values},mark:{type:'point'},encoding:{[valueAxis(q)]:{field:'sample',type:'quantitative'}}});
    }else{
      const layers=[];
      for(const axis of scatterAxes(q)){
        const [upper,lower]=scatterFields[axis];
        if(!rows.some(r=>present(r[lower])))continue;
        // Native errorbar derives both endpoints before Vega-Lite's automatic date parser.
        if(spec.encoding[axis].type==='temporal')
          (branch.data??spec.data).format={parse:{[lower]:'date',[upper]:'date'}};
        layers.push({mark:{type:'errorbar'},encoding:{
          [axis]:{field:lower,type:spec.encoding[axis].type},[axis+'2']:{field:upper}
        }});
      }
      if(!layers.length)continue;
      branch.layer=[...layers,{mark:branch.mark}];delete branch.mark;
    }
  }
  if(bars&&spec.encoding.color?.type==='quantitative'){
    for(const branch of pointBranches(spec)){
      if(!branch.layer){branch.layer=[{mark:branch.mark}];delete branch.mark;}
      branch.layer[0].encoding={color:spec.encoding.color};
    }
    delete spec.encoding.color;
  }
  if(!bars&&!hasSeriesAxes(q))for(const a of requiredAxes(q)){
    if(axisScreenReversed(q.axes[a],a))spec.encoding[a].scale={...spec.encoding[a].scale,reverse:true};
  }
  return spec;
}
function sampleTableMetadata(spec){
  const tables=[],dual=spec.resolve?.scale?.y==='independent';
  pointBranches(spec).forEach((branch,i)=>{
    const path=dual?'/layer/'+i:'',prefix=dual?i?'right_':'left_':'';
    tables.push({id:dual?prefix+'y':'data',path:(i?path:'')+'/data/values'});
    const index=branch.layer?.findIndex(sampleLayer)??-1;
    if(index>=0)tables.push({id:prefix+'samples',path:path+'/layer/'+index+'/data/values'});
  });
  return tables;
}

// Strip only the optional layers before delegating identity, order, scale and
// series restoration to the existing importer. Both importers read left then right.
function importPointAnnotations(input,preferredKind){
  const base=copy(input),spec=copy(input),dual=spec.resolve?.scale?.y==='independent';
  const fail=()=>{throw Error('散点、柱位或误差棒映射无效，请检查所属系列、轴和端点');};
  if(spec.transform||!spec.data?.values?.length||dual&&spec.layer.length!==2)fail();
  const {losses}=mapPercentScales(spec,null,true),saved=new Map();
  for(const group of losses.values())for(const {row,key,displayed,original} of group){
    if(!saved.has(row))saved.set(row,{});
    saved.get(row)[key]={displayed,original};
  }
  const bars=pointBranches(spec).some(b=>b.layer?.some(sampleLayer));
  const sources=[];
  delete base.usermeta?.table_export;
  for(const [i,branch] of pointBranches(base).entries()){
    const raw=pointBranches(spec)[i],values=(raw.data??spec.data).values;
    const table=(branch.data??base.data).values;
    const layers=branch.layer??[];
    const data=branch.data??base.data;
    if(data.format?.parse&&Object.keys(data.format.parse).every(scatterBound))delete data.format;
    if(branch.transform||layers.some(n=>n.transform||n.layer))fail();
    const samples=raw.layer?.filter(sampleLayer)??[];
    const intervals=new Set();
    if(bars){
      const axis=spec.encoding.x.field==='value'?'x':'y';
      if(samples.length>1||samples.some(n=>n.encoding[axis]?.field!=='sample'||!Array.isArray(n.data?.values)))fail();
      const targets=new Map();
      for(const row of values){
        const key=JSON.stringify(barSampleKeys(row));
        if(targets.has(key))fail();
        const target={samples:[]};sources.push(target);targets.set(key,target);
      }
      for(const row of samples[0]?.data.values??[]){
        const target=targets.get(JSON.stringify(barSampleKeys(row)));
        if(!target||!finite(row.sample))fail();
        target.samples.push(row);
      }
      if(branch.layer)branch.layer=layers.filter(n=>!sampleLayer(n));
    }else{
      for(const node of layers.filter(scatterInterval)){
        const axis=node.encoding?.x?'x':'y',[upper,lower]=scatterFields[axis];
        if(node.data||intervals.has(axis)||node.encoding?.[axis]?.field!==lower||
          node.encoding[axis+'2']?.field!==upper||nominalType(spec.encoding[axis]?.type))fail();
        intervals.add(axis);
      }
      for(const [j,row] of values.entries()){
        for(const axis of ['x','y']){
          const [high,low]=scatterFields[axis];
          if(present(row[high])!==present(row[low])||present(row[high])&&!intervals.has(axis))fail();
          delete table[j][high];delete table[j][low];
        }
        sources.push({row,intervals});
      }
      if(branch.layer)branch.layer=layers.filter(n=>!scatterInterval(n));
    }
    if(branch.layer?.length===1){
      const [primary]=branch.layer;
      if(primary.data||markType(primary.mark)!==(bars?'bar':'point'))fail();
      if(primary.encoding)Object.assign(base.encoding,primary.encoding);
      branch.mark=primary.mark;delete branch.layer;
    }
  }
  const q=importSpec(base,preferredKind);
  if(q.rows.length!==sources.length||!(bars?supportsBarSamples(q):canScatterErrors(q)))fail();
  if(bars){
    q.rows.forEach((r,i)=>{
      const {samples}=sources[i];
      if(samples.length)r.samples=samples.map((s,j)=>{
        if(saved.get(s)?.sample)(r._exactFractions??={})['sample:'+j]=saved.get(s).sample;
        return s.sample;
      });
    });
  }else{
    const enabled=new Map(q.series.map(s=>[s.key,new Set()]));
    q.rows.forEach((r,i)=>{
      const {row,intervals}=sources[i];
      for(const axis of intervals){
        const [high,low]=scatterFields[axis];
        if(!present(row[high])){r['_'+axis+'Side']='none';continue;}
        enabled.get(identity(r)).add(axis);
        for(const key of [low,high]){
          r[key]=row[key];
          if(saved.get(row)?.[key])(r._exactFractions??={})[key]=saved.get(row)[key];
        }
        if(r[low]===r[axis]||r[high]===r[axis])r['_'+axis+'Side']=r[low]===r[axis]?'upper':'lower';
      }
    });
    for(const s of q.series)s.scatterErrors=['x','y'].filter(a=>enabled.get(s.key).has(a)).join('')||'none';
    for(const r of q.rows)for(const a of ['x','y'])if(!enabled.get(identity(r)).has(a))delete r['_'+a+'Side'];
  }
  const errors=validate(q).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors[0].message);
  return q;
}

// Editing uses the same point list and target selector as box-plot samples.
const samplingBars=()=>supportsBarSamples(p)&&p.assist?.boxField==='samples';
function storePointList(row,field,value){
  const a=assist(),values=row[field]??=[],pending=values.indexOf(null);
  const n=Number.isInteger(+a.outlierTarget)&&Object.hasOwn(values,a.outlierTarget)?
    Number(a.outlierTarget):pending<0?values.length:pending;
  values[n]=value;
  clearMeasuredField(row,field+':'+n);
  a.outlierTarget='new';
  return boxPointPrefix(field)+n+'Pixel';
}
function measureBarSample(raw){
  const a=assist(),axis=measurementAxis(p,a.series);
  if(!a.category||!a.series)throw Error('请先选择样本所属的类别和系列');
  requireAxisCalibration(axis);
  const pt=bounded(raw),value=measureProjectAxis(p,axis,pt[valueAxis(p)]);
  change(()=>{
    selected=targetIndex(a);
    if(selected<0){
      selected=p.rows.length;
      p.rows.push({_seriesKey:a.series,series:seriesName(p,a.series),_categoryKey:a.category,
        category:categoryName(p,a.category),value:null});
    }
    const row=p.rows[selected],ev=(p.evidence??=[])[selected]??={};
    selectedHandle=storePointList(row,'samples',value);
    ev[selectedHandle]=pt;
    ev.modifiedAt=new Date().toISOString();
  });
}
function recalculateBarSamples(q,i,axis){
  const row=q.rows[i],ev=q.evidence?.[i];
  if(!row.samples?.length||!ev)return;
  for(let j=0;j<row.samples.length;j++){
    const point=ev['sample'+j+'Pixel'];
    if(!point)continue;
    if(!q.axes[axis].calibrated)throw Error('请先校准样本所属的数值轴');
    row.samples[j]=measureProjectAxis(q,axis,point[valueAxis(q)]);
  }
}
function selectSampleRow(i,n){
  const row=p.rows[i],a=assist();
  if(groupedBox(p)||supportsBarSamples(p))a.series=identity(row);
  a.category=categoryIdentity(row);a.boxField='samples';a.outlierTarget=n??'new';
  selected=i;selectedHandle=boxHandle('samples');
}
function bindPointAnnotations(){
  $('barMeasure').onchange=()=>{
    const a=assist();
    a.boxField=$('barMeasure').value;
    a.outlierTarget='new';selected=targetIndex(a);selectedHandle='pixel';
    if(image)setTool('point');
    refresh();
  };
}
function scatterErrorColumns(){
  if(!hasScatterErrors(p))return [];
  return scatterAxes(p).filter(a=>p.series.some(s=>scatterEnabled(p,s,a)))
    .flatMap(a=>['_'+a+'Side',...scatterFields[a]]);
}
function scatterErrorCell(row,i,key){
  const side=key.startsWith('_'),axis=side?key[1]:scatterAxis(key);
  if(!row||!scatterEnabled(p,p.series.find(s=>s.key===identity(row)),axis))return '<td>—</td>';
  if(side)return `<td><select data-i="${i}" data-key="${key}" aria-label="第${i+1}行 ${axis} 误差形式">${sideOptions(scatterSide(row,axis))}</select></td>`;
  if(!scatterBounds(p,row,axis).includes(key))return '<td>'+esc(row[key]??'—')+'</td>';
  return `<td><input type="text" data-i="${i}" data-key="${key}" aria-label="第${i+1}行 ${scatterFieldNames[key]}" value="${esc(row[key])}"></td>`;
}
function syncScatterErrorForm(){
  $('bandSettings').hidden=false;
  $('lineBarBulk').hidden=true;
  $('bandSeries').innerHTML=p.series.map((s,i)=>{
    const label=p.kind.endsWith('_1')?'当前系列':esc(scatterName(s.name))+' ('+(i+1)+')';
    const modes=[['none','无误差棒'],['y','Y 方向误差棒'],['x','X 方向误差棒'],['xy','X、Y 双向误差棒']];
    return `<label>${label}<select data-band-series="${i}">${modes.map(([mode,name])=>
      `<option value="${mode}" ${mode===scatterMode(s)?'selected':''} ${mode.includes(lineCategoryAxis(p))?'disabled':''}>${name}</option>`).join('')}</select></label>`;
  }).join('');
}
function setScatterMode(index,mode){
  if(!['none','x','y','xy'].includes(mode)||mode.includes(lineCategoryAxis(p)))return syncScatterErrorForm();
  change(()=>{
    const series=p.series[index];series.scatterErrors=mode;
    p.rows.forEach((row,i)=>{if(identity(row)===series.key)syncScatterRow(i);});
    if(!hasScatterErrors(p))delete p.errorFlow;
    else if(mode!=='none'&&p.errorFlow!=='centers'){
      const i=p.rows.findIndex(row=>identity(row)===series.key&&
        scatterAxes(p).some(axis=>scatterBounds(p,row,axis).some(k=>!present(row[k]))));
      if(i>=0){p.errorFlow='fill';selected=i;selectedHandle='pixel';}
    }
  },{form:true});
  if(tool.startsWith('band-'))setTool('select');
}
function syncScatterRow(i){
  const row=p.rows[i],ev=p.evidence?.[i],s=p.series.find(item=>item.key===identity(row));
  for(const axis of ['x','y']){
    const enabled=scatterEnabled(p,s,axis);
    for(const field of scatterFields[axis]){
      const handle=field+'Pixel';
      if(!enabled){
        if(present(row[field]))(row._scatterDraft??={})[field]=row[field];
        if(ev?.[handle])(ev.scatterDraft??={})[handle]=ev[handle];
        delete row[field];if(ev)delete ev[handle];
      }else{
        if(present(row._scatterDraft?.[field])){row[field]=row._scatterDraft[field];delete row._scatterDraft[field];}
        if(ev?.scatterDraft?.[handle]){
          ev[handle]=ev.scatterDraft[handle];delete ev.scatterDraft[handle];
        }
      }
    }
    if(enabled)recalculateScatterBounds(p,i,numericChannelAxis(p,axis,identity(row)));
  }
}
function setScatterSide(i,axis,side){
  const row=p.rows[i],ev=p.evidence?.[i],previous=scatterBounds(p,row,axis);
  row['_'+axis+'Side']=side;
  for(const key of scatterFields[axis]){
    if(previous.includes(key)&&scatterBounds(p,row,axis).includes(key))continue;
    delete row[key];clearMeasuredField(row,key);
    if(ev)delete ev[key+'Pixel'];
  }
  selected=i;selectedHandle='pixel';
}
function scatterErrorTask(){
  if(tool.startsWith('band-'))return {index:selected,field:tool.slice(5)};
  if(p.errorFlow==='centers')return null;
  const filling=p.errorFlow==='fill',a=assist();
  for(let offset=0;offset<p.rows.length;offset++){
    const i=(Math.max(selected,0)+offset)%p.rows.length,row=p.rows[i];
    if(!present(row.x)||!present(row.y)||!filling&&(identity(row)!==a.series||categoryScatter(p)&&categoryIdentity(row)!==a.category))continue;
    for(const axis of scatterAxes(p)){
      const field=scatterBounds(p,row,axis).find(k=>!present(row[k]));
      if(field)return {index:i,field};
    }
  }
  return null;
}
function focusScatterError(){
  if(p.errorFlow!=='fill'||tool!=='point')return;
  const task=scatterErrorTask();
  if(!task)return;
  selected=task.index;selectedHandle='pixel';
  const row=p.rows[selected],a=assist();
  a.series=identity(row);
  if(categoryScatter(p))a.category=categoryIdentity(row);
}
function syncScatterErrorAssist(){
  $('bandControls').hidden=false;
  $('errorFlowLabel').hidden=false;
  $('errorFlow').value=p.errorFlow??'point';
  $('errorFlow').querySelector('[value="fill"]').textContent='补充误差棒';
  const row=p.rows[selected],task=scatterErrorTask();
  const bounds=row?scatterAxes(p).flatMap(a=>scatterBounds(p,row,a)):[];
  $('skipLineBar').hidden=false;$('skipLineBar').disabled=!bounds.length;
  for(const button of $('bandControls').querySelectorAll('[data-tool]')){
    const key=button.dataset.tool.slice(5);
    button.hidden=key!=='y'&&!p.series.some(s=>scatterEnabled(p,s,scatterAxis(key)));
    if(key==='upper'||key==='lower')button.textContent='重取 '+scatterFieldNames[key];
    button.disabled=!image||!row||key!=='y'&&!bounds.includes(key);
  }
  const label=task&&task.field!=='y'?'第 '+(task.index+1)+' 行 · '+scatterFieldNames[task.field]+'（锁定中心 '+otherAxis(scatterAxis(task.field)).toUpperCase()+'）':
    p.errorFlow==='fill'&&!task?'没有待补充的误差棒':'散点中心';
  $('bandTarget').textContent=label;
  if(tool==='point'||tool.startsWith('band-')){
    $('hint').textContent=label;
    $('targetTop').textContent=$('targetHint').textContent+' · '+label;
  }
}
function scatterCenterPixel(q,i,ch){
  const row=q.rows[i],ev=q.evidence?.[i],pixel=ev?.pixel?.[ch];
  if(finite(pixel))return pixel;
  if(lineCategoryAxis(q)===ch)return q.assist?.categoryPixels?.[JSON.stringify([categoryIdentity(row)])];
  const cal=q.axes[numericChannelAxis(q,ch,identity(row))],value=scatterNumber(q,ch,row[ch]);
  if(cal?.calibrated&&finite(value))return valueToPixel(value,cal);
}
function alignScatterBounds(q,i){
  const ev=q.evidence?.[i];
  if(!ev)return;
  for(const axis of scatterAxes(q)){
    const other=otherAxis(axis);
    for(const field of scatterFields[axis]){
      const pt=ev[field+'Pixel'];
      if(!pt)continue;
      const pixel=scatterCenterPixel(q,i,other);
      if(finite(pixel))pt[other]=pixel;
    }
  }
}
function scatterBoundPoint(i,field,raw){
  const other=otherAxis(scatterAxis(field)),locked=scatterCenterPixel(p,i,other);
  if(!finite(locked))throw Error('请先校准或定位中心 '+other.toUpperCase()+' 坐标');
  return bounded({...raw,[other]:locked});
}
function scatterEndpointValue(q,axis,ch,pt){
  return smoothTimeAxis(q)===ch?measuredSmoothTime(q,ch,pt[ch])[ch]:measureProjectAxis(q,axis,pt[ch]);
}
function recalculateScatterBounds(q,i,axis){
  const ch=axis==='r'?'y':axis,row=q.rows[i],ev=q.evidence?.[i];
  if(!ev||numericChannelAxis(q,ch,identity(row))!==axis)return;
  for(const key of scatterBounds(q,row,ch)){
    const pt=ev[key+'Pixel'];
    if(pt&&q.axes[axis].calibrated)row[key]=scatterEndpointValue(q,axis,ch,pt);
  }
  alignScatterBounds(q,i);
}
function editScatterHandle(i,handle,point){
  const row=p.rows[i],ev=(p.evidence??=[])[i]??={};
  if(handle==='pixel'){
    const data=measureAt(point,i);
    Object.assign(row,data);
    ev.pixel=point;delete ev.manualX;delete ev.manualY;
    if(smoothTimeAxis(p))refreshSmoothTime(p);
    for(const ch of ['x','y'])clearMeasuredField(row,ch);
    alignScatterBounds(p,i);
  }else{
    const key=handle.replace(/Pixel$/,''),ch=scatterAxis(key),axis=numericChannelAxis(p,ch,identity(row));
    requireAxisCalibration(axis);
    const pt=scatterBoundPoint(i,key,point);
    row[key]=scatterEndpointValue(p,axis,ch,pt);
    ev[handle]=pt;clearMeasuredField(row,key);
  }
  ev.source='pixel_measurement';
}
function measureScatterError(raw){
  const task=scatterErrorTask();
  if(!task&&p.errorFlow==='fill')throw Error('没有待补充的误差棒');
  if(!task)return false;
  const {index,field}=task;
  if(index<0||!p.rows[index])throw Error('请先选择散点');
  change(()=>{
    selected=index;selectedHandle=field==='y'?'pixel':field+'Pixel';
    if(field!=='y'&&!scatterBounds(p,p.rows[index],scatterAxis(field)).includes(field))throw Error('当前散点未启用此端点');
    editScatterHandle(index,selectedHandle,bounded(raw));
    if(tool.startsWith('band-'))setTool('select');
    else if(categoryScatter(p)&&p.errorFlow!=='fill'&&!scatterErrorTask())nextTarget();
  });
  return true;
}
function editScatterCell(input){
  const {i,key}=input.dataset,raw=input.value.trim();
  if(!change(()=>{
    if(key.startsWith('_'))return setScatterSide(+i,key[1],raw);
    const row=p.rows[i],axis=scatterAxis(key),ev=p.evidence?.[i];
    const percent=printedPercent(raw);
    if(!raw)delete row[key];
    else if(smoothTimeAxis(p)===axis)row[key]=parseSmoothTime(raw).label;
    else{
      const value=percent??Number(raw);
      if(!finite(value))throw Error('请输入有限数值');
      row[key]=value;
    }
    recordTablePercent(row,key,percent===null?null:fieldScale(p,row,key));
    if(ev)delete ev[key+'Pixel'];
  }))table();
}
function manualScatterCenter(index,key){
  const ev=(p.evidence??=[])[index]??={};
  ev.role='transcribed';ev.source='manual_edit';
  ev[key==='x'?'manualX':'manualY']=true;
  if(key==='x')delete ev.fixedX;
  projectScatterCenter(p,index,key);
}
function projectScatterCenter(q,index,key){
  const ev=q.evidence[index];
  if(ev.pixel){
    delete ev.pixel[key];
    const pixel=scatterCenterPixel(q,index,key);
    if(finite(pixel))ev.pixel[key]=pixel;
    else delete ev.pixel;
  }
  alignScatterBounds(q,index);
}
