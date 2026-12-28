// The editor stores calibration once, but each layer owns stable series objects.
function seriesSide(project,series){
  if(isArea(project)||isHistogram(project)||isComposite(project)&&series?.role==='bar')return project.barAxis??'left';
  return series?.yAxis??(isComposite(project)&&series?.role==='line'||(project.layerPeer||project._axisPart)&&isLine(project)?'right':'left');
}
function dualParts(q){
  if(!q.layerPeer)return [q];
  return pairedLayers(q).map((part,i)=>({...part,_axisPart:i?'curve':'base'}));
}
const hasYPixels=e=>e&&(e.pixel&&!e.manualY||e.upperPixel||e.lowerPixel||e.valueEndPixel||e.valuePixel);
function dualIssues(q){
  const out=[],used=new Set();
  const error=message=>out.push({severity:'error',message});
  if(!['y','r'].every(a=>['linear','log'].includes(q.axes[a]?.type)))error('请设置左右 Y 轴');
  validateAxes(q,(_,message)=>error(message));
  for(const part of dualParts(q)){
    for(const [i,row] of part.rows.entries()){
      const axis=measurementAxis(part,identity(row)),cal=q.axes[axis],ev=part.evidence?.[i];
      const value=isHistogram(part)||isBar(part)?row.value:row.y;
      if(finite(value))used.add(axis);
      if(cal?.type==='log'&&[value,row.lower,row.upper,isArea(part)?row.baseline:null].some(v=>finite(v)&&v<=0)&&
          !(isHistogramStack(part)&&value===0))error('第 '+(i+1)+' 行的对数轴观测须大于零');
      if(!cal?.calibrated&&hasYPixels(ev))
        error('请先校准'+axisDisplayName(part,axis));
    }
  }
  if(used.size!==2)error('左右 Y 轴各需要至少一个有观测数据的系列');
  return out;
}
// Use the single-axis contracts to assign global identities, bins, paths and
// interpolation modes. The physical Y scales are validated before projection.
function dualSource(q){
  const source=copy(q);
  for(const part of dualParts(source)){
    if(q.layerPeer){
      const resolved=projectWithFractionLabels(part);
      if(resolved!==part)part.rows.splice(0,part.rows.length,...resolved.rows);
    }
    for(const row of part.rows)row._sourceAxis=measurementAxis(part,identity(row));
  }
  source.dualYAxis=false;
  const histAxis=isHistogramLine(q)&&q.axes[measurementAxis(dualParts(q)[0])];
  source.axes.y={...(histAxis||source.axes.y),type:'linear',reverse:false,calibrated:!!histAxis?.calibrated};
  delete source.axes.y.segments;
  delete source.axes.y.domain;
  return source;
}
function dualEncoding(p,axis,field){
  const def={...seriesYEncoding(p,axis),field};
  // A color channel otherwise makes Vega-Lite infer zero stacking, invalid on log bars.
  if(field==='value'&&def.scale?.type==='log'&&!isHistogramLine(p))def.stack=null;
  return def;
}
function dualGroupSpec(p,observe){
  const errors=dualIssues(p);
  if(errors.length)throw Error(errors[0].message);
  const sides=new Map(),source=dualSource(p);
  const base=baseSpec(source,(row,r)=>{
    const value=observe(row,r);
    sides.set(value,r._sourceAxis);
    return value;
  });
  const histogram=isHistogramLine(p),scatter=isScatterLine(p),composite=isComposite(p);
  const shared={...base.encoding};
  delete shared.y;
  const groups={y:[],r:[]};
  for(const node of base.layer){
    const type=markType(node.mark);
    if(type==='errorbar'){
      groups[measurementAxis(p,p.series.find(s=>s.role==='bar').key)].push(node);
      continue;
    }
    const values=(node.data??base.data).values;
    for(const axis of ['y','r']){
      const rows=values.filter(row=>sides.get(row)===axis);
      if(!rows.length)continue;
      const enc=copy(node.encoding??{});
      if(histogram){
        const {field,stack}=enc.y;
        enc.y={field,type:'quantitative',...(stack!==undefined?{stack}:{})};
      }
      groups[axis].push({data:{values:rows},mark:copy(node.mark),...(Object.keys(enc).length?{encoding:enc}:{})});
    }
  }
  const out={...(base.title!==undefined?{title:base.title}:{}),encoding:shared,layer:[],
    resolve:{scale:{...base.resolve?.scale,y:'independent'}}};
  // Independent color per outer branch would split the same legend by axis.
  // When roles overlap on an axis, give curves one shared native stroke scale.
  if(out.resolve.scale.color==='independent'&&Object.values(groups).some(marks=>
      marks.some(n=>markType(n.mark)==='line')&&marks.some(n=>markType(n.mark)!=='line'))){
    delete out.resolve.scale.color;
    for(const node of [...groups.y,...groups.r]){
      if(markType(node.mark)!=='line')continue;
      node.encoding.stroke=node.encoding.color;
      delete node.encoding.color;
    }
  }
  for(const axis of ['y','r']){
    const marks=groups[axis],first=marks[0];
    const data=first.data;
    delete first.data;
    const field=composite?'value':histogram?first.encoding.y.field:'y';
    const y=dualEncoding(p,axis,field);
    if(isAreaLine(p)&&marks.some(n=>markType(n.mark)==='area'))y.stack=null;
    if(histogram){
      const stack=first.encoding.y.stack;
      if(stack==='zero'&&marks.length>1){
        // The curve must never inherit the histogram's zero stack.
        delete y.stack;
      }else{
        if(stack!==undefined)y.stack=stack;
        else if(field==='value'&&y.scale?.type==='log')y.stack=null;
        delete first.encoding.y;
      }
      if(stack==='zero'&&y.scale?.type==='log'){
        // A native zero stack starts at zero, outside the logarithmic domain.
        // Clamp just the display baseline below every positive observation.
        const min=[data,...marks.slice(1).map(m=>m.data)].reduce((low,table)=>
          table.values.reduce((v,row)=>Math.min(v,(row.value??row.y)>0?(row.value??row.y):Infinity),low),Infinity);
        if(!finite(min))throw Error('对数轴需要正的分箱或曲线观测');
        if(!y.scale.domain&&!p.percentGuides?.[axis]?.domain)
          y.scale.domainMin=(percentLabels(p,axis)?shiftDecimal(min,-2):min)/10;
        y.scale.clamp=true;
      }
      if(!Object.keys(first.encoding).length)delete first.encoding;
    }
    const branch=marks.length===1?first:{layer:marks};
    if(axis==='y'){out.data=data;shared.y=y;}
    else{branch.data=data;branch.encoding={...branch.encoding,y};}
    out.layer.push(branch);
  }
  if(composite){
    const order=shared.x.sort??unique([...base.data.values,...base.layer.at(-1).data.values].map(r=>r[shared.x.field]));
    preserveSplitOrder(out,shared.x,order);
  }
  if(scatter||composite)out.encoding=orderEncoding(shared);
  return {...(out.title!==undefined?{title:out.title}:{}),data:out.data,encoding:out.encoding,layer:out.layer,resolve:out.resolve};
}
function preserveSplitOrder(out,def,expected){
  const actual=unique(percentTables(out).flatMap(([,rows])=>rows.map(row=>row[def.field])));
  if(expected.some((v,i)=>v!==actual[i]))def.sort=expected;
}
function dualTableMetadata(spec){
  const tables=[];
  function visit(node,path,side){
    if(node.data){
      const rows=node.data.values,r=rows[0];
      const mark=(node===spec?spec.layer[0]:node);
      const role=r.series_role??('baseline' in r?'areas':'bin_start' in r?'bars':markType(mark.layer?.[0]?.mark??mark.mark)==='point'?'points':'lines');
      tables.push({id:side+'_'+role,path:path+'/data/values'});
    }
    node.layer?.forEach((child,i)=>visit(child,path+'/layer/'+i,path?side:i?'right':'left'));
  }
  visit(spec,'','left');
  for(const side of ['left','right']){
    const group=tables.filter(t=>t.id.startsWith(side+'_'));
    if(group.length===1)group[0].id=side+'_y';
    else group.forEach((t,i)=>{if(group.slice(0,i).some(o=>o.id===t.id))t.id+='_smooth';});
  }
  return tables;
}

