// One contour per category and series. Only the project
// retains the pixel frame and the selection of unmeasured summary fields.
const groupedViolin=p=>p?.kind==='violin_n';
const isViolin=p=>groupedViolin(p)||p?.kind==='violin_1'||p?.kind==='violin_split';
const splitViolin=p=>p?.kind==='violin_split';
const violinGT=s=>['violin','violin_grouped'].includes(s?.usermeta?.chartType);
const violinFields=()=>[...BOX_FIELDS,'mean'];
const violinKey=t=>JSON.stringify([t.category,t.series]);
const violinTarget=r=>({category:categoryIdentity(r),series:identity(r)});
const violinMatches=(r,t)=>categoryIdentity(r)===t.category&&identity(r)===t.series;
function violinStats(p,t,create=false){
  const stats=p.violin.stats,key=violinKey(t);
  if(create)stats[key]??={fields:[],values:{},pixels:{}};
  return stats[key];
}
function violinFrame(p,key,anchors=p.violin.anchors){
  const {centers}=p.violin,cats=p.categoryObjects;
  const index=k=>cats.findIndex(c=>c.key===k);
  const [a,b]=anchors;
  if(!finite(a?.pixel)||!finite(b?.pixel)||index(a.key)<0||index(b.key)<0)return {};
  const single=cats.length===1;
  if(single!==(a.key===b.key))return {};
  const intervals=single?1:index(b.key)-index(a.key);
  const step=single?Math.abs(b.pixel-a.pixel):(b.pixel-a.pixel)/intervals;
  if(!step)return {};
  const center=centers[key]??(single?(a.pixel+b.pixel)/2:a.pixel+step*(index(key)-index(a.key)));
  return {center,d:Math.abs(step),intervals:Math.abs(intervals)};
}
// Shared offsets follow category centers. Individual corrections stay at the clicked pixel.
function violinSeriesCenter(p,t){
  const {center,d}=violinFrame(p,t.category);
  if(!groupedViolin(p)||!d)return center;
  const v=p.violin,local=v.seriesCenters?.[violinKey(t)];
  if(finite(local))return local;
  const ref=v.groupFrame,pixel=ref?.pixels[t.series];
  if(finite(pixel)&&p.categoryObjects.some(c=>c.key===ref.category))
    return center+(pixel-violinFrame(p,ref.category).center);

}
function violinWidths(p,key,ev,series){
  const {center,d}=violinFrame(p,key),w=otherAxis(valueAxis(p));
  if(!d)throw Error('请先标定两个不同类别的中心，单类别请标定完整区间');
  const norm=pt=>quantizeMeasurement((pt[w]-center)/d,{computed:true});
  const origin=violinSeriesCenter(p,{category:key,series});
  if(ev.mode!=='both'&&!finite(origin))throw Error('请先标定组内系列中心');
  const a=norm(ev.pixel);
  let l=a,r=a;
  if(ev.mode==='symmetric'&&origin===center){l=-Math.abs(a);r=Math.abs(a);}
  else if(ev.mode==='symmetric'){
    const b=norm({[w]:2*origin-ev.pixel[w]});
    l=Math.min(a,b);r=Math.max(a,b);
  }
  else if(ev.mode==='both'){const b=norm(ev.second);l=Math.min(a,b);r=Math.max(a,b);}
  else if(ev.mode==='left')r=norm({[w]:origin});
  else l=norm({[w]:origin});
  if(l>r)throw Error('取点位置与所选侧不符，请检查中心或切换侧别');
  return {width_left:l,width_right:r};
}
function violinSummary(p,t){
  const s=violinStats(p,t),row={};
  if(!p.violin.enabled||!s)return row;
  for(const f of violinFields())if(s.fields.includes(f)&&finite(s.values[f]))row[f]=s.values[f];
  if(Object.keys(row).length&&splitViolin(p)&&s.center)row.center=s.center;
  if(Object.keys(row).length&&groupedViolin(p)){
    const {center,d}=violinFrame(p,t.category),pos=violinSeriesCenter(p,t);
    const offset=finite(pos)&&d
      ?quantizeMeasurement((pos-center)/d,{computed:true}):s.center;
    if(offset)row.center=offset;
  }
  return row;
}
function validateViolin(p,issue){
  validateAxes(p,issue);
  const error=m=>issue('error',m),log=p.axes[valueAxis(p)].type==='log';
  if(!groupedViolin(p)&&p.series.length!==(splitViolin(p)?2:1))error('分裂小提琴需要两个系列，普通小提琴仅支持一个系列');
  for(const [i,r] of p.rows.entries()){
    if(![r.value,r.width_left,r.width_right].every(finite)||r.width_left>r.width_right)
      error(`第 ${i+1} 行需要数值和有序的两个边界`);
    if(log&&r.value<=0)error(`第 ${i+1} 行的对数轴数值必须为正`);
  }
  for(const c of p.categoryObjects)for(const s of p.series){
    const summary=violinSummary(p,{category:c.key,series:s.key});
    const order=BOX_FIELDS.map(k=>summary[k]).filter(finite);
    if(order.some((n,i)=>i>0&&n<order[i-1]))error(`${c.name} / ${s.name} 的须与四分位数顺序有误`);
    if(log&&violinFields().some(k=>summary[k]<=0))error('对数轴统计量必须为正');
  }
}
function violinDimension(list,field){
  const ids=new Set(list.map(o=>o.name)).size<list.length;
  const keys=list.map((o,i)=>ids?field[0].toUpperCase()+(i+1):o.name);
  const def={field:ids?field+'_id':field,type:'nominal',sort:null};
  if(ids||keys.includes(UNNAMED_CATEGORY)){
    const labels=Object.fromEntries(keys.map((key,i)=>[key,list[i].name===UNNAMED_CATEGORY?'':list[i].name]));
    def[field==='series'?'legend':'header']={labelExpr:`(${JSON.stringify(labels)})[datum.value]`};
  }
  return {def,record:o=>({[field]:o.name,...(ids?{[def.field]:keys[list.indexOf(o)]}:{})}),keys};
}
// An unpaired endpoint is a tick. Where paired and unpaired records coexist,
// guard the secondary channel explicitly (Vega-Lite only filters the primary).
function violinStatLayers(stats,v,w){
  const layers=[];
  const has=(r,k)=>finite(r[k]);
  function add(mark,f,g,rows,unpaired){
    if(!rows.length)return;
    for(const offset of [false,true]){
      if(!rows.some(r=>has(r,'center')===offset))continue;
      const enc={[v]:{field:f,type:'quantitative'}};
      if(offset)enc[w]={field:'center',type:'quantitative'};
      if(g)enc[v+'2']={field:g};
      // A scaled quantitative channel makes Vega-Lite exclude missing
      // secondary endpoints, including from accessible descriptions.
      const guard=g&&unpaired?{field:g,type:'quantitative',scale:{range:[1,1]},legend:null}:null;
      const tests=[];
      if(!g&&unpaired)tests.push(`!isValid(datum.${unpaired})`);
      if(!offset&&stats.some(r=>has(r,f)&&has(r,'center')))tests.push('!isValid(datum.center)');
      if(tests.length)enc.opacity={condition:{test:tests.join(' && '),...(guard??{value:1})},value:0};
      else if(guard)enc.opacity=guard;
      // With two quantitative channels Vega-Lite defaults to a vertical tick.
      const horizontalTick=offset&&mark.type==='tick'&&v==='y';
      layers.push({mark:horizontalTick?{...mark,orient:'horizontal'}:mark,encoding:enc});
    }
  }
  const tick={type:'tick'};
  for(let [a,b] of [['lower','upper'],['q1','q3']]){
    const pairs=stats.filter(r=>has(r,a)&&has(r,b));
    if(stats.some(r=>has(r,a)&&!has(r,b)))[a,b]=[b,a];
    add({type:'rule'},a,b,pairs,
      stats.some(r=>has(r,a)&&!has(r,b))?b:null);
    for(const [f,g] of [[a,b],[b,a]])add(tick,f,null,stats.filter(r=>has(r,f)&&!has(r,g)),
      pairs.length?g:null);
  }
  add(tick,'median',null,stats.filter(r=>has(r,'median')));
  add({type:'point'},'mean',null,stats.filter(r=>has(r,'mean')));
  return layers;
}
function makeViolinSpec(p,observation){
  const v=valueAxis(p),w=otherAxis(v),facet=v==='x'?'row':'column',axis=p.axes[v];
  const cats=violinDimension(p.categoryObjects,'category'),series=violinDimension(p.series,'series');
  const colored=groupedViolin(p)||splitViolin(p)||p.legend,values=[],stats=[];
  const groups=new Map();
  for(const r of p.rows){
    const key=violinKey(violinTarget(r));
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(r);
  }
  for(const c of p.categoryObjects)for(const s of p.series){
    const t={category:c.key,series:s.key},rows=groups.get(violinKey(t))??[];
    const names=colored?series.record(s):{};
    for(const r of rows.sort((a,b)=>a.value-b.value)){
      values.push(observation({...cats.record(c),value:r.value,width_left:r.width_left,width_right:r.width_right,...names},r));
    }
    const summary=violinSummary(p,t);
    if(Object.keys(summary).length){
      stats.push(summary);
      values.push({...cats.record(c),...summary,...names});
    }
  }
  const scale={};
  if(axis.type==='log')Object.assign(scale,logScale(axis));
  if(axisScreenReversed(axis,v))scale.reverse=true;
  if(p[w+'Title'])cats.def.title=p[w+'Title'];
  if(p.violin.legendTitle)series.def.title=p.violin.legendTitle;
  if(groupedViolin(p)||splitViolin(p)){
    // Import assigns split sides in first-seen order unless a domain overrides it.
    const seen=unique(values.map(row=>row[series.def.field]));
    if(seen.length!==series.keys.length||series.keys.some((key,i)=>seen[i]!==key))
      series.def.scale={domain:series.keys};
    if(!p.legend)series.def.legend=null;
  }
  const area={mark:{type:'area'},encoding:{
    [w]:{field:'width_left',type:'quantitative',scale:{domain:[-0.5,0.5],...(w==='y'?{reverse:true}:{})},axis:null},
    [v]:{field:'value',type:'quantitative',...(p[v+'Title']?{title:p[v+'Title']}:{}),...(Object.keys(scale).length?{scale}:{})},
    [w+'2']:{field:'width_right'},...(colored?{color:series.def}:{})
  }};
  const out={...(p.title?{title:p.title}:{}),data:{values}};
  if(stats.length){
    area.mark.invalid='filter';
    out.facet={[facet]:cats.def};
    out.spec={layer:[area,...violinStatLayers(stats,v,w)]};
  }else{
    area.encoding[facet]=cats.def;
    Object.assign(out,area);
  }
  out.usermeta={chartType:groupedViolin(p)?'violin_grouped':'violin'};
  return out;
}
function importViolinSpec(spec){
  const rows=spec.data.values,enc=(spec.spec?.layer[0]??spec).encoding;
  const facet=spec.facet??enc,h=!!facet.row,v=h?'x':'y',w=otherAxis(v);
  const cat=(facet.row??facet.column).field,color=enc.color?.field;
  const ids=unique(rows.map(r=>r[cat])),series=enc.color?.scale?.domain??unique(rows.map(r=>r[color]));
  const grouped=spec.usermeta.chartType==='violin_grouped';
  if(!grouped&&series.length>2)throw Error('分裂小提琴仅支持两个系列');
  const p=defaultProject(grouped?'violin_n':series.length>1?'violin_split':'violin_1');
  p.title=spec.title??'';p[v+'Title']=enc[v].title??'';p[w+'Title']=(facet.row??facet.column).title??'';
  p.violin.horizontal=h;p.legend=!!color&&enc.color.legend!==null;p.violin.legendTitle=enc.color?.title??'';
  restoreLogBase(p.axes[v],enc[v].scale);
  p.axes[v].type=enc[v].scale?.type??'linear';p.axes[v].reverse=!!enc[v].scale?.reverse;
  setObjectNames(p,'category',ids.map(id=>rows.find(r=>r[cat]===id).category));
  if(color){
    // A missing series has no observation from which to read its display name.
    const expr=enc.color.legend?.labelExpr;
    const match=color==='series_id'&&typeof expr==='string'&&expr.match(/^\((\{.*\})\)\[datum\.value\]$/s);
    let labels={};
    if(match){
      try{labels=JSON.parse(match[1]);}catch{/* Only decode the literal map emitted above. */}
    }
    setObjectNames(p,'series',series.map(id=>{
      const label=labels[id];
      return rows.find(r=>r[color]===id)?.series??(typeof label==='string'?label||UNNAMED_CATEGORY:id);
    }));
  }
  p.evidence=[];
  for(const r of rows){
    const c=p.categoryObjects[ids.indexOf(r[cat])],s=p.series[color?series.indexOf(r[color]):0];
    if(!c||!s)throw Error('小提琴类别或系列不匹配');
    appendViolinRecord(p,c,s,r);
  }
  return ensureIdentities(p);
}
function appendViolinRecord(p,c,s,r){
  if('value' in r){
    p.rows.push({_categoryKey:c.key,_seriesKey:s.key,category:c.name,series:s.name,
      value:r.value,width_left:r.width_left,width_right:r.width_right});
    p.evidence.push({});
  }
  const fields=violinFields().filter(k=>finite(r[k]));
  if(fields.length){
    const stats=violinStats(p,{category:c.key,series:s.key},true);
    if(stats.fields.length)throw Error('同一小提琴只能有一条统计记录');
    p.violin.enabled=true;
    stats.fields=fields;
    for(const k of fields)stats.values[k]=r[k];
    if(finite(r.center))stats.center=r.center;
  }
}
function violinPreview(gt,p){
  const out=copy(gt),unit=out.spec??out,area=unit.layer?.[0]??unit;
  const h=!!(out.facet??area.encoding).row;
  out.spacing=0;unit.width=h?240:76;unit.height=h?76:240;
  const v=h?'x':'y';
  (out.facet??area.encoding)[h?'row':'column'].title??=null;
  area.encoding[v].title??=null;
  previewLogBase(area.encoding[v].scale);
  if(unit.layer){
    area.mark.opacity=.68;
    for(const layer of unit.layer.slice(1)){
      layer.encoding[v].title=area.encoding[v].title;
      if(layer.mark.type==='rule'&&['q1','q3'].includes(layer.encoding[v].field))layer.mark.strokeWidth=6;
      if(layer.mark.type==='tick')Object.assign(layer.mark,{color:'#172033',size:16,thickness:2});
      if(layer.mark.type==='point')Object.assign(layer.mark,{filled:true,fill:'white',stroke:'#172033'});
    }
  }
  const color=area.encoding.color;
  if(color&&p?.series){
    color.title??=null;
    // Filtering summary rows must not shift the preview palette.
    const domain=color.scale?.domain??unique(out.data.values.map(row=>row[color.field]));
    color.scale={...color.scale,domain,range:p.series.map(s=>s.color)};
    if(!p.legend)color.legend=null;
  }
  return out;
}
