function waterfallRole(project,index){
  return project.categoryObjects[index].role??(index===0||index===project.categoryObjects.length-1?'total':'change');
}

function waterfallSegments(project,category,role){
  if(!stackedWaterfall(project)||!(category.split??(role==='change')))return [''];
  const keys=project.series.map(series=>series.key);
  return unique([...(category.order??[]).filter(key=>keys.includes(key)),...keys]);
}

function waterfallContribution(project,row){
  const fraction=row._percentData?.value&&!percentLabels(project,valueAxis(project));
  return fraction&&finite(row.value)?shiftDecimal(row.value,-2):row.value;
}

function waterfallCheck(project,category,group){
  const active=group.filter(row=>!row.missing);
  if(!active.length||active.some(row=>!finite(row.value)))return {sum:'—'};
  const sum=active.reduce((total,row)=>decimalDifference(total,-waterfallContribution(project,row)),0);
  const label=category.originalTotal,percent=printedPercent(label);
  const expected=percent===null?Number(label):percentLabels(project,valueAxis(project))?percent:shiftDecimal(percent,-2);
  const rounded=stackAmount(project,sum);
  if(!present(label)||stackAmount(project,expected)===rounded)return {sum:rounded};
  return {sum:rounded,warning:'差值 '+stackAmount(project,decimalDifference(sum,expected))+'，请复核原图合计值'};
}

function syncWaterfall(project){
  const previous=new Map(),rows=[],evidence=[];
  project.rows.forEach((row,index)=>{
    if(!previous.has(row._categoryKey))previous.set(row._categoryKey,new Map());
    previous.get(row._categoryKey).set(row._seriesKey,{row,proof:project.evidence?.[index]});
  });
  const balances=new Map();
  let end=0;
  project.categoryObjects.forEach((category,index)=>{
    category.name=barCategoryLabel(category.name);
    const role=waterfallRole(project,index),keys=waterfallSegments(project,category,role);
    const saved=previous.get(category.key)??new Map();
    if(saved.size&&saved.has('')!==(keys[0]==='')){
      const inactive=category.inactive??[];
      category.inactive=[...saved.values()];
      saved.clear();
      for(const slot of inactive)saved.set(slot.row._seriesKey,slot);
    }
    const prior=end;
    if(role==='total')end=0;
    let order=0;
    for(const key of keys){
      const slot=saved?.get(key);
      const row=slot?.row??{_categoryKey:category.key,_seriesKey:key,value:null};
      Object.assign(row,{category:category.name,role});
      if(key)row.series=seriesName(project,key);
      rows.push(row);
      evidence.push(slot?.proof??{});
      const balance=balances.get(key);
      if(row.autoTotal){
        row.missing=role==='total'&&balance===null;
        row.value=role==='total'?balance??null:null;
        if(role!=='total')delete row.autoTotal;
      }
      if(row.missing){
        row.start=row.end=row.stack_order=null;
        if(role==='total')balances.set(key,null);
        continue;
      }
      if(key)row.stack_order=++order;
      row.start=end;
      if(finite(row.measuredEnd)&&!finite(row.measuredStart)){
        row.end=row.measuredEnd;
        row.value=finite(end)?decimalDifference(row.end,end):null;
      }else if(row.imported&&row.imported.start===end&&row.imported.value===row.value){
        row.end=row.imported.end;
      }else{
        if(finite(row.measuredStart))row.value=decimalDifference(row.measuredEnd,row.measuredStart);
        const value=waterfallContribution(project,row);
        row.end=finite(end)&&finite(value)?decimalDifference(end,-value):null;
      }
      end=row.end;
      if(key){
        const amount=waterfallContribution(project,row);
        if(!finite(amount)||role==='change'&&balance===undefined)balances.delete(key);
        else balances.set(key,role==='total'?amount:decimalDifference(balance??0,-amount));
      }
    }
    if(keys[0]!==''&&!order)end=null;
    if(stackedWaterfall(project)&&!keys[0]&&(!finite(prior)||!finite(end)||stackAmount(project,prior)!==stackAmount(project,end)))balances.clear();
  });
  project.categories=project.categoryObjects.map(category=>category.name);
  project.rows=rows;
  project.evidence=evidence;
  return project;
}

