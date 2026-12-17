// Stack calibration, observation modes and ordinary stack data entry.
const STACK_ENTRY_MODES=['absolute','percent','dual'];
const stackEntryMode=p=>p.stackEntry?.mode??(isPercentStack(p)||p.percentLabels?.[valueAxis(p)]?'percent':'absolute');
const stackEntryPercent=p=>stackEntryMode(p)!=='absolute';
const stackEntrySingle=p=>!!p?.stackEntry?.singleCategory;
const stackEntryCategory=p=>p.categoryObjects.find(c=>c.key===p.stackEntry?.singleCategory)??p.categoryObjects[0];
const stackEntryTargets=p=>stackEntrySingle(p)?[stackEntryCategory(p)].filter(Boolean):p.categoryObjects;
function stackEntrySeries(project,category){
  const skipped=project.assist?.skippedStackSegments;
  return project.series.map((series,i)=>({key:series.key,rank:stackRank(series,i)}))
    .sort((a,b)=>a.rank-b.rank).map(({key})=>key)
    .filter(key=>!isAxislessStack(project)||!skipped?.[stackEntryCode(category,key)]);
}
const stackEntryDirection=p=>isHorizontal(p)?1:-1;
const stackEntryCode=(category,series)=>JSON.stringify([category,series]);
function newStackEntry(mode,calibration='axis'){
  return {mode,calibration,totals:{},geometry:{},draft:null};
}
function migrateAxislessStack(project){
  if(project.stackEntry?.calibration!=='ratio'||isAxislessStack(project))return;
  const a=project.assist,skipped=isPercentStack(project)?a?.skippedPercentSegments:a?.skippedStackSegments;
  if(skipped){
    const occupied=new Set(project.rows.map(row=>stackEntryCode(categoryIdentity(row),identity(row))));
    const draft=project.stackEntry.draft;
    for(const series of draft?.series??[])occupied.add(stackEntryCode(draft.category,series));
    a.skippedStackSegments=Object.fromEntries(Object.entries(skipped).filter(([key,skip])=>skip&&!occupied.has(key)));
  }
  project.kind=isHorizontal(project)?'barh_stack_ratio':'barv_stack_ratio';
}
function validateStackEntry(p,issue){
  const settings=p.stackEntry,mode=settings.mode;
  if(!STACK_ENTRY_MODES.includes(mode)||!['axis','ratio'].includes(settings.calibration))
    issue('error','堆叠录入设置不完整');
  if(stackEntrySingle(p)&&unique(p.rows.map(categoryIdentity)).length>1)
    issue('error','单根无类别轴堆叠只能有一个类别位置');
  if(Object.values(settings.totals??{}).some(total=>!finite(total)||total<0))
    issue('error','整柱总量必须为有限的非负数');
  const seen=new Set();
  for(const [i,row] of p.rows.entries()){
    const key=stackEntryCode(categoryIdentity(row),identity(row));
    if(row.stack_order!==undefined&&(!Number.isSafeInteger(row.stack_order)||row.stack_order<0))
      issue('error','堆叠顺序必须为非负整数');
    if(seen.has(key))issue('error','同一类别和系列只能有一个堆叠段');
    seen.add(key);
    if(Object.hasOwn(row,'absolute_value')&&!finite(row.absolute_value))
      issue('error','第 '+(i+1)+' 行的绝对值必须是有限数字');
  }
  if(stackEntryPercent(p))validatePercentStack({...p,percentStackRatioCategories:{}},issue);
}
function stackEntryChannel(gt){
  if(markType(gt?.mark)!=='bar'||gt?.encoding?.order?.field!=='stack_order')return null;
  return ['x','y'].find(ch=>{
    const def=gt.encoding[ch];
    return def?.field==='value'&&def.type==='quantitative'&&def.stack==='zero';
  })??null;
}
function importStackEntry(s,preferred,flags){
  const val=stackEntryChannel(s),cat=val==='x'?'y':'x';
  if(!val)throw Error('无轴比例堆叠需要连续数值通道与堆叠顺序');
  const single=!s.encoding[cat], rows=s.data?.values, extended=rows?.some?.(row=>row&&Object.hasOwn(row,'absolute_value'));
  if(!Array.isArray(rows)||!rows.length||rows.some(r=>!r||Object.hasOwn(r,'absolute_value')&&!finite(r.absolute_value)))
    throw Error('堆叠图的 absolute_value 必须是有限数值');
  if(single&&(rows.some(r=>present(r.category)||present(r.category_id))||s.encoding[val+'2']||s.encoding[cat+'Offset']))
    throw Error('单根无类别轴堆叠只接受一个数值通道及堆叠系列');
  const input=single?{...s,encoding:{...s.encoding,[cat]:{field:'category',type:'nominal',sort:null}},
    data:{values:rows.map(row=>({...row,category:UNNAMED_CATEGORY}))}}:s;
  const prefix=val==='x'?'barh_stack':'barv_stack';
  const kind=flags[val]?(preferred===prefix?prefix:prefix+'_percent'):prefix;
  const p=baseImport(input,kind,flags);
  const ratioKind=prefix+'_ratio',axisless=single||preferred===ratioKind;
  p.stackEntry=newStackEntry(extended?'dual':flags[val]?'percent':'absolute',axisless?'ratio':'axis');
  if(axisless)p.kind=ratioKind;
  if(single)p.stackEntry.singleCategory=p.categoryObjects[0].key;
  p.evidence=rows.map((row,i)=>{
    const evidence={role:'transcribed',source:'imported_gt',valueOverride:true};
    if(Object.hasOwn(row,'absolute_value')){
      p.rows[i].absolute_value=row.absolute_value;
      evidence.absoluteOverride=true;
    }
    return evidence;
  });
  const errors=validate(p).filter(issue=>issue.severity==='error');
  if(errors.length)throw Error(errors.map(issue=>issue.message).join('\n'));
  return p;
}
function stackEntryPreview(gt,p){
  const val=stackEntryChannel(gt),cat=val==='x'?'y':'x';
  const enc=gt.encoding,rows=gt.data.values;
  const single=!enc[cat],axisless=p?.stackEntry?p.stackEntry.calibration==='ratio':single;
  const percent=isPercentFormat(enc[val].axis),seriesChannel=enc.color?.field;
  const ids=unique(rows.map(row=>row[seriesChannel]));
  const bar=copy(gt);
  delete bar.title;
  delete bar.usermeta;
  bar.width=232;
  bar.height=val==='x'?(single?36:Math.max(55,unique(rows.map(row=>row.category_id??row.category)).length*31)):165;
  if(single){
    bar.data.values=rows.map(row=>({...row,_stackPosition:0}));
    bar.encoding[cat]={field:'_stackPosition',type:'nominal',axis:null};
    bar.mark={...bar.mark,size:val==='x'?26:62};
  }
  for(const channel of [val,cat])if(bar.encoding[channel]){
    const def=bar.encoding[channel];
    def.title??=null;
    if(axisless)def.axis=null;
  }
  if(bar.encoding.color){
    bar.encoding.color.legend=axisless||p?.legend===false?null:{title:null};
    if(p)bar.encoding.color.scale={domain:ids,range:ids.map(id=>{
      const name=rows.find(row=>row[seriesChannel]===id)?.series??id;
      return p.series.find(series=>series.name===name)?.color??'#4263eb';
    })};
  }
  const labels=rows.map((row,i)=>{
    const value=percent?shiftDecimal(row.value,2)+'%':String(row.value);
    const category=present(row.category)&&row.category!==UNNAMED_CATEGORY?row.category:null;
    const label=[category,row.series,value,finite(row.absolute_value)?String(row.absolute_value):null].filter(present).join(' · ');
    return {_label:label,_index:i};
  });
  const key={data:{values:labels},width:232,height:{step:16},
    mark:{type:'text',align:'left',limit:232,color:'#243344'},
    encoding:{x:{value:1},y:{field:'_index',type:'ordinal',sort:'ascending',axis:null},text:{field:'_label'}}};
  return {...(present(gt.title)?{title:gt.title}:{}),vconcat:[bar,key],spacing:7,config:{view:{stroke:null}}};
}

