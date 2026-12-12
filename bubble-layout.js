// Bubble position axes share the studio's numeric axes and stable category identities.
const bubbleAxes=['x','y'];
const bubbleAxisKey=axis=>axis==='x'?'_bubbleX':'_bubbleY';
const bubbleAxisType=(p,axis)=>p.bubble.axisTypes[axis];
const bubblePositionAxes=p=>bubbleAxes.filter(axis=>bubbleAxisType(p,axis));
const bubbleNumericAxes=p=>bubbleAxes.filter(axis=>bubbleAxisType(p,axis)==='quantitative');
const bubbleNominalAxes=p=>bubbleAxes.filter(axis=>bubbleAxisType(p,axis)==='nominal');
const bubbleColorMode=p=>p.bubble.color.mode;
const bubbleColorActive=p=>bubbleColorMode(p)==='continuous';
const bubbleUsesSeries=p=>bubbleColorMode(p)==='series';
const bubbleCategory=(p,axis,key)=>p.bubble.categories[axis].find(category=>category.key===key);

function bubbleDefaultAxes(kind){
  if(kind==='bubble_n')return {y:'nominal'};
  if(kind==='bubble_nn')return {x:'nominal',y:'nominal'};
  if(kind==='bubble_nq')return {x:'nominal',y:'quantitative'};
  return {x:'quantitative',y:'quantitative'};
}
function bubbleKind(axisTypes){
  const types=Object.values(axisTypes);
  if(types.length===1)return 'bubble_n';
  if(types.every(type=>type==='nominal'))return 'bubble_nn';
  return types.includes('nominal')?'bubble_nq':'bubble_qq';
}
function normalizeBubbleProject(p){
  const original=p.kind;
  if(LEGACY_BUBBLE_KINDS.includes(original))p.kind='bubble_qq';
  p.bubble.axisTypes??=bubbleDefaultAxes(p.kind);
  p.bubble.categories??={x:[],y:[]};
  p.bubble.targets??={};
  p.bubble.color??={mode:p.legend||original==='scatter_bubble_n'||
    new Set(p.rows.map(identity)).size>1?'series':'none',title:'',type:'linear',calibration:newColorCalibration()};
}
function resolveBubbleCategories(p){
  for(const axis of bubbleNominalAxes(p)){
    const ref=bubbleAxisKey(axis),categories=p.bubble.categories[axis];
    for(const row of p.rows){
      if(row[ref]){
        const category=bubbleCategory(p,axis,row[ref]);
        if(!category)throw Error('气泡记录引用了不存在的 '+axis.toUpperCase()+' 类别位置');
        row[axis]=category.name;
      }else if(typeof row[axis]==='string'&&row[axis].trim()){
        const matches=categories.filter(category=>category.name===row[axis]);
        if(matches.length>1)throw Error('重名类别需要指定实际位置');
        const category=matches[0]??{key:newKey('category'),name:row[axis]};
        if(!matches.length)categories.push(category);
        row[ref]=category.key;
      }
    }
  }
}

function bubbleCanMatchPosition(project,axis){
  const categories=project.bubble.categories[axis];
  return project.bubble.matchCalibratedPosition&&project.kind!=='bubble_n'&&categories.length>1&&
    categories.every(category=>finite(category.pixel));
}

function bubblePointCategory(project,axis,point){
  const categories=project.bubble.categories[axis];
  const explicit=bubbleCategory(project,axis,project.bubble.targets[axis]);
  if(explicit||categories.length===1)return explicit??categories[0];
  if(!point||!bubbleCanMatchPosition(project,axis))return;
  const ordered=[...categories].sort((a,b)=>Math.abs(a.pixel-point[axis])-Math.abs(b.pixel-point[axis]));
  if(Math.abs(Math.abs(ordered[0].pixel-point[axis])-Math.abs(ordered[1].pixel-point[axis]))<.01)
    throw Error('圆心位于两个类别之间，请指定 '+axis.toUpperCase()+' 类别');
  return ordered[0];
}
function bubbleMeasureCategories(project,row,point){
  const assignments={};
  for(const axis of bubbleNominalAxes(project)){
    const ref=bubbleAxisKey(axis);
    const category=bubbleCategory(project,axis,row[ref])??bubblePointCategory(project,axis,point);
    if(!category)throw Error('请先指定 '+axis.toUpperCase()+' 类别，或标定该轴的所有类别位置');
    assignments[ref]=category.key;assignments[axis]=category.name;
  }
  return assignments;
}