function validateWaterfall(project,issue){
  validateAxes(project,issue);
  const groups=new Map(project.categoryObjects.map(category=>[category.key,[]]));
  for(const row of project.rows)if(!row.missing)groups.get(row._categoryKey).push(row);
  let previous=null,index=0;
  for(const group of groups.values()){
    const prefix=`C${++index}：`;
    if(group[0]?._seriesKey){
      const {warning}=waterfallCheck(project,project.categoryObjects[index-1],group);
      if(warning)issue('warning',prefix+warning);
    }
    if(!group.length||group.some(row=>![row.value,row.start,row.end].every(finite)))
      issue('error',prefix+'请填写数值或测量终点，缺失系列请标空，至少保留一项');
    if(group.length&&!['total','change'].includes(group[0].role))issue('error',prefix+'柱类型必须是总量或变化');
    if(group.some(row=>row.value>0)&&group.some(row=>row.value<0))
      issue('error',prefix+'暂不支持同柱正负混合堆叠');
    if(project.axes[valueAxis(project)].type==='log'&&group.some(row=>finite(row.end)&&row.end<=0))
      issue('error',prefix+'对数轴累计终点必须大于零');
    const end=group.at(-1)?.end;
    if(group[0]?.role==='total'&&finite(previous)&&finite(end)&&Math.abs(previous-end)>Number.EPSILON*Math.max(1,Math.abs(previous),Math.abs(end)))
      issue('warning',prefix+`总量 ${end} 与前一累计值 ${previous} 不同，可能有舍入差异；后续以该总量为准`);
    previous=end;
  }
}

function waterfallSpec(project,observation){
  const axis=valueAxis(project),cat=otherAxis(axis);
  const categoryIDs=project.categories.includes(UNNAMED_CATEGORY)||unique(project.categories).length!==project.categories.length;
  const ids=new Map(project.categoryObjects.map((category,index)=>[category.key,'C'+(index+1)]));
  const active=project.rows.filter(row=>!row.missing);
  const series=unique(active.map(identity).filter(Boolean));
  const seriesIDs=project.legend!==false&&unique(series.map(key=>seriesName(project,key))).length!==series.length;
  let previous=0;
  const values=active.map(row=>{
    const measured=finite(row.measuredEnd),singleTotal=row.role==='total'&&!row._seriesKey;
    const round=value=>stackAmount(project,value);
    const result={category:row.category,...(categoryIDs?{category_id:ids.get(row._categoryKey)}:{}),
      value:measured||row.autoTotal?round(row.value):row.value,start:row.role==='total'&&!(row.stack_order>1)?0:previous,
      end:row.imported?.end===row.end||singleTotal&&!measured?row.end:round(row.end),role:row.role};
    if(row._seriesKey){
      const position=series.indexOf(row._seriesKey)+1;
      result.series=project.legend===false?'Series '+position:row.series;
      if(seriesIDs)result.series_id='S'+position;
      result.stack_order=row.stack_order;
    }
    previous=result.end;
    return observation(result,row);
  });
  const encoding={ [cat]:{field:categoryIDs?'category_id':'category',type:'nominal',sort:null},
    [axis]:{field:'end',type:'quantitative'},[axis+'2']:{field:'start'} };
  if(project.axes[axis].type==='log')encoding[axis].scale=logScale(project.axes[axis]);
  for(const channel of ['x','y'])if(present(project[channel+'Title']))encoding[channel].title=copy(project[channel+'Title']);
  if(series.length){
    const field=seriesIDs?'series_id':'series';
    encoding.color={field,type:'nominal',sort:null};
    if(values.some(row=>!row.series))encoding.color.legend={values:unique(values.map(row=>row[field]).filter(present))};
  }
  return {...(present(project.title)?{title:copy(project.title)}:{}),data:{values},mark:{type:'bar'},encoding:orderEncoding(encoding)};
}

