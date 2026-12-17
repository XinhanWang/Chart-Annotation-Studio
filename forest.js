// Forest projects use the same stable category/series object keys as categorical charts.
const forestExtraText=gt=>gt.layer.find(l=>markType(l.mark)==='text')?.encoding?.text;
const forestRules=layers=>layers.slice(2).filter(l=>markType(l.mark)==='rule');
const validForestExtra=value=>finite(value)||typeof value==='string'&&!!value.trim();
const FOREST_FIELDS=['value','lower','upper'];
const FOREST_ROLES=['study','subtotal','overall'];
const forestSummary=row=>row.role==='subtotal'||row.role==='overall';
const forestFlags=p=>({
  groups:['forest_grouped','forest_n'].includes(p.kind)||p.rows.some(r=>present(r.group)||r.role==='subtotal'),
  roles:['forest_pooled','forest_grouped','forest_n'].includes(p.kind)||p.rows.some(r=>present(r.role)),
  series:p.kind==='forest_n'||p.rows.some(r=>present(r.series)||r._seriesKey)
});
function forestGroupNames(p,names=p.forest.groupNames??[]){
  return unique([...names,...p.rows.map(row=>row.group).filter(present)]);
}
function forestProject(kind,axes){
  return {kind,title:'',xTitle:'',yTitle:'',axes,xType:'quantitative',yType:'nominal',
    legend:true,rows:[],series:[],categories:[],categoryObjects:[],
    forest:{references:[],domain:null,seriesMark:'color',offset:false,groupNames:[]}};
}
const forestReverse=axis=>axis.calibrated?(axis.v2<axis.v1)!==(axis.p2<axis.p1):!!axis.reverse;
function forestNumber(raw){
  const text=raw.trim().replaceAll('−','-');
  if(!text)return null;
  const value=printedPercent(text)??Number(text);
  if(!finite(value))throw Error('请输入有限数值');
  return value;
}
function checkForestProject(p){
  const fail=()=>{throw Error('森林图工程结构不完整');};
  if(!p.forest||!Array.isArray(p.forest.references)||p.forest.references.some(ref=>!ref||!finite(ref.value))||
    !['color','shape','both'].includes(p.forest.seriesMark)||typeof p.forest.offset!=='boolean'||
    !Array.isArray(p.categoryObjects))fail();
  if(p.forest.extraEnabled!==undefined&&typeof p.forest.extraEnabled!=='boolean'||
     p.forest.extraTitle!==undefined&&typeof p.forest.extraTitle!=='string')fail();
  const names=p.forest.groupNames;
  if(names!==undefined&&(!Array.isArray(names)||names.some(name=>typeof name!=='string'||!name.trim())))fail();
  const keys=objects=>{
    if(objects.some(obj=>!obj||typeof obj.key!=='string'||typeof obj.name!=='string'))fail();
    const ids=new Set(objects.map(obj=>obj.key));
    if(ids.size!==objects.length)fail();
    return ids;
  };
  const categories=keys(p.categoryObjects),series=keys(p.series);
  if(p.rows.some(row=>!row||!categories.has(row._categoryKey)||row._seriesKey&&!series.has(row._seriesKey)))fail();
}
function validateForest(p,issue){
  checkForestProject(p);
  validateAxes(p,issue);
  const axis=p.axes.x, domain=p.forest.domain;
  const valid=value=>finite(value)&&(axis.type!=='log'||value>0);
  const error=message=>issue('error',message);
  if(!['linear','log'].includes(axis.type))error('森林图 X 轴仅支持线性或对数');
  if(domain!==null&&(!Array.isArray(domain)||domain.length!==2||!domain.every(valid)||domain[0]>=domain[1]))
    error('绘图区量程必须为两个递增的有效数值');
  const seriesNames=p.series.map(s=>s.name.trim());
  if(seriesNames.some(name=>!name)||unique(seriesNames).length!==seriesNames.length)error('系列名称必须非空且唯一');
  if(p.forest.references.some(ref=>!valid(ref.value)))error('参考线必须为有效数值，对数轴须大于零');
  for(const [i,row] of p.rows.entries()){
    const fail=message=>error('第 '+(i+1)+' 行：'+message);
    if(!valid(row.value))fail('中心估计值必须为有效数值，对数轴须大于零');
    for(const field of ['lower','upper']){
      const clipped=row[field+'_clipped'];
      if(clipped!==undefined&&clipped!==true)fail('截断标识必须为 true');
      if(!valid(row[field])&&!(clipped===true&&row[field]===null))
        fail(field+' 必须为有效数值，或在截断且未知时留空');
    }
    if(finite(row.lower)&&row.lower>row.value||finite(row.upper)&&row.upper<row.value)
      fail('区间必须满足 lower ≤ value ≤ upper');
    if(row.role!==undefined&&!FOREST_ROLES.includes(row.role))fail('统计角色无效');
    if(p.forest.extraEnabled&&present(row.extra_value)&&!validForestExtra(row.extra_value))
      fail('附加值必须为有限数值或文本');
    if(row.weight!==undefined&&(!finite(row.weight)||row.weight<0))fail('权重必须为非负数');
  }
}