function switchStackEntryMode(project,mode){
  const before=stackEntryMode(project),settings=project.stackEntry;
  if((before==='absolute')!==(mode==='absolute')){
    for(const [i,row] of project.rows.entries()){
      const evidence=project.evidence[i]??={};
      const captured=settings.geometry[categoryIdentity(row)]?.series.includes(identity(row));
      if(before==='absolute'){
        if(finite(row.value))row.absolute_value=row.value;
        else delete row.absolute_value;
        evidence.absoluteOverride=!!evidence.valueOverride||!captured;
        row.value=row._stackPercent??null;
        evidence.valueOverride=!!evidence.stackPercentOverride;
        delete row._stackPercent;
        delete evidence.stackPercentOverride;
      }else{
        row._stackPercent=row.value;
        evidence.stackPercentOverride=!!evidence.valueOverride;
        row.value=row.absolute_value??null;
        evidence.valueOverride=!!evidence.absoluteOverride||finite(row.value)&&!captured;
        delete row.absolute_value;
        delete evidence.absoluteOverride;
      }
      // The former value belonged to a different scientific field.
      clearMeasuredField(row,'value');
    }
  }
  settings.mode=mode;
  recalculateStackEntry(project);
}
function stackEntryAmounts(project,geometry,total,hasManual){
  const axis=valueAxis(project), points=geometry.points.map(pt=>pt[axis]);
  const sizes=points.slice(1).map((point,i)=>Math.abs(point-points[i]));
  if(geometry.calibration==='axis'){
    const scale=project.axes[axis];
    if(!scale.calibrated)return null;
    const values=points.map(point=>pixelToValue(point,scale));
    const amounts=values.slice(1).map((value,i)=>decimalDifference(value,values[i]));
    if(project.percentLabels?.[axis])return amounts.map(amount=>({
      percent:quantizeMeasurement(Math.abs(amount),{percent:true}),
      absolute:finite(total)?quantizeMeasurement(Math.abs(amount)/100*total,{computed:true}):null
    }));
    const widths=amounts.map(Math.abs);
    return stackEntryRelativeAmounts(widths,null,hasManual).map(({percent},i)=>({
      percent,absolute:quantizeMeasurement(amounts[i],{computed:true})
    }));
  }
  return stackEntryRelativeAmounts(sizes,total,hasManual);
}
function stackEntryRelativeAmounts(sizes,total,hasManual){
  const sum=sizes.reduce((a,b)=>a+b,0);
  if(!(sum>0)&&sizes.every(n=>n===0))return sizes.map(()=>({percent:0,absolute:finite(total)?0:null}));
  let percentages;
  if(!hasManual){
    try{percentages=percentageParts(sizes);}catch{/* Keep independently rounded values for very small segments. */}
  }
  return sizes.map((size,i)=>{
    const share=size/sum;
    return {percent:percentages?.[i]??quantizeMeasurement(share*100,{percent:true}),
      absolute:finite(total)?quantizeMeasurement(share*total,{computed:true}):null};
  });
}
function recalculateStackEntry(project,onlyCategory){
  const settings=project.stackEntry;
  if(!settings)return;
  const rows=new Map(project.rows.map((row,i)=>[stackEntryCode(categoryIdentity(row),identity(row)),i]));
  for(const [category,geometry] of Object.entries(settings.geometry)){
    if(onlyCategory!==undefined&&category!==onlyCategory)continue;
    const indices=geometry.series.map(series=>rows.get(stackEntryCode(category,series)));
    const values=stackEntryAmounts(project,geometry,settings.totals[category],
      stackEntryPercent(project)&&indices.some(i=>project.evidence?.[i]?.valueOverride));
    if(!values)continue;
    for(const [j,i] of indices.entries()){
      if(i===undefined)continue;
      const row=project.rows[i],evidence=project.evidence?.[i],amount=values[j];
      if(!evidence?.valueOverride){
        row.value=stackEntryPercent(project)?amount.percent:amount.absolute;
        clearMeasuredField(row,'value');
      }
      if(settings.mode==='dual'&&!evidence?.absoluteOverride){
        const total=settings.totals[category];
        const absolute=evidence?.valueOverride&&finite(total)?
          quantizeMeasurement(row.value/100*total,{computed:true}):amount.absolute;
        if(finite(absolute))row.absolute_value=absolute;
        else delete row.absolute_value;
      }
    }
  }
  if(settings.mode==='dual')for(const [i,row] of project.rows.entries()){
    const category=categoryIdentity(row),evidence=project.evidence?.[i];
    if(onlyCategory!==undefined&&category!==onlyCategory||
      !evidence?.valueOverride||evidence.absoluteOverride||
      settings.geometry[category]?.series.includes(identity(row)))continue;
    const total=settings.totals[category];
    if(finite(total)&&finite(row.value))row.absolute_value=quantizeMeasurement(row.value/100*total,{computed:true});
    else delete row.absolute_value;
  }
}