function importWaterfall(spec,preferredKind){
  const {encoding, data:{values}}=spec,axis=encoding.x.field==='end'?'x':'y',cat=otherAxis(axis);
  const stacked=!!encoding.color||values.some(row=>present(row.series))||stackedWaterfall({kind:preferredKind});
  const project=defaultProject((axis==='x'?'barh':'barv')+(stacked?'_waterfall_stack':'_waterfall_1'));
  if(encoding[axis].scale?.type==='log'){
    project.axes[axis].type='log';
    restoreLogBase(project.axes[axis],encoding[axis].scale);
  }
  const groups=new Map(),series=new Map();
  for(const row of values){
    const id=row[encoding[cat].field],key=row.series_id??row.series;
    if(!['change','total'].includes(row.role)||![row.value,row.start,row.end].every(finite))throw Error('瀑布图需要 role 和有效的 value、start、end');
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(row);
    if(present(key)){
      if(series.has(key)&&series.get(key).name!==row.series)throw Error('系列 ID 对应的标签冲突');
      if(!series.has(key)){
        const entry=newObject(project,'series',row.series);
        entry.color=nextSeriesColor([...series.values()]);
        series.set(key,entry);
      }
    }
  }
  if(series.size)project.series=[...series.values()];
  project.title=spec.title??'';
  for(const channel of ['x','y'])project[channel+'Title']=encoding[channel].title??'';
  project.categoryObjects=[];project.rows=[];project.evidence=[];
  for(const group of groups.values()){
    group.sort((first,second)=>first.stack_order-second.stack_order);
    const {category,role}=group[0],split=present(group[0].series);
    const item={...newObject(project,'category',category),role,split,order:[]};
    project.categoryObjects.push(item);
    group.forEach((row,index)=>{
      const key=series.get(row.series_id??row.series)?.key??'';
      if(row.category!==category||row.role!==role||split!==!!key||item.order.includes(key)||
        (split?row.stack_order!==index+1:group.length!==1))throw Error('请核对瀑布图类别位置、柱类型及段顺序');
      item.order.push(key);
      const {value,start,end}=row;
      project.rows.push({_categoryKey:item.key,_seriesKey:key,value,imported:{value,start,end}});
    });
    if(split)for(const entry of project.series)if(!item.order.includes(entry.key))
      project.rows.push({_categoryKey:item.key,_seriesKey:entry.key,missing:true,value:null});
  }
  syncWaterfall(project);
  for(const row of project.rows){
    if(row.missing)continue;
    if(stackAmount(project,row.imported.start)!==stackAmount(project,row.start))throw Error(row.category+'：起点与累计路径不一致');
  }
  return project;
}

function waterfallTableSpec(spec){
  const output=copy(spec),axis=output.encoding.x.field==='end'?'x':'y';
  output.data.values=output.data.values.map(row=>Object.fromEntries(['category','value','role','series','category_id','series_id','stack_order']
    .filter(field=>Object.hasOwn(row,field)).map(field=>[field,row[field]])));
  output.encoding[axis].field='value';
  delete output.encoding[axis+'2'];
  return output;
}