function makeForestSpec(p,observation){
  const rows=p.rows, keys=unique(rows.map(categoryIdentity));
  const namesByKey=new Map(p.categoryObjects.map(cat=>[cat.key,cat.name]));
  const seriesByKey=new Map(p.series.map(series=>[series.key,series.name]));
  const names=keys.map(key=>barCategoryLabel(namesByKey.get(key)));
  const ids=names.includes(UNNAMED_CATEGORY)||unique(names).length!==names.length;
  const positions=new Map(keys.map((key,index)=>[key,index]));
  const summaries=rows.some(forestSummary), axis=p.axes.x, settings=p.forest;
  const scale={...(axis.type==='log'?{type:'log'}:{}),...(forestReverse(axis)?{reverse:true}:{}),
    ...(settings.domain?{domain:settings.domain.slice()}:{}),...(settings.zero===false?{zero:false}:{})};
  const values=rows.map(row=>{
    const i=positions.get(categoryIdentity(row)),series=row._seriesKey?seriesByKey.get(row._seriesKey):row.series;
    return observation({category:names[i],...(ids?{category_id:'C'+(i+1)}:{}),
      value:row.value,lower:row.lower,upper:row.upper,
      ...(summaries?{role:row.role??'study'}:{}),
      ...(row.role!=='overall'&&present(row.group)?{group:row.group}:{}),
      ...(present(series)?{series}:{}),...(finite(row.weight)?{weight:row.weight}:{}),
      ...(row.lower_clipped?{lower_clipped:true}:{}),...(row.upper_clipped?{upper_clipped:true}:{}),
      ...(settings.extraEnabled&&present(row.extra_value)?{extra_value:row.extra_value}:{})},row);
  });
  const nominal=field=>({field,type:'nominal',sort:null});
  const withSeries=values.some(row=>present(row.series)), firstSeries=new Map();
  const withOffset=settings.offset&&values.some((row,i)=>{
    if(!present(row.series))return false;
    const key=categoryIdentity(rows[i]);
    if(firstSeries.has(key))return firstSeries.get(key)!==row.series;
    firstSeries.set(key,row.series);
    return false;
  });
  return {
    ...(present(p.title)?{title:copy(p.title)}:{}),data:{values},
    encoding:orderEncoding({
      x:{field:'value',type:'quantitative',...(present(p.xTitle)?{title:copy(p.xTitle)}:{}),
        ...(Object.keys(scale).length?{scale}:{})},
      y:{...nominal(ids?'category_id':'category'),...(present(p.yTitle)?{title:copy(p.yTitle)}:{})},
      ...(withSeries&&settings.seriesMark!=='shape'?{color:nominal('series')}:{}),
      ...(withSeries&&settings.seriesMark!=='color'?{shape:nominal('series')}:{}),
      ...(withOffset?{yOffset:nominal('series')}:{}),
      ...(values.some(r=>finite(r.weight))?{size:{field:'weight',type:'quantitative'}}:{})
    }),
    layer:[{mark:{type:'point'}},
      {mark:{type:'errorbar'},encoding:{x:{field:'lower',type:'quantitative'},x2:{field:'upper'}}},
      ...settings.references.map(ref=>({mark:{type:'rule'},encoding:{x:{datum:ref.value,type:'quantitative'}}})),
      ...(settings.extraEnabled?[{mark:{type:'text'},encoding:{text:{field:'extra_value',type:'nominal',
        ...(settings.extraTitle?.trim()?{title:settings.extraTitle.trim()}:{})}}}]:[])],
    usermeta:{chartType:'forest'}
  };
}
function mapForestPercentExtras(spec,p){
  // Shared percent conversion already handles all three row values and the X guide.
  const scale=spec.encoding.x.scale;
  const exact=(value,saved)=>saved?.displayed===value?saved.original:shiftDecimal(value,-2);
  if(scale?.domain)scale.domain=scale.domain.map((value,i)=>exact(value,p.forest.domainExact?.[i]));
  for(const [i,layer] of forestRules(spec.layer).entries()){
    const x=layer.encoding.x;
    x.datum=exact(x.datum,p.forest.references[i].exact);
  }
}
function importForestSpec(s,preferredKind,flags,originalRows){
  const e=s.encoding, rows=s.data?.values, layers=s.layer;
  const fail=message=>{throw Error('森林图：'+message);};
  const maps=(def,field,type)=>def?.field===field&&def?.type===type;
  const texts=Array.isArray(layers)?layers.slice(2).filter(l=>markType(l?.mark)==='text'):[];
  const extra=texts[0]?.encoding?.text;
  if(texts.length&&(texts.length!==1||!maps(extra,'extra_value','nominal')||
    Object.keys(texts[0].encoding).length!==1||extra.title!==undefined&&typeof extra.title!=='string'))
    fail('只支持一个 extra_value 附加文本列');
  if(!Array.isArray(rows)||!rows.length||!Array.isArray(layers)||layers.length<2||
    !maps(e?.x,'value','quantitative')||!['category','category_id'].includes(e?.y?.field)||e.y.type!=='nominal'||
    markType(layers[0]?.mark)!=='point'||Object.keys(layers[0]?.encoding??{}).length||
    markType(layers[1]?.mark)!=='errorbar'||!maps(layers[1].encoding?.x,'lower','quantitative')||
    layers[1].encoding?.x2?.field!=='upper'||
    layers.slice(2).some(layer=>layer!==texts[0]&&(markType(layer?.mark)!=='rule'||layer.encoding?.x?.type!=='quantitative'||
      !finite(layer.encoding?.x?.datum)||Object.keys(layer.encoding).length!==1))||
    s.transform||layers.some(layer=>layer.data||layer.transform)||
    Object.keys(e).some(key=>!['x','y','color','shape','yOffset','size'].includes(key))||
    ['color','shape','yOffset'].some(key=>e[key]&&!maps(e[key],'series','nominal'))||
    e.size&&!maps(e.size,'weight','quantitative'))fail('共享编码或图层结构无效');
  const fields=new Set(['category','category_id','series','role','group','weight','lower_clipped','upper_clipped',...FOREST_FIELDS]);
  if(extra)fields.add('extra_value');
  if(rows.some(row=>!row||typeof row!=='object'||Object.keys(row).some(key=>!fields.has(key))||
    ['category','category_id','series','group'].some(key=>row[key]!=null&&typeof row[key]!=='string')||
    e.y.field==='category_id'&&!present(row.category_id)))fail('数据字段或类别身份无效');
  const scale=e.x.scale??{};
  if(scale.domain!==undefined&&(!Array.isArray(scale.domain)||scale.domain.length!==2||!scale.domain.every(finite)))
    fail('绘图区量程必须为两个有限数值');
  if(Object.keys(scale).some(key=>!['type','reverse','domain','zero'].includes(key)))
    fail('不支持该 X 轴 scale 配置');
  const series=rows.some(r=>present(r.series))||e.color||e.shape||e.yOffset;
  const grouped=rows.some(r=>present(r.group)||r.role==='subtotal');
  const kind=series?'forest_n':grouped?'forest_grouped':rows.some(forestSummary)?'forest_pooled':
    preferredKind==='forest_grouped'||preferredKind==='forest_pooled'?preferredKind:'forest_1';
  const p=defaultProject(kind);
  p.title=s.title??'';p.xTitle=e.x.title??'';p.yTitle=e.y.title??'';
  Object.assign(p.axes.x,{type:scale.type??'linear',reverse:!!scale.reverse});
  const display=value=>flags.x?shiftDecimal(value,2):value;
  const exact=value=>({original:value,displayed:display(value)});
  if(scale.domain){
    p.forest.domain=scale.domain.map(display);
    if(flags.x)p.forest.domainExact=scale.domain.map(exact);
  }
  if(scale.zero===false)p.forest.zero=false;
  if(extra)Object.assign(p.forest,{extraEnabled:true,extraTitle:extra.title??''});
  p.forest.references=forestRules(layers).map(({encoding:{x:{datum}}})=>({
    value:display(datum),...(flags.x?{exact:exact(datum)}:{})}));
  p.forest.offset=!!e.yOffset;
  p.forest.seriesMark=e.shape?(e.color?'both':'shape'):'color';
  const categories=new Map(),seriesObjects=new Map();
  p.rows=rows.map((input,i)=>{
    const category=barCategoryLabel(input.category), group=input.role==='overall'?undefined:input.group;
    // Without explicit IDs, distinct studies are separate positions. Series
    // share a position when consecutive records have the same visible label.
    const last=p.categoryObjects.at(-1);
    const nameToken=JSON.stringify([category,group??null,input.role??null]);
    const token=present(input.category_id)?'id:'+input.category_id:
      series&&category!==UNNAMED_CATEGORY&&last?.token===nameToken&&!last.seriesSeen.has(input.series)?last.identity:'row:'+i;
    let cat=categories.get(token);
    if(!cat){
      cat={key:newKey('category'),name:category,token:nameToken,identity:token,seriesSeen:new Set()};
      categories.set(token,cat);p.categoryObjects.push(cat);
    }
    if(cat.name!==category)fail('同一个类别 ID 关联不同名称');
    cat.seriesSeen.add(input.series);
    const row={category,_categoryKey:cat.key,value:input.value,lower:input.lower,upper:input.upper};
    if(extra&&present(input.extra_value))row.extra_value=input.extra_value;
    if(flags.x)for(const key of FOREST_FIELDS){
      const original=originalRows[i][key], displayed=row[key];
      if(finite(displayed)&&shiftDecimal(displayed,-2)!==original)
        (row._exactFractions??={})[key]={original,displayed};
    }
    for(const key of ['role','weight','lower_clipped','upper_clipped'])if(Object.hasOwn(input,key))row[key]=input[key];
    if(present(group))row.group=group;
    if(present(input.series)){
      if(!seriesObjects.has(input.series))seriesObjects.set(input.series,addForestSeries(p,input.series));
      row.series=input.series;row._seriesKey=seriesObjects.get(input.series).key;
    }
    return row;
  });
  p.categoryObjects=p.categoryObjects.map(({key,name})=>({key,name}));
  p.categories=p.categoryObjects.map(c=>c.name);
  const errors=[];
  validateForest(p,(_,message)=>errors.push(message));
  if(errors.length)fail(errors.join('\n'));
  return p;
}
function addForestSeries(p,name){
  const series={key:newKey('series'),name,color:SERIES_COLORS[p.series.length%SERIES_COLORS.length]};
  p.series.push(series);
  return series;
}

