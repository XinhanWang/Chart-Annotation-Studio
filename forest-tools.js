const forestHandle=field=>field==='value'?'pixel':field+'Pixel';
const forestField=handle=>handle==='pixel'?'value':handle.replace(/Pixel$/,'');
const forestNextField=row=>row._forestAbsent?undefined:FOREST_FIELDS.find(field=>!finite(row[field])&&
  !(row[field]===null&&row[field+'_clipped']));
const FOREST_ROLE_NAMES={study:'普通研究',subtotal:'分组汇总',overall:'总体汇总'};
function forestColumns(p){
  const {groups,roles,series}=forestFlags(p);
  return ['category',...(groups?['group']:[]),...(roles?['role']:[]),...(series?['series','forestStatus']:[]),
    ...FOREST_FIELDS,'weight','lower_clipped','upper_clipped',...(p.forest.extraEnabled?['extra_value']:[])];
}
function forestCell(row,i,key,flags){
  const attrs=`data-i="${i}" data-key="${key}" aria-label="第 ${i+1} 行 ${columnNames[key]}"`;
  const select=(choices,value)=>`<td><select ${attrs}>${choices.map(([id,label])=>
    `<option value="${esc(id)}"${id===value?' selected':''}>${esc(label)}</option>`).join('')}</select></td>`;
  if(key==='forestStatus')return `<td><label><input type="checkbox" ${attrs} ${row._forestAbsent?'checked':''}>${row._forestAbsent?'已标空':'标空'}</label></td>`;
  if(row._forestAbsent&&(FOREST_FIELDS.includes(key)||key==='weight'||key.endsWith('_clipped')||key==='extra_value'))return '<td>—</td>';
  if(key==='role')return select(Object.entries(FOREST_ROLE_NAMES).filter(([role])=>
    role!=='subtotal'||flags.groups),row.role??'study');
  if(key==='series')return select([['','无系列'],...p.series.map(s=>[s.key,s.name])],row._seriesKey??'');
  if(key==='category'&&flags.series)return select(p.categoryObjects.map(({key,name},index)=>
    [key,(name===UNNAMED_CATEGORY?'未命名':name)+'（'+(index+1)+'）']),row._categoryKey);
  if(key.endsWith('_clipped'))return `<td><input type="checkbox" ${attrs}${row[key]?' checked':''}></td>`;
  if(key==='group')return row.role==='overall'?'<td>—</td>':
    select([['','无分组'],...flags.groupNames.map(name=>[name,name])],row.group??'');
  let value=key==='category'?categoryName(p,row._categoryKey):row[key];
  if(key==='category'&&value===UNNAMED_CATEGORY)value='';
  if(key==='weight'&&finite(value))value=shiftDecimal(value,2)+'%';
  const text=key==='category'||key==='extra_value';
  return `<td><input ${attrs} value="${esc(value)}"${text?'':' inputmode="decimal"'}${key==='weight'?' placeholder="25%"':''}></td>`;
}
function setForestExtra(row,raw){
  const text=raw.trim();
  if(!text){delete row.extra_value;return;}
  const numeric=text.replace(/^−/,'-');
  const value=Number(numeric);
  row.extra_value=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(numeric)&&finite(value)?value:text;
}
function pasteForestExtras(e){
  if(!isForest(p)||!p.forest.extraEnabled||e.target.dataset.key!=='extra_value')return;
  const raw=e.clipboardData?.getData('text/plain');
  if(!raw||!/[\r\n\t]/.test(raw))return;
  e.preventDefault();
  const cells=raw.replace(/\r\n?/g,'\n').replace(/\n$/,'').split(/[\n\t]/);
  const start=Number(e.target.dataset.i);
  if(start+cells.length>p.rows.length){toast('附加值超出剩余记录数，请先增加记录或缩短粘贴内容');return;}
  change(()=>cells.forEach((value,i)=>{if(!p.rows[start+i]._forestAbsent)setForestExtra(p.rows[start+i],value);}));
}
function setForestAbsent(index,absent){
  change(()=>{
    const row=p.rows[index];
    selected=index;
    selectedHandle='pixel';
    $('forestMeasureField').value='';
    if(absent){
      row._forestAbsent=true;
      advanceForestTarget(index);
    }else delete row._forestAbsent;
  });
}
function editForestCell(index,key,input){
  if(!key||!p.rows[index])return;
  if(key==='forestStatus')return setForestAbsent(index,input.checked);
  if(!change(()=>{
    const row=p.rows[index],working=!!forestNextField(row);
    if(key==='extra_value'){setForestExtra(row,input.value);return;}
    if(key==='category'){
      if(forestFlags(p).series){row._categoryKey=input.value;row.category=categoryName(p,input.value);}
      else renameObject(p,'category',row._categoryKey,barCategoryLabel(input.value.trim()));
    }else if(key==='series'){
      if(input.value){row._seriesKey=input.value;row.series=seriesName(p,input.value);}
      else{delete row._seriesKey;delete row.series;}
    }else if(key==='role'){
      row.role=input.value;if(row.role==='overall')delete row.group;
    }else if(key==='group'){
      if(row.role==='overall'||!input.value)delete row.group;
      else if(forestGroupNames(p).includes(input.value))row.group=input.value;
    }else if(key.endsWith('_clipped')){
      if(input.checked)row[key]=true;else delete row[key];
    }else{
      const value=forestNumber(input.value);
      if(key==='weight'){
        if(value===null)delete row.weight;
        else{
          if(value<0)throw Error('权重必须为非负数');
          row.weight=printedPercent(input.value.trim())===null?value:shiftDecimal(value,-2);
        }
      }else{
        row[key]=value;
        recordTablePercent(row,key,printedPercent(input.value.trim())===null?null:valueAxis(p));
        const evidence=(p.evidence??=[])[index]??={};
        delete evidence[forestHandle(key)];
        evidence.role='transcribed';evidence.source='manual_edit';
      }
    }
    if(working&&selected===index)advanceForestTarget(index);
  },{form:key==='category'}))table();
}
function appendForestRow(cat,series,group,index=p.rows.length){
  const row={category:cat.name,_categoryKey:cat.key,value:null,lower:null,upper:null};
  if(series)Object.assign(row,{series:series.name,_seriesKey:series.key});
  if(group)row.group=group;
  p.rows.splice(index,0,row);
  (p.evidence??=[]).splice(index,0,{role:'transcribed',source:'manual_entry'});
  return index;
}
function addForestRow(){
  change(()=>{
    const {series,groups}=forestFlags(p), previous=p.rows[selected]??p.rows.at(-1);
    const existing=series&&p.categoryObjects.find(c=>c.key===previous?._categoryKey);
    const match=existing&&p.series.find(s=>!p.rows.some(r=>r._categoryKey===existing.key&&r._seriesKey===s.key));
    const cat=match?existing:addObject(p,'category',UNNAMED_CATEGORY);
    const index=match?p.rows.findLastIndex(r=>r._categoryKey===cat.key)+1:p.rows.length;
    selected=appendForestRow(cat,match||(series?p.series[0]:null),groups?previous?.group:null,index);
    selectedHandle='pixel';
  },{form:true});
}
function resizeForest(){
  const n=Number($('forestCount').value),list=p.categoryObjects;
  if(!Number.isSafeInteger(n)||n<1||n>10000){toast('请输入 1–10000 个类别位置');return;}
  if(n<list.length&&!confirm('减少类别位置会删除末尾位置及对应记录。继续？'))return;
  change(()=>{
    const {series}=forestFlags(p);
    if(series&&!p.series.length)throw Error('请先填写系列名称');
    if(n*(series?p.series.length:1)>10000)throw Error('批量设置最多生成 10000 条记录');
    if(n<list.length){
      const removed=new Set(list.splice(n).map(c=>c.key));
      for(let i=p.rows.length-1;i>=0;i--)if(removed.has(p.rows[i]._categoryKey)){
        p.rows.splice(i,1);p.evidence?.splice(i,1);
      }
    }
    while(list.length<n)list.push(newObject(p,'category',UNNAMED_CATEGORY));
    const existing=new Set(p.rows.map(row=>row._categoryKey));
    for(const cat of list){
      if(existing.has(cat.key))continue;
      for(const entry of series?p.series:[null])appendForestRow(cat,entry);
    }
    p.categories=list.map(cat=>cat.name);
    selected=p.rows.findIndex(forestNextField);
    selectedHandle='pixel';
  },{form:true});
}
function forestTarget(){
  const explicit=$('forestMeasureField').value;
  if(selected>=0&&p.rows[selected]&&!p.rows[selected]._forestAbsent&&explicit)return {index:selected,field:explicit};
  const index=selected>=0&&p.rows[selected]&&forestNextField(p.rows[selected])?
    selected:p.rows.findIndex(forestNextField);
  return index<0?null:{index,field:forestNextField(p.rows[index])};
}
function storeForestPoint(i,field,pt){
  const row=p.rows[i], ev=(p.evidence??=[])[i]??={};
  const value=forestPointValue(p,pt);
  row[field]=value;
  clearMeasuredField(row,field);
  const c=otherAxis(valueAxis(p));
  ev[forestHandle(field)]={...pt,[c]:field==='value'?pt[c]:ev.pixel?.[c]??pt[c]};
  if(field==='value')for(const key of ['lowerPixel','upperPixel'])if(ev[key])ev[key][c]=pt[c];
  ev.role='observation';ev.source='pixel_measurement';
  return normalizeForestEndpoints(row,ev)?(field==='lower'?'upper':field==='upper'?'lower':field):field;
}
function normalizeForestEndpoints(row,ev){
  if(!ev?.lowerPixel||!ev.upperPixel||row.lower_clipped||row.upper_clipped||row.lower<=row.upper)return false;
  [row.lower,row.upper]=[row.upper,row.lower];
  [ev.lowerPixel,ev.upperPixel]=[ev.upperPixel,ev.lowerPixel];
  return true;
}
function recalculateForest(){
  const value=pt=>forestPointValue(p,pt);
  for(const [i,row] of p.rows.entries()){
    const evidence=p.evidence?.[i];
    for(const field of FOREST_FIELDS){
      const pt=evidence?.[forestHandle(field)];
      if(pt)row[field]=value(pt);
    }
    normalizeForestEndpoints(row,evidence);
  }
  for(const ref of p.forest.references)if(ref.pixel)ref.value=value(ref.pixel);
}
function advanceForestTarget(index){
  if(forestNextField(p.rows[index]))return;
  const next=p.rows.findIndex((row,i)=>i>index&&forestNextField(row));
  if(next>=0){selected=next;selectedHandle='pixel';}
}
function forestAuxValue(raw){
  const value=forestNumber(raw);
  return printedPercent(raw.trim())!==null&&!percentLabels(p,valueAxis(p))?shiftDecimal(value,-2):value;
}
function recordForestClick(raw){
  calibrated();
  if(tool==='forest-reference'){
    const value=forestPointValue(p,raw);
    change(()=>p.forest.references.push({value,pixel:raw}));
    return;
  }
  const target=forestTarget();
  if(!target){toast('没有待测记录，请添加记录或选择重测字段');return;}
  const {index,field}=target;
  change(()=>{
    const stored=storeForestPoint(index,field,raw);
    $('forestMeasureField').value='';
    selected=index;selectedHandle=forestHandle(stored);
    advanceForestTarget(index);
  });
}