function styleWaterfall(spec,project){
  const {encoding,data:{values}}=spec;
  if(!encoding.color){
    for(const row of values)row.direction=row.role==='total'?'总量':row.value<0?'减少':'增加';
    encoding.color={field:'direction',type:'nominal',scale:{domain:['总量','增加','减少'],range:['#4263eb','#008b7e','#d95340']},legend:null};
  }else if(isWaterfall(project)){
    const field=encoding.color.field,colors=new Map();
    const rows=project.rows.filter(row=>!row.missing);
    values.forEach((row,index)=>{
      const source=rows[index];
      if(!present(row[field]))row[field]=null;
      colors.set(row[field],project.series.find(series=>series.key===source?._seriesKey)?.color??'#64748b');
    });
    encoding.color.scale={domain:[...colors.keys()],range:[...colors.values()]};
    encoding.color.legend=project.legend?{...encoding.color.legend,title:null}:null;
  }
  if(!project)return;
  const axis=valueAxis(project),scale=project.axes[axis];
  if(scale.type==='log'){
    // A scientific total still starts at zero. Clip only the preview to the visible range.
    const limits=values.flatMap(row=>[row.start,row.end]).filter(value=>value>0);
    if(scale.calibrated&&!scale.segments){
      for(const tick of [scale.v1,scale.v2])limits.push(percentLabels(project,axis)?shiftDecimal(tick,-2):tick);
    }else if(limits.length)limits.push(Math.min(...limits)/10);
    if(limits.length){
      const min=Math.min(...limits);
      for(const row of values)if(row.start===0)row.start=min;
      encoding[axis].scale={...encoding[axis].scale,domain:[min,Math.max(...limits)],nice:false,reverse:axisScreenReversed(scale,axis)};
    }
  }else if(scale.calibrated&&!scale.segments){
    const limits=[scale.v1,scale.v2,...values.flatMap(row=>[row.end,...(row.role==='total'&&row.start===0?[]:[row.start])])];
    if(percentLabels(project,axis))limits.splice(0,2,shiftDecimal(scale.v1,-2),shiftDecimal(scale.v2,-2));
    encoding[axis].scale={domain:[Math.min(...limits),Math.max(...limits)],nice:false,zero:false,reverse:axisScreenReversed(scale,axis)};
    spec.mark={type:'bar',clip:true};
  }
}

function waterfallTargets(project){
  return project.rows.filter(row=>!row.missing).map(row=>({category:row._categoryKey,series:row._seriesKey}));
}

function syncWaterfallAssist(target,pairs){
  $('sequenceLabel').hidden=true;
  const index=targetIndex(target),row=p.rows[index];
  const label=row?`C${p.categoryObjects.findIndex(item=>item.key===target.category)+1} · ${row.category}`:'';
  const hint=!row||row.missing?'请先设置有效段':`${label} · ${row.series?row.series+' · 当前段终点':'本柱终点'}`;
  $('targetHint').textContent=$('targetTop').textContent=hint;
  if(tool==='point')$('hint').textContent='点击原图：'+hint;
  $('activeSeries').closest('label').hidden=!row?.series;
  for(const option of $('activeSeries').options)option.disabled=!pairs.some(pair=>pair.category===target.category&&pair.series===option.value);
  for(const button of $('targetGrid').children){
    const pair=pairs[button.dataset.target];
    if(!pair.series){button.querySelector('small').textContent='整柱';button.title=button.textContent;}
  }
}

function recalibrateWaterfall(project){
  const axis=valueAxis(project);
  project.rows.forEach((row,index)=>{
    const pixel=project.evidence[index]?.pixel;
    if(pixel)row.measuredEnd=pixelToValue(pixel[axis],project.axes[axis]);
  });
  syncWaterfall(project);
}

function setWaterfallPoint(project,index,point){
  const axis=valueAxis(project),row=project.rows[index];
  if(!row||row.missing)throw Error('请选择有效的测量目标');
  row.measuredEnd=pixelToValue(point[axis],project.axes[axis]);
  delete row.autoTotal;
  delete row.measuredStart;
  clearMeasuredField(row,'value');
  delete row.imported;
  delete row._exactFractions;
  project.evidence[index]={pixel:point,role:'observation',source:'pixel_measurement'};
  syncWaterfall(project);
}

function measureWaterfall(raw){
  calibrated();
  const index=targetIndex(assist());
  change(()=>{
    setWaterfallPoint(p,index,constrainAdd(raw));
    selected=index;selectedHandle='pixel';
    if(!nextTarget())toast('端点已记录，选行可重新测量');
  });
}