function forestSeriesOrder(rows){
  const series=unique(rows.map(row=>row.series).filter(present));
  const previous=new Map(), above=new Map(series.map(name=>[name,new Set()]));
  for(const row of rows){
    if(!present(row.series))continue;
    const category=row.category_id??row.category, prior=previous.get(category);
    if(prior&&prior!==row.series)above.get(row.series).add(prior);
    previous.set(category,row.series);
  }
  // Co-occurring rows define vertical order even if an earlier category omits a series.
  const remaining=new Set(series), ordered=[];
  while(remaining.size){
    const name=[...remaining].find(value=>[...above.get(value)].every(prior=>!remaining.has(prior)));
    if(name===undefined)return series;
    remaining.delete(name);ordered.push(name);
  }
  return ordered;
}

// The pinned table exporter reads titles from X/Y bindings. Adapt a copy
// for CSV/Markdown only, including the header when every value is absent.
function forestTableSpec(gt){
  const text=forestExtraText(gt);
  if(!text)return gt;
  const values=gt.data.values.map(row=>({...row,extra_value:row.extra_value??null}));
  const layer=gt.layer.map(l=>l.encoding?.text===text?{...l,encoding:{x:text}}:l);
  return {...gt,data:{values},layer};
}

function forestPreview(gt,p){
  const {x,y,color,shape,yOffset,size}=gt.encoding;
  const values=gt.data.values, series=yOffset?forestSeriesOrder(values):unique(values.map(row=>row.series).filter(present));
  const seriesIndices=new Map(series.map((name,i)=>[name,i]));
  const extra=forestExtraText(gt);
  const references=forestRules(gt.layer).map(layer=>layer.encoding.x.datum);
  const labels=[], headings=[], positions=new Map();
  let group;
  for(const row of values){
    if(row.group!==group){
      group=row.group;
      if(present(group)){labels.push(group);headings.push(labels.length);}
    }
    const key=row.category_id??row.category;
    if(!positions.has(key)){
      labels.push(row.category===UNNAMED_CATEGORY?'':row.category);
      positions.set(key,labels.length);
    }
  }
  // Separate coincident series in the preview when they need distinct text rows.
  const slots=new Map();
  let rowHeight=29;
  if(extra&&yOffset)rowHeight=Math.max(rowHeight,22*series.length);
  if(extra&&!yOffset)for(const row of values){
    const key=row.category_id??row.category;
    if(!slots.has(key))slots.set(key,{count:0,next:0});
    const slot=slots.get(key);
    slot.count++;
    rowHeight=Math.max(rowHeight,22*slot.count);
  }
  const rows=values.map(row=>{
    const index=seriesIndices.get(row.series);
    const group=slots.get(row.category_id??row.category);
    const offset=yOffset&&index!==undefined?((index+0.5)/series.length-0.5)*0.78:
      group?.count>1?((group.next++ + 0.5)/group.count-0.5)*0.78:0;
    return {...row,_y:positions.get(row.category_id??row.category)+offset};
  });
  const clipped=rows.some(row=>row.lower_clipped||row.upper_clipped);
  const log=x.scale?.type==='log';
  const numbers=rows.flatMap(row=>[row.value,...['lower','upper'].filter(k=>!row[k+'_clipped']).map(k=>row[k])])
    .concat(references).filter(finite);
  let min=Infinity,max=-Infinity;
  for(const n of numbers){min=Math.min(min,n);max=Math.max(max,n);}
  const pad=Math.abs(max-min)*0.08||Math.abs(min)*0.08||1;
  const domain=x.scale?.domain??(clipped?(log?
    [min/1.08||min,max*1.08===Infinity?max:max*1.08]:
    [finite(min-pad)?min-pad:min,finite(max+pad)?max+pad:max]):undefined);
  const scale={...(log?{}:{zero:false}),...x.scale,...(domain?{domain,nice:false}:{})};
  const xDef=field=>({field,type:'quantitative',title:x.title??null,axis:x.axis,scale});
  const yDef={field:'_y',type:'quantitative',title:y.title??null,
    scale:{domain:[0.45,labels.length+0.55],reverse:true,nice:false,zero:false},
    axis:{values:labels.map((_,i)=>i+1),labelExpr:JSON.stringify(labels)+'[datum.value - 1]',
      ticks:false,grid:false,labelPadding:7,labelLimit:200,
      ...(headings.length?{labelFontWeight:{expr:'indexof('+JSON.stringify(headings)+', datum.value) >= 0 ? "bold" : "normal"'}}:{})}};
  const colorDef=color&&{...color,title:null,scale:{domain:series,
    ...(p?{range:series.map((name,i)=>p.series.find(s=>s.name===name)?.color??SERIES_COLORS[i%SERIES_COLORS.length])}:{})}};
  const shapeDef=shape&&{...shape,title:null,scale:{domain:series}};
  const layers=[];
  // A reference layer owns a single datum and has no Y or series channels.
  for(const value of references)layers.push({
    data:{values:[{_x:value}]},mark:{type:'rule',strokeDash:[5,3],color:'#64748b',clip:true},
    encoding:{x:xDef('_x')}
  });
  const regular=[], diamonds=[], intervals=[], arrows={lower:[],upper:[]};
  for(const [i,row] of rows.entries()){
    const ends=['lower','upper'].map((key,j)=>row[key+'_clipped']?domain[j]:row[key]);
    if(forestSummary(row)&&finite(row.lower)&&finite(row.upper)){
      const h=yOffset?Math.min(0.25,0.32/Math.max(series.length,1)):0.25;
      diamonds.push(...[[row.lower,0],[row.value,-h],[row.upper,0],[row.value,h],[row.lower,0]]
        .map(([_x,dy],j)=>({...row,_y:row._y+dy,_x,_id:String(i),_order:j})));
    }else{
      regular.push(row);
      intervals.push({...row,_lower:ends[0],_upper:ends[1]});
    }
    for(const [j,key] of ['lower','upper'].entries())if(row[key+'_clipped'])
      arrows[key].push({...row,_x:domain[j]});
  }
  function add(data,mark,encoding,{shapes=false,sizes=false}={}){
    const parts=new Map();
    for(const row of data){
      const named=present(row.series),weighted=sizes&&finite(row.weight);
      const key=Number(named)*2+Number(weighted);
      if(!parts.has(key))parts.set(key,[]);
      parts.get(key).push(row);
    }
    for(const [key,values] of parts){
      const named=key>=2,weighted=key%2===1;
      layers.push({data:{values},mark:{color:'#315c88',clip:true,...mark},
        encoding:{y:yDef,...encoding,...(named&&colorDef?{color:colorDef}:{}),
          ...(named&&shapes&&shapeDef?{shape:shapeDef}:{}),
          ...(weighted&&size?{size:{...size,title:'Weight',scale:{zero:true,range:[0,190]}}}:{})}});
    }
  }
  add(intervals,{type:'rule',strokeWidth:1.35},{x:xDef('_lower'),x2:{field:'_upper'}});
  add(regular,{type:'point',filled:true,opacity:1,size:55},{x:xDef('value')},{shapes:true,sizes:true});
  add(diamonds,{type:'line',interpolate:'linear',filled:true,strokeWidth:1},
    {x:xDef('_x'),detail:{field:'_id'},order:{field:'_order',type:'quantitative'}});
  for(const [j,key] of ['lower','upper'].entries()){
    const left=(j===0)!==!!x.scale?.reverse;
    add(arrows[key],{type:'point',filled:true,opacity:1,size:55,shape:left?'triangle-left':'triangle-right',
      xOffset:left?4:-4},{x:xDef('_x')});
  }
  if(extra){
    const mark={type:'text',align:'left',dx:14,fontSize:12};
    const right={value:'width'};
    layers.push({data:{values:rows.filter(row=>present(row.extra_value))},mark,
      encoding:{x:right,y:yDef,text:{field:'extra_value',type:'nominal'}}});
    if(extra.title)layers.push({data:{values:[{heading:extra.title}]},
      mark:{...mark,fontWeight:'bold',baseline:'bottom',dy:-6},
      encoding:{x:right,y:{value:0},text:{field:'heading',type:'nominal'}}});
  }
  return { ...(gt.title!==undefined?{title:gt.title}:{}),width:320,height:Math.max(90,labels.length*rowHeight),
    layer:layers,config:{view:{stroke:null},...(extra?{legend:{orient:'bottom'}}:{})} };
}