function stackEntryTarget(){
  const a=assist();
  return stackEntrySingle(p)?stackEntryCategory(p)?.key:a.category;
}
function stackEntryPoint(raw,start){
  const pt=bounded(raw),axis=valueAxis(p);
  return start?{...start,[axis]:pt[axis]}:pt;
}
function stackEntryCapture(){
  const category=stackEntryTarget(),settings=p.stackEntry,series=stackEntrySeries(p,category);
  const draft=settings.draft;
  if(draft?.category===category&&draft.calibration===settings.calibration&&
      draft.series.length===series.length&&draft.series.every((key,i)=>key===series[i]))return draft;
  return {category,calibration:settings.calibration,series,points:[]};
}
function stackEntryPrompt(draft){
  const n=draft.points.length;
  if(!n)return '取整柱起点';
  if(draft.calibration==='ratio'){
    if(n===1)return '取整柱终点';
    return '取第 '+(n-1)+' 个段间边界';
  }
  return n===draft.series.length?'取整柱终点':'取第 '+n+' 个段间边界';
}
function stackEntryAddObservation(category,key){
  const i=p.rows.length;
  p.rows.push({category:categoryName(p,category),series:seriesName(p,key),
    _categoryKey:category,_seriesKey:key,value:null});
  (p.evidence??=[])[i]={role:'transcribed',source:'manual_entry'};
  return i;
}
function finishStackEntryCapture(draft,points){
  const {category,series,calibration}=draft;
  p.stackEntry.geometry[category]={calibration,series,points};
  p.stackEntry.draft=null;
  for(const key of series){
    const row=targetIndex({category,series:key});
    selected=row<0?stackEntryAddObservation(category,key):row;
    const evidence=(p.evidence??=[])[selected]??={};
    if(!evidence.valueOverride){
      evidence.role='observation';
      evidence.source='stack_entry_measurement';
    }
  }
  recalculateStackEntry(p,category);
  selectedHandle='pixel';
  advanceStackEntryCategory(category);
}
function advanceStackEntryCategory(category){
  const categories=stackEntryTargets(p).map(c=>c.key);
  const next=categories.slice(categories.indexOf(category)+1).find(key=>
    !p.stackEntry.geometry[key]&&stackEntrySeries(p,key).length);
  if(next){
    const a=assist();
    a.category=next;a.series=stackEntrySeries(p,next)[0];
  }
}
function stackEntryMeasuredCount(draft){
  return Math.max(0,draft.points.length-2);
}
function canSkipStackEntrySeries(target,draft){
  const index=draft.series.indexOf(target.series);
  return !!target.category&&index>=stackEntryMeasuredCount(draft)&&targetIndex(target)<0;
}
function skipStackEntrySeries(){
  const a=assist(),draft=stackEntryCapture();
  const target={category:draft.category,series:a.series};
  if(!canSkipStackEntrySeries(target,draft))return;
  change(()=>{
    (a[stackSkipField()]??={})[percentTargetKey(target)]=true;
    const series=draft.series.filter(key=>key!==target.series);
    if(!series.length){
      if(p.stackEntry.draft===draft)p.stackEntry.draft=null;
      advanceStackEntryCategory(target.category);
      return;
    }
    a.series=series[Math.min(stackEntryMeasuredCount(draft),series.length-1)];
    if(p.stackEntry.draft!==draft)return;
    const next={...draft,series};
    if(draft.points.length===series.length+1)completeStackEntryCapture(next,draft.points);
    else p.stackEntry.draft=next;
  });
}
function completeStackEntryCapture(draft,points){
  const ordered=draft.calibration==='ratio'?[points[0],...points.slice(2),points[1]]:points;
  finishStackEntryCapture(draft,ordered);
}
function recordStackEntryPoint(raw){
  if(p.stackEntry.calibration==='axis')calibrated();
  const draft=stackEntryCapture(),{category,series,calibration,points}=draft;
  if(!category||!series.length)throw Error('请先设置类别位置及堆叠段数');
  if(!points.length&&p.stackEntry.geometry[category]?.calibration===calibration&&
      p.stackEntry.draft!==draft)throw Error('整柱已标注，请选择「开始取点 / 重测」');
  const pt=stackEntryPoint(raw,points[0]),axis=valueAxis(p),direction=stackEntryDirection(p);
  if(calibration==='axis')pixelCalibration(pt[axis],p.axes[axis]);
  if(points.length){
    const previous=calibration==='ratio'&&points.length===2?points[0]:points.at(-1);
    if(direction*(pt[axis]-previous[axis])<=0||
      calibration==='ratio'&&points.length>=2&&direction*(points[1][axis]-pt[axis])<=0)
      throw Error('请按'+(horizontal()?'从左到右':'从下到上')+'的顺序选择不同的柱段边界');
  }
  change(()=>{
    const next=[...points,pt];
    if(next.length===series.length+1)completeStackEntryCapture(draft,next);
    else{
      p.stackEntry.draft={...draft,points:next};
      if(calibration==='ratio'&&next.length>=2)assist().series=series[stackEntryMeasuredCount(p.stackEntry.draft)];
    }
  });
}
function drawStackEntry(mark){
  const settings=p.stackEntry, draft=settings.draft, color='#008b7e';
  for(const [key,geometry] of Object.entries(settings.geometry)){
    if(draft?.category===key||!stackEntryTargets(p).some(category=>category.key===key))continue;
    geometry.points.forEach((point,i)=>mark(point,color,i+1));
  }
  draft?.points.forEach((point,i)=>mark(point,'#d48115',i+1));
}
function addStackEntryRow(){
  const category=stackEntryTarget();
  const keys=stackEntrySeries(p,category);
  const current=assist().series;
  const free=key=>targetIndex({category,series:key})<0;
  const series=free(current)&&keys.includes(current)?current:keys.find(free);
  if(!category||!series){toast('当前类别的系列都已有记录');return;}
  change(()=>{
    selected=stackEntryAddObservation(category,series);
    selectedHandle='pixel';
    assist().series=series;
  });
  document.querySelector(`[data-i="${selected}"][data-key="value"]`)?.focus();
}
function editStackEntryCell(i,field,input){
  if(!change(()=>{
    const raw=input.value.trim(),label=printedPercent(raw);
    if(label!==null&&(field==='absolute_value'||!stackEntryPercent(p)))throw Error('请输入原图绝对数值');
    const value=raw===''?null:label??Number(raw);
    if(value!==null&&!finite(value))throw Error('请输入有限数值');
    const row=p.rows[i],evidence=(p.evidence??=[])[i]??={};
    clearMeasuredField(row,field);
    if(field==='absolute_value'){
      if(value===null)delete row.absolute_value;
      else row.absolute_value=value;
      evidence.absoluteOverride=finite(value);
    }else{
      row.value=value;
      evidence.valueOverride=finite(value);
      evidence.source=evidence.valueOverride?'manual_edit':'stack_entry_measurement';
      evidence.role=evidence.valueOverride?'transcribed':'observation';
    }
    recalculateStackEntry(p,categoryIdentity(row));
  }))table();
}
function syncStackEntryForm(){
  $('stackEntrySetup').hidden=!extendedStack(p);
  if(!extendedStack(p))return;
  const settings=p.stackEntry;
  $('stackEntryMode').value=stackEntryMode(p);
  $('stackEntrySingle').checked=stackEntrySingle(p);
  $('stackEntryCount').value=p.series.length;
  if(stackEntrySingle(p)){
    $('categoryLabel').hidden=$('activeCategoryLabel').hidden=true;
    $(valueAxis(p)==='x'?'yTitle':'xTitle').parentElement.hidden=true;
  }
  $('percentStackRatioControls').hidden=true;
  $('calibrationPanel').hidden=settings.calibration==='ratio';
  document.querySelector('[data-tool="calibrate"]').hidden=settings.calibration==='ratio';
  $('tableNote').textContent=settings.mode==='dual'?
    '占比按原图百分数录入。绝对值可留空，手填值优先于测量。':'手填值优先于测量。';
}
function syncStackEntryAssist(){
  if(!extendedStack(p))return;
  const category=stackEntryTarget(),draft=stackEntryCapture(),settings=p.stackEntry;
  $('percentStackEndpoints').hidden=true;
  $('skipPercentStack').hidden=!isAxislessStack(p)||stackEntrySingle(p);
  $('skipPercentStack').disabled=!canSkipStackEntrySeries({category,series:assist().series},draft);
  $('categoryLock').hidden=$('sequenceLabel').hidden=$('nextTarget').hidden=true;
  if(stackEntrySingle(p)){
    $('activeCategoryLabel').hidden=$('targetGrid').hidden=true;
    $('targetHint').textContent=$('targetTop').textContent='单根无类别轴堆叠';
  }
  if(!category)return;
  if(document.activeElement!==$('stackEntryTotal'))$('stackEntryTotal').value=settings.totals[category]??'';
  $('stackEntryStart').disabled=!image||!draft.series.length;
  const done=settings.geometry[category]?.calibration===settings.calibration&&settings.draft!==draft;
  const target=stackEntrySingle(p)?'当前柱':categoryName(p,category);
  const status=done?'已完成取点':draft.series.length?stackEntryPrompt(draft):'当前类别没有待测系列';
  $('stackEntryStatus').textContent=target+' · '+status;
  if(tool==='point')$('hint').textContent=status+(done?'。可选择重测。':' · '+(horizontal()?'从左到右':'从下到上'));
}
function bindStackEntryTools(){
  $('stackEntryMode').onchange=e=>{
    if(!change(()=>switchStackEntryMode(p,e.target.value),{form:true}))syncStackEntryForm();
  };
  $('stackEntrySingle').onchange=e=>{
    if(!change(()=>{
      const settings=p.stackEntry;
      if(e.target.checked){
        const keys=unique(p.rows.map(categoryIdentity));
        if(keys.length>1)throw Error('当前已有多个类别位置的记录');
        const category=keys.length?p.categoryObjects.find(c=>c.key===keys[0]):
          stackEntryCategory(p)??addObject(p,'category',UNNAMED_CATEGORY);
        settings.singleCategory=category.key;
        assist().category=category.key;
      }else delete settings.singleCategory;
      settings.draft=null;
    },{form:true}))syncStackEntryForm();
  };
  $('stackEntrySetCount').onclick=()=>{
    const count=$('stackEntryCount').valueAsNumber;
    if(!Number.isSafeInteger(count)||count<1||count>10000){toast('请输入 1–10000 个堆叠段');return;}
    const removed=new Set(p.series.slice(count).map(s=>s.key));
    if(p.rows.some(row=>removed.has(identity(row)))&&!confirm('减少段数会删除末尾系列及其记录。继续？'))return;
    change(()=>{
      const names=p.series.slice(0,count).map(s=>s.name);
      let i=1;
      const used=new Set(names);
      while(names.length<count){
        const name='Series '+i++;
        if(used.has(name))continue;
        used.add(name);names.push(name);
      }
      setObjectNames(p,'series',names);
      if(p.stackEntry)p.stackEntry.draft=null;
      selected=-1;
    },{form:true});
  };
  $('stackEntryTotal').onchange=e=>{
    const category=stackEntryTarget(),raw=e.target.value.trim();
    if(!change(()=>{
      if(!category)throw Error('请先选择类别位置');
      const total=Number(raw);
      if(raw&&(!finite(total)||total<0))throw Error('请输入有限的非负总量');
      if(raw)p.stackEntry.totals[category]=total;
      else delete p.stackEntry.totals[category];
      recalculateStackEntry(p,category);
    }))e.target.value=p.stackEntry.totals[category]??'';
  };
  $('stackEntryStart').onclick=()=>change(()=>{
    p.stackEntry.draft={...stackEntryCapture(),points:[]};
    setTool('point');
  });
}