function waterfallColumnControls(row,index,position){
  const split=!!row._seriesKey,total=row.role==='total';
  const name=total?(split?'分系列总量':'整体总量'):'分系列';
  const toggle=`<label class="check"><input type="checkbox" aria-label="C${position} 分系列" data-wf="split" ${split?'checked':''}>${name}</label>`;
  if(!split)return toggle;
  const category=p.categoryObjects[position-1];
  const group=p.rows.slice(index,index+p.series.length);
  const {sum,warning}=waterfallCheck(p,category,group);
  return `<div class="waterfall-column">${toggle}
    ${total?'<button class="small" data-wf-action="auto" title="只更新自动项和空白项，保留手填和测量结果">按系列自动累计</button>':''}
    <button class="small" data-wf-action="reverse">反转系列顺序</button>
    <span>合计：${sum}</span>
    <input data-wf="originalTotal" aria-label="C${position} 原图合计值" placeholder="原图合计值（可选）" inputmode="decimal" value="${esc(category.originalTotal)}">
    ${warning?`<span class="warning">${warning}</span>`:''}</div>`;
}

function renderWaterfallTable(){
  const stacked=stackedWaterfall(p),positions=new Map(p.categoryObjects.map((category,index)=>[category.key,index]));
  const show=value=>finite(value)?stackAmount(p,value):'—';
  $('tableHead').innerHTML='<tr><th># / 来源</th><th>类别</th><th>柱类型</th>'+
    (stacked?'<th>分系列 / 合计</th><th>系列</th><th>段顺序</th><th>缺失</th>':'')+
    `<th>数值${percentLabels(p,valueAxis(p))?' (%)':''}</th><th>起点</th><th>终点</th></tr>`;
  $('tableBody').innerHTML=p.rows.map((row,index)=>{
    const position=positions.get(row._categoryKey)+1,split=!!row._seriesKey;
    const first=p.rows[index-1]?._categoryKey!==row._categoryKey;
    const value=row.autoTotal?(finite(row.value)?show(row.value):''):finite(row.measuredEnd)?show(row.value):row._percentData?.value?row.value+'%':row.value??'';
    return `<tr data-row="${index}" class="${index===selected?'selected':''}"><td>${index+1} ${row.autoTotal?'自动':finite(row.measuredEnd)?'⌖':'✎'}</td>
      <td>C${position} · ${esc(row.category===UNNAMED_CATEGORY?'未命名':row.category)}</td>
      <td>${first?`<select aria-label="C${position} 柱类型" data-wf="role"><option value="total" ${row.role==='total'?'selected':''}>总量</option><option value="change" ${row.role==='change'?'selected':''}>变化</option></select>`:row.role==='total'?'总量':'变化'}</td>
      ${stacked?`${first?`<td rowspan="${split?p.series.length:1}">${waterfallColumnControls(row,index,position)}</td>`:''}
      <td>${split?esc(row.series)+' ('+(p.series.findIndex(series=>series.key===row._seriesKey)+1)+')':'—'}</td>
      <td>${split?`${row.stack_order??'—'} <button data-wf-move="-1" ${first?'disabled':''}>↑</button><button data-wf-move="1" ${p.rows[index+1]?._categoryKey!==row._categoryKey?'disabled':''}>↓</button>`:'—'}</td>
      <td>${split?`<input type="checkbox" aria-label="第${index+1}行缺失" data-wf="missing" ${row.missing?'checked':''}>`:'—'}</td>`:''}
      <td><input data-wf="value" aria-label="第${index+1}行数值" inputmode="decimal" value="${esc(value)}" ${row.missing?'disabled':''} ${row.autoTotal&&!row.missing?'placeholder="基准未知，请手填"':''}></td>
      <td>${show(row.start)}</td><td>${show(row.end)}</td></tr>`;
  }).join('');
  $('countBadge').textContent=p.rows.filter(row=>!row.missing&&finite(row.value)).length+' 条记录';
  syncHistoryControls();
}

