const mosaicModeNames=[['absolute','手动绝对值'],['percent','手动百分比'],['auto','自动测量百分比']];
function mosaicTask(p){
  function pending(level,entries,category){
    return p.mosaic.modes[level]==='auto'&&entries.length>1&&entries.some(entry=>!entry.manual)&&
      mosaicValidBoundarySet(p,level,category,entries)?.points.length!==entries.length-1;
  }
  let target;
  if(pending('primary',p.categoryObjects))target={level:'primary',entries:p.categoryObjects};
  else{
    const groups=mosaicDataGroups(p).filter(({group,rows})=>pending('secondary',rows,group.key));
    const next=groups.find(({group})=>group.key===p.assist?.category)??groups[0];
    if(next)target={level:'secondary',category:next.group.key,entries:next.rows};
  }
  if(!target)return null;
  if(p.mosaic.bounds.length<2)return {bounds:true,index:p.mosaic.bounds.length};
  return {...target,index:mosaicValidBoundarySet(p,target.level,target.category,target.entries)?.points.length??0};
}
function mosaicTargetLabel(task){
  if(!task)return '数据可手工录入，也可选择自动测量百分比';
  if(task.bounds)return task.index?'取整体右下角':'取整体左上角';
  const group=task.level==='secondary'?p.categoryObjects.find(obj=>obj.key===task.category):null;
  const title=group?group.name||'第 '+(p.categoryObjects.indexOf(group)+1)+' 组':'一级类别';
  const axis=mosaicAxis(p,task.level);
  return title+' · 第 '+(task.index+1)+' 个分界 · '+(axis==='x'?'从左到右':'从上到下');
}
function syncMosaicForm(){
  $('mosaicSetup').hidden=$('mosaicMeasure').hidden=$('mosaicNames').hidden=!isMosaic(p);
  if(!isMosaic(p))return;
  for(const id of ['seriesSection','categoryLabel','activeCategoryLabel','calibrationPanel'])$(id).hidden=true;
  $('activeSeries').closest('label').hidden=$('legend').parentElement.hidden=true;
  document.querySelector('[data-tool="calibrate"]').hidden=true;
  $('orderGuide').textContent='一级类别与组内矩形分别选择录入方式，按原图从左到右或从上到下排列。';
  $('tableNote').textContent='一级数值在上方分组区编辑。同组矩形共用该值。';
  $('mosaicCategoryCount').value=p.categoryObjects.length||'';
  $('mosaicPrimaryNames').value=p.categoryObjects.map(group=>group.name).join('\n');
  $('mosaicSecondaryNames').value=(p.mosaic.seriesNames??unique(p.rows.map(row=>row.series).filter(present))).join('\n');
  $('mosaicExtras').checked=!!p.mosaic.showExtras;
  for(const level of Object.keys(MOSAIC_LEVELS)){
    options($(level==='primary'?'mosaicPrimaryMode':'mosaicSecondaryMode'),mosaicModeNames,p.mosaic.modes[level]);
    $(level==='primary'?'mosaicPrimaryGap':'mosaicSecondaryGap').value=p.mosaic.gaps[level];
  }
}
function syncMosaicAssist(){
  if(!isMosaic(p))return;
  const a=assist(),groups=mosaicDataGroups(p,{includeMissing:true});
  for(const id of ['numericLock','categoryLock','unlockPoint','targetGrid','targetProgress'])$(id).hidden=true;
  $('targetProgress').textContent='';
  const task=mosaicTask(p);
  $('targetTop').textContent=$('targetHint').textContent=mosaicTargetLabel(task);
  if(tool==='point')$('hint').textContent=task?mosaicTargetLabel(task):'自动测量已完成。可编辑数据记录或重取边界。';
  const label=({group},i)=>group.name||'第 '+(i+1)+' 组';
  options($('mosaicActiveGroup'),groups.map((entry,i)=>[entry.group.key,label(entry,i)]),a.category);
  const activeGroup=groups.find(({group})=>group.key===a.category);
  $('addRow').disabled=!activeGroup;
  $('deleteRow').disabled=!p.rows[selected];
  const countInput=$('mosaicSeriesCount');
  if(document.activeElement!==countInput)countInput.value=activeGroup?.rows.length??'';
  countInput.disabled=$('mosaicApplySeriesCount').disabled=!activeGroup;
  $('mosaicResetBounds').disabled=!p.mosaic.bounds.length;
  $('mosaicResetPrimary').disabled=!p.mosaic.primary;
  $('mosaicResetSecondary').disabled=!p.mosaic.secondary[a.category];
}
function renderMosaicTable(){
  const groups=mosaicDataGroups(p,{includeMissing:true});
  const primaryPercent=p.mosaic.modes.primary!=='absolute',secondaryPercent=p.mosaic.modes.secondary!=='absolute';
  const extras=p.mosaic.showExtras;
  const levelLabel=(text,pct)=>text+(pct?' (%)':'');
  const groupCell=(group,i,field,title)=>{
    const text=field==='name';
    return `<td><input aria-label="第 ${i+1} 组 ${title}" data-mosaic-group="${i}" data-mosaic-field="${field}"
      value="${esc(group[field])}"${text?'':' inputmode="decimal"'}></td>`;
  };
  $('mosaicGroupHead').innerHTML='<tr><th>顺序</th><th>一级类别</th><th>'+levelLabel('一级数值',primaryPercent)+'</th>'+
    (primaryPercent?'<th>一级绝对值</th>':'')+'<th>矩形数</th></tr>';
  $('mosaicGroups').innerHTML=groups.map(({group,rows},i)=>
    `<tr><td>${mosaicMoveButtons('group',i,i,groups.length)} ${i+1}</td>
      ${groupCell(group,i,'name','一级类别')}${groupCell(group,i,'category_value','一级数值')}
      ${primaryPercent?groupCell(group,i,'category_absolute_value','一级绝对值'):''}
      <td>${rows.filter(row=>!row.missing).length}</td></tr>`).join('');
  const columns=[['series','二级类别'],['value',levelLabel('二级数值',secondaryPercent)],
    ...(secondaryPercent?[['absolute_value','二级绝对值']]:[]),
    ...(extras?[['total_share','整体占比 (%)'],['value_label','原始标签']]:[])];
  $('tableHead').innerHTML='<tr><th>顺序</th><th>一级类别</th>'+columns.map(([,label])=>'<th>'+label+'</th>').join('')+'<th>缺失</th></tr>';
  const indexes=new Map(p.rows.map((row,i)=>[row,i]));
  $('tableBody').innerHTML=groups.flatMap(({group,rows},groupIndex)=>rows.map((row,j)=>{
    const i=indexes.get(row);
    const cells=columns.map(([field,label])=>{
      const disabled=row.missing&&field!=='series';
      const value=disabled?'':field==='total_share'&&finite(row[field])?shiftDecimal(row[field],2):row[field];
      const text=['series','value_label'].includes(field);
      return `<td><input aria-label="第 ${groupIndex+1} 组第 ${j+1} 个矩形 ${label}" data-i="${i}" data-key="${field}"
        value="${esc(value)}"${text?'':' inputmode="decimal"'}${disabled?' disabled':''}></td>`;
    }).join('');
    return `<tr class="${i===selected?'selected':''}" data-row="${i}"><td>${mosaicMoveButtons('row',i,j,rows.length)} ${j+1}</td>
      <td>${esc(group.name||'第 '+(groupIndex+1)+' 组')}</td>${cells}
      <td><label class="check"><input type="checkbox" aria-label="第 ${groupIndex+1} 组第 ${j+1} 项缺失"
        data-i="${i}" data-key="missing"${row.missing?' checked':''}> 缺失</label></td></tr>`;
  })).join('');
  $('countBadge').textContent=p.rows.filter(row=>!row.missing).length+' 个矩形';
  syncHistoryControls();
}
function mosaicMoveButtons(type,i,position,total){
  return [-1,1].map(step=>`<button type="button" class="small" data-mosaic-move="${type}"
    data-index="${i}" data-step="${step}" aria-label="${step===-1?'上移':'下移'}"${position+step<0||position+step>=total?' disabled':''}>${step===-1?'↑':'↓'}</button>`).join('');
}
function mosaicNumber(raw,percentage=false){
  const text=raw.trim();
  if(!text)return null;
  const pct=printedPercent(text);
  if(pct!==null&&!percentage)throw Error('当前层使用绝对值，请输入数值');
  const n=pct??Number(text);
  if(!finite(n)||n<0)throw Error('请输入有限的非负数值。<1 等标签请保留在「原始标签」栏。');
  return n;
}
function editMosaicValue(item,field,input,level){
  if(field==='missing'){setMosaicMissing(item,input.checked);return;}
  const {field:core}=MOSAIC_LEVELS[level];
  const raw=input.value.trim();
  if(['name','series','value_label'].includes(field)){
    if(field==='value_label'&&!raw)delete item[field];
    else item[field]=raw;
    return;
  }
  const percentage=field==='total_share'||field===core&&p.mosaic.modes[level]!=='absolute';
  const n=mosaicNumber(raw,percentage);
  if(field==='total_share'&&n!==null&&n>100)throw Error('整体占比须在 0 到 100% 之间');
  if(field===core){
    item[field]=n;
    item.manual=n!==null;
    if(level==='primary')for(const row of mosaicRows(p,item.key))clearMeasuredField(row,field);
    else clearMeasuredField(item,field);
    recalculateMosaic(p);
  }else if(n===null)delete item[field];
  else item[field]=field==='total_share'?shiftDecimal(n,-2):n;
  if(field==='category_absolute_value')for(const row of mosaicRows(p,item.key))delete row._omitMosaicCategoryAbsolute;
}
function setMosaicMode(level,mode){
  const old=p.mosaic.modes[level],{field,absolute}=MOSAIC_LEVELS[level];
  if((old==='absolute')!==(mode==='absolute')){
    const items=level==='primary'?p.categoryObjects:p.rows;
    for(const item of items){
      if(old==='absolute'){
        if(finite(item[field]))item[absolute]=item[field];
        item[field]=item._mosaicPercent?.value??null;
        item.manual=!!item._mosaicPercent?.manual;
        delete item._mosaicPercent;
      }else{
        item._mosaicPercent={value:item[field],manual:!!item.manual};
        item[field]=item[absolute]??null;
        item.manual=finite(item[field]);
        delete item[absolute];
      }
    }
    for(const row of p.rows){
      clearMeasuredField(row,field);
      if(level==='primary')delete row._omitMosaicCategoryAbsolute;
    }
  }
  p.mosaic.modes[level]=mode;
  recalculateMosaic(p);
}
function newMosaicRow(key,series=''){
  return {_categoryKey:key,_mosaicKey:newKey('rectangle'),series,value:null,manual:false};
}
function newMosaicGroup(name=''){
  const group={key:newKey('category'),name,category_value:null,manual:false};
  for(const series of p.mosaic.seriesNames??[''])p.rows.push(newMosaicRow(group.key,series));
  return group;
}
function updateMosaicGroups(next){
  const previous=p.categoryObjects;
  const kept=new Set(next.map(group=>group.key));
  p.rows=p.rows.filter(row=>kept.has(row._categoryKey));
  for(const group of previous)if(!kept.has(group.key))mosaicClearCapture('secondary',group.key);
  if(next.length!==previous.length||next.some((group,i)=>group!==previous[i]))mosaicClearCapture('primary');
  p.categoryObjects=next;
  p.categories=next.map(group=>group.name);
  selected=-1;
  recalculateMosaic(p);
}
function applyMosaicNames(level){
  const input=$(level==='primary'?'mosaicPrimaryNames':'mosaicSecondaryNames');
  const names=parseObjectNames(input.value);
  if(!names.length||names.length>(level==='primary'?1000:10000)){
    toast(level==='primary'?'请输入 1–1000 个一级类别名称':'请输入 1–10000 个二级类别名称');
    return;
  }
  if(level==='primary'&&unique(names).length!==names.length){toast('一级类别名称需要唯一');return;}
  if(level==='primary'&&names.length<p.categoryObjects.length&&!confirm('减少一级类别会删除未保留的分组和对应记录。继续？'))return;
  const applied=change(()=>{
    if(level==='primary'){
      const byName=new Map(p.categoryObjects.map(group=>[group.name,group]));
      const exact=names.map(name=>byName.get(name));
      const kept=new Set(exact.filter(Boolean));
      const spare=p.categoryObjects.filter(group=>!kept.has(group));
      let index=0;
      updateMosaicGroups(names.map((name,i)=>{
        const group=exact[i]??spare[index++]??newMosaicGroup(name);
        group.name=name;
        return group;
      }));
    }else{
      p.mosaic.seriesNames=unique(names);
      for(const {group,rows} of mosaicDataGroups(p,{includeMissing:true})){
        const known=new Set(rows.map(row=>row.series));
        const blanks=rows.filter(row=>!row.series.trim());
        let index=0;
        for(const name of p.mosaic.seriesNames){
          if(known.has(name))continue;
          const row=blanks[index++];
          if(row)row.series=name;else p.rows.push(newMosaicRow(group.key,name));
        }
        keepMosaicSecondaryCapture(group.key);
      }
      recalculateMosaic(p);
    }
  });
  if(applied){
    input.value=(level==='primary'?p.categories:p.mosaic.seriesNames).join('\n');
    if(level==='primary')$('mosaicCategoryCount').value=p.categoryObjects.length;
  }
}
function setMosaicMissing(row,missing){
  const category=row._categoryKey,previous=mosaicPresentRows(p,category);
  if(!!row.missing===missing)return;
  const active=tool==='point'&&mosaicTask(p)?.category===category;
  const capture=mosaicValidBoundarySet(p,'secondary',category,previous);
  if(missing)row.missing=true;
  else delete row.missing;
  const next=mosaicPresentRows(p,category),position=(missing?previous:next).indexOf(row);
  if(capture&&position>=capture.points.length&&capture.points.length<next.length)
    capture.keys=mosaicEntryKeys(next,'secondary');
  else mosaicClearCapture('secondary',category);
  recalculateMosaic(p);
  if(active){
    const next=mosaicTask(p);
    if(next?.category)assist().category=next.category;
  }
}
function keepMosaicSecondaryCapture(category){
  if(!mosaicValidBoundarySet(p,'secondary',category))mosaicClearCapture('secondary',category);
}
function mosaicClearCapture(level,category){
  if(level==='primary')p.mosaic.primary=null;
  else delete p.mosaic.secondary[category];
}
function resizeMosaicGroups(){
  const count=$('mosaicCategoryCount').valueAsNumber,list=p.categoryObjects;
  if(!Number.isSafeInteger(count)||count<1||count>1000){toast('请输入 1–1000 个一级类别');return;}
  if(count===list.length)return;
  if(count<list.length&&!confirm('减少类别数会删除末尾分组和对应记录。继续？'))return;
  change(()=>{
    const next=list.slice(0,count);
    while(next.length<count)next.push(newMosaicGroup());
    updateMosaicGroups(next);
  },{form:true});
}
function resizeMosaicRows(count){
  const category=assist().category,rows=mosaicRows(p,category);
  if(!category||!Number.isSafeInteger(count)||count<1||count>10000){toast('请选择分组并输入 1–10000 个矩形');return;}
  if(count===rows.length)return;
  if(count<rows.length&&!confirm('减少矩形数会删除该组的末尾记录。继续？'))return;
  change(()=>{
    const removed=new Set(rows.slice(count));
    p.rows=p.rows.filter(row=>!removed.has(row));
    for(let i=rows.length;i<count;i++)p.rows.push(newMosaicRow(category));
    keepMosaicSecondaryCapture(category);
    selected=-1;
    recalculateMosaic(p);
  });
}
function deleteMosaicRow(){
  const row=p.rows[selected];
  if(!row)return;
  if(mosaicRows(p,row._categoryKey).length===1){toast('每组至少保留一个矩形。请在一级类别设置中删除整组。');return;}
  change(()=>{
    p.rows.splice(selected,1);
    keepMosaicSecondaryCapture(row._categoryKey);
    recalculateMosaic(p);
    selected=-1;
  });
}
function moveMosaicItem(button){
  const {mosaicMove,index,step}=button.dataset, i=Number(index),delta=Number(step);
  change(()=>{
    if(mosaicMove==='group'){
      const list=p.categoryObjects,j=i+delta;
      if(!list[j])return;
      [list[i],list[j]]=[list[j],list[i]];
      p.categories=list.map(group=>group.name);
      mosaicClearCapture('primary');
    }else{
      const row=p.rows[i],siblings=mosaicRows(p,row._categoryKey);
      const neighbour=siblings[siblings.indexOf(row)+delta];
      if(!neighbour)return;
      const j=p.rows.indexOf(neighbour);
      [p.rows[i],p.rows[j]]=[p.rows[j],p.rows[i]];
      if(selected===i)selected=j;else if(selected===j)selected=i;
      keepMosaicSecondaryCapture(row._categoryKey);
    }
    recalculateMosaic(p);
  },{form:mosaicMove==='group'});
}
function recordMosaicPoint(raw){
  const task=mosaicTask(p);
  if(!task){toast('请选择自动测量百分比，或重取边界');return;}
  const pt=bounded(raw);
  change(()=>{
    if(task.bounds)p.mosaic.bounds.push(pt);
    else{
      const {level,category,entries}=task;
      const entry=mosaicValidBoundarySet(p,level,category,entries)??{keys:mosaicEntryKeys(entries,level),points:[]};
      entry.points.push(pt);
      if(level==='primary'){
        p.mosaic.primary=entry;
        if(entry.points.length===entries.length-1)assist().category=p.categoryObjects[0].key;
      }else p.mosaic.secondary[category]=entry;
      if(level==='secondary'&&entry.points.length===entries.length-1){
        const next=p.categoryObjects.slice(p.categoryObjects.findIndex(group=>group.key===category)+1).find(group=>{
          const rows=mosaicPresentRows(p,group.key);
          return rows.length>1&&rows.some(row=>!row.manual)&&
            mosaicValidBoundarySet(p,'secondary',group.key,rows)?.points.length!==rows.length-1;
        });
        if(next)assist().category=next.key;
      }
    }
    recalculateMosaic(p);
  });
}
function mosaicMarkers(){
  const markers=p.mosaic.bounds.map((pt,index)=>({pt,index,level:'bounds'}));
  function add(level,entry,category){
    for(const [index,pt] of (entry?.points??[]).entries())markers.push({pt,index,level,category});
  }
  add('primary',p.mosaic.primary);
  for(const [category,entry] of Object.entries(p.mosaic.secondary))add('secondary',entry,category);
  return markers;
}
function drawMosaic(mark){
  const [first,last]=p.mosaic.bounds;
  if(first&&last){
    ctx.strokeStyle='#008b7e';ctx.lineWidth=1.3/zoom;
    ctx.strokeRect(first.x,first.y,last.x-first.x,last.y-first.y);
  }
  const current=p.assist?.mosaicHandle,matches=marker=>current?.level===marker.level&&
    current.category===marker.category&&current.index===marker.index;
  const primaryAxis=mosaicAxis(p,'primary');
  const groupCuts=first&&last&&p.mosaic.primary?.points.length===p.categoryObjects.length-1?
    [first[primaryAxis],...p.mosaic.primary.points.map(pt=>pt[primaryAxis]),last[primaryAxis]]:null;
  for(const marker of mosaicMarkers()){
    const {pt,index,level,category}=marker;
    const color=level==='secondary'?'#e8590c':'#008b7e';
    if(first&&last&&level!=='bounds'){
      const axis=mosaicAxis(p,level);
      const group=p.categoryObjects.findIndex(item=>item.key===category);
      const cross=axis==='x'?'y':'x';
      const extent=level==='primary'?[first[cross],last[cross]]:
        groupCuts&&group>=0?[groupCuts[group],groupCuts[group+1]]:null;
      if(extent){
        ctx.beginPath();ctx.strokeStyle=color;
        ctx.moveTo(axis==='x'?pt.x:extent[0],axis==='y'?pt.y:extent[0]);
        ctx.lineTo(axis==='x'?pt.x:extent[1],axis==='y'?pt.y:extent[1]);
        ctx.stroke();
      }
    }
    mark(pt,color,index+1,matches(marker));
  }
}
function mosaicPointer(event,raw){
  if(event.button!==0)return;
  if(tool==='point'){recordMosaicPoint(raw);return;}
  if(tool!=='select')return;
  const best=mosaicMarkers().map(marker=>({marker,distance:Math.hypot(raw.x-marker.pt.x,raw.y-marker.pt.y)}))
    .filter(item=>item.distance<10/zoom).sort((a,b)=>a.distance-b.distance)[0]?.marker;
  if(!best){delete assist().mosaicHandle;draw();return;}
  const {level,index,category}=best;
  assist().mosaicHandle={level,index,category};
  drag={mosaic:assist().mosaicHandle,before:checkpoint(),edited:false};
  try{canvas.setPointerCapture(event.pointerId);}catch{/* Synthetic pointer events have no capture. */}
  draw();
}
function editMosaicPoint(ref,pt){
  const points=ref.level==='bounds'?p.mosaic.bounds:mosaicBoundarySet(p,ref.level,ref.category)?.points;
  const old=points?.[ref.index];
  if(!old)return false;
  if(ref.level!=='bounds'){
    const axis=mosaicAxis(p,ref.level);
    pt={...old,[axis]:pt[axis]};
  }
  if(old.x===pt.x&&old.y===pt.y)return false;
  points[ref.index]=pt;
  try{recalculateMosaic(p);}
  catch(error){points[ref.index]=old;throw error;}
  return true;
}
function nudgeMosaicPoint(key,step){
  const ref=p.assist?.mosaicHandle;
  if(!image||!ref||tool!=='select')return false;
  const marker=mosaicMarkers().find(point=>point.level===ref.level&&point.index===ref.index&&point.category===ref.category);
  if(!marker)return false;
  const [dy,dx]=arrowOffsets[key];
  change(()=>editMosaicPoint(ref,bounded({x:marker.pt.x+dx*step,y:marker.pt.y+dy*step})));
  return true;
}
function bindMosaicTools(){
  $('mosaicApplyPrimaryNames').onclick=()=>applyMosaicNames('primary');
  $('mosaicApplySecondaryNames').onclick=()=>applyMosaicNames('secondary');
  $('mosaicApplyCategoryCount').onclick=resizeMosaicGroups;
  $('mosaicApplySeriesCount').onclick=()=>resizeMosaicRows($('mosaicSeriesCount').valueAsNumber);
  $('mosaicActiveGroup').onchange=e=>{assist().category=e.target.value;refresh();};
  $('mosaicExtras').onchange=e=>change(()=>p.mosaic.showExtras=e.target.checked);
  for(const [level,mode,gap] of [['primary','mosaicPrimaryMode','mosaicPrimaryGap'],['secondary','mosaicSecondaryMode','mosaicSecondaryGap']]){
    $(mode).onchange=e=>change(()=>setMosaicMode(level,e.target.value),{form:true});
    $(gap).onchange=e=>{
      if(!change(()=>{
        const amount=e.target.value===''?0:e.target.valueAsNumber;
        if(!finite(amount)||amount<0)throw Error('请输入非负的分隔线宽度');
        p.mosaic.gaps[level]=amount;
        recalculateMosaic(p);
      }))e.target.value=p.mosaic.gaps[level];
    };
  }
  $('mosaicGroups').onchange=e=>{
    const {mosaicGroup,mosaicField}=e.target.dataset;
    if(mosaicGroup===undefined)return;
    const names=$('mosaicPrimaryNames'),rename=mosaicField==='name';
    const follow=rename&&names.value===p.categories.join('\n');
    if(!change(()=>{
      const group=p.categoryObjects[mosaicGroup];
      editMosaicValue(group,mosaicField,e.target,'primary');
      if(rename)p.categories=p.categoryObjects.map(item=>item.name);
    }))table();
    else if(follow)names.value=p.categories.join('\n');
  };
  $('mosaicGroups').onclick=e=>{
    const button=e.target.closest('[data-mosaic-move]');
    if(button)moveMosaicItem(button);
  };
  $('tableBody').addEventListener('click',e=>{
    if(!isMosaic(p))return;
    const button=e.target.closest('[data-mosaic-move]');
    if(button)moveMosaicItem(button);
  });
  $('mosaicResetBounds').onclick=()=>change(()=>{
    Object.assign(p.mosaic,{bounds:[],primary:null,secondary:{}});
    delete assist().mosaicHandle;
    recalculateMosaic(p);
  });
  for(const [id,level] of [['mosaicResetPrimary','primary'],['mosaicResetSecondary','secondary']])
    $(id).onclick=()=>change(()=>{
      mosaicClearCapture(level,assist().category);
      delete assist().mosaicHandle;
      recalculateMosaic(p);
    });
}