// Match repeated names one occurrence at a time. A single edited input only
// replaces its own series, including when the new label already exists.
function matchStackSeries(project,names){
  const byName=new Map();
  for(const item of project.series){
    const name=String(item.name).trim();
    if(!byName.has(name))byName.set(name,[]);
    byName.get(name).push(item);
  }
  return names.map(name=>byName.get(name)?.shift());
}

function refreshStackRanks(project){
  if(!project.rows.some(r=>present(r.stack_order)))return;
  const ranks=new Map(project.series.map((s,i)=>[s.key,i]));
  for(const row of project.rows)row.stack_order=ranks.get(identity(row));
}

function applyStackSeries(project,names,matches){
  const removed=new Set(project.series.filter(s=>!matches.includes(s)).map(s=>s.key));
  const changed=matches.length!==project.series.length||matches.some((s,i)=>s!==project.series[i]);
  if(!changed)return;
  const retained=matches.filter(Boolean);
  project.series=matches.map((s,i)=>{
    if(s)return s;
    const added=newObject({...project,series:retained},'series',names[i]);
    retained.push(added);
    return added;
  });
  const keep=project.rows.flatMap((row,i)=>removed.has(identity(row))?[]:[i]);
  project.rows=keep.map(i=>project.rows[i]);
  if(project.evidence)project.evidence=keep.map(i=>project.evidence[i]);
  refreshStackRanks(project);
  const a=project.assist;
  if(a){
    delete a.percentStackEndpoint;
    delete a.stackPendingEnd;
    if(removed.has(a.series))a.series=project.series[0].key;
  }
  const discarded=new Set();
  for(const category of project.categoryObjects)for(const key of removed){
    const code=stackEntryCode(category.key,key);
    discarded.add(code);
    delete a?.skippedStackSegments?.[code];
  }
  if(project.stackRowOrder)project.stackRowOrder=project.stackRowOrder.filter(key=>!discarded.has(key));
}