// Recover the original single-axis chart for its existing importer. Keys are
// scoped by layer role so a fit and a point series can have the same name.
function extendedDualGT(gt){
  if(gt?.resolve?.scale?.y!=='independent'||gt.layer?.length!==2||!gt.layer[1]?.data)return false;
  const [a,b]=gt.layer;
  return !!(a.layer||b.layer||markType(a.mark)!==markType(b.mark)||markType(a.mark)==='bar'||
    markType(a.mark)==='point'&&nominalType(gt.encoding?.x?.type));
}
function dualPreview(spec){
  const visit=node=>{
    if(markType(node.mark)==='area'){
      node.mark.opacity=.3;
      node.transform=[{filter:bandFilter}];
    }
    for(const child of node.layer??[])visit(child);
  };
  visit(spec);
  if(spec.encoding.x?.type==='temporal')styleSmoothTimePreview(spec,'x');
  if(smoothPositionAxis(spec)||spec.usermeta?.x_labels)styleSmoothPreview(spec);
  return spec;
}
function readDualY(def,axis,percentAxes,fail,field='y'){
  const numbers=values=>Array.isArray(values)&&values.length>0&&values.every(finite);
  if(!onlyKeys(def,['field','type','title','scale','axis'])||def.field!==field||def.type!=='quantitative'||
    (def.scale&&(!onlyKeys(def.scale,['type','base','reverse','domain'])||
      def.scale.type!==undefined&&!['linear','log'].includes(def.scale.type)||
      def.scale.reverse!==undefined&&typeof def.scale.reverse!=='boolean'||
      def.scale.domain!==undefined&&!numbers(def.scale.domain)))||
    (def.axis&&(!onlyKeys(def.axis,['title','values','format','formatType','orient'])||
      def.axis.orient!==undefined&&def.axis.orient!==(axis==='r'?'right':'left')||
      def.axis.values!==undefined&&!numbers(def.axis.values))))fail();
  const cal=newRightAxis();
  cal.type=def.scale?.type??'linear';cal.reverse=!!def.scale?.reverse;
  restoreLogBase(cal,def.scale);
  if(cal.type==='log')cal.v1=1;
  if(!percentAxes[axis]){
    if(def.scale?.domain)cal.domain=copy(def.scale.domain);
    if(def.axis?.values)cal.tickValues=copy(def.axis.values);
  }
  return cal;
}
function importExtendedDual(input){
  const spec=copy(input),[left,right]=spec.layer;
  const fail=()=>{throw Error('双轴图需要两组有效观测及独立的左右 Y 轴，同一系列不能跨轴');};
  if(!spec.data?.values?.length||!right.data?.values?.length||left.data||spec.transform)fail();
  const {flags,guides,losses}=mapPercentScales(spec,null,true);
  const {y,...shared}=spec.encoding??{},other=right.encoding?.y;
  if(y?.type!=='quantitative'||other?.type!=='quantitative')fail();
  const meta=spec.usermeta?.x_labels?{usermeta:{x_labels:spec.usermeta.x_labels}}:{};
  const flat={...(spec.title!==undefined?{title:spec.title}:{}),...meta};
  const nodes=[],sides=new Map();
  for(const [branch,side,data] of [[left,'left',spec.data],[right,'right',right.data]]){
    if(branch.transform||branch.resolve)fail();
    for(const child of branch.layer??[branch]){
      if(child.transform||child.layer||child.resolve)fail();
      const encoding={...child.encoding};
      if(child===right)delete encoding.y;
      const rows=child.data??data,mark=markType(child.mark);
      const type=mark==='rule'&&spec.data.values[0]?.series_role?'errorbar':mark;
      if(!rows.values?.length||!['bar','errorbar','area','point','line'].includes(type))fail();
      if(['errorbar','area'].includes(type)){
        const band=type==='area';
        if(child.data||encoding.y?.field!==(band?'upper':'lower')||encoding.y2?.field!==(band?'lower':'upper'))fail();
      }
      nodes.push({type,side,data:rows,mark:mark==='rule'?{type}:child.mark,encoding});
      if(type==='errorbar'||type==='area')continue;
      for(const row of rows.values){
        const key=JSON.stringify([type,row.series_id??row.series??null]);
        if(sides.has(key)&&sides.get(key)!==side)fail();
        sides.set(key,side);
      }
    }
  }
  const nodesOf=type=>nodes.filter(n=>n.type===type);
  const bars=nodesOf('bar'),lines=nodesOf('line'),points=nodesOf('point'),interval=nodesOf('errorbar')[0],area=nodesOf('area')[0];
  const histogram=bars.some(n=>n.encoding.x?.field==='bin_start');
  const separateLegend=lines.some(n=>n.encoding.stroke);
  if(separateLegend){
    for(const n of lines){
      if(n.encoding.color||n.encoding.stroke?.type!=='nominal')fail();
      n.encoding.color=n.encoding.stroke;
      delete n.encoding.stroke;
    }
  }
  const composite=bars.length&&lines.length&&!histogram;
  const scatter=points.length&&lines.length;
  const data=parts=>({values:parts.flatMap(n=>n.data.values)});
  const numeric={field:bars.length?'value':'y',type:'quantitative'};
  const plain=n=>({mark:n.mark,...(Object.keys(n.encoding).length?{encoding:n.encoding}:{})});
  if(histogram){
    if(bars.length!==1||!lines.length)fail();
    const bar=bars[0],curve=lines[0],bin=bar.encoding;
    const stack=bin.y?.stack??(bar.side==='left'?y:other).stack;
    bin.y={...numeric,...(bin.color?{stack:stack??null}:{})};
    flat.data=bar.data;
    flat.layer=[plain(bar),{data:data(lines),mark:curve.mark,encoding:{...curve.encoding,y:{field:'y',type:'quantitative'}}}];
  }else if(composite){
    if(bars.length!==1)fail();
    flat.encoding={...shared,y:numeric};
    flat.data=bars[0].data;
    flat.layer=[plain(bars[0]),...(interval?[plain(interval)]:[]),{...plain(lines[0]),data:data(lines)}];
  }else if(scatter){
    flat.encoding={...shared,y:numeric};
    flat.data=data(points);
    flat.layer=[plain(points[0])];
    for(const smooth of [false,true]){
      const group=lines.filter(n=>(n.mark.interpolate==='monotone')===smooth);
      if(group.length)flat.layer.push({...plain(group[0]),data:data(group)});
    }
  }else{
    const centers=bars.length?bars:points.length?points:lines;
    if(centers.length!==2||area&&interval)fail();
    flat.data=data(centers);
    flat.encoding={...shared,y:numeric};
    if(bars.length){
      flat.encoding.xOffset={field:shared.xOffset?.field,type:'nominal',sort:null};
      flat.encoding.x={...shared.x,sort:null};
      if(interval)flat.layer=[plain(bars[0]),plain(interval)];
      else flat.mark=bars[0].mark;
    }else if(area||interval){
      const line={mark:lines[0].mark,encoding:{y:numeric}};
      flat.layer=area?[plain(area),line]:[line,plain(interval)];
      delete flat.encoding.y;
    }else flat.mark=centers[0].mark;
  }
  if(separateLegend||spec.resolve.scale.color==='independent')flat.resolve={scale:{color:'independent'}};
  const result=importSpec(flat);
  result.dualYAxis=true;
  result.percentLabels=flags;
  if(Object.keys(guides).length)result.percentGuides=guides;
  for(const [key,def] of [['y',y],['r',other]]){
    const first=nodes.find(n=>n.side===(key==='r'?'right':'left')&&n.type!=='area');
    const field=composite||first?.type==='bar'?'value':'y';
    const {stack,...axis}=def;
    if(stack!=null&&!(histogram&&field==='value'&&stack==='zero'))fail();
    if(histogram&&field==='value'&&axis.scale?.type==='log'){
      const {domainMin,clamp,...scale}=axis.scale;
      axis.scale=scale;
    }
    result.axes[key]=readDualY(axis,key,flags,fail,field);
    result[key==='y'?'yTitle':'rightYTitle']=def.title??def.axis?.title??'';
  }
  if(shared.x?.scale?.reverse)result.axes.x.reverse=true;
  if(histogram||composite)result.barAxis=bars[0].side;
  for(const part of dualParts(result)){
    const field=shared.xOffset?.field??shared.color?.field;
    const ids=unique([...nodesOf('bar'),...nodesOf('line'),...nodesOf('point')].flatMap(n=>n.data.values.map(row=>row.series_id)));
    const order=shared.color?.scale?.domain??shared.color?.sort;
    for(const [i,series] of part.series.entries()){
      const role=series.role??(isHistogram(part)||isBar(part)?'bar':isLine(part)?'line':'point');
      const id=field==='series_id'?series.legacy??(categoryScatter(part)?order?.[i]:null)??ids[i]:series.name;
      const side=sides.get(JSON.stringify([role,id]))??sides.get(JSON.stringify([role,null]));
      if(!side&&part.rows.some(row=>identity(row)===series.key))fail();
      series.yAxis=side??'left';
    }
  }
  if(composite&&(shared.color?.field==='series_id'||shared.color?.legend===null)){
    // Restore the global numbering before the single-axis writer assigns IDs.
    const rank=s=>Number((s.legacy??s.name).replace(/^S(?:eries )?/,''));
    result.series.sort((a,b)=>rank(a)-rank(b));
  }
  if(result.kind==='barv_n'){
    result.errorBars=!!interval;
    const offset=shared.xOffset,order=offset.scale?.domain??offset.sort;
    if(order){
      const byID=new Map(result.series.map(s=>[s.legacy??s.name,s]));
      if(!Array.isArray(order)||unique(order).length!==order.length||[...byID.keys()].some(id=>!order.includes(id)))fail();
      result.series=order.map(id=>byID.get(id)??{...newObject(result,'series',id),absent:true,...(offset.field==='series_id'?{legacy:id}:{})});
    }
    if(Array.isArray(shared.x.sort)){
      const rank=c=>shared.x.sort.indexOf(c.legacy??c.name);
      result.categoryObjects.sort((a,b)=>rank(a)-rank(b));
      result.categories=result.categoryObjects.map(c=>c.name);
    }
  }
  const errors=validate(result).filter(issue=>issue.severity==='error');
  if(errors.length)throw Error(errors[0].message);
  rememberPercentTables(result,spec,losses);
  if(!result.layerPeer)bindImportedFractions(result);
  return result;
}