function inputWaterfallValues(text,start){
  const cells=text.trim().split(/[\s,，;；]+/);
  const indices=p.rows.flatMap((row,index)=>index>=start&&!row.missing?[index]:[]);
  return change(()=>{
    if(cells.length>indices.length)throw Error('粘贴数值超过剩余有效行数');
    cells.forEach((cell,offset)=>{
      const index=indices[offset],row=p.rows[index],percent=printedPercent(cell);
      const value=cell===''?null:percent??Number(cell.replaceAll('−','-'));
      if(cell&&!finite(value))throw Error('无效数值：'+cell);
      recordTablePercent(row,'value',percent===null?null:valueAxis(p));
      delete row.autoTotal;delete row.measuredStart;
      delete row.measuredEnd;delete row.imported;delete row._exactFractions;
      row.value=value;
      p.evidence[index]={role:'transcribed',source:'manual_entry'};
    });
    syncWaterfall(p);
    if(targetComplete(assist()))nextTarget();
  });
}

function editWaterfallCell(input){
  const field=input.dataset.wf;
  if(!field)return;
  const index=Number(input.closest('tr').dataset.row),row=p.rows[index];
  const category=p.categoryObjects.find(item=>item.key===row._categoryKey);
  if(field==='value'){
    if(!inputWaterfallValues(input.value,index))table();
    return;
  }
  change(()=>{
    if(field==='role'){
      if(p.rows.some(item=>item._categoryKey===category.key&&(finite(item.value)||finite(item.measuredEnd)||item.missing)))category.split=!!row._seriesKey;
      category.role=input.value;
    }else if(field==='split')category.split=input.checked;
    else if(field==='missing'){
      if(row.autoTotal)row.value=null;
      delete row.autoTotal;
      row.missing=input.checked;
    }else if(field==='originalTotal'){
      const text=input.value.trim().replaceAll('−','-');
      if(text&&printedPercent(text)===null&&!finite(Number(text)))throw Error('原图合计值请输入数字或百分比');
      if(text)category.originalTotal=text;
      else delete category.originalTotal;
    }
    selected=-1;
  });
}

function bindWaterfallTools(){
  $('resizeWaterfall').onclick=()=>{
    const count=$('waterfallCount').valueAsNumber;
    if(!Number.isSafeInteger(count)||count<1)return toast('系列数量必须为正整数');
    if(count<p.series.length&&!confirm('将移除末尾系列及其数据，继续？'))return;
    change(()=>setObjectNames(p,'series',Array.from({length:count},(_,index)=>p.series[index]?.name??'Series '+(index+1))),{form:true});
  };
  $('applyWaterfall').onclick=()=>{
    const field=$('waterfallValues');
    if(field.value.trim()&&inputWaterfallValues(field.value,0))field.value='';
  };
  $('tableBody').addEventListener('paste',event=>{
    if(event.target.dataset.wf!=='value')return;
    event.preventDefault();
    inputWaterfallValues(event.clipboardData.getData('text/plain'),Number(event.target.closest('tr').dataset.row));
  });
  $('tableBody').addEventListener('click',event=>{
    const delta=Number(event.target.dataset.wfMove),action=event.target.dataset.wfAction;
    if(!delta&&!action)return;
    const index=Number(event.target.closest('tr').dataset.row),row=p.rows[index];
    const category=p.categoryObjects.find(item=>item.key===row._categoryKey);
    change(()=>{
      const group=p.rows.filter(item=>item._categoryKey===row._categoryKey);
      if(action==='auto'){
        for(const item of group){
          if(!item.missing&&!finite(item.value)&&!finite(item.measuredEnd))item.autoTotal=true;
        }
        syncWaterfall(p);
        if(group.some(item=>item.autoTotal&&!item.missing&&!finite(item.value)))toast('部分系列基准未知，请手动输入或测量');
        return;
      }
      const order=waterfallSegments(p,category,row.role),from=order.indexOf(row._seriesKey);
      for(const item of group){
        if(finite(item.measuredEnd)&&finite(item.start))item.measuredStart??=item.start;
      }
      if(action==='reverse')order.reverse();
      else order.splice(from+delta,0,...order.splice(from,1));
      category.order=order;
      selected=index-from+order.indexOf(row._seriesKey);
    });
  });
}