function bubbleCategoryEncoding(project,axis,rows){
  const ref=bubbleAxisKey(axis),categories=project.bubble.categories[axis];
  const observed=new Set(rows.map(row=>row[ref]));
  const repeated=unique(categories.map(category=>category.name)).length<categories.length;
  const field=repeated?axis+'_id':axis;
  const empty=categories.filter(category=>!observed.has(category.key));
  const used=new Set(empty.map(category=>category.name)),seenEmpty=new Set();
  const ids=new Map(),emptyLabels=Object.create(null);
  if(repeated){
    let number=0;
    for(const category of categories){
      const occupied=observed.has(category.key);
      if(!occupied&&!seenEmpty.has(category.name)){
        seenEmpty.add(category.name);
        ids.set(category.key,category.name);
        continue;
      }
      let id=category.legacy;
      if(!bubbleLabel(id)||used.has(id)){
        do{id=axis.toUpperCase()+(++number);}while(used.has(id));
      }
      used.add(id);ids.set(category.key,id);
      if(!occupied)emptyLabels[id]=category.name;
    }
  }
  const token=category=>repeated?ids.get(category.key):category.name;
  const order=categories.filter(category=>observed.has(category.key)).map(token);
  const first=unique(rows.map(row=>repeated?ids.get(row[ref]):row[axis]));
  const def={field,type:'nominal',sort:order.some((item,i)=>item!==first[i])?order:null};
  if(empty.length)def.scale={domain:categories.map(token)};
  if(Object.keys(emptyLabels).length)def.axis={labelExpr:JSON.stringify(emptyLabels)+'[datum.value]'};
  return {def,ids};
}

function bubbleSpec(p,observation){
  const project=ensureIdentities(copy(p));
  const ordered=(project.kind==='bubble_qq'&&!project.bubble.manualRowOrder?orderedRows(project):
    project.rows.map((row,i)=>({...row,...bubbleObservation(project,row,project.evidence?.[i])})))
    .filter(row=>!row._bubbleAbsent);
  const fields=bubblePositionAxes(project),nominal=bubbleNominalAxes(project),size=bubbleField(project);
  const identities=unique(ordered.map(identity));
  const repeatedSeries=unique(identities.map(key=>seriesName(project,key))).length<identities.length;
  const categoryEncodings=new Map(nominal.map(axis=>[axis,bubbleCategoryEncoding(project,axis,ordered)]));
  const title=(def,value)=>{
    if(Array.isArray(value)?value.some(part=>part.trim()):typeof value==='string'&&value.trim())def.title=copy(value);
    return def;
  };
  const encoding={};
  for(const axis of fields){
    const categorical=categoryEncodings.get(axis);
    const def=categorical?.def??{field:axis,type:'quantitative'};
    if(!categorical){
      const scale=project.axes[axis];
      const reverse=axis==='x'||project.kind!=='bubble_qq'?scale.reverse||axisScreenReversed(scale,axis):scale.reverse;
      if(scale.type==='log'||reverse)def.scale={...(scale.type==='log'?{type:'log'}:{}),...(reverse?{reverse:true}:{})};
    }
    encoding[axis]=title(def,project[axis+'Title']);
  }
  if(bubbleUsesSeries(project))encoding.color={field:repeatedSeries?'series_id':'series',type:'nominal',sort:null};
  if(bubbleColorActive(project)){
    encoding.color=title({field:'color',type:'quantitative'},project.bubble.color.title);
    if(project.bubble.color.type==='log')encoding.color.scale={type:'log'};
  }
  encoding.size=project.bubble.mode==='relative'?{field:size,type:'quantitative',legend:null}:
    title({field:size,type:'quantitative',...(project.bubble.legend===false?{legend:null}:{})},project.bubble.title);
  const rows=ordered.map(row=>{
    const out=Object.fromEntries(fields.map(axis=>[axis,row[axis]]));
    for(const [axis,{def,ids}] of categoryEncodings)if(def.field!==axis)out[def.field]=ids.get(row[bubbleAxisKey(axis)]);
    out[size]=row[size];
    if(bubbleColorActive(project))out.color=row.color;
    if(bubbleUsesSeries(project)){
      out.series=project.legend===false?'Series '+(identities.indexOf(identity(row))+1):row.series;
      if(repeatedSeries)out.series_id='S'+(identities.indexOf(identity(row))+1);
    }
    return observation(orderRow(out),row);
  });
  return {...title({},project.title),data:{values:rows},mark:{type:'point'},encoding:orderEncoding(encoding)};
}

