// Area and curve editors share axes. A nominal line uses x in the editor
// and projects it to the same category field as its companion area.
const isAreaLine=q=>q?.kind==='area_line'||!!q?.layerPeer&&(isArea(q)||isArea(q.layerPeer));
const areaLineGT=s=>Array.isArray(s?.layer)&&s.layer.some(branch=>
  (branch.layer??[branch]).some(node=>markType(node.mark)==='area'&&node.encoding?.y2?.field==='baseline'));
const areaLineNamed=part=>part.legend||!part.kind.endsWith('_1')||part.series.some(s=>s.name!=='Series 1');
const areaLineSmooth=series=>series?.curveType==='monotone';

function removeAreaCategories(peer,removed){
  const keep=peer.rows.map((r,i)=>removed.has(r._categoryKey)?-1:i).filter(i=>i>=0);
  peer.rows=keep.map(i=>peer.rows[i]);
  if(peer.evidence)peer.evidence=keep.map(i=>peer.evidence[i]);
}
function syncAreaCategories(active,peer){
  if(active.xType!=='nominal')return;
  peer.categoryObjects=active.categoryObjects;
  peer.categories=active.categories;
  const positions=new Map(active.categoryObjects.map(c=>[c.key,c.name]));
  const field=categoryField(peer);
  for(const row of peer.rows)if(positions.has(row._categoryKey))row[field]=positions.get(row._categoryKey);
  if(active.assist?.categoryPixels){
    peer.assist??={};
    peer.assist.categoryPixels=active.assist.categoryPixels;
  }
}
function checkAreaLineProject(q){
  const [a,l]=pairedLayers(q);
  if(!isArea(a)||!['line_1','line_n'].includes(l.kind)||a.xType!==l.xType||
    !['nominal','quantitative','temporal'].includes(a.xType)||[a,l].some(part=>
      !Array.isArray(part.series)||!Array.isArray(part.rows)||part.layerPeer))
    throw Error('面积和曲线需要两组独立数据及相同类型的 X 轴');
}
function validateAreaLine(q){
  const issues=[],error=message=>issues.push({severity:'error',message});
  try{
    checkAreaLineProject(q);
    const [area,line]=pairedLayers(copy(q));
    area._areaLinePart=true;
    for(const part of [area,line]){
      ensureIdentities(part);
      const label=part===area?'面积':'曲线';
      if(!part.rows.length)error(label+'尚未录入');
      if(new Set(part.series.map(s=>s.name)).size!==part.series.length||
        part.series.some(s=>!String(s.name??'').trim()))error(label+'系列名称需非空且唯一');
      for(const issue of validate(part)){
        if(issue.severity==='warning'&&issue.message.includes('path_order'))continue;
        issues.push({...issue,message:label+'：'+issue.message});
      }
    }
    if(area.xType==='temporal')smoothTimeProjection(area,line);
    for(const s of line.series){
      const rows=line.rows.filter(r=>identity(r)===s.key);
      if(!rows.length)continue;
      const positions=rows.map(r=>line.xType==='nominal'?categoryIdentity(r):
        line.xType==='temporal'?timeCoordinate(r,'x'):r.x);
      if(new Set(positions).size!==positions.length)error(s.name+' 曲线同一 X 位置只能有一个值');
      if(rows.length<2)error(s.name+' 曲线至少需要两个点');
    }
  }catch(e){error(e.message);}
  return issues;
}
function areaLineSpec(q,observe){
  const errors=validateAreaLine(q).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  const [area,line]=pairedLayers(copy(q)).map(part=>ensureIdentities(projectWithFractionLabels(part)));
  finalizeLayerTimes(area,line);
  const nominal=area.xType==='nominal',positions=new Map(area.categoryObjects.map((c,i)=>[c.key,i]));
  const ids=nominal&&new Set(area.categories).size!==area.categories.length;
  const categoryId=r=>'C'+(positions.get(categoryIdentity(r))+1);
  const names=areaLineNamed(area),curves=areaLineNamed(line);
  const shared=q.sharedColor&&names&&curves;
  const series={field:'series',type:'nominal',sort:null};
  const {title,data,mark,encoding:{x,y,y2,order}}=makeAreaSpec(area,(row,source)=>{
    if(ids)row.category_id=categoryId(source);
    if(names)row.series=source.series;
    return observe(row,source);
  });
  if(ids)x.field='category_id';
  const encoding={x,y,...(shared?{color:series}:{})};
  const layer=[{mark,encoding:{y2,...(names&&!shared?{color:series}:{}),...(order?{order}:{})}}];
  const smoothKeys=new Set(line.series.filter(areaLineSmooth).map(s=>s.key));
  const position=r=>nominal?positions.get(categoryIdentity(r)):area.xType==='temporal'?timeCoordinate(r,'x'):r.x;
  for(const smooth of [false,true]){
    const rows=line.rows.filter(r=>smoothKeys.has(identity(r))===smooth).sort((a,b)=>position(a)-position(b));
    if(!rows.length)continue;
    const values=rows.map(r=>observe({[nominal?'category':'x']:r.x,...(ids?{category_id:categoryId(r)}:{}),y:r.y,...(curves?{series:r.series}:{})},r));
    layer.push({data:{values},mark:{type:'line',...(smooth?{interpolate:'monotone'}:{})},
      ...(curves&&!shared?{encoding:{stroke:series}}:{})});
  }
  return {...(title?{title}:{}),data,encoding,layer};
}