function editStackSeriesNames(names,matches=matchStackSeries(p,names)){
  if(!names.length){toast('至少保留一个系列');return false;}
  const retained=new Set(matches.filter(Boolean).map(s=>s.key));
  const count=p.rows.filter(row=>!retained.has(identity(row))).length;
  if(count&&!confirm('将移除 '+(p.series.length-retained.size)+' 个不再使用的系列及其 '+count+' 条记录。继续？'))return false;
  return change(()=>{
    applyStackSeries(p,names,matches);
    selected=-1;pendingStart=null;
  },{form:true});
}

// Ordinary stacks can mix imported ranks with new measurements and typed amounts.
function completeStackRanks(project){
  const rows=project.rows;
  if(!rows.some(r=>present(r.stack_order))||rows.every(r=>present(r.stack_order)))return;
  const known=new Map(),used=new Map();
  for(const row of rows){
    const category=categoryIdentity(row);
    if(!used.has(category))used.set(category,new Set());
    if(!present(row.stack_order))continue;
    used.get(category).add(row.stack_order);
    known.set(identity(row),row.stack_order);
  }
  for(const row of rows){
    if(present(row.stack_order))continue;
    const series=identity(row),occupied=used.get(categoryIdentity(row));
    let rank=known.get(series)??project.series.findIndex(s=>s.key===series);
    if(occupied.has(rank))rank=0;
    while(occupied.has(rank))rank++;
    row.stack_order=rank;
    occupied.add(rank);
    if(!known.has(series))known.set(series,rank);
  }
}