function checkBubbleDef(def,labels=false){
  if(!def||def.aggregate||def.bin||def.condition||def.timeUnit||def.datum!==undefined||def.value!==undefined||
      !labels&&def.axis?.labelExpr!==undefined||def.legend?.labelExpr!==undefined)
    throw Error('气泡图只支持直接字段映射');
}
const bubbleLabel=value=>typeof value==='string'&&!!value.trim();
function bubbleAxisLabels(expression){
  if(expression===undefined)return {};
  const suffix='[datum.value]';
  let labels;
  if(typeof expression==='string'&&expression.endsWith(suffix)){
    try{labels=JSON.parse(expression.slice(0,-suffix.length));}catch{/* Only literal maps are supported. */}
  }
  if(!labels||typeof labels!=='object'||Array.isArray(labels)||
      Object.entries(labels).some(([key,name])=>!bubbleLabel(key)||!bubbleLabel(name)))
    throw Error('气泡图只支持空类别 ID 到标签的映射');
  return labels;
}
const bubbleDomain=values=>Array.isArray(values)&&values.every(bubbleLabel)&&unique(values).length===values.length;

function importBubbleSpec(spec){
  if(spec.layer||spec.transform||typeof spec.mark==='object'&&Object.keys(spec.mark).some(key=>key!=='type'))
    throw Error('Compact GT 气泡图仅支持单层 point');
  const enc=spec.encoding,{color,size}=enc,axes=bubbleAxes.filter(axis=>enc[axis]);
  if(Object.keys(enc).some(key=>!['x','y','size','color'].includes(key))||!axes.length||
      axes.length===1&&enc[axes[0]].type!=='nominal')throw Error('气泡图需要有效的离散或数值位置轴');
  for(const [channel,def] of Object.entries(enc))
    checkBubbleDef(def,bubbleAxes.includes(channel)&&def?.type==='nominal'&&def.field===channel+'_id');
  if(size.type!=='quantitative'||!['size','size_relative'].includes(size.field)||
      size.field==='size_relative'&&(size.legend!==null||size.title!=null||size.scale!==undefined)||
      size.sort!=null||color&&!(color.type==='quantitative'&&color.field==='color'||
      color.type==='nominal'&&['series','series_id'].includes(color.field)))
    throw Error('气泡图大小或颜色字段映射无效');
  const rows=spec.data.values,fields=new Set([size.field]);
  const axisTypes=Object.fromEntries(axes.map(axis=>[axis,enc[axis].type]));
  const project=defaultProject(bubbleKind(axisTypes));
  project.title=typeof spec.title==='object'&&!Array.isArray(spec.title)?spec.title?.text??'':spec.title??'';
  const b=project.bubble;
  b.axisTypes=axisTypes;
  if(project.kind==='bubble_qq')b.manualRowOrder=true;
  b.mode=size.field==='size_relative'?'relative':'manual';
  b.method=b.mode==='relative'?'center-edge':'center';
  b.title=size.title??size.legend?.title??'';
  b.legend=size.legend!==null;
  const categoryKeys={};
  for(const axis of axes){
    const def=enc[axis],{field,type,sort,scale}=def;
    project[axis+'Title']=def.title??def.axis?.title??'';
    fields.add(axis);
    if(type==='quantitative'){
      if(field!==axis||sort!=null||scale?.type&&!['linear','log'].includes(scale.type))
        throw Error('气泡数值轴须直接绑定 '+axis+'，仅支持线性／对数');
      project.axes[axis].type=scale?.type??'linear';
      project.axes[axis].reverse=!!scale?.reverse;
      if(scale?.type==='log')project.axes[axis].v1=1;
      continue;
    }
    if(type!=='nominal'||![axis,axis+'_id'].includes(field)||sort!=null&&!bubbleDomain(sort)||
        scale?.domain!==undefined&&!bubbleDomain(scale.domain))throw Error('离散轴需要有效的类别映射和顺序');
    fields.add(field);
    const observed=new Map();
    for(const row of rows){
      if(!row||!bubbleLabel(row[field])||!bubbleLabel(row[axis])||
          observed.has(row[field])&&observed.get(row[field])!==row[axis])throw Error('类别身份与标签不一致');
      observed.set(row[field],row[axis]);
    }
    const domain=scale?.domain??sort??[...observed.keys()];
    const domainSet=new Set(domain);
    if([...observed.keys()].some(id=>!domainSet.has(id))||sort?.some(id=>!domainSet.has(id))||
        sort&&!scale?.domain&&sort.length!==observed.size)
      throw Error('类别顺序或范围必须覆盖所有气泡位置');
    const labels=bubbleAxisLabels(def.axis?.labelExpr);
    if(Object.keys(labels).some(id=>!scale?.domain?.includes(id)||observed.has(id)))
      throw Error('空类别标签映射只能引用范围中无气泡观测的位置');
    const categories=domain.map(id=>({key:newKey('category'),
      name:observed.get(id)??(Object.hasOwn(labels,id)?labels[id]:id),...(field!==axis?{legacy:id}:{})}));
    b.categories[axis]=categories;
    categoryKeys[axis]=new Map(domain.map((id,i)=>[id,categories[i].key]));
  }
  const continuous=color?.type==='quantitative',series=color?.type==='nominal';
  project.legend=!!series;
  if(color){
    fields.add(color.field);
    if(series)fields.add('series');
    if(color.sort!=null||continuous&&color.scale?.type&&!['linear','log'].includes(color.scale.type))
      throw Error('气泡颜色比例尺仅支持线性／对数');
    b.color.mode=continuous?'continuous':'series';
    b.color.type=color.scale?.type??'linear';
    b.color.title=continuous?(color.title??color.legend?.title??''):'';
  }
  if(rows.some(row=>!row||Object.keys(row).some(key=>!fields.has(key))||!bubbleValue(row[size.field])||
      bubbleNumericAxes(project).some(axis=>!finite(row[axis]))||continuous&&!finite(row.color)||
      series&&(!bubbleLabel(row[color.field])||!bubbleLabel(row.series))))throw Error('气泡记录须包含有效位置、同一种有效大小及所选颜色字段');
  project.rows=rows.map(row=>({
    ...row,...Object.fromEntries(Object.entries(categoryKeys).map(([axis,keys])=>[bubbleAxisKey(axis),keys.get(row[enc[axis].field])]))
  }));
  if(series&&color.field==='series'){
    project.series=unique(rows.map(row=>row.series)).map((name,i)=>({name,color:SERIES_COLORS[i%SERIES_COLORS.length]}));
  }
  ensureIdentities(project);
  const errors=validate(project).filter(issue=>issue.severity==='error');
  if(errors.length)throw Error(errors.map(issue=>issue.message).join('\n'));
  return project;
}