function importAreaLine(input){
  const spec=copy(input),dual=spec.resolve?.scale?.y==='independent';
  const fail=()=>{throw Error('面积与曲线需要共享 X 轴、明确的 y 和 baseline 以及独立的内联数据表');};
  if(!spec.data&&spec.layer[0]?.data){
    spec.data=spec.layer[0].data;delete spec.layer[0].data;
  }
  if(!dual&&!spec.encoding?.y&&spec.layer[0]?.encoding?.y){
    spec.encoding??={};spec.encoding.y=spec.layer[0].encoding.y;
    for(const node of spec.layer){
      if(node.encoding?.y&&node.encoding.y.field!=='y')fail();
      if(node.encoding)delete node.encoding.y;
    }
  }
  if(spec.transform||!spec.encoding?.x||!spec.data?.values?.length||dual&&spec.layer.length!==2)fail();
  const {flags,guides,losses}=mapPercentScales(spec,null,true);
  const fractions=new Map();
  for(const saved of losses.values())for(const {row,key,original,displayed} of saved){
    if(!fractions.has(row))fractions.set(row,{});
    fractions.get(row)[key]={original,displayed};
  }
  const {x,y,color}=spec.encoding,nominal=x.type==='nominal',field=nominal?x.field:'x';
  if(nominal&&!['category','category_id'].includes(field)||x.field!==field||!['nominal','temporal','quantitative'].includes(x.type))fail();
  const parts=[],categories=new Map();
  for(const [i,branch] of spec.layer.entries()){
    const axis=dual&&i?'r':'y';
    if(branch.transform||branch.resolve)fail();
    for(const node of branch.layer??[branch]){
      const type=markType(node.mark),rows=(node.data??branch.data??spec.data).values;
      const enc=node.encoding??{};
      if(!['line','area'].includes(type)||node.transform||node.layer||!rows?.length||
        node.mark.interpolate&&node.mark.interpolate!=='monotone'||
        type==='area'&&enc.y2?.field!=='baseline'||type==='line'&&!node.data&&!branch.data&&i!==0)fail();
      const mapping=color||enc.color||enc.stroke;
      if(mapping&&(mapping.field!=='series'||mapping.type!=='nominal')||
        enc.order&&(type!=='area'||enc.order.field!=='stack_order')||
        enc.y&&enc.y.field!=='y'||enc.x||type==='line'&&enc.y2)fail();
      const named=!!mapping;
      for(const row of rows){
        if(named!==present(row.series)||!finite(row.y)||type==='area'&&!finite(row.baseline)||
          type==='line'&&'baseline' in row||!!enc.order!==present(row.stack_order))fail();
        if(nominal){
          if(!present(row[field])||!present(row.category)||categories.has(row[field])&&categories.get(row[field])!==row.category)fail();
          categories.set(row[field],row.category);
        }
      }
      parts.push({axis,type,rows,named,smooth:node.mark.interpolate==='monotone',order:enc.order});
    }
  }
  const areas=parts.filter(n=>n.type==='area'),lines=parts.filter(n=>n.type==='line');
  if(areas.length!==1||!lines.length)fail();
  const a=areas[0],right=dual&&spec.layer[1].encoding?.y;
  const readAxis=(def,key)=>{
    if(!def||def.stack!=null)fail();
    const {stack,...rest}=def;
    return readDualY(rest,key,flags,fail);
  };
  const domain=nominal?(x.scale?.domain??[...categories.keys()]):[];
  if(domain.length!==categories.size||domain.some(id=>!categories.has(id)))fail();
  const categoryList=domain.map(id=>categories.get(id));
  const area=defaultProject((a.smooth?'area_smooth_':'area_')+(a.order?'stack':unique(a.rows.map(r=>r.series)).length>1?'n':'1'));
  const line=defaultProject(unique(lines.flatMap(n=>n.rows.map(r=>r.series))).length>1?'line_n':'line_1');
  area.axes.y=readAxis(y,'y');
  if(dual)area.axes.r=readAxis(right,'r');
  if(!nominal){
    area.axes.x.type=x.scale?.type??'linear';area.axes.x.reverse=!!x.scale?.reverse;
    restoreLogBase(area.axes.x,x.scale);
    if(area.axes.x.type==='log')area.axes.x.v1=1;
  }
  const positions=categoryList.map(name=>({name,key:newKey('category')}));
  const positionKeys=new Map(domain.map((id,i)=>[id,positions[i].key]));
  for(const [part,nodes] of [[area,areas],[line,lines]]){
    part.xType=x.type;part.categoryObjects=positions;part.categories=categoryList;
    part.legend=nodes[0].named;part.rows=[];part.evidence=[];
    const series=new Map();
    for(const n of nodes)for(const row of n.rows){
      const name=row.series??'Series 1',side=n.axis==='r'?'right':'left';
      if(n.named!==part.legend)fail();
      if(!series.has(name))series.set(name,{key:newKey('series'),name,color:['#4263eb','#e8590c','#12b886'][series.size%3],
        yAxis:side,...(part===line?{curveType:n.smooth?'monotone':'linear'}:{}),...(a.order&&part===area?{stackOrder:row.stack_order}:{})});
      const s=series.get(name);
      if(s.yAxis!==side||part===line&&areaLineSmooth(s)!==n.smooth||
         part===area&&a.order&&(s.stackOrder!==row.stack_order||!Number.isSafeInteger(row.stack_order)))fail();
      const value=x.type==='temporal'?parseSmoothTime(row.x).label:row[field];
      part.rows.push({[categoryField(part)]:value,...(nominal?{_categoryKey:positionKeys.get(row[field])}:{}),y:row.y,...(part===area?{baseline:row.baseline}:{}),series:name,_seriesKey:s.key});
      if(fractions.has(row))part.rows.at(-1)._exactFractions=fractions.get(row);
      part.evidence.push({role:'transcribed',source:'imported_gt'});
    }
    part.series=[...series.values()];
    if(isAreaStack(part))part.series.sort((s,t)=>s.stackOrder-t.stackOrder);
    ensureIdentities(part);
  }
  Object.assign(area,{title:spec.title??'',xTitle:x.title??'',yTitle:y.title??y.axis?.title??'',
    dualYAxis:dual,barAxis:a.axis==='r'?'right':'left',rightYTitle:right?.title??right?.axis?.title??'',
    percentLabels:flags,percentGuides:guides});
  const q=pairedProject(area,line,!!color);
  const errors=validate(q).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors[0].message);
  return q;
}