function syncForestForm(){
  const forest=isForest(p);
  $('forestControls').hidden=!forest;
  $('forestSetup').hidden=!forest;
  document.querySelector('[data-tool="forest-reference"]').hidden=!forest;
  if(!forest){
    $('forestMeasureField').value='';
    return;
  }
  const flags=forestFlags(p);
  $('seriesSection').hidden=!flags.series;
  $('legend').parentElement.hidden=true;
  $('activeSeries').closest('label').hidden=true;
  $('categoryLabel').hidden=false;
  $('forestSeriesSettings').hidden=!flags.series;
  $('forestGroupSettings').hidden=!flags.groups;
  if(flags.groups)$('forestGroups').value=forestGroupNames(p).join('\n');
  for(const input of $('categoryObjects').querySelectorAll('[data-category]'))
    if(input.value===UNNAMED_CATEGORY){input.value='';input.placeholder='未命名';}
  $('forestExtraEnabled').checked=!!p.forest.extraEnabled;
  $('forestExtraTitle').parentElement.hidden=!p.forest.extraEnabled;
  $('forestExtraTitle').value=p.forest.extraTitle??'';
  $('forestCount').value=p.categoryObjects.length||'';
  $('forestOffset').checked=p.forest.offset;
  $('forestSeriesMark').value=p.forest.seriesMark;
  $('forestReverse').checked=forestReverse(p);
  $('forestReverse').disabled=p.axes[valueAxis(p)].calibrated;
  for(const [i,id] of ['forestMin','forestMax'].entries())$(id).value=p.forest.domain?.[i]??'';
  for(const button of $('categoryObjects').querySelectorAll('[data-move-category]'))button.hidden=true;
  $('categoryOrderNote').textContent='用数据记录中的 ↑ / ↓ 调整 GT 行顺序。同名类别位置可以独立标注。';
  $('seriesOrderNote').textContent='填写原图系列名称。批量设置类别位置时，按这些系列创建待标行。';
  $('forestReverseAxis').textContent=valueAxis(p).toUpperCase();
  $('forestOffsetDirection').textContent=verticalForest(p)?'横向':'纵向';
  $('orderGuide').textContent=(verticalForest(p)?'按原图从左到右录入。':'按原图从上到下录入。')+
    (flags.groups?'在数据记录中为各行选择分组。':'');
  $('tableNote').textContent='权重按比例或带 % 的原图标签录入。勾选截断后，端点未知可留空。';
}
function syncForestAssist(){
  if(!isForest(p))return;
  const target=forestTarget(),row=target&&p.rows[target.index];
  const name=row?categoryName(p,row._categoryKey):null;
  const description=target?`第 ${target.index+1} 行 · ${name===UNNAMED_CATEGORY?'未命名':name}${row.series?' · '+row.series:''} · ${columnNames[target.field]}`:'没有待测记录';
  $('targetHint').textContent=$('targetTop').textContent=description;
  const active=p.rows.filter(row=>!row._forestAbsent);
  $('targetProgress').textContent=active.filter(r=>!forestNextField(r)).length+' / '+active.length;
  $('numericLock').hidden=$('unlockPoint').hidden=true;
  $('forestReverse').checked=forestReverse(p);
  $('forestReverse').disabled=p.axes[valueAxis(p)].calibrated;
  $('forestSkip').hidden=!forestFlags(p).series;
  $('forestSkip').disabled=!target||FOREST_FIELDS.some(field=>finite(row[field]));
  $('forestMeasureField').disabled=selected<0||!!p.rows[selected]?._forestAbsent;
  const axis=valueAxis(p);
  $('categoryAxisNote').textContent=otherAxis(axis).toUpperCase()+' 轴按数据记录的类别位置排列，只校准 '+axis.toUpperCase()+' 轴。';
  $('forestReferences').innerHTML=p.forest.references.map((ref,i)=>
    `<label>参考线 ${i+1}<input data-forest-ref="${i}" value="${esc(ref.value)}" inputmode="decimal"></label>
     <button type="button" data-remove-forest-ref="${i}" aria-label="删除参考线 ${i+1}">×</button>`).join('');
}
function bindForestTools(){
  $('forestExtraEnabled').onchange=e=>change(()=>p.forest.extraEnabled=e.target.checked,{form:true});
  $('forestExtraTitle').onchange=e=>change(()=>p.forest.extraTitle=e.target.value.trim(),{form:true});
  $('tableBody').addEventListener('paste',pasteForestExtras);
  $('forestSetCount').onclick=resizeForest;
  $('forestApplyGroups').onclick=()=>change(()=>{
    const names=parseObjectNames($('forestGroups').value);
    p.forest.groupNames=forestGroupNames(p,names);
    $('forestGroups').value=p.forest.groupNames.join('\n');
  });
  $('forestOffset').onchange=e=>change(()=>p.forest.offset=e.target.checked);
  $('forestSeriesMark').onchange=e=>change(()=>p.forest.seriesMark=e.target.value);
  $('forestReverse').onchange=e=>change(()=>p.axes[valueAxis(p)].reverse=e.target.checked,{form:true});
  $('forestSetDomain').onclick=()=>{
    if(!change(()=>{
      const domain=['forestMin','forestMax'].map(id=>forestAuxValue($(id).value));
      if(domain.every(value=>value===null))p.forest.domain=null;
      else{
        if(!domain.every(finite)||domain[0]>=domain[1]||p.axes[valueAxis(p)].type==='log'&&domain[0]<=0)
          throw Error('请输入两个递增的绘图区边界，对数轴须大于零');
        p.forest.domain=domain;
      }
      delete p.forest.domainExact;
    },{form:true}))syncForestForm();
  };
  $('forestMeasureField').onchange=syncForestAssist;
  $('forestSkip').onclick=()=>{
    const target=forestTarget();
    if(!target)return;
    setForestAbsent(target.index,true);
  };
  $('forestAddReference').onclick=()=>change(()=>{
    const input=$('forestReferenceValue'),value=forestAuxValue(input.value);
    if(value===null)throw Error('请填写参考线数值');
    p.forest.references.push({value});
    input.value='';
  });
  $('forestReferences').onchange=e=>{if(!change(()=>{
    const value=forestAuxValue(e.target.value);
    if(value===null)throw Error('请填写参考线数值');
    p.forest.references[+e.target.dataset.forestRef]={value};
  }))syncForestAssist();};
  $('forestReferences').onclick=e=>{
    if(e.target.dataset.removeForestRef!==undefined)
      change(()=>p.forest.references.splice(+e.target.dataset.removeForestRef,1));
  };
  $('tableBody').addEventListener('click',e=>{
    const button=e.target.closest('[data-move]');
    if(!isForest(p)||!button)return;
    const i=+button.dataset.index,j=i+Number(button.dataset.move);
    if(j<0||j>=p.rows.length)return;
    change(()=>{
      [p.rows[i],p.rows[j]]=[p.rows[j],p.rows[i]];
      [p.evidence[i],p.evidence[j]]=[p.evidence[j],p.evidence[i]];
      selected=j;
    });
  });
}