// Empty slots are editor targets, never observations. Reordering changes only their display numbers.
function categorySeriesSlots(){
  const byKey=new Map();
  p.rows.forEach((row,i)=>{
    const key=stackEntryCode(categoryIdentity(row),identity(row));
    if(!byKey.has(key))byKey.set(key,[]);
    byKey.get(key).push(i);
  });
  return p.categoryObjects.flatMap(c=>p.series.flatMap(s=>{
    const key=stackEntryCode(c.key,s.key);
    return (byKey.get(key)??[-1]).map(i=>({key,i,category:c.key,series:s.key}));
  }));
}
function stackGridSlots(){
  const slots=categorySeriesSlots();
  if(p.stackRowOrder){
    const order=new Map(p.stackRowOrder.map((key,i)=>[key,i]));
    slots.sort((a,b)=>(order.get(a.key)??order.size)-(order.get(b.key)??order.size));
  }
  return slots;
}
// Canvas pointer moves reuse the numbering of the last rendered table.
let stackDisplayNumbers=[];
function renderStackGrid(keepInputs=false){
  const slots=stackGridSlots(),body=$('tableBody');
  stackDisplayNumbers=[];
  if(!keepInputs||body.rows.length!==slots.length){
    $('tableHead').innerHTML='<tr><th>编号 / 调序</th><th>类别</th><th>系列</th><th>段值</th><th>状态</th><th>操作</th><th>段起点</th><th>段终点</th></tr>';
    body.innerHTML=slots.map(({category,series},j)=>{
      const label=categoryName(p,category),name=label===UNNAMED_CATEGORY?'未命名':label;
      const input=field=>`<input type="text" inputmode="decimal" data-key="${field}" aria-label="第${j+1}行 ${columnNames[field]}" placeholder="—">`;
      return `<tr data-stack-slot="${j}"><td>${j+1}
        <button class="small" data-shift="-1" title="上移编号" ${j?'':'disabled'}>↑</button>
        <button class="small" data-shift="1" title="下移编号" ${j===slots.length-1?'disabled':''}>↓</button></td>
        <td>${esc(name)} <small>C${p.categoryObjects.findIndex(c=>c.key===category)+1}</small></td>
        <td>${esc(seriesName(p,series))} <small>S${p.series.findIndex(s=>s.key===series)+1}</small></td>
        <td>${input('value')}</td><td data-status></td>
        <td><button class="small" data-stack-empty></button> <button class="small" data-stack-measure>取点</button></td>
        <td>${input('start')}</td><td>${input('end')}</td></tr>`;
    }).join('');
  }
  const a=assist();
  slots.forEach((slot,j)=>{
    const tr=body.rows[j],i=slot.i,row=p.rows[i],empty=!row&&skippedStackTarget(slot);
    if(row){
      tr.dataset.row=i;
      stackDisplayNumbers[i]=j+1;
    }else delete tr.dataset.row;
    tr.classList.toggle('selected',row?i===selected:selected<0&&slot.key===percentTargetKey(a));
    tr.querySelector('[data-status]').textContent=empty?'已标空':!finite(row?.value)?'待填写':p.evidence?.[i]?.pixel?'已测量':'已录入';
    tr.querySelector('[data-stack-empty]').textContent=empty?'取消标空':'标空';
    for(const input of tr.querySelectorAll('[data-key]')){
      input.dataset.i=j;
      input.value=row?.[input.dataset.key]??'';
    }
  });
  $('countBadge').textContent=p.rows.length+' 条记录 / '+slots.length+' 个位置';
  syncHistoryControls();
}
function selectStackSlot(tr){
  const slot=stackGridSlots()[+tr.dataset.stackSlot],a=assist();
  if(percentTargetKey(a)!==slot.key){
    pendingStart=null;
    delete a.percentStackEndpoint;
  }
  a.category=slot.category;a.series=slot.series;
  selected=slot.i;selectedHandle='pixel';
  return slot;
}
function clickStackCell(event){
  const tr=event.target.closest('[data-stack-slot]');
  if(!tr)return;
  const slot=selectStackSlot(tr),button=event.target.closest('button');
  if(button?.hasAttribute('data-shift')){
    const j=+tr.dataset.stackSlot,k=j+Number(button.dataset.shift);
    change(()=>{
      const order=stackGridSlots().map(s=>s.key);
      [order[j],order[k]]=[order[k],order[j]];
      p.stackRowOrder=order;
    });
    return;
  }
  if(button?.hasAttribute('data-stack-empty')){
    change(()=>{
      resetStackCapture(slot);
      if(skippedStackTarget(slot))clearStackSkip(slot);
      else{
        if(slot.i>=0)removeStackObservation(slot.i);
        (assist()[stackSkipField()]??={})[slot.key]=true;
      }
    });
    return;
  }
  if(button?.hasAttribute('data-stack-measure')){
    const a=assist();
    a.percentStackEndpoint={target:slot.key,field:percentStackEndpoint(a)};
    setTool('point');
  }
  if(event.target.dataset.key==='start')selectedHandle='startPixel';
  for(const row of $('tableBody').rows)row.classList.toggle('selected',row===tr);
  syncAssist();draw();
}
function resetStackCapture(slot){
  pendingStart=null;
  delete p.assist.percentStackEndpoint;
  if(p.assist.stackPendingEnd?.target===slot.key)delete p.assist.stackPendingEnd;
}
function removeStackObservation(i){
  p.rows.splice(i,1);
  p.evidence?.splice(i,1);
  selected=-1;
}
function editStackCell(input){
  const field=input.dataset.key,raw=input.value.trim(),printed=printedPercent(raw);
  const value=raw===''?null:printed??Number(raw);
  if(value!==null&&!finite(value)){toast('请输入有限数值或百分比');renderStackGrid(true);return;}
  const slot=selectStackSlot(input.closest('tr'));
  change(()=>{
    resetStackCapture(slot);
    if(value===null&&field==='value'){
      if(slot.i>=0)removeStackObservation(slot.i);
      return;
    }
    if(value===null&&slot.i<0)return;
    clearStackSkip(slot);
    const i=slot.i<0?stackEntryAddObservation(slot.category,slot.series):slot.i;
    selected=i;
    const row=p.rows[i];
    recordTablePercent(row,field,printed===null?null:valueAxis(p));
    if(field==='value'){
      row.value=value;
      if(p.stackEndpointMode==='explicit'&&finite(row.start))row.end=row.start+value;
      else{
        delete row.start;delete row.end;
        clearMeasuredField(row,'start');clearMeasuredField(row,'end');
      }
    }else{
      if(value===null)delete row[field];else row[field]=value;
      if(finite(row.start)&&finite(row.end)){
        clearMeasuredField(row,'value');
        updateStackAmount(row);
      }
    }
    (p.evidence??=[])[i]={role:'transcribed',source:'manual_edit'};
  },{keepTable:true});
  renderStackGrid(true);
}