function finalizeAreaLineAxes(spec,p){
  // Decide after splitting the tables, since the first branch can be sparse.
  const x=spec.encoding.x;
  if(x.type==='nominal'){
    const actual=unique(allTableRows(spec).map(r=>r[x.field]));
    const expected=p.categoryObjects.map((c,i)=>x.field==='category_id'?'C'+(i+1):c.name).filter(c=>actual.includes(c));
    if(expected.some((c,i)=>c!==actual[i]))x.scale={domain:expected};
  }
  if(p.dualYAxis)isolateRightAxis(spec);
}
function isolateRightAxis(spec){
  // Vega-Lite merges channel definitions property by property. Explicitly
  // clear left-only settings when the right axis uses its default settings.
  const left=spec.encoding.y,right=spec.layer[1].encoding.y;
  if(left.scale&&!right.scale)right.scale={type:'linear'};
  if(left.axis&&!right.axis)right.axis={};
  if(present(left.title)&&!present(right.title))right.title=null;
}

function areaLinePreview(spec){
  if(spec.encoding.x.type==='temporal')styleSmoothTimePreview(spec,'x');
  for(const group of spec.layer)for(const node of group.layer??[group]){
    if(markType(node.mark)==='area')node.mark={type:'area',...node.mark,opacity:.38};
    else if(!node.encoding?.stroke&&!spec.encoding.color)node.mark={type:'line',...node.mark,stroke:'#ba491e'};
  }
  if(spec.resolve?.scale?.y==='independent'){
    for(const [def,orient] of [[spec.encoding.y,'left'],[spec.layer[1].encoding.y,'right']])
      def.axis={...def.axis,orient};
    if('baseline' in spec.layer[1].data.values[0]){
      const x=spec.encoding.x;
      if(x.type==='nominal'&&!x.scale)x.scale={domain:unique(allTableRows(spec).map(r=>r[x.field]))};
      spec.layer.reverse();
    }
  }
  return spec;
}

// Keep both data sets together when changing X type, including their common calibration.
function switchAreaLineX(q,next){
  if(next===q.xType)return;
  const modes=q.areaLineModes??{},current=q.xType;
  const {areaLineModes,...state}=q;
  modes[current]=copy(state);
  let target=modes[next];
  if(!target){
    target=copy(state);
    for(const part of [target,target.layerPeer]){
      part.xType=next;part.rows=[];part.evidence=[];part.categories=[];part.categoryObjects=[];
      delete part.assist;
    }
    target.axes.x=defaultProject('area_1').axes.x;
    delete target.percentGuides?.x;
    delete target.percentLabels?.x;
  }
  delete modes[next];
  for(const key of Object.keys(q))delete q[key];
  Object.assign(q,target,{areaLineModes:modes});
}
