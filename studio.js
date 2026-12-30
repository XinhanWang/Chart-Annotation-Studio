/** Compact-v4 semantic GT. Image geometry and review evidence stay in project files. */
const HISTOGRAM_KINDS = ['histogram_v_1','histogram_h_1','histogram_v_n','histogram_h_n','histogram_v_stack','histogram_h_stack'];
const HEATMAP_KINDS = ['heatmap_dd','heatmap_cc','heatmap_dc','heatmap_cd','heatmap_binary','heatmap_state'];
const AXISLESS_STACK_KINDS=['barh_stack_ratio','barv_stack_ratio'];
const PERCENT_STACK_KINDS = ['barv_stack_percent','barh_stack_percent'];
const RADAR_KINDS=['radar_1','radar_n','polar_bar_1','polar_bar_n','polar_bar_stack'];
const isRadar=p=>RADAR_KINDS.includes(p?.kind);
const isPolarBar=p=>p.kind.startsWith('polar_bar_');
const isRadarStack=p=>p.kind==='polar_bar_stack';
const isSingleRadar=p=>p.kind==='radar_1'||p.kind==='polar_bar_1';
const radarGT=gt=>['radar','polar_bar'].includes(gt?.usermeta?.chartType);
const FOREST_KINDS=['forest_1','forest_pooled','forest_grouped','forest_n',
  'forest_v_1','forest_v_pooled','forest_v_grouped','forest_v_n'];
const verticalForest=p=>p.kind.startsWith('forest_v_');
const forestVariant=kind=>kind?.replace('forest_v_','forest_');
const isForest=p=>FOREST_KINDS.includes(p?.kind);
const forestGT=gt=>gt?.usermeta?.chartType==='forest';
const MOSAIC_KINDS=['mosaic_h','mosaic_v'];
const isMosaic=p=>MOSAIC_KINDS.includes(p?.kind);
const mosaicGT=gt=>gt?.usermeta?.chartType==='mosaic';
const BUBBLE_KINDS=['bubble_qq','bubble_nq','bubble_nn','bubble_n'];
const LEGACY_BUBBLE_KINDS=['scatter_bubble_1','scatter_bubble_n'];
const KINDS = ['violin_1','violin_split','violin_n',...MOSAIC_KINDS,...FOREST_KINDS,...RADAR_KINDS,'barh_1','barh_n','barv_1','barv_n','barv_stack','barh_stack',...PERCENT_STACK_KINDS,...AXISLESS_STACK_KINDS,'line_1','line_n','line_smooth_1','line_smooth_n','scatter_1','scatter_n','scatter_category_1','scatter_category_n','scatter_line',...BUBBLE_KINDS,'pie','pie_multi_ring','boxplot_v','boxplot_h','boxplot_v_n','boxplot_h_n','area_1','area_n','area_stack','area_smooth_1','area_smooth_n','area_smooth_stack','area_line','barline_n','histogram_line',...HISTOGRAM_KINDS,...HEATMAP_KINDS];
const copy = value => JSON.parse(JSON.stringify(value));
const finite = n => typeof n === 'number' && Number.isFinite(n);
const present = n => n !== undefined && n !== null && n !== '';
const unique = values => [...new Set(values)];
const isComposite = p => p.kind==='barline_n';
const compositeRole = (p,key) => p.series.find(s=>s.key===key)?.role;
const supportsSeriesAxes=p=>!!p.layerPeer||!!p._axisPart||['line_n','line_smooth_n','scatter_n','scatter_category_n','barv_n','barline_n'].includes(p.kind);
const hasSeriesAxes=p=>supportsSeriesAxes(p)&&p.dualYAxis===true;
function measurementAxis(p,key){
  if(hasSeriesAxes(p)&&seriesSide(p,p.series.find(series=>series.key===key))==='right')return 'r';
  return valueAxis(p);
}
const numericChannelAxis=(p,channel,key)=>channel==='y'&&hasSeriesAxes(p)?measurementAxis(p,key):channel;
const axisScreenReversed=(axis,channel)=>axis.calibrated?
  (axis.v2-axis.v1)/(axis.p2-axis.p1)*(channel==='x'?1:-1)<0:!!axis.reverse;
const newRightAxis=()=>({p1:400,p2:50,v1:0,v2:100,type:'linear',reverse:false,calibrated:false});
const isBubble=p=>BUBBLE_KINDS.includes(p?.kind)||LEGACY_BUBBLE_KINDS.includes(p?.kind);
const isBar = p => p.kind.startsWith('bar');
const supportsBarColor=p=>!p.layerPeer&&['barh_1','barv_1','barh_n','barv_n'].includes(p.kind);
const barColorActive=p=>!!p.barColor?.enabled&&supportsBarColor(p);
const WATERFALL_KINDS=['barv_waterfall_1','barh_waterfall_1','barv_waterfall_stack','barh_waterfall_stack'];
KINDS.push(...WATERFALL_KINDS);
const isWaterfall=project=>WATERFALL_KINDS.includes(project?.kind);
const stackedWaterfall=project=>isWaterfall(project)&&project.kind.endsWith('_stack');
function waterfallGT(spec){
  const enc=spec?.encoding;
  return markType(spec?.mark)==='bar'&&['x','y'].some(axis=>enc?.[axis]?.field==='end'&&enc[axis+'2']?.field==='start')&&
    Array.isArray(spec.data?.values)&&spec.data.values.some(row=>row&&Object.hasOwn(row,'role'));
}
const hasBarPositions = p => isBar(p)&&!isComposite(p);
const UNNAMED_CATEGORY='null';
const barCategoryLabel=name=>name==null||typeof name==='string'&&!name.trim()
  ?UNNAMED_CATEGORY:finite(name)?String(name):name;
const standardBarPosition=id=>typeof id==='string'&&/^C[1-9][0-9]*$/.test(id);
const compareBarPositions=(a,b)=>a.length-b.length||(a<b?-1:a>b?1:0);
const isPercentStack = p => PERCENT_STACK_KINDS.includes(p.kind);
const usesPercentBarLength = (p,category) => p.percentStackBarCategories?.[category]===true;
const usesPercentStackRatio = (p,category) => p.percentStackRatioCategories?.[category]===true;
const isAxislessStack=p=>AXISLESS_STACK_KINDS.includes(p?.kind);
const isStack = p => ['barv_stack','barh_stack'].includes(p.kind)||isPercentStack(p)||isAxislessStack(p);
const extendedStack=p=>!!p?.stackEntry&&isStack(p);
const ordinaryStack=p=>!p.stackEntry&&(p.kind==='barv_stack'||p.kind==='barh_stack');
const stackGrid=p=>ordinaryStack(p)&&!hasErrors(p);
function isStackEntryGT(gt,preferredKind){
  if(markType(gt?.mark)!=='bar'||gt?.encoding?.order?.field!=='stack_order')return false;
  const {x,y}=gt.encoding;
  return (x?.stack==='zero'||y?.stack==='zero')&&(!x||!y||
    preferredKind==='barh_stack_ratio'&&x?.stack==='zero'||
    preferredKind==='barv_stack_ratio'&&y?.stack==='zero'||
    gt.data?.values?.some?.(row=>row&&Object.hasOwn(row,'absolute_value')));
}
const isHorizontal = p => isViolin(p)&&p.violin.horizontal||p.kind.startsWith('barh')||p.kind.startsWith('boxplot_h')||p.kind.startsWith('histogram_h_');
const isMultiRingPie = p => p.kind==='pie_multi_ring';
const isPie = p => p.kind==='pie'||isMultiRingPie(p);
const isBox = p => p.kind.startsWith('boxplot_');
const groupedBox=p=>isBox(p)&&p.kind.endsWith('_n');
const isStat = p => isPie(p)||isBox(p);
const isArea = p => p.kind.startsWith('area_');
const isSmoothArea = p => p.kind.startsWith('area_smooth_');
const areaVariant = kind => kind.replace('area_smooth_','area_');
const isAreaStack = p => isArea(p)&&p.kind.endsWith('_stack');
const isLine = p => p.kind.startsWith('line_');
const isSmoothLine = p => p.kind.startsWith('line_smooth_');
const canLineError=p=>isLine(p)&&!p.layerPeer&&(p.yType??'quantitative')==='quantitative';
const hasLineErrors=p=>canLineError(p)&&p.series?.some(series=>series.errorBand||series.errorBar);
const seriesLineError=(p,key)=>canLineError(p)&&p.series.some(series=>series.key===key&&(series.errorBand||series.errorBar));
const hasLineBars=p=>canLineError(p)&&p.series?.some(series=>series.errorBar);
const lineBarGT=spec=>spec?.layer?.length===2&&markType(spec.layer[0]?.mark)==='line'&&
  markType(spec.layer[1]?.mark)==='errorbar'&&spec.layer[0].encoding?.y?.field==='y'&&
  spec.layer[1].encoding?.y?.field==='lower'&&spec.layer[1].encoding?.y2?.field==='upper';
const bandGT=spec=>spec?.layer?.length===2&&markType(spec.layer[0]?.mark)==='area'&&
  markType(spec.layer[1]?.mark)==='line'&&spec.layer[0].encoding?.y?.field==='upper'&&
  spec.layer[0].encoding?.y2?.field==='lower'&&spec.layer[1].encoding?.y?.field==='y';
const smoothGT=gt=>gt?.mark?.type==='line'&&gt.mark.interpolate==='monotone'||
  !gt?.mark&&isSeriesAxisSpec(gt)&&gt.layer[0].mark?.type==='line'&&gt.layer[0].mark.interpolate==='monotone';
const nominalType = type => type==='nominal'||type==='ordinal';
const pointKinds=['scatter_1','scatter_n'];
const isScatterPoint=p=>pointKinds.includes(p.kind)||categoryScatter(p);
const canRetakePoint=p=>isAreaLine(p)&&isLine(p)||hasSeriesAxes(p)&&!isArea(p)&&!isBar(p)&&!isHistogram(p)||isScatterPoint(p)&&!!smoothTimeAxis(p);
const categoryScatter=p=>p.kind==='scatter_category_1'||p.kind==='scatter_category_n';
const lineCategoryAxis = p => (isLine(p)||categoryScatter(p))?(nominalType(p.yType)?'y':nominalType(p.xType)?'x':null):null;
const isHeatmap = p => HEATMAP_KINDS.includes(p?.kind);
const isHistogram = p => HISTOGRAM_KINDS.includes(p.kind);
const isHistogramStack = p => isHistogram(p)&&p.kind.endsWith('_stack');
const hasLayerOrder = p => isAreaStack(p)||isHistogramStack(p)||isPercentStack(p)||isAxislessStack(p);
const isNominalArea = p => isArea(p)&&p.xType==='nominal';
const categoryField = p => isViolin(p)||isForest(p)||isRadar(p)||isBar(p)||isStat(p)||isNominalArea(p)?'category':lineCategoryAxis(p)??'x';
const stackRank = (series,index) => series?.stackOrder??index;
const boxPointList=field=>field==='samples'||field==='outliers';
const boxPointPrefix=field=>field.slice(0,-1);
const BOX_FIELDS = ['lower','q1','median','q3','upper'];
const valueAxis = p => isHorizontal(p)||isForest(p)&&!verticalForest(p)?'x':'y';
const validPercent = value => finite(value)&&value>=0;

// Choose unused, contrasting colors first; generate new hues after the palette is exhausted.
const SERIES_COLORS=['#4263eb','#e8590c','#2f9e44','#9c36b5','#0891b2','#d6336c','#795548','#f59f00','#5c940d','#6741d9','#0c8599','#c92a2a','#364fc7','#a61e4d','#087f5b','#7048e8','#cc5de8','#1098ad','#e67700','#66a80f','#845ef7','#f06595','#5f7c8a','#b67932'];
function hslHex(h,s,l){
  const a=s*Math.min(l,1-l),channel=n=>{const k=(n+h/30)%12;return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0');};
  return '#'+channel(0)+channel(8)+channel(4);
}
function nextSeriesColor(series,random=Math.random){
  const used=new Set(series.map(s=>s.color?.toLowerCase()).filter(Boolean)),available=SERIES_COLORS.filter(c=>!used.has(c));
  if(available.length)return available[Math.floor(random()*available.length)];
  const seed=random()*360;
  // Golden-angle hue spacing prevents short color cycles, even with a fixed RNG.
  for(let i=0;i<=used.size;i++){const color=hslHex((seed+i*137.508)%360,.62+(i%3)*.08,.42+(i%4)*.04);if(!used.has(color))return color;}
  // A bounded exact-color fallback also handles unusually large imported palettes.
  let rgb=Math.floor(random()*0xffffff);while(used.has('#'+rgb.toString(16).padStart(6,'0')))rgb=(rgb+1)%0x1000000;
  return '#'+rgb.toString(16).padStart(6,'0');
}
// Stable project keys are opaque and survive renames/reorders; GT IDs are a projection.
let keyCounter=0;
const newKey=prefix=>prefix+':'+(globalThis.crypto?.randomUUID?.()??Date.now().toString(36)+':'+(++keyCounter));
const identity=r=>r._seriesKey??r.series_id??r.series_instance??r.series??'Series 1';
const categoryIdentity=r=>r._categoryKey??r.category_id??r.x_id??r.y_id??r.category_instance??r.x_instance??r.y_instance??r.category??r.x;
const ROW_FIELDS=['category','category_id','value','absolute_value','x','x_id','y','y_id','size','size_relative','color','lower','upper','path_order','stack_order','start','end','series','series_id'];
const orderRow=r=>Object.fromEntries(ROW_FIELDS.filter(k=>k in r).map(k=>[k,r[k]]));
const categoryName=(p,key)=>p.categoryObjects?.find(c=>c.key===key)?.name??key;
const seriesName=(p,key)=>p.series?.find(c=>c.key===key)?.name??key;
function ensureIdentities(p){
  if(isHeatmap(p)||isForest(p)||isMosaic(p))return p;
  if(isBubble(p))normalizeBubbleProject(p);
  const field=categoryField(p),categorical=!isBubble(p)&&(field==='category'||lineCategoryAxis(p)||p.xType==='ordinal');
  p.series??=[];
  if(categoryScatter(p)||isViolin(p)){
    if(!p.categoryObjects&&p.categories)p.categories=p.categories.map(barCategoryLabel);
    for(const obj of [...p.series,...(p.categoryObjects??[])])obj.name=barCategoryLabel(obj.name);
    for(const r of p.rows){
      r[field]=barCategoryLabel(r[field]);
      if('series' in r)r.series=barCategoryLabel(r.series);
    }
  }
  for(const s of p.series){s.key??=newKey('series');if(isComposite(p))s.role??='bar';}
  // Legacy projects with explicit instance/ID columns reconstruct object identity first.
  const explicitSeries=p.rows.some(r=>present(r.series_id)||present(r.series_instance));
  const explicitCategory=p.rows.some(r=>present(r[field+'_id'])||present(r[field+'_instance']));
  if(!p.categoryObjects){
    const groups=new Map();
    if(explicitCategory)for(const r of p.rows){const id=r[field+'_id']??r[field+'_instance'];if(!present(id))throw Error('历史类别身份字段不能部分缺失');if(groups.has(id)&&groups.get(id).name!==r[field])throw Error('类别 ID 对应的标签冲突');if(!groups.has(id))groups.set(id,{key:newKey('category'),name:r[field],legacy:id});}
    p.categoryObjects=explicitCategory?[...groups.values()]:(p.categories||[]).map(name=>({key:newKey('category'),name}));
  }
  if(explicitSeries&&p.rows.some(r=>!r._seriesKey)){
    const groups=new Map();for(const r of p.rows){const id=r.series_id??r.series_instance;if(!present(id))throw Error('历史系列身份字段不能部分缺失');if(groups.has(id)&&groups.get(id).name!==r.series)throw Error('系列 ID 对应的标签冲突');if(!groups.has(id))groups.set(id,{key:newKey('series'),name:r.series,legacy:id,color:p.series[groups.size]?.color||'#4263eb'});}
    p.series=[...groups.values()];
  }
  if(isWaterfall(p))return syncWaterfall(p);
  for(const r of p.rows){
    if(!r._seriesKey){
      let matches=explicitSeries?p.series.filter(s=>s.legacy===(r.series_id??r.series_instance)):p.series.filter(s=>s.name===(r.series??p.series[0]?.name));
      if(matches.length>1)throw Error('重名系列缺少实际对象身份，请从系列选择器指定对象');
      if(!matches.length){const obj={key:newKey('series'),name:r.series??'Series 1',color:'#4263eb'};p.series.push(obj);matches=[obj];}
      r._seriesKey=matches[0].key;
    }
    const series=p.series.find(s=>s.key===r._seriesKey);if(!series)throw Error('记录引用了不存在的系列对象');r.series=series.name;
    if(categorical&&!(isSmoothLine(p)&&p.smoothPositioned&&r[field]===null)){
      if(!r._categoryKey){
        let matches=explicitCategory?p.categoryObjects.filter(c=>c.legacy===(r[field+'_id']??r[field+'_instance'])):p.categoryObjects.filter(c=>c.name===r[field]);
        if(matches.length>1)throw Error('重名类别缺少实际位置身份，请从类别选择器指定位置');
        if(!matches.length){const obj={key:newKey('category'),name:r[field]};p.categoryObjects.push(obj);matches=[obj];}
        r._categoryKey=matches[0].key;
      }
      const cat=p.categoryObjects.find(c=>c.key===r._categoryKey);if(!cat)throw Error('记录引用了不存在的类别对象');r[field]=cat.name;
    }
    for(const k of ['category_id','x_id','y_id','series_id','category_instance','x_instance','y_instance','series_instance'])delete r[k];
  }
  if(isBubble(p))resolveBubbleCategories(p);
  if(hasBarPositions(p)||hasLineErrors(p)&&lineCategoryAxis(p)==='x'){
    for(const category of p.categoryObjects)category.name=barCategoryLabel(category.name);
    for(const row of p.rows)if(isBar(p)||!freeSmoothRow(p,row))row[field]=barCategoryLabel(row[field]);
  }
  if(hasLineBars(p))syncLineBounds(p);
  if(hasScatterErrors(p))syncScatterSides(p);
  p.categories=p.categoryObjects.map(c=>c.name);
  if(isMultiRingPie(p)){
    p.pieRingDrafts??={};
    p.pieRingTotals??={};
  }
  if(isPercentStack(p))migratePercentStackSettings(p);
  if(ordinaryStack(p))completeStackRanks(p);
  if(supportsSeriesAxes(p)){
    for(const series of p.series)series.yAxis??=seriesSide(p,series);
    if(p.dualYAxis)p.axes.r??=newRightAxis();
  }
  return p;
}
function migratePercentStackSettings(p){
  if(p.percentStackRatio===true){
    const categories=p.percentStackRatioCategories??={};
    for(const category of p.categoryObjects)categories[category.key]??=true;
  }
  if(p.percentStackMode==='bar'){
    const categories=p.percentStackBarCategories??={};
    for(const category of p.categoryObjects)categories[category.key]??=true;
  }
  delete p.percentStackRatio;
  delete p.percentStackMode;
}
function renameObject(p,kind,key,name){ensureIdentities(p);const list=kind==='series'?p.series:p.categoryObjects,obj=list.find(o=>o.key===key);if(!obj)throw Error('对象不存在');obj.name=name;const field=kind==='series'?'series':categoryField(p),ref=kind==='series'?'_seriesKey':'_categoryKey';for(const r of p.rows)if(r[ref]===key)r[field]=name;p.categories=p.categoryObjects.map(c=>c.name);}
function moveObject(p,kind,key,delta){ensureIdentities(p);const list=kind==='series'?p.series:p.categoryObjects,i=list.findIndex(o=>o.key===key),j=i+delta;if(i<0||j<0||j>=list.length)return;[list[i],list[j]]=[list[j],list[i]];p.categories=p.categoryObjects.map(c=>c.name);}
function moveSeries(p,index,delta){
  const series=p.series[index],other=p.series[index+delta];
  if(!other)return;
  if(hasLayerOrder(p)){
    [series.stackOrder,other.stackOrder]=[stackRank(other,index+delta),stackRank(series,index)];
  }
  moveObject(p,'series',series.key,delta);
  if(ordinaryStack(p))refreshStackRanks(p);
}
function newObject(p,kind,name){
  const obj={key:newKey(kind),name};
  if(kind==='series'){
    obj.color=nextSeriesColor(p.series);
    if(isAreaLine(p)&&isArea(p)&&!isAreaStack(p))obj.baselineMode='fixed';
    if(isScatterLine(p)&&isLine(p))obj.curveType=defaultScatterCurve;
    if(hasLayerOrder(p))obj.stackOrder=stackRank(p.series.at(-1),p.series.length-1)+1;
    if(supportsSeriesAxes(p))obj.yAxis=seriesSide(p,obj);
  }
  return obj;
}
function addObject(p,kind,name){ensureIdentities(p);const obj=newObject(p,kind,name);(kind==='series'?p.series:p.categoryObjects).push(obj);p.categories=p.categoryObjects.map(c=>c.name);if(isBox(p)&&p.boxGrid)fillBoxRows(p);return obj;}
function removeObject(p,kind,key){ensureIdentities(p);if(kind==='category'&&isAreaLine(p))removeAreaCategories(p.layerPeer,new Set([key]));const list=kind==='series'?p.series:p.categoryObjects;if(kind==='series'&&list.length===1)throw Error('至少保留一个系列');const ref=kind==='series'?'_seriesKey':'_categoryKey';if(isRadarStack(p)&&kind==='series')for(const row of p.rows.filter(r=>r[ref]===key))detachRadarBoundaries(p,categoryIdentity(row));const keep=p.rows.map((r,i)=>r[ref]===key?-1:i).filter(i=>i>=0);p.rows=keep.map(i=>p.rows[i]);if(p.evidence)p.evidence=keep.map(i=>p.evidence[i]);list.splice(list.findIndex(o=>o.key===key),1);p.categories=p.categoryObjects.map(c=>c.name);}
function parseObjectNames(text){return text.split(/\r\n?|\n/).map(name=>name.trim()).filter(Boolean);}
const objectNames=(p,text)=>categoryScatter(p)||isViolin(p)||isWaterfall(p)||hasLineErrors(p)?text.split(/\r\n?|\n/).map(name=>barCategoryLabel(name.trim())):parseObjectNames(text);
function applyObjectNames(p,kind,text){
  const names=objectNames(p,text);if(!names.length)throw Error('请至少输入一个名称');
  if(kind==='series'&&p.kind.endsWith('_1')&&names.length>1)throw Error('单系列类型只允许一个系列，请先选择多系列图表');
  return setObjectNames(p,kind,names);
}
function setObjectNames(p,kind,names){
  ensureIdentities(p);const list=kind==='series'?p.series:p.categoryObjects;
  if(kind==='series'&&ordinaryStack(p)){
    applyStackSeries(p,names,matchStackSeries(p,names));
    return names.length;
  }
  // Other lists use visible positions so duplicate labels remain distinct objects.
  const removed=new Set(list.slice(names.length).map(o=>o.key)),ref=kind==='series'?'_seriesKey':'_categoryKey';
  if(kind==='category'&&isAreaLine(p))removeAreaCategories(p.layerPeer,removed);
  const keep=p.rows.map((r,i)=>removed.has(r[ref])?-1:i).filter(i=>i>=0);
  p.rows=keep.map(i=>p.rows[i]);if(p.evidence)p.evidence=keep.map(i=>p.evidence[i]);
  list.splice(names.length);
  names.forEach((name,i)=>{if(list[i])list[i].name=name;else list.push(newObject(p,kind,name));});
  const byKey=new Map(list.map(o=>[o.key,o.name])),field=kind==='series'?'series':categoryField(p);
  for(const r of p.rows)r[field]=byKey.get(r[ref]);
  p.categories=p.categoryObjects.map(c=>c.name);
  if(isBox(p)){
    p.boxGrid=true;
    fillBoxRows(p);
  }
  return names.length;
}
function barPositionNames(count,names,first,interval,repeats){
  if(![first,interval,repeats].every(n=>Number.isSafeInteger(n)&&n>0))
    throw Error('首个位置、间隔和重复次数必须为正整数');
  if(!names.length)throw Error('请至少输入一个类别名称');
  if(first+(names.length-1)*interval+repeats-1>count)
    throw Error('填充范围超出当前类别位置数量');
  const labels=Array(count).fill(UNNAMED_CATEGORY);
  names.forEach((name,index)=>{
    const start=first-1+index*interval;
    labels.fill(name,start,start+repeats);
  });
  return labels;
}
function applyPieCategoryNames(p,text){
  const objects=new Map(p.categoryObjects.map(category=>[category.key,category]));
  p.categoryObjects=p.rows.map(row=>objects.get(row._categoryKey));
  applyObjectNames(p,'category',text);
  p.evidence??=[];
  for(const category of p.categoryObjects.slice(p.rows.length)){
    p.evidence[p.rows.length]={role:'transcribed',source:'manual_entry'};
    p.rows.push({category:category.name,_categoryKey:category.key,value:null});
  }
  if(p.pieMeasurement?.targets){
    const validKeys=new Set(p.categoryObjects.map(category=>category.key));
    p.pieMeasurement.targets=p.pieMeasurement.targets.map(key=>key&&!validKeys.has(key)?'':key);
  }
}
function renderSpec(gt,p){
  if(violinGT(gt))return violinPreview(gt,p);
  if(mosaicGT(gt))return mosaicPreview(gt);
  if(forestGT(gt))return forestPreview(gt,p);
  if(radarGT(gt))return radarPreview(gt,p);
  if(markType(gt.mark)==='rect')return renderHeatmapSpec(gt,p);
  const out=copy(gt),rows=allTableRows(out);
  if(multiRingPieGT(out))return renderMultiRingPie(out,p);
  if(markType(out.mark)==='arc'&&out.encoding.theta.format!==undefined){
    const {format,...theta}=out.encoding.theta;
    out.encoding.theta=theta;
    out.encoding.tooltip={...theta,format};
  }
  if(p&&isBox(p)){
    const whisker=out.layer[0].encoding[valueAxis(p)];
    whisker.title??=null;
    for(const layer of out.layer){
      const field=layer.encoding[valueAxis(p)].field;
      if(field==='sample')layer.mark={type:'point',filled:true,size:24,opacity:0.55,stroke:'white',strokeWidth:0.6};
      if(field==='mean')layer.mark={...layer.mark,filled:true,size:100,stroke:'white',strokeWidth:1};
    }
    if(groupedBox(p)){
      const used=new Set(boxObservations(p).map(identity)),series=p.series.filter(s=>used.has(s.key));
      const color=out.encoding.color;
      color.legend={title:null};
      color.scale={domain:series.map((s,i)=>color.field==='series_id'?'S'+(i+1):s.name),range:series.map(s=>s.color||'#008b7e')};
      // Let the offset scale determine each box and median width.
      out.layer[2].mark={type:'tick',orient:isHorizontal(p)?'vertical':'horizontal',thickness:2};
      out.layer[2].encoding.color={value:'#243344'};
      if(whisker.scale?.type==='log')for(const layer of out.layer)layer.encoding[valueAxis(p)].scale={...whisker.scale};
    }
    if(isPercentFormat(whisker.axis)&&whisker.scale?.type!=='log'){
      whisker.scale={zero:false,...whisker.scale};
    }
  }
  const standaloneBar=(markType(out.mark)==='bar'||out.layer?.some(l=>markType(l.mark)==='bar'))&&
    !rows.some(r=>Object.hasOwn(r,'series_role'));
  function view(node){for(const [channel,d] of Object.entries(node.encoding||{})){
    if(channel==='x'||channel==='y')previewLogBase(d.scale);
    const field=d.field,label={category_id:'category',x_id:'x',y_id:'y',series_id:'series'}[field];
    if(label&&['x','y','color'].includes(channel)){
      const barPositions=standaloneBar&&field==='category_id';
      const bubbleLabels=markType(out.mark)==='point'&&out.encoding?.size&&['x','y'].includes(channel)?
        bubbleAxisLabels(d.axis?.labelExpr):{};
      const mapping={...bubbleLabels,...Object.fromEntries(rows.map(r=>[r[field],
        barPositions&&r[label]===UNNAMED_CATEGORY?'':r[label]]))};
      const ids=Object.keys(mapping);
      if(barPositions&&d.sort==null&&ids.every(standardBarPosition))d.sort=ids.sort(compareBarPositions);
      const property=channel==='color'?'legend':'axis';
      if((markType(out.mark)==='point'||pointAnnotationsGT(out))&&!out.encoding?.size&&d[property]?.labelExpr)continue;
      if(d[property]!==null)d[property]={...(d[property]||{}),labelExpr:JSON.stringify(mapping)+'[datum.value]'};
    }
  }for(const child of node.layer||[])view(child);}
  view(out);
  if(lineBarGT(out))return styleLineBarPreview(out);
  if(bandGT(out))return styleBandPreview(out);
  if(pointAnnotationsGT(out)){
    if(out.resolve?.scale?.y==='independent'){
      for(const [def,orient] of [[out.encoding.y,'left'],[out.layer[1].encoding.y,'right']]){
        def.title??=null;
        def.axis={...def.axis,orient};
      }
    }
    for(const branch of pointBranches(out))for(const node of branch.layer??[]){
      if(sampleLayer(node))node.mark={type:'point',filled:true,stroke:'white',strokeWidth:1,size:36};
      if(scatterInterval(node))node.mark.ticks=true;
    }
    for(const axis of ['x','y'])if(out.encoding[axis].type==='temporal'){
      styleSmoothTimePreview(out,axis);
      for(const row of rows)for(const field of scatterFields[axis])
        if(present(row[field]))row[field]=parseSmoothTime(row[field]).time;
    }
    return out;
  }
  if(areaLineGT(out))return areaLinePreview(out);
  if(extendedDualGT(out))return dualPreview(out);
  if(isSeriesAxisSpec(out)){
    const right=out.layer[1].encoding.y;
    for(const [def,orient] of [[out.encoding.y,'left'],[right,'right']]){
      def.title??=null;
      def.axis={...def.axis,orient};
    }
    if(p&&hasSeriesAxes(p)){
      const colors=new Map(),series=new Map(p.series.map(item=>[item.key,item.color]));
      const field=out.encoding.color.field;
      baseSpec(p,(row,source)=>{
        colors.set(row[field],series.get(identity(source))||'#008b7e');
        return row;
      });
      out.encoding.color.scale={domain:[...colors.keys()],range:[...colors.values()]};
      out.encoding.color.legend=p.legend?{...out.encoding.color.legend,title:null}:null;
    }
    if(nominalType(out.encoding.x.type)&&out.encoding.x.sort===null)
      out.encoding.x.scale={...out.encoding.x.scale,domain:unique(rows.map(row=>row[out.encoding.x.field]))};
  }
  if(!smoothGT(out))for(const axis of ['x','y']){
    if(out.encoding?.[axis]?.type==='temporal')styleSmoothTimePreview(out,axis);
  }
  if(waterfallGT(out))styleWaterfall(out,p);
  if(extendedStack(p)||isStackEntryGT(out))return stackEntryPreview(out,p);
  return smoothGT(out)?styleSmoothPreview(out):
    markType(out.mark)==='point'&&out.encoding?.size?styleBubblePreview(out,p):out;
}

// p.categories is an explicit screen order: left-to-right, or top-to-bottom for horizontal bars.
function orderedRows(p,compositeLine=false) {
  if(isStat(p))return copy(p.rows);
  ensureIdentities(p);
  const bubble=isBubble(p);
  const source=p.rows.map((r,i)=>({...r,...(bubble?bubbleObservation(p,r,p.evidence?.[i]):{}),__input:i}));
  const lineCategory=lineCategoryAxis(p),categorical=isBar(p)||lineCategory||p.xType==='ordinal';
  const categories=p.categoryObjects.map(c=>c.key);
  const series=p.series.map(s=>s.key);
  if(isPercentStack(p)||extendedStack(p)){
    const custom=extendedStack(p);
    const rank=new Map(p.series.map((s,i)=>[s.key,stackRank(s,i)]));
    return source.sort((a,b)=>categories.indexOf(categoryIdentity(a))-categories.indexOf(categoryIdentity(b))||
      ((custom?a.stack_order:undefined)??rank.get(identity(a)))-((custom?b.stack_order:undefined)??rank.get(identity(b)))).map(({__input,...row})=>row);
  }
  const xReverse=!!p.axes?.x?.reverse||(p.axes?.x?.calibrated&&(p.axes.x.v2-p.axes.x.v1)/(p.axes.x.p2-p.axes.x.p1)<0);
  const yReverse=!!p.axes?.y?.reverse||(p.axes?.y?.calibrated&&(p.axes.y.v2-p.axes.y.v1)/(p.axes.y.p2-p.axes.y.p1)>0);
  const sx=(hasSeriesAxes(p)?axisScreenReversed(p.axes.x,'x'):xReverse)?-1:1, sy=yReverse?1:-1;
  const totals=new Map();
  if(isStack(p))for(const r of [...source].sort((a,b)=>(a.stack_order??series.indexOf(identity(a)))-(b.stack_order??series.indexOf(identity(b)))||a.__input-b.__input)) {
    const key=JSON.stringify([categoryIdentity(r),r.value<0]);
    const start=present(r.start)?r.start:(totals.get(key)||0);
    const end=present(r.end)?r.end:start+r.value;
    r.__mid=(start+end)/2;totals.set(key,end);
  }
  const time=smoothTimeAxis(p);
  if(time&&isScatterPoint(p)){
    const position=(row,axis)=>{
      if(axis===lineCategory)return categories.indexOf(categoryIdentity(row));
      const scale=p.axes[axis==='y'&&hasSeriesAxes(p)?measurementAxis(p,identity(row)):axis];
      const sign=axisScreenReversed(scale,axis)?-1:1;
      return (axis==='x'?sign:-sign)*(axis===time?timeCoordinate(row,axis):row[axis]);
    };
    return source.sort((a,b)=>position(a,'x')-position(b,'x')||position(a,'y')-position(b,'y')||
      a.__input-b.__input).map(({__input,...row})=>row);
  }
  const compare=(a,b)=>{
    const ac=categorical?categories.indexOf(categoryIdentity(a)):sx*(time==='x'?timeCoordinate(a,'x'):a.x);
    const bc=categorical?categories.indexOf(categoryIdentity(b)):sx*(time==='x'?timeCoordinate(b,'x'):b.x);
    if(ac!==bc)return ac-bc;
    if(isStack(p))return (isHorizontal(p)?sx:-sy)*(a.__mid-b.__mid)||a.__input-b.__input;
    if((p.kind.startsWith('scatter')&&!categoryScatter(p))||bubble){
      if(hasSeriesAxes(p)){
        const axis=measurementAxis(p,identity(a)),other=measurementAxis(p,identity(b));
        if(axis!==other)return axis==='y'?-1:1;
        const sign=axisScreenReversed(p.axes[axis],'y')?1:-1;
        return sign*(a.y-b.y)||a.__input-b.__input;
      }
      return sy*(a.y-b.y)||a.__input-b.__input;
    }
    return (series.indexOf(identity(a)))-(series.indexOf(identity(b)))||a.__input-b.__input;
  };
  if(p.kind.startsWith('line')) {
    // Keep actual adjacency; explicit imported ranks describe the same path.
    const explicit=source.every(r=>present(r.path_order));
    const paths=new Map();
    for(const id of unique(source.map(identity)))paths.set(id,source.filter(r=>identity(r)===id)
      .sort((a,b)=>explicit?a.path_order-b.path_order:a.__input-b.__input));
    source.sort(compare);
    const used=new Map();
    for(let i=0;i<source.length;i++){
      const id=identity(source[i]),n=used.get(id)||0;
      source[i]=paths.get(id)[n];used.set(id,n+1);
    }
    const last=new Map();let special=false;
    for(const r of source){
      const id=identity(r),position=lineCategory?categories.indexOf(categoryIdentity(r)):sx*(time==='x'?timeCoordinate(r,'x'):r.x);
      if(last.has(id)&&(position<last.get(id)||lineCategory&&!compositeLine&&position===last.get(id)))special=true;
      last.set(id,position);
    }
    const keepRanks=lineCategory&&!compositeLine&&explicit&&[...paths.values()].every(rows=>rows.every((r,i)=>!i||rows[i-1].path_order<r.path_order));
    const counts=new Map();for(const r of source){if(special&&keepRanks)continue;delete r.path_order;if(special){const id=identity(r),i=counts.get(id)||0;r.path_order=i;counts.set(id,i+1);}}
  } else source.sort(compare);
  for(const r of source){delete r.__input;delete r.__mid;}
  return source;
}

// The editor binds the existing tools to one layer at a time. Only local
// fields are parked on the inactive layer. Calibration lives on the project.
const histogramLineKinds=['histogram_v_1','histogram_v_n','histogram_v_stack'];
const curveKinds=['line_1','line_n','line_smooth_1','line_smooth_n'];
const isScatterLine=q=>q?.kind==='scatter_line'||!!q?.layerPeer&&
  (pointKinds.includes(q.kind)||pointKinds.includes(q.layerPeer.kind));
const scatterLineGT=s=>markType(s?.layer?.[0]?.mark)==='point'&&markType(s?.layer?.[1]?.mark)==='line';
const defaultScatterCurve='monotone';
const curveMode=s=>s?.curveType??defaultScatterCurve;
const activeSmooth=q=>isSmoothLine(q)||
  isAreaLine(q)&&isLine(q)&&!lineCategoryAxis(q)&&areaLineSmooth(q.series.find(s=>s.key===q.assist?.series))||
  isScatterLine(q)&&isLine(q)&&
  curveMode(q.series.find(s=>s.key===q.assist?.series))==='monotone';

function checkScatterLineProject(q){
  const [points,lines]=pairedLayers(q);
  if(!pointKinds.includes(points.kind)||!['line_1','line_n'].includes(lines.kind)||
    lines.yType!=='quantitative'||points.xType!==lines.xType||[points,lines].some(part=>!['quantitative','temporal'].includes(part.xType)||
      !Array.isArray(part.rows)||!Array.isArray(part.series)||part.layerPeer))
    throw Error('散点与曲线需要共享连续 X 轴和数值 Y 轴');
}
function validateScatterLine(q){
  const issues=[],issue=(severity,message)=>issues.push({severity,message});
  try{checkScatterLineProject(q);}catch(e){issue('error',e.message);return issues;}
  const [points,lines]=pairedLayers(q);
  for(const part of [points,lines]){
    for(const item of validate(part)){
      if(item.severity==='warning'&&item.message.includes('path_order'))continue;
      issue(item.severity,(part===points?'散点：':'曲线：')+item.message);
    }
    if(unique(part.series.map(s=>s.name)).length!==part.series.length||
       part.series.some(s=>!String(s.name??'').trim()))issue('error','同一层的系列名称需非空且唯一');
  }
  if(issues.some(i=>i.severity==='error'))return issues;
  if(points.xType==='temporal'){
    try{smoothTimeProjection(points,lines);}
    catch(error){issue('error',error.message);}
  }
  const layer=ensureIdentities(copy(projectWithFractionLabels(lines)));
  for(const series of layer.series){
    const mode=curveMode(series),rows=layer.rows.filter(r=>identity(r)===series.key);
    if(!rows.length)continue;
    if(!['straight','linear','monotone'].includes(mode))issue('error','未知曲线类型');
    if(mode==='straight'&&rows.length!==2)issue('error',series.name+' 直线仅保留两个端点');
    else if(rows.length<2)issue('error',series.name+' 至少需要两个点');
    if(mode==='monotone')validateSmoothLine({...layer,kind:'line_smooth_1',rows},issue);
  }
  return issues;
}
function seriesEncoding(part,channel){
  if(!part.legend&&unique(part.rows.map(identity)).length<2)return {};
  const mode=part.seriesMapping??'color';
  const def={field:'series',type:'nominal'};
  return {...(mode!==channel?{color:{...def}}:{}),...(mode!=='color'?{[channel]:{...def}}:{})};
}
// Native X sorting only reverses a strictly descending path. For longer
// paths with turns or tied X coordinates, keep the measured adjacency.
function needsScatterLineOrder(rows){
  const paths=new Map();
  for(const {series,x} of rows){
    if(!paths.has(series))paths.set(series,[]);
    paths.get(series).push(typeof x==='string'?parseSmoothTime(x).time:x);
  }
  for(const xs of paths.values()){
    if(xs.length<=2)continue;
    const direction=Math.sign(xs[1]-xs[0]);
    if(!direction||xs.some((x,i)=>i>1&&Math.sign(x-xs[i-1])!==direction))return true;
  }
  return false;
}
function scatterLineSpec(q,observation){
  const errors=validateScatterLine(q).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  const [points,lines]=pairedLayers(q).map(part=>ensureIdentities(copy(projectWithFractionLabels(part))));
  finalizeLayerTimes(points,lines);
  const {title,data,encoding}=baseSpec({...points,legend:points.legend||unique(points.rows.map(identity)).length>1},observation);
  delete encoding.color;
  for(const ch of ['x','y'])if(axisScreenReversed(points.axes[ch],ch))
    encoding[ch].scale={...encoding[ch].scale,reverse:true};
  const pointEnc=seriesEncoding(points,'shape'),lineEnc=seriesEncoding(lines,'strokeDash');
  const independent=pointEnc.color&&lineEnc.color&&!q.sharedColor;
  if(pointEnc.color&&lineEnc.color&&q.sharedColor){
    encoding.color=pointEnc.color;
    delete pointEnc.color;delete lineEnc.color;
  }
  const channels=enc=>Object.keys(enc).length?{encoding:enc}:{};
  const layer=[{mark:{type:'point'},...channels(pointEnc)}];
  const smoothKeys=new Set(lines.series.filter(s=>curveMode(s)==='monotone').map(s=>s.key));
  const named=lines.legend||unique(lines.rows.map(identity)).length>1;
  for(const smooth of [false,true]){
    const rows=lines.rows.filter(r=>smoothKeys.has(identity(r))===smooth);
    if(!rows.length)continue;
    const curve=baseSpec({...lines,kind:smooth?'line_smooth_n':'line_n',rows,legend:named},observation);
    const preserveOrder=!smooth&&needsScatterLineOrder(curve.data.values);
    for(const row of curve.data.values)delete row.path_order;
    const mark=smooth?curve.mark:{type:'line',...(preserveOrder?{order:false}:{})};
    layer.push({data:curve.data,mark,...channels(lineEnc)});
  }
  return {...(title?{title}:{}),data,encoding,layer,
    ...(independent?{resolve:{scale:{color:'independent'}}}:{})};
}
function importScatterLine(input){
  const {encoding,layer,data,title,resolve}=input;
  const invalid=()=>{throw Error('散点与曲线只支持共享连续轴及独立内联数据表');};
  if(input.transform||layer.length>3||layer[0].data||['x','y'].some(ch=>resolve?.scale?.[ch]==='independent'||resolve?.axis?.[ch]==='independent')||
    ['x','y'].some(ch=>encoding?.[ch]?.field!==ch||encoding[ch].type!=='quantitative'&&!(ch==='x'&&encoding[ch].type==='temporal'))||
    Object.keys(encoding).some(k=>!['x','y','color'].includes(k)))invalid();
  const seen=new Set();
  const parts=layer.map((node,i)=>{
    const smooth=node.mark?.interpolate==='monotone',extra=i?'strokeDash':'shape';
    if(node.transform||node.layer||i&&(markType(node.mark)!=='line'||seen.has(smooth))||
       Object.keys(node.encoding??{}).some(k=>!['color',extra].includes(k)))invalid();
    if(i)seen.add(smooth);
    const enc={...encoding,...node.encoding},mapped=enc.color??enc[extra];
    const table=i?node.data:data;
    if(!Array.isArray(table?.values)||!table.values.length||[enc.color,enc[extra]].some(d=>d&&(d.field!=='series'||d.type!=='nominal'))||
      table.values.some(r=>(enc.x.type==='temporal'?typeof r.x!=='string':!finite(r.x))||!finite(r.y)||!!mapped!==present(r.series)||
        Object.keys(r).some(k=>!['x','y','series'].includes(k))))invalid();
    const part=importSpec({title,data:table,mark:node.mark,encoding:{x:enc.x,y:enc.y,...(mapped?{color:mapped}:{})}},'scatter_line');
    part.seriesMapping=enc[extra]?enc.color?'both':extra:'color';
    if(i)for(const s of part.series)s.curveType=smooth?'monotone':
      part.rows.filter(r=>identity(r)===s.key).length===2?'straight':'linear';
    part.evidence=part.rows.map(()=>({role:'transcribed',source:'imported_gt'}));
    return part;
  });
  const [points,lines,other]=parts;
  if(other){
    if(!lines.legend||!other.legend||other.seriesMapping!==lines.seriesMapping)invalid();
    for(const field of ['rows','series','evidence'])lines[field].push(...other[field]);
  }
  lines.kind=lines.series.length>1?'line_n':'line_1';
  const project=pairedProject(points,lines,resolve?.scale?.color!=='independent');
  const errors=validateScatterLine(project).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  return project;
}
const isHistogramLine=q=>q?.kind==='histogram_line'||!!q?.layerPeer&&!isScatterLine(q)&&!isAreaLine(q);
const chartKind=q=>isAreaLine(q)?'area_line':isScatterLine(q)?'scatter_line':isHistogramLine(q)?'histogram_line':q.kind;
const sharedLayerKeys=['areaLineModes','dualYAxis','barAxis','rightYTitle','axes','title','xTitle','yTitle','percentLabels','percentGuides',
  'notes','reviewed','reviewedAt','aiPreannotation','sharedColor'];
function localLayer(q){
  const {layerPeer,layerKind,...layer}=q;
  layer.kind=layerKind??q.kind;
  for(const key of sharedLayerKeys)delete layer[key];
  return layer;
}
function editorProject(q){
  if(!q.layerKind)return q;
  const {layerKind,...active}=q;
  return {...active,kind:layerKind};
}
function storedProject(q){
  return q.layerPeer?{...q,kind:chartKind(q),layerKind:q.layerKind??q.kind}:q;
}
function pairedProject(base,lines,sharedColor=false){
  if(!base.dualYAxis)for(const series of lines.series)series.yAxis='right';
  return storedProject({...base,layerPeer:localLayer(lines),sharedColor});
}
function pairedLayers(q){
  const {layerPeer,...active}=editorProject(q);
  const peer={...layerPeer};
  if(isAreaLine(q))syncAreaCategories(active,peer);
  for(const key of sharedLayerKeys)if(key in active)peer[key]=active[key];
  return !isLine(active)?[active,peer]:[peer,active];
}
function checkHistogramLineProject(q){
  const [bars,lines]=pairedLayers(q);
  if(!histogramLineKinds.includes(bars.kind)||!curveKinds.includes(lines.kind)||
      lines.xType!=='quantitative'||lines.yType!=='quantitative'||
      [bars,lines].some(part=>!Array.isArray(part.rows)||!Array.isArray(part.series)||part.layerPeer))
    throw Error('直方图与曲线工程需要两层数据和共享连续数值轴');
}
function validateHistogramLine(q){
  const [bars,lines]=pairedLayers(q),issues=[];
  const error=message=>issues.push({severity:'error',message});
  try{checkHistogramLineProject(q);}catch(e){error(e.message);return issues;}
  for(const layer of [bars,lines])for(const issue of validate(layer))
    issues.push({...issue,message:(layer===bars?'直方图：':'曲线：')+issue.message});
  const paths=new Map();
  for(const row of projectWithFractionLabels(lines).rows){
    const key=identity(row),path=paths.get(key);
    if(row.path_order!=null)error('曲线不支持显式路径顺序');
    if(path){
      const direction=Math.sign(row.x-path.x);
      if(!direction||path.direction&&direction!==path.direction)error('同一曲线的 X 坐标不可重复或回走');
      path.direction=direction;
      path.x=row.x;
    }else paths.set(key,{x:row.x});
  }
  if([...paths.values()].some(path=>!path.direction))error('每条曲线至少需要两个不同 X 的采样点');
  return issues;
}
function histogramLineSpec(q,observation){
  const errors=validateHistogramLine(q).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  const [bars,lines]=pairedLayers(q).map(projectWithFractionLabels);
  const {title,data,mark,encoding}=baseSpec(bars,observation);
  const curve=baseSpec(lines,observation);
  delete curve.title;
  // Monotone paths in either sampling direction need only native X order.
  delete curve.mark.order;
  delete curve.encoding.order;
  for(const row of curve.data.values)delete row.path_order;
  for(const axis of ['x','y']){
    const def=encoding[axis];
    if(!present(def.title)||typeof def.title==='string'&&!def.title.trim())delete def.title;
    const scale=curve.encoding[axis].scale??{};
    if(axisScreenReversed(q.axes[axis],axis))scale.reverse=true;
    if(Object.keys(scale).length)def.scale=scale;
    delete curve.encoding[axis].title;
    delete curve.encoding[axis].scale;
  }
  const independent=encoding.color&&curve.encoding.color&&!q.sharedColor;
  return {...(title?{title}:{}),data,layer:[{mark,encoding},curve],
    ...(independent?{resolve:{scale:{color:'independent'}}}:{})};
}
function importHistogramLine(input){
  const {data,title,layer,resolve}=copy(input),[bar,line]=layer;
  const invalid=()=>{throw Error('直方图与曲线 GT 仅支持共享数值轴和独立内联数据表');};
  if(layer.length!==2||bar.data||bar.transform||line.transform||input.transform||input.encoding||
      !Array.isArray(line.data?.values)||markType(line.mark)!=='line'||
      ![undefined,'linear','monotone'].includes(line.mark.interpolate)||
      resolve&&(Object.keys(resolve).length!==1||resolve.scale?.color!=='independent'||
        Object.keys(resolve.scale).length!==1))invalid();
  const scales={};
  if(line.encoding?.order||line.encoding?.color&&!['series','series_id'].includes(line.encoding.color.field)||
      line.data.values.some(row=>!finite(row?.x)||!finite(row.y)||row.path_order!=null))invalid();
  for(const ch of ['x','y']){
    const def=bar.encoding[ch],point=line.encoding?.[ch];
    if(point?.field!==ch||point.type!=='quantitative'||point.scale||
        point.title!==undefined&&point.title!==def.title)invalid();
    if(def.scale){
      scales[ch]=def.scale;
      delete def.scale;
    }
    if(isPercentFormat(def.axis))point.axis=copy(def.axis);
    else if(isPercentFormat(point.axis))def.axis=copy(point.axis);
  }
  const bars=importSpec({title,data,...bar}),lines=importSpec(line);
  for(const part of [bars,lines])part.evidence=part.rows.map(()=>({role:'transcribed',source:'imported_gt'}));
  for(const [ch,scale] of Object.entries(scales)){
    if(![undefined,'linear','log'].includes(scale.type)||Object.keys(scale).some(k=>!['type','base','reverse'].includes(k)))invalid();
    Object.assign(bars.axes[ch],scale);
  }
  const project=pairedProject(bars,lines,!!(bar.encoding.color&&line.encoding.color&&!resolve));
  const errors=validateHistogramLine(project).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  return project;
}

function defaultProject(kind='scatter_1') {
  if(kind==='area_line'){
    const area=defaultProject('area_1'),line=defaultProject('line_1');
    line.rows=[];line.categoryObjects=[];line.categories=[];
    area.series[0].baselineMode='fixed';
    return pairedProject(area,line);
  }
  if(kind==='scatter_line'){
    const points=defaultProject('scatter_1');
    points.rows=[];
    for(const axis of Object.values(points.axes))axis.p1=axis.p2=axis.v1=axis.v2=null;
    const lines=defaultProject('line_1');
    lines.series[0].curveType=defaultScatterCurve;
    return pairedProject(points,{...lines,rows:[],evidence:[]},true);
  }
  if(kind==='histogram_line')return pairedProject(defaultProject('histogram_v_1'),{...defaultProject('line_1'),rows:[],evidence:[]});
  if (!KINDS.includes(kind.replace(/_error$/,''))&&!LEGACY_BUBBLE_KINDS.includes(kind) || kind.endsWith('_error')&&!['barh_1','barh_n','barv_1','barv_n'].includes(kind.slice(0,-6))) throw Error('未知图表类型');
  const errorBars=kind.endsWith('_error');if(errorBars)kind=kind.slice(0,-6);
  const multi=stackedWaterfall({kind})||splitViolin({kind})||(kind!=='bubble_n'&&kind.endsWith('_n'))||isRadarStack({kind})||isStack({kind})||hasLayerOrder({kind});
  const series=isMultiRingPie({kind})?[]:[{name:'Series 1',color:'#4263eb'},...(multi?[{name:'Series 2',color:'#e8590c'}]:[])];
  if(kind==='barline_n')series.forEach((s,i)=>s.role=i?'line':'bar');
  if(hasLayerOrder({kind}))series.forEach((s,i)=>s.stackOrder=i);
  const histogram=isHistogram({kind}),categories=isPie({kind})||isArea({kind})||histogram?[]:['A','B','C'];
  const axes={x:{p1:80,p2:560,v1:0,v2:10,type:'linear',reverse:false,calibrated:false},y:{p1:400,p2:50,v1:0,v2:100,type:'linear',reverse:false,calibrated:false}};
  if(isViolin({kind}))return ensureIdentities({kind,title:'',xTitle:'',yTitle:'',xType:'quantitative',axes,
    series,categories,legend:multi,rows:[],violin:{horizontal:false,mode:'symmetric',anchors:[],centers:{},enabled:false,stats:{}}});
  if(isAxislessStack({kind}))return ensureIdentities({kind,title:'',xTitle:'',yTitle:'',
    xType:'quantitative',legend:true,errorBars:false,rows:[],series,categories,axes,
    stackEntry:newStackEntry('percent','ratio')});
  if(categoryScatter({kind}))return ensureIdentities({kind,title:'',xTitle:'',yTitle:'',axes,
    xType:'nominal',yType:'quantitative',series,categories,legend:multi,rows:[]});
  if(isMosaic({kind}))return mosaicProject(kind,axes);
  if(isForest({kind}))return forestProject(kind,axes);
  if(isBubble({kind}))return ensureIdentities({kind,title:'',xTitle:'',yTitle:'',axes,rows:[],series,legend:multi,
    xType:'quantitative',categories:[],bubble:newBubbleSettings()});
  if(isRadar({kind}))return ensureIdentities({kind,title:'',xTitle:'',yTitle:'',axes,rows:[],series,legend:multi,
    categories,radar:newRadarState()});
  if(isHeatmap({kind})){
    for(const axis of Object.values(axes))axis.p1=axis.p2=axis.v1=axis.v2=null;
    return {kind,precisionVersion:2,title:'',xTitle:'',yTitle:'',heatmapTitle:'',axes,rows:[],series:[],legend:false,errorBars:false,
      categories:[],categoryObjects:[],heatmap:{x:[],y:[],pixels:{x:[null],y:[null]},colorPoints:[]}};
  }
  if(histogram)for(const axis of Object.values(axes))axis.p1=axis.p2=axis.v1=axis.v2=null;
  if(kind==='barline_n')axes.r={...axes.y};
  const percent=isPercentStack({kind}),axis=valueAxis({kind});
  if(percent)Object.assign(axes[axis],{p1:null,p2:null,v1:null,v2:null});
  return ensureIdentities({kind,title:'',xTitle:'',yTitle:'',xType:kind==='barline_n'?'ordinal':'quantitative',...(isLine({kind})?{yType:'quantitative'}:{}),legend:multi,errorBars,...(kind==='barline_n'?{dualYAxis:false,rightYTitle:''}:{}),...(isPie({kind})?{valueMode:'percent',valueTitle:'',donut:false}:{}),
    rows:isStat({kind})||isWaterfall({kind})?[]:series.flatMap((s,j)=>categories.map((category,i)=>isBar({kind})?
      {category,value:20+i*15+j*10,series:s.name,...(isStack({kind})?{stack_order:j}:{})}:
      {x:i*4+1,y:20+i*15+j*10,series:s.name})),
    axes,categories,series});
}

function calibrationSegments(axis){
  const ranges=axis.segments.map((segment,i)=>{
    const {start,end,p1,p2}=segment,low=Math.min(start,end),high=Math.max(start,end);
    if(!finite(start)||!finite(end)||low===high)throw Error('区间 '+(i+1)+' 需要两个不同的像素边界');
    const scale={...segment,type:axis.type,base:segment.base??axis.base};
    axisTransform(scale);
    if([p1,p2].some(pixel=>pixel<low||pixel>high))throw Error('区间 '+(i+1)+' 的刻度必须在有效范围内');
    return {low,high,scale};
  }).sort((a,b)=>a.low-b.low);
  if(ranges.length<2)throw Error('分段校准至少需要两个区间');
  for(let i=1;i<ranges.length;i++){
    const prev=ranges[i-1],next=ranges[i];
    if(prev.high>next.low)throw Error('校准区间的像素范围不能重叠');
    if(prev.high===next.low){
      const a=pixelToValue(prev.high,prev.scale),b=pixelToValue(next.low,next.scale);
      if(Math.abs(a-b)>1e-10*Math.max(1,Math.abs(a),Math.abs(b)))throw Error('相接的像素边界需对应相同数值，断轴请留出间隔');
    }
  }
  return ranges;
}
function pixelCalibration(pixel,axis){
  if(!axis?.segments)return axis;
  const range=calibrationSegments(axis).find(({low,high})=>pixel>=low&&pixel<=high);
  if(!range)throw Error('测量无效：该点位于断轴留白或超出有效像素范围');
  return range.scale;
}
function checkedLogBase(base){
  if(!finite(base)||base<=0||base===1)throw Error('对数底数必须大于 0 且不能等于 1');
  return base;
}
function logScale(axis){
  // A Vega-Lite axis can carry a base only when all calibration ranges agree.
  const bases=axis.segments?.map(s=>checkedLogBase(s.base??axis.base??10));
  const base=bases?.length?(bases.every(b=>b===bases[0])?bases[0]:10):checkedLogBase(axis.base??10);
  return base===10?{type:'log'}:{type:'log',base};
}
// Vega generates no ticks for bases below one. Reciprocal powers give the
// same tick positions without reversing the axis. Only modify preview copies.
function previewLogBase(scale){
  if(scale?.type==='log'&&scale.base<1)scale.base=1/scale.base;
}
function restoreLogBase(axis,scale){
  if(scale?.type==='log'&&scale.base!==undefined)axis.base=checkedLogBase(scale.base);
}
function axisTransform(axis) {
  if(axis?.segments)return axisTransform(calibrationSegments(axis)[0].scale);
  if (!axis || !['p1','p2','v1','v2'].every(k=>finite(axis[k]))) throw Error('标定点和数值必须为有限数字');
  if(axis.p1===axis.p2 || axis.v1===axis.v2) throw Error('两个标定点及其数值必须不同');
  if(axis.type==='log' && (axis.v1<=0||axis.v2<=0)) throw Error('对数轴标定值必须大于零');
  if(axis.type && !['linear','log'].includes(axis.type)) throw Error('仅支持线性或对数轴标定');
  // The change-of-base factor cancels between two calibrated ticks. Keep the
  // original precision for measurements and use the chosen base for axis ticks.
  if(axis.type==='log')checkedLogBase(axis.base??10);
  return axis.type==='log' ? {f:Math.log,inv:Math.exp} : {f:v=>v,inv:v=>v};
}
function pixelToValue(pixel,axis) {
  if(!finite(pixel)) throw Error('像素坐标必须为有限数字');
  axis=pixelCalibration(pixel,axis);
  const {f,inv}=axisTransform(axis);
  if(pixel===axis.p1)return axis.v1;
  if(pixel===axis.p2)return axis.v2;
  return inv(f(axis.v1)+(pixel-axis.p1)/(axis.p2-axis.p1)*(f(axis.v2)-f(axis.v1)));
}
function decimalParts(value){
  const [mantissa,exponent='0']=String(Math.abs(value)).split('e');
  const [integer,fraction='']=mantissa.split('.');
  return {digits:(integer+fraction).replace(/^0+(?=\d)/,''),exponent:Number(exponent)-fraction.length};
}
// Precision V2 follows Vega-Lite-DG's decimal ROUND_HALF_UP contract.
function quantizeMeasurement(value,{percent=false,fraction=false,computed=false}={}){
  if(!finite(value))throw Error('测量结果超出数值范围，请复核');
  if(value===0)return 0;
  // DG's computed values are Python floats, whose exponent notation starts at 1e16.
  const scientific=String(value).includes('e')||computed&&Math.abs(value)>=1e16;
  if(!percent&&Number.isInteger(value)&&!scientific)return value;
  const parts=decimalParts(value);
  const significant=parts.exponent+parts.digits.length-4;
  const exponent=percent?(fraction?-4:-2):scientific||Math.abs(value)<1?significant:-2;
  return roundMeasurementAt(value,parts,exponent);
}

function roundMeasurementAt(value,parts,exponent){
  const drop=exponent-parts.exponent;
  if(drop<=0)return value;
  const cut=parts.digits.length-drop;
  if(cut<0)return 0;
  let units=BigInt(parts.digits.slice(0,cut)||'0');
  if(parts.digits[cut]>='5')units++;
  if(units===0n)return 0;
  const result=Number((value<0?'-':'')+units+'e'+exponent);
  if(!finite(result))throw Error('舍入结果超出数值范围，请复核');
  return result;
}

function percentageParts(values){
  if(!values.length||values.some(value=>!finite(value)||value<0))throw Error('百分比各项须为非负数，合计须大于零，请复核');
  const parts=values.map(decimalParts);
  const exponent=Math.min(...parts.map(part=>part.exponent));
  const weights=parts.map(part=>BigInt(part.digits)*10n**BigInt(part.exponent-exponent));
  const total=weights.reduce((sum,weight)=>sum+weight,0n);
  if(total<=0n)throw Error('百分比各项须为非负数，合计须大于零，请复核');
  const quotas=weights.map(weight=>weight*10000n);
  const units=quotas.map(quota=>quota/total);
  const remaining=Number(10000n-units.reduce((sum,unit)=>sum+unit,0n));
  const order=quotas.map((quota,i)=>({i,remainder:quota%total}))
    .sort((a,b)=>a.remainder===b.remainder?0:a.remainder>b.remainder?-1:1);
  for(const {i} of order.slice(0,remaining))units[i]++;
  if(units.some((unit,i)=>unit===0n&&weights[i]>0n))throw Error('百分比舍入会抹去正值，请复核并手填');
  return units.map(unit=>Number(unit)/100);
}

function measuredAxisValue(pixel,axis,percent=false){
  axis=pixelCalibration(pixel,axis);
  const value=pixelToValue(pixel,axis);
  if(pixel===axis.p1||pixel===axis.p2)return value;
  return quantizeMeasurement(value,{percent,computed:true});
}
function measureProjectAxis(project,axis,pixel){
  return measuredAxisValue(pixel,project.axes[axis],percentLabels(project,axis));
}

function decimalDifference(end,start){
  if(!finite(end)||!finite(start))return end-start;
  const a=decimalParts(end),b=decimalParts(start),exponent=Math.min(a.exponent,b.exponent);
  const integer=(part,value)=>(value<0?-1n:1n)*BigInt(part.digits)*10n**BigInt(part.exponent-exponent);
  return Number((integer(a,end)-integer(b,start))+'e'+exponent);
}
function stackAmount(project,difference){
  return quantizeMeasurement(difference,{percent:percentLabels(project,valueAxis(project)),computed:true});
}
function consistentStackAmount(project,{start,end,value}){
  const exact=decimalDifference(end,start),raw=end-start;
  if(!finite(exact))return false;
  // Manual value edits store the end using floating-point addition.
  if(value===raw||raw!==0&&start+value===end||
      Math.abs(value-exact)<=Number.EPSILON*Math.max(Math.abs(value),Math.abs(exact)))
    return true;
  try{return value===stackAmount(project,exact);}
  catch{return false;}
}
function boxValueAt(pt,p) {
  const axis=valueAxis(p);
  return measureProjectAxis(p,axis,pt[axis]);
}
function valueToPixel(value,axis) {
  if(!finite(value)) throw Error('数值必须为有限数字');
  if(axis?.segments){
    for(const {low,high,scale} of calibrationSegments(axis)){
      const pixel=valueToPixel(value,scale);
      if(pixel>=low&&pixel<=high)return pixel;
    }
    throw Error('数值不在任何校准区间内');
  }
  const {f}=axisTransform(axis);
  if(axis.type==='log'&&value<=0) throw Error('对数轴数值必须大于零');
  return axis.p1+(f(value)-f(axis.v1))/(f(axis.v2)-f(axis.v1))*(axis.p2-axis.p1);
}

function axisDisplayName(p,axis){
  if(axis==='r')return '右 Y 轴';
  if(axis==='y'&&hasSeriesAxes(p))return '左 Y 轴';
  return axis.toUpperCase()+' 轴';
}
function validateAxes(p,issue){
  for(const axis of requiredAxes(p)){
    if(p.axes?.[axis]?.calibrated){
      try{axisTransform(p.axes[axis]);}catch(e){issue('error',`${axisDisplayName(p,axis)}：${e.message}`);}
    }
  }
}
function validate(p) {
  if(p.dualYAxis&&(p.layerPeer||isComposite(p))){
    const issues=[...dualIssues(p),...percentLabelIssues(p)];
    return [...issues,...validate(dualSource(p))];
  }
  if(isAreaLine(p))return validateAreaLine(p);
  if(isScatterLine(p))return validateScatterLine(p);
  if(isHistogramLine(p))return validateHistogramLine(p);
  const issues=percentLabelIssues(p);
  return [...validateModel(issues.length?p:projectWithFractionLabels(p)),...issues,...measurementReviewIssues(p)];
}
function measurementReviewIssues(project){
  const issues=[];
  if(!Array.isArray(project?.rows)||!KINDS.includes(project.kind)||isComposite(project))return issues;
  const warn=(i,text)=>issues.push({severity:'warning',message:`第 ${i+1} 行：${text}，请复核原图或手填原值`});
  for(const [i,row] of project.rows.entries()){
    const evidence=project.evidence?.[i];
    if(!evidence||!row||row._forestAbsent||isMultiRingPie(project)&&row._pieAbsent||isBox(project)&&row._boxAbsent)continue;
    if(isPie(project)&&unresolvedPieRays(evidence.pieAngle)){
      warn(i,'扇区分界线在原图上的间距小于一个像素');
      continue;
    }
    const cal=project.axes?.[measurementAxis(project,identity(row))],coordinate=valueAxis(project);
    const raw=(field,handle)=>evidence[handle]&&cal?.calibrated?
      pixelToValue(evidence[handle][coordinate],cal):row[field];
    const check=(lower,upper,first,last,label)=>{
      if(!finite(row[lower])||!finite(row[upper]))return;
      const low=raw(lower,first),high=raw(upper,last);
      if(row[lower]===row[upper]&&finite(low)&&finite(high)&&low!==high){
        warn(i,`Precision V2 舍入后${label}重合`);
      }else if(evidence[first]&&evidence[last]){
        const distance=Math.abs(evidence[first][coordinate]-evidence[last][coordinate]);
        if(distance>0&&distance<1)warn(i,`${label}在原图上的间距小于一个像素`);
      }
    };
    try{
      if(isBox(project)&&row.q1===row.q3&&raw('q1','q1Pixel')<raw('q3','q3Pixel'))
        warn(i,'Precision V2 舍入后四分位距为零');
      if(isArea(project))check('baseline','y',evidence.fixedBaselinePixel?'fixedBaselinePixel':'baselinePixel','pixel','面积边界');
      if(isBar(project)||isForest(project))check('lower','upper','lowerPixel','upperPixel','误差区间上下界');
      if(isStack(project)&&!evidence.valueOverride)check('start','end','startPixel','pixel','堆叠段端点');
      if(isPercentStack(project)&&!evidence.valueOverride&&
          (row.value===null||row.value===0)&&percentStackMeasurement(project,row,evidence).difference>0)
        warn(i,'百分比舍入后无法表示正柱段');
    }catch{/* Existing calibration checks report invalid axes. */}
  }
  return issues;
}

function unresolvedPieRays(angle){
  if(!angle)return false;
  const {center,from,to}=angle;
  if(!center||!from||!to||from.x===to.x&&from.y===to.y)return false;
  const ax=from.x-center.x,ay=from.y-center.y,bx=to.x-center.x,by=to.y-center.y;
  const radiusA=Math.hypot(ax,ay),radiusB=Math.hypot(bx,by);
  return Math.min(radiusA,radiusB)*Math.hypot(ax/radiusA-bx/radiusB,ay/radiusA-by/radiusB)<1;
}

function validateModel(p) {
  if(isHeatmap(p))return validateHeatmap(p);
  try{p=ensureIdentities(copy(p));}catch(e){return [{severity:'error',message:e.message}];}
  const out=[];
  const issue=(severity,message)=>out.push({severity,message});
  if(!p || !KINDS.includes(p.kind)) return [{severity:'error',message:'未知图表类型'}];
  if(isMultiRingPie(p))return validateMultiRingPie(p);
  if(!Array.isArray(p.rows)||!p.rows.length) return [{severity:'error',message:'至少需要一行观测数据'}];
  if(p.rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))return [{severity:'error',message:'每一行必须为观测对象'}];
  if(hasSeriesAxes(p))validateSeriesAxes(p,issue);
  validatePointAnnotations(p,issue);
  // The legacy bar validator requires every row to share both bounds.
  if(hasScatterErrors(p))for(const row of p.rows){delete row.lower;delete row.upper;}
  if(isViolin(p)){validateViolin(p,issue);return out;}
  if(isRadar(p))return validateRadar(p);
  if(isComposite(p))return validateComposite(p);
  if(isStat(p))return validateStat(p);
  const bar=isBar(p), stack=isStack(p), percent=isPercentStack(p), line=isLine(p), lineCategory=lineCategoryAxis(p), temporal=smoothTimeAxis(p);
  const times=validateTimeAxis(p,issue);
  if(categoryScatter(p)){
    if(!lineCategory||!['quantitative','temporal'].includes(p[otherAxis(lineCategory)+'Type']))issue('error','离散散点图需要一个类别轴和一个连续轴');
    if(p.rows.some(r=>scatterAbsent(p,{category:categoryIdentity(r),series:identity(r)})))issue('error','已标空的目标不能包含散点');
  }
  if(line&&nominalType(p.xType)&&nominalType(p.yType))issue('error','折线图至少需要一个连续数值轴');
  for(const key of ['title','xTitle','yTitle'])if(present(p[key])&&!(typeof p[key]==='string'||Array.isArray(p[key])&&p[key].length&&p[key].every(v=>typeof v==='string')))issue('error',`${key} 需要文字或非空文字数组`);
  if(isArea(p)){validateArea(p,issue,times);validateAxes(p,issue);return out;}
  if(isHistogram(p)){validateHistogram(p,issue);return out;}
  if(isWaterfall(p)){validateWaterfall(p,issue);return out;}
  if(isMosaic(p)){validateMosaic(p,issue);return out;}
  if(isForest(p)){try{validateForest(p,issue);}catch(e){issue('error',e.message);}return out;}
  if(isBubble(p)){
    validateAxes(p,issue);validateBubbles(p,issue);
    return out;
  }
  if(extendedStack(p)){
    if(p.rows.some(row=>!finite(row.value)))issue('error','每段都需要有效数值。无轴绝对值可手填或输入整柱总量后取点。');
    validateStackEntry(p,issue);
    validateAxes(p,issue);
    return out;
  }
  if(hasLineErrors(p))validateLineErrors(p,issue);
  const fields=unique(p.rows.flatMap(r=>Object.keys(r).filter(k=>present(r[k]))));
  for(const name of ['lower','upper','start','end','path_order','stack_order']) {
    if(hasLineErrors(p)&&['lower','upper'].includes(name))continue;
    if(percent&&['start','end','stack_order'].includes(name))continue;
    // A manual amount or compact GT observation need not have measured endpoints.
    if(ordinaryStack(p)&&p.stackEndpointMode!=='explicit'&&['start','end'].includes(name))continue;
    if(p.rows.some(r=>present(r[name])) && !p.rows.every(r=>present(r[name]))) issue('error',`${name} 需要覆盖每一行，不能部分缺失`);
  }
  if(p.rows.some(r=>present(r.lower)!==present(r.upper))) issue('error','误差区间需要同时填写 lower 和 upper');
  if(!percent&&p.rows.some(r=>present(r.start)!==present(r.end))) issue('error','堆叠端点需要同时填写 start 和 end');
  if(percent)validatePercentStack(p,issue);
  if(!bar&&!hasLineErrors(p)&&fields.some(f=>['lower','upper','start','end','stack_order'].includes(f))) issue('error','当前规范中折线和散点只支持 x/y、系列与路径顺序；误差区间仅用于柱图');
  if(!stack&&fields.some(f=>['start','end','stack_order'].includes(f))) issue('error','只有堆叠图可填写堆叠端点或 stack_order');
  if(!line&&fields.includes('path_order')) issue('error','只有折线图可填写 path_order');
  const ids=unique(p.rows.map(identity));
  const configured=new Set((p.series||[]).map(s=>s.name));
  if(configured.size&&p.rows.some(r=>present(r.series)&&!configured.has(r.series)))issue('error','记录中的系列名称未在左侧系列列表中定义，请先添加或修改系列');
  if(p.kind.endsWith('_1')&&ids.length!==1) issue('error','单系列图只允许一个系列');
  if((p.kind.endsWith('_n')||stack)&&(categoryScatter(p)?p.series.length:ids.length)<2) issue('warning','当前只有一个系列，请确认图表类型');
  p.rows.forEach((r,i)=>{
    const prefix=`第 ${i+1} 行：`;
    for(const f of ['category','x','series'])if(present(r[f])&&!(typeof r[f]==='string'||finite(r[f])))issue('error',prefix+f+' 必须是文字或有限数字');
    const discrete=lineCategory??(p.xType==='ordinal'?'x':null);
    for(const f of bar?['value']:['x','y'].filter(axis=>axis!==discrete&&axis!==temporal)) if(!finite(r[f])) issue('error',prefix+f+' 必须是有限数字');
    for(const f of ['lower','upper','start','end','path_order','stack_order']) if(present(r[f])&&!finite(r[f])) issue('error',prefix+f+' 必须是有限数字');
    if(barColorActive(p)){
      const color=barColorObservation(p,i);
      if(!finite(color.value))issue('error',prefix+'颜色数值待补充，'+color.warning);
      else if(p.barColor.type==='log'&&color.value<=0)issue('error',prefix+'对数色标的颜色数值必须大于零');
    }
    if(bar&&!present(r.category)) issue('error',prefix+'缺少类别');
    if(!bar&&discrete&&!present(r[discrete])&&!(isSmoothLine(p)&&p.smoothPositioned&&r[discrete]===null)) issue('error',prefix+'缺少 '+discrete+' 类别');
    if(lineCategory&&typeof r[lineCategory]!=='string'&&!(p.xType==='ordinal'&&finite(r[lineCategory]))&&!(isSmoothLine(p)&&p.smoothPositioned&&r[lineCategory]===null))issue('error',prefix+lineCategory+' 类别必须为文本');
    if(present(r.lower)&&finite(r.lower)&&finite(r.upper)&&r.lower>r.upper) issue('error',prefix+'lower 不能大于 upper');
    if(!percent&&finite(r.start)&&finite(r.end)&&finite(r.value)&&!consistentStackAmount(p,r)) issue('error',prefix+'堆叠段 value 必须等于 end − start');
    for(const channel of ['x','y']) {
      const quantitative=bar?(isHorizontal(p)?channel==='x':channel==='y'):channel!==discrete&&channel!==temporal;
      const field=bar?'value':channel;
      if(!percent&&quantitative&&p.axes?.[numericChannelAxis(p,channel,identity(r))]?.type==='log'&&(!(r[field]>0)||(!hasLineErrors(p)||channel==='y')&&['lower','upper','start','end'].some(k=>present(r[k])&&r[k]<=0))) issue('error',prefix+'对数轴数值及区间必须大于零');
    }
    for(const [key,value] of Object.entries(r)) if(typeof value==='number'&&!Number.isFinite(value)) issue('error',prefix+key+' 不能为 NaN 或 Infinity');
  });
  if(p.errorBars&&(!bar||p.rows.some(r=>!finite(r.lower)||!finite(r.upper))))issue('error','误差棒柱图需为每条记录填写数值下界和上界');
  validateAxes(p,issue);
  if(bar&&fields.includes('lower')&&p.rows.some(r=>finite(r.lower)&&finite(r.upper)&&(r.value<r.lower||r.value>r.upper))) issue('warning','部分数值位于误差区间外，请核对区间是否为绝对上下界');
  if(isSmoothLine(p))validateSmoothLine(p,issue);
  else if(line&&!fields.includes('path_order')) {
    const last=new Map();let nonmonotonic=false;
    for(const r of p.rows){const position=lineCategory?p.categoryObjects.findIndex(c=>c.key===categoryIdentity(r)):r.x;const s=identity(r);if(last.has(s)&&position<last.get(s))nonmonotonic=true;last.set(s,position);}
    if(nonmonotonic) issue('warning',`折线路径包含 ${(lineCategory??'x').toUpperCase()} 回退，导出时自动生成 path_order`);
  }
  return out;
}

function validatePercentStack(p,issue){
  if(p.errorBars||p.rows.some(r=>present(r.lower)||present(r.upper)))issue('error','百分比堆叠 GT 仅支持柱段');
  const ranks=p.series.map((s,i)=>stackRank(s,i));
  if(ranks.some(rank=>!Number.isSafeInteger(rank)||rank<0)||new Set(ranks).size!==ranks.length)
    issue('error','各系列必须使用不同的非负整数堆叠顺序');
  const segments=new Set(),totals=new Map();
  p.rows.forEach((r,i)=>{
    const category=categoryIdentity(r),segment=JSON.stringify([category,identity(r)]);
    if(segments.has(segment))issue('error',`第 ${i+1} 行：同一类别和系列已有柱段记录`);
    segments.add(segment);
    if(finite(r.value)&&r.value<0)issue('error',`第 ${i+1} 行：段占比不能为负数`);
    if(r.value>100)issue('warning',`第 ${i+1} 行：段占比大于 100，请核对原图或校准刻度`);
    if(present(r.height)&&!validPercent(r.height))issue('error',`第 ${i+1} 行：系列高度必须为有限的非负数`);
    const total=totals.get(category)??0;
    totals.set(category,finite(r.value)?total+r.value:NaN);
  });
  const offTotal=[...totals.values()].filter(total=>finite(total)&&Math.abs(total-100)>1e-8).length;
  if(offTotal)issue('warning',`有 ${offTotal} 个类别的占比合计偏离 100%，请核对原图和标注范围`);
  if(Object.keys(p.percentStackRatioCategories??{}).length){
    const groups=percentStackRatioInputs(p);
    for(const [category,group] of groups){
      if(!usesPercentStackRatio(p,category)||!group.automatic)continue;
      if(group.complete&&group.rows.some(({row,segment,override})=>!override&&segment>0&&(row.value===0||row.value===null))&&
          validPercentStackRatioTotal(group))
        issue('warning',`类别「${categoryName(p,category)}」存在舍入后无法表示的正占比，请复核并手填`);
      if(!group.complete){
        const action=group.height===null?'暂无法自动计算该类别的比值':'暂无法计算这些柱段的比值';
        issue('warning',`类别「${categoryName(p,category)}」有柱段缺少有效端点，${action}`);
      }else if(!validPercentStackRatioTotal(group)){
        issue('warning',`类别「${categoryName(p,category)}」端点差值合计无效或为 0，暂无法自动计算比值`);
      }
    }
  }
}

// Boundaries are measurement evidence. Ordinary zero-based stacks export segment values.
function stackNeedsEndpoints(p) {
  if(!isStack(p)||!p.rows.every(r=>present(r.start)&&present(r.end)))return false;
  const series=p.series.map(s=>s.key),totals=new Map(),near=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
  const rows=[...p.rows].sort((a,b)=>(a.stack_order??series.indexOf(identity(a)))-(b.stack_order??series.indexOf(identity(b))));
  for(const r of rows){const key=JSON.stringify([categoryIdentity(r),r.value<0]),start=totals.get(key)||0,end=start+r.value;if(!near(r.start,start)||!near(r.end,end))return true;totals.set(key,end);}
  return false;
}
function annotationOrder(p) {
  if(isWaterfall(p))return {series:'按累计起点到终点的顺序填写。每柱可单独调整段顺序、勾选缺失。',
    category:(isHorizontal(p)?'从上到下':'从左到右')+'填写，一行一柱。空行代表未命名位置。',
    records:'总量从 0 开始，变化继承上柱终点。手填带符号数值无需校准；取点前校准数值轴，每次只点本柱终点或当前段终点。'};
  if(isViolin(p))return {
    series:groupedViolin(p)?'每行一个系列，按组内中心标定顺序填写。空行保留。':splitViolin(p)?'每行一个系列，先左后右，横向先上后下。空行保留。':'可按原图填写单系列名称。',
    category:'按从左到右或从上到下的顺序输入，每行一个类别。空行保留。',
    records:'标定数值轴与类别间距，选择类别及系列后连续点击边界，切换到统计量可单独标注。'
  };
  if(categoryScatter(p))return {
    series:'按图例顺序填写，每行一个系列。空行代表未命名系列。',
    category:'按原图'+(lineCategoryAxis(p)==='x'?'从左到右':'从上到下')+'填写，每行一个类别。空行代表未命名类别。',
    records:'按类别、系列顺序手填数值或点击散点中心。完成或标空后跳到下一个待标组合。选回原组合可追加散点。'
  };
  if(isRadar(p))return {
    series:isRadarStack(p)?'每个类别可独立调整从内到外的堆叠顺序。':'按图例顺序录入系列。',
    category:'从首类别起按原图顺时针排列，类别名称须唯一。',
    records:isRadarStack(p)?'逐类别从内到外取各段外边界。':'完成当前系列的所有类别后，自动切换至下一个系列。'
  };
  if(isComposite(p))return {series:'每个系列选择柱或线。柱按组内从左到右；折线按首次可见顺序。',category:'共享类别轴从左到右填写；同名位置保持独立。',records:'先标柱、再沿折线路径标点。双 Y 轴时柱用左轴，线用右轴，分别校准。'};
  const stack=isStack(p),horizontal=isHorizontal(p),bar=isBar(p),line=p.kind.startsWith('line');
  let series,category,records;
  if(isArea(p))return {
    series:isAreaStack(p)?'系列按底层到顶层填写，用 ↑ / ↓ 调整堆叠顺序。':'填写原图的系列名称。',
    category:'类别按原图从左到右填写，一行一个类别。',
    records:isAreaStack(p)?'在同一 X 依次取累计上界和实际下界。':'固定基线时只取数据值，逐点基线时再取同一 X 的基线。'
  };
  if(isMultiRingPie(p))return {series:'',category:'所有环共用类别名称。',records:'从内到外设置环，并逐环标注。'};
  if(isPie(p))return {series:'',category:'按原图扇区顺序填写，每行一个类别。',records:'按原图扇区顺序录入类别与数值，可用表格行首箭头调整。'};
  if(isBox(p))return {series:groupedBox(p)?(horizontal?'系列按每组从上到下填写。':'系列按每组从左到右填写。'):'',category:horizontal?'类别按原图从上到下填写，一行一个类别。':'类别按原图从左到右填写，一行一个类别。',records:'校准数值轴后，依次测量下须、Q1、中位数、Q3、上须；异常值可连续取点。'};
  if(stack){series=horizontal?'图例 / 系列按柱段从左到右填写，一行一个系列；不要照图例框的排版顺序。':'图例 / 系列按柱段从下到上填写，一行一个系列；不要照图例框的排版顺序。';category=horizontal?'类别按原图从上到下填写，一行一个类别。':'类别按原图从左到右填写，一行一个类别。';records=horizontal?'每组从左到右：起点 → 各段交界点 → 终点。':'每组从下到上：起点 → 各段交界点 → 终点。';records+='N 段点 N+1 次，每个新类别重新点起点。';}
  else if(bar){series=p.kind.endsWith('_n')?(horizontal?'系列按每组柱子从上到下填写。':'系列按每组柱子从左到右填写。'):'单系列仅填写原图中可读的图例名称；无图例时不填系列名。';category=horizontal?'类别按原图从上到下填写，一行一个类别。':'类别按原图从左到右填写，一行一个类别。';records='GT 先按类别，再按组内柱子的可见顺序记录；误差上下界随对应柱子保存。';}
  else {
    const axis=lineCategoryAxis(p);
    series='系列按从左到右扫描原图时首次出现的顺序填写；同一位置按从上到下区分。';
    category=axis?`离散 ${axis.toUpperCase()} 类别按原图${axis==='y'?'从上到下':'从左到右'}填写，一行一个位置。`:'连续数值轴无需填写类别列表。';
    records=axis?'选择类别后只测连续轴。沿各系列的真实路径取点；跳过没有观测的类别。回退或重复位置使用 path_order。':line?
      '每条线沿真实路径取点；GT 保留路径顺序，仅同一条线发生画面 X 回退时自动输出 path_order。重复 X 不算回退。':
      '点击和表格录入顺序不限；训练 GT 自动按画面从左到右、同一 X 从上到下排序。';
  }
  if(isPercentStack(p))records+=' 原图有标注时直接录入百分数。可为对应类别开启比值计算，并记录整柱高度。';
  if(p.legend===false&&!p.kind.endsWith('_1'))series+=' 原图无可读图例时，按上述顺序使用 Series 1、Series 2 等，不推测名称。';
  return {series,category,records};
}

// Canonical output order is shared by preview, JSON and ZIP exports.
function orderEncoding(enc) {
  const priority=['x','y','xOffset','yOffset','x2','y2','theta','theta2','radius','radius2','longitude','longitude2','latitude','latitude2','color'];
  const keys=priority.filter(k=>Object.hasOwn(enc,k));
  return Object.fromEntries([...keys,...Object.keys(enc).filter(k=>!keys.includes(k))].map(k=>[k,enc[k]]));
}

function allTableRows(spec){
  return spec.usermeta?.table_export?.tables?.flatMap(({path})=>path.slice(1).split('/').reduce((v,k)=>v[k],spec))??(isSeriesAxisSpec(spec)?[...spec.data.values,...spec.layer[1].data.values]:spec.data.values);
}
function tableMetadata(p,s){
  if(hasBarSamples(p))return sampleTableMetadata(s);
  if(p.dualYAxis&&(p.layerPeer||isComposite(p)))return dualTableMetadata(s);
  if(isAreaLine(p))return s.layer.map((node,i)=>({id:['areas','lines','lines_smooth'][i],path:i?'/layer/'+i+'/data/values':'/data/values'}));
  if(isScatterLine(p))return s.layer.map((l,i)=>({
    id:i===0?'points':i===1?'lines':'lines_smooth',path:i?'/layer/'+i+'/data/values':'/data/values'
  }));
  if(isBox(p)){
    const tables=[{id:'box_plot_summaries',path:'/data/values'}];
    s.layer.forEach((layer,i)=>{
      if(layer.data)tables.push({id:layer.encoding[valueAxis(p)].field==='sample'?'samples':'outliers',path:`/layer/${i}/data/values`});
    });
    return tables;
  }
  if(isComposite(p)||isHistogramLine(p))return [{id:'bars',path:'/data/values'},{id:'lines',path:'/layer/'+(s.layer.length-1)+'/data/values'}];
  if(hasSeriesAxes(p))return [{id:'left_y',path:'/data/values'},{id:'right_y',path:'/layer/1/data/values'}];
  return [{id:'data',path:'/data/values'}];
}
function percentLabels(p,key){
  if(isMosaic(p)&&['x','y'].includes(key)){
    const level=key===mosaicAxis(p,'primary')?'primary':'secondary';
    return mosaicPercent(p.mosaic.modes[level]);
  }
  if(extendedStack(p)&&key===valueAxis(p))return stackEntryPercent(p);
  if(isSmoothLine(p)&&p.smoothPositioned&&lineCategoryAxis(p)===key)return false;
  if(key==='theta')return p.valueMode==='percent';
  if(key==='size'&&isBubble(p)&&p.bubble.mode==='relative')return false;
  return p.percentLabels?.[key]===true;
}
const DEFAULT_PERCENT_FORMAT='.4~p';
const LEGACY_PIE_SHARE_TITLE='Share (%)';
function pieMetricTitle(title){
  if(typeof title==='string'&&['',LEGACY_PIE_SHARE_TITLE,'Value'].includes(title.trim()))return '';
  return title??'';
}
const isPercentFormat=def=>(def?.formatType??'number')==='number'&&typeof def?.format==='string'&&
  /^(?:(?:.)?[<>=^])?[+\-( ]?[$#]?0?\d*,?(?:\.\d+)?~?[%p]$/.test(def.format);
const isCurrencyFormat=axis=>(axis?.formatType??'number')==='number'&&
  typeof axis?.format==='string'&&axis.format.includes('$');
const boxAxisFormat=axis=>isPercentFormat(axis)||isCurrencyFormat(axis)?axis.format:undefined;
const boxValueChannel=encoding=>['nominal','ordinal'].includes(encoding?.y?.type)?'x':'y';
function sharedAxisGuide(spec,channel,chart){
  const axes=[spec,...spec.layer].map(layer=>layer?.encoding?.[channel]?.axis).filter(axis=>present(axis?.format));
  if(!axes.length)return;
  const {format}=axes[0],formatType=axes[0].formatType??'number';
  const conflict=axes.find(axis=>axis.format!==format||(axis.formatType??'number')!==formatType);
  if(conflict)throw Error(`${chart}数值轴格式冲突：${format} (${formatType}) 与 ${conflict.format} (${conflict.formatType??'number'})。请核对原图后统一各层的格式。`);
  return axes[0];
}
function checkBoxAxisFormats(spec){
  const layers=spec?.layer;
  if(!Array.isArray(layers))return;
  const marks=layers.map(layer=>markType(layer?.mark));
  if(!['rule','bar','tick','point'].every(mark=>marks.includes(mark)))return;
  const v=boxValueChannel(spec.encoding);
  const whisker=layers[marks.indexOf('rule')].encoding?.[v];
  const guide=sharedAxisGuide(spec,v,'箱线图');
  if(guide&&whisker&&!present(whisker.axis?.format)){
    whisker.axis={...whisker.axis,format:guide.format,formatType:guide.formatType??'number'};
  }
}
function errorBarAxisGuide(spec){
  if(!Array.isArray(spec?.layer)||spec.layer.length!==2)return;
  const bar=spec.layer.find(layer=>markType(layer?.mark)==='bar');
  const interval=spec.layer.find(layer=>['errorbar','rule'].includes(markType(layer?.mark)));
  if(!bar||!interval)return;
  const y=bar.encoding?.y??spec.encoding?.y;
  const channel=['nominal','ordinal'].includes(y?.type)?'x':'y';
  const lower=interval.encoding?.[channel];
  if(lower?.field&&lower.type===undefined)lower.type='quantitative';
  return sharedAxisGuide(spec,channel,'误差棒柱图');
}
const percentDigits=value=>finite(value)?decimalParts(value).digits.replace(/0+$/,'').length:0;
// Process each physical data source once per field, including secondary axis endpoints.
function shiftDecimal(value,places){const [digits,exponent]=String(value).split('e');return Number(digits+'e'+(Number(exponent||0)+places));}
function rememberPieFraction(row,fraction){
  // Some parsed fractions cannot round-trip through a floating-point percentage.
  if(shiftDecimal(row.value,-2)!==fraction)row._pieFraction=fraction;
}
function canConfirmPieFractions(p){
  return p.pieFractionImport&&p.valueMode==='absolute'&&p.rows.length>0&&
    p.rows.every(r=>finite(r.value)&&r.value>=0&&r.value<=1)&&p.rows.some(r=>r.value>0);
}
function confirmPieFractions(p){
  if(!canConfirmPieFractions(p))return;
  for(const row of p.rows){
    const fraction=row.value;
    row.value=shiftDecimal(fraction,2);
    rememberPieFraction(row,fraction);
  }
  p.valueMode='percent';
  delete p.pieFractionImport;
}
function mapPercentScales(spec,project,reading){
  const violin=violinGT(spec);
  if(violin&&spec.spec)spec={data:spec.data,encoding:spec.spec.layer[0].encoding};
  const flags={},guides={},fields=new Map(),formatTargets=[],digits={},losses=new Map();
  const guideOwner=reading||project?.dualYAxis?null:(isHistogramLine(project)||isBox(project))?spec.layer[0]:(hasScatterErrors(project)||isBar(project)&&spec.layer||isForest(project))?spec:null;
  const rightLayer=(node,layer)=>node.resolve?.scale?.y==='independent'&&node.layer[1]===layer;
  function scan(node,right=false){
    for(const ch of ['x','y','theta','color','size']){
      const def=node.encoding?.[ch],guide=ch==='theta'?def:['color','size'].includes(ch)?def?.legend:def?.axis;
      if(ch==='size'&&def?.field!=='size')continue;
      if(def?.type==='quantitative'&&isPercentFormat(guide)){
        const key=right&&ch==='y'?'r':ch,format=guide.format;
        flags[key]=true;
        const saved=guides[key]??={format};
        if(Array.isArray(def.scale?.domain)&&def.scale.domain.every(finite))saved.domain=copy(def.scale.domain);
        if(Array.isArray(guide?.values)&&guide.values.every(finite))saved.values=copy(guide.values);
      }
    }
    for(const layer of node.layer||[])scan(layer,right||rightLayer(node,layer));
  }
  if(reading)scan(spec);
  function walk(node,parentEncoding,inheritedData,right=false){
    const data=node.data?.values??inheritedData,enc={...parentEncoding,...node.encoding};
    if(!Array.isArray(data))return;
    if(!fields.has(data))fields.set(data,new Set());
    for(const ch of ['x','y','color','theta','size']){
      const key=right&&ch==='y'?'r':ch,def=enc[ch];
      if(def?.type!=='quantitative'||ch==='size'&&def.field!=='size')continue;
      const guide=['color','size'].includes(ch)?'legend':ch==='theta'?null:'axis';
      const active=reading?flags[key]:percentLabels(project,key);
      if(!active)continue;
      flags[key]=true;
      for(const f of [def.field,enc[ch+'2']?.field])if(f){
        fields.get(data).add(f);
        if(!reading)for(const row of data)digits[key]=Math.max(digits[key]??0,percentDigits(row[f]));
      }
      if(violin&&def.field==='value')for(const f of violinFields()){
        fields.get(data).add(f);
        if(!reading)for(const row of data)digits[key]=Math.max(digits[key]??0,percentDigits(row[f]));
      }
      if(def.field==='end'&&enc[ch+'2']?.field==='start')fields.get(data).add('value');
      // Legacy compact boxplots flatten outlier arrays in the point layer.
      if(reading)for(const t of node.transform??[]){
        const index=(t.as??t.flatten??[]).indexOf(def.field);
        if(index>=0&&t.flatten?.[index])fields.get(data).add(t.flatten[index]);
      }
      if(!reading&&!(project?.dualYAxis&&isHistogramLine(project)&&ch==='x'&&def.field==='x')&&(!project?.dualYAxis||ch!=='y'||node===spec||node===spec.layer[1])&&(!guideOwner||node===guideOwner||ch==='color'&&barColorActive(project))&&!((bandGT(spec)||lineBarGT(spec))&&node===spec.layer[1])&&node.encoding?.[ch]&&(!guide||def[guide]!==null)){
        formatTargets.push({def,guide,key});
      }
    }
    for(const l of node.layer||[])walk(l,enc,data,right||rightLayer(node,l));
  }
  walk(spec,{},null);
  const restoredGuides=new Set();
  for(const {def,guide,key} of formatTargets){
    const saved=project.percentGuides?.[key];
    const places=Math.max(4,digits[key]??0,saved?.digits??0);
    const format=saved?.format??(isAreaLine(project)?'.12~%':'.'+places+'~p');
    if(guide)def[guide]={...def[guide],format};
    else def.format=format;
    if(!saved||restoredGuides.has(key))continue;
    if(saved.domain)def.scale={...def.scale,domain:copy(saved.domain)};
    if(saved.values&&guide)def[guide].values=copy(saved.values);
    restoredGuides.add(key);
  }
  const convert=value=>{
    if(!finite(value))return value;
    const result=shiftDecimal(value,reading?2:-2);
    if(!finite(result))throw Error('百分比数值超出支持范围');
    return result;
  };
  for(const [rows,keys] of fields)for(const row of rows)for(const k of keys){
    if(!Object.hasOwn(row,k))continue;
    const original=row[k];
    row[k]=Array.isArray(original)?original.map(convert):convert(original);
    if(reading && (Array.isArray(original)?original.some((v,i)=>finite(v)&&shiftDecimal(row[k][i],-2)!==v):
        finite(original)&&shiftDecimal(row[k],-2)!==original)){
      if(!losses.has(rows))losses.set(rows,[]);
      losses.get(rows).push({row,key:k,original,displayed:row[k]});
    }
  }
  if(reading){
    function clean(node){
      for(const def of Object.values(node.encoding||{}))for(const guide of ['axis','legend',null]){
        const obj=guide?def[guide]:def;
        if(isPercentFormat(obj)){delete obj.format;if(guide&&!Object.keys(obj).length)delete def[guide];}
      }
      (node.layer||[]).forEach(clean);
    }
    clean(spec);
  }
  return {flags,guides,losses};
}
function percentTables(node,path=''){
  return [
    ...(Array.isArray(node.data?.values)?[[path,node.data.values]]:[]),
    ...(node.layer??[]).flatMap((layer,i)=>percentTables(layer,path+'/'+i))
  ];
}
const percentRowKey=row=>JSON.stringify(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)));
function rememberNormalizedPercentTables(project,displayedSpec,originalSpec){
  // Match stored fractions after normalizing historical field names and table layouts.
  const source=new Map(percentTables(originalSpec));
  const exact=[];
  for(const [path,rows] of percentTables(displayedSpec)){
    const originalRows=source.get(path);
    rows.forEach((row,index)=>{
      for(const [key,displayed] of Object.entries(row)){
        const original=originalRows[index][key];
        if(finite(displayed)&&shiftDecimal(displayed,-2)!==original){
          exact.push({path,index,signature:percentRowKey(row),key,original,displayed});
        }
      }
    });
  }
  if(exact.length)project.percentExact=exact;
}
function rememberPercentTables(project,converted,losses){
  if(!losses.size||isPie(project))return;
  const canonical=new Map(percentTables(baseSpec(project)));
  const exact=[];
  for(const [path,rows] of percentTables(converted)){
    if(!losses.has(rows)||!canonical.has(path))continue;
    const positions=new Map();
    canonical.get(path).forEach((row,index)=>{
      const key=percentRowKey(row);
      if(!positions.has(key))positions.set(key,[]);
      positions.get(key).push(index);
    });
    for(const {row,key,original,displayed} of losses.get(rows)){
      const signature=percentRowKey(row),candidates=positions.get(signature);
      if(!candidates?.length)continue;
      const duplicates=rows.filter(other=>percentRowKey(other)===signature);
      const index=candidates[duplicates.indexOf(row)];
      if(index!==undefined)exact.push({path,index,signature,key,original,displayed});
    }
  }
  if(exact.length)project.percentExact=exact;
}
function bindImportedFractions(project){
  if(!project.percentExact?.length)return;
  const indexed={...project,rows:project.rows.map((row,index)=>({...row,_fractionImportIndex:index}))};
  const origins=new WeakMap();
  const tables=new Map(percentTables(baseSpec(indexed,(row,source,outlier)=>{
    origins.set(row,{index:source._fractionImportIndex,outlier});
    return row;
  })));
  for(const saved of project.percentExact){
    const target=tables.get(saved.path)?.[saved.index];
    const origin=target&&origins.get(target);
    if(!origin||target[saved.key]!==saved.displayed)continue;
    const source=project.rows[origin.index];
    const field=origin.outlier===undefined?saved.key:(saved.key==='sample'?'sample:':'outlier:')+origin.outlier;
    (source._exactFractions??={})[field]={original:saved.original,displayed:saved.displayed};
  }
  delete project.percentExact;
}

function makeSpec(p){
  if(p.layerPeer)p=storedProject(p);
  const issues=percentLabelIssues(p);
  if(issues.length)throw Error(issues[0].message);
  const preserved=[],heatmapSources=isHeatmap(p)?[]:null;
  const spec=baseSpec(p.layerPeer?p:projectWithFractionLabels(p),(row,source,outlier)=>{
    heatmapSources?.push(source);
    for(const [key,saved] of Object.entries(source._exactFractions??{})){
      const field=outlier===undefined?key:key==='outlier:'+outlier?'value':key==='sample:'+outlier?'sample':null;
      if(field&&row[field]===saved.displayed)
        preserved.push({row,field,...saved});
    }
    return row;
  });
  spec.usermeta={...spec.usermeta,table_export:{tables:tableMetadata(p,spec)}};
  const tables=new Map(percentTables(spec));
  const retained=(p.percentExact??[]).filter(saved=>{
    const row=tables.get(saved.path)?.[saved.index];
    return row&&percentRowKey(row)===saved.signature;
  });
  mapPercentScales(spec,p,false);
  if(isAreaLine(p))finalizeAreaLineAxes(spec,p);
  if(hasSeriesAxes(p)&&pointAnnotationsGT(spec))isolateRightAxis(spec);
  if(isForest(p)&&percentLabels(p,valueAxis(p)))mapForestPercentExtras(spec,p);
  if(isRadar(p)&&percentLabels(p,'y')&&!p.percentGuides?.y?.domain){
    const domain=spec.encoding.y.scale.domain;
    spec.encoding.y.scale.domain=domain.map(value=>shiftDecimal(value,-2));
  }
  for(const {row,field,original,displayed} of preserved)
    if(row[field]!==displayed)row[field]=original;
  for(const saved of retained){
    const row=tables.get(saved.path)[saved.index];
    if(JSON.stringify(row[saved.key])!==JSON.stringify(saved.displayed))row[saved.key]=copy(saved.original);
  }
  if(heatmapSources)finalizeHeatmapIntervals(p,spec,heatmapSources);
  if(isPie(p)&&p.valueMode==='percent'){
    const rows=isMultiRingPie(p)?multiRingObservations(p):p.rows;
    spec.data.values.forEach((row,i)=>{
      const {_pieFraction,value}=rows[i];
      if(finite(_pieFraction)&&shiftDecimal(_pieFraction,2)===value)row.value=_pieFraction;
    });
  }
  return spec;
}
function importSpec(input,preferredKind){
  if(pointAnnotationsGT(input))return importPointAnnotations(input,preferredKind);
  if(areaLineGT(input))return importAreaLine(input);
  if(extendedDualGT(input))return importExtendedDual(input);
  if(scatterLineGT(input))return importScatterLine(input);
  if(input?.layer?.[0]?.encoding?.x?.field==='bin_start'&&markType(input.layer[0].mark)==='bar')return importHistogramLine(input);
  const spec=copy(input);
  const pie=markType(spec?.mark)==='arc',theta=spec?.encoding?.theta;
  const semantic=spec?.usermeta?.semantic,mode=semantic?.options?.value_mode;
  const knownPieMode=pie&&semantic?.kind==='pie'&&['percent','absolute'].includes(mode);
  const unformatted=theta?.format===undefined;
  if(knownPieMode){
    if(theta&&unformatted&&mode==='percent')theta.format=DEFAULT_PERCENT_FORMAT;
    delete spec.usermeta.semantic;
  }
  if(!pie)checkBoxAxisFormats(spec);
  const errorGuide=errorBarAxisGuide(spec);
  const errorCurrency=isCurrencyFormat(errorGuide)&&!isPercentFormat(errorGuide)?errorGuide.format:undefined;
  const stackEntryGT=isStackEntryGT(spec,preferredKind);
  if(stackEntryGT&&spec.data.values.some(row=>row&&Object.hasOwn(row,'absolute_value'))){
    const channel=stackEntryChannel(spec),def=channel&&spec.encoding[channel];
    if(def&&!isPercentFormat(def.axis))def.axis={...def.axis,format:DEFAULT_PERCENT_FORMAT};
  }
  if(mosaicGT(spec))checkMosaicSpec(spec);
  const {flags,guides,losses}=mapPercentScales(spec,null,true);
  const tables=spec.usermeta?.table_export?.tables;
  if(Array.isArray(tables)&&!spec.usermeta.semantic)delete spec.usermeta.table_export;
  if(spec.usermeta&&!Object.keys(spec.usermeta).length)delete spec.usermeta;
  const p=violinGT(spec)?importViolinSpec(spec):mosaicGT(spec)?importMosaicSpec(spec,flags):forestGT(spec)?importForestSpec(spec,preferredKind,flags,input.data?.values):
    bandGT(spec)||lineBarGT(spec)?importLineErrorSpec(spec,flags):waterfallGT(spec)?importWaterfall(spec,preferredKind):radarGT(spec)?importRadarSpec(spec,flags.y):stackEntryGT?importStackEntry(spec,preferredKind,flags):
    isSeriesAxisSpec(spec)?importSeriesAxisSpec(spec,flags):baseImport(spec,preferredKind,flags);
  if(barColorActive(p)&&guides.color)guides.color={format:guides.color.format};
  if(isForest(p)&&guides[valueAxis(p)])delete guides[valueAxis(p)].domain;
  p.percentLabels=flags;
  if(isBar(p)&&errorCurrency)p.valueFormat=errorCurrency;
  if(isHeatmap(p))for(const axis of heatmapAxes)
    if(guides[axis]&&heatmapContinuous(p,axis)&&heatmapRetainsIntervalDomain(p,axis)){
      delete guides[axis].values;
      delete guides[axis].domain;
    }
  if(Object.keys(guides).length)p.percentGuides=guides;
  if(isPie(p)){
    p.valueMode=flags.theta?'percent':'absolute';
    if(flags.theta){
      const sources=isMultiRingPie(p)?new Map(input.data.values.map(row=>[
        pieObservationKey(row[input.encoding.radius.field],row[input.encoding.color.field]),row[theta.field]
      ])):null;
      p.rows.forEach((row,i)=>{
        if(!row._pieAbsent)rememberPieFraction(row,sources?sources.get(pieObservationKey(row.series,row.category)):input.data.values[i][theta.field]);
      });
    }else if(unformatted&&!knownPieMode&&!isMultiRingPie(p)){
      p.pieFractionImport=true;
      const historicalShareTitle=typeof theta?.title==='string'&&theta.title.trim()===LEGACY_PIE_SHARE_TITLE;
      if(!canConfirmPieFractions(p)&&!historicalShareTitle)delete p.pieFractionImport;
    }
  }
  if(isPercentStack(p)&&!flags[valueAxis(p)])p.percentLabels[valueAxis(p)]=false;
  if(isBox(p)&&losses.size)rememberNormalizedPercentTables(p,makeStatSpec(p),makeStatSpec(importStatSpec(input)));
  else if(isBar(p)&&!p.dualYAxis&&errorGuide&&losses.size){
    rememberNormalizedPercentTables(p,baseSpec(p),baseSpec(baseImport(input,preferredKind,flags)));
  }
  else if(isHeatmap(p)){
    const rows=spec.data.values,indices=new Map(rows.map((row,i)=>[row,i]));
    for(const {row,key,original,displayed} of losses.get(rows)??[]){
      const target=p.rows[indices.get(row)];
      (target._exactFractions??={})[key]={original,displayed};
    }
  }else if(!isForest(p))rememberPercentTables(p,spec,losses);
  bindImportedFractions(p);
  return p;
}

function baseSpec(p,observation=row=>row) {
  if(p.dualYAxis&&(p.layerPeer||isComposite(p)))return dualGroupSpec(p,observation);
  if(isAreaLine(p))return areaLineSpec(p,observation);
  if(isScatterLine(p))return scatterLineSpec(p,observation);
  if(isHistogramLine(p))return histogramLineSpec(p,observation);
  if(isComposite(p))return makeCompositeSpec(p,observation);
  const errors=validate(p).filter(x=>x.severity==='error');
  if(errors.length) throw Error(errors.map(x=>x.message).join('\n'));
  if(hasBarSamples(p)||hasScatterErrors(p))return pointAnnotationSpec(p,observation);
  return hasLineErrors(p)?makeLineErrorSpec(ensureIdentities(copy(p)),observation):unitSpec(p,observation);
}
function unitSpec(p,observation){
  if(isViolin(p))return makeViolinSpec(ensureIdentities(copy(p)),observation);
  if(isWaterfall(p))return waterfallSpec(ensureIdentities(copy(p)),observation);
  if(isMosaic(p))return makeMosaicSpec(p,observation);
  if(isForest(p))return makeForestSpec(p,observation);
  if(isSmoothLine(p))return makeSmoothSpec(ensureIdentities(copy(p)),observation);
  if(isRadar(p))return makeRadarSpec(ensureIdentities(copy(p)),observation);
  if(isHeatmap(p))return makeHeatmapSpec(p,observation);
  if(isStat(p))return makeStatSpec(p,observation);
  if(isArea(p))return makeAreaSpec(ensureIdentities(copy(p)),observation);
  if(isHistogram(p))return makeHistogramSpec(ensureIdentities(copy(p)),observation);
  if(isBubble(p))return bubbleSpec(p,observation);
  const bar=isBar(p),stack=isStack(p),percent=isPercentStack(p),horizontal=isHorizontal(p),line=p.kind.startsWith('line');
  p=ensureIdentities(copy(p));
  const time=smoothTimeAxis(p);
  if(time)refreshSmoothTime(p);
  const colored=barColorActive(p);
  if(colored)p.rows.forEach((row,i)=>{row.color=barColorObservation(p,i).value;});
  const extra=extendedStack(p),single=extra&&stackEntrySingle(p);
  const right=hasSeriesAxes(p)?new Set():null;
  const ordered=bar||categoryScatter(p)?orderedRows(p):seriesAxisOrder(p,orderedRows(p)),lineCategory=lineCategoryAxis(p),categoryField=bar?'category':lineCategory??'x';
  const scatter=categoryScatter(p);
  const seriesKeys=scatter||right&&bar?p.series.map(s=>s.key):unique(ordered.map(identity));
  const categoryKeys=scatter?p.categoryObjects.map(c=>c.key):unique(ordered.map(categoryIdentity));
  const multi=seriesKeys.length>1,withSeries=colored?p.kind.endsWith('_n'):extra||percent||p.legend!==false||multi||scatter&&p.kind.endsWith('_n');
  const repeatedSeries=unique(seriesKeys.map(k=>seriesName(p,k))).length<seriesKeys.length||
    right&&bar&&p.series.some(s=>s.absent&&s.legacy);
  const categoryLabel=key=>lineCategory?String(categoryName(p,key)):categoryName(p,key);
  const categoryLabels=categoryKeys.map(categoryLabel);
  const useCategoryIDs=!single&&(bar||lineCategory||p.xType==='ordinal')&&
    (unique(categoryLabels).length<categoryKeys.length||(bar||hasLineErrors(p))&&categoryLabels.includes(UNNAMED_CATEGORY));
  const categoryID=categoryField+'_id',prefix=bar?'C':categoryField.toUpperCase();
  const observedCategories=p.categoryObjects.filter(c=>categoryKeys.includes(c.key));
  const standardID=new RegExp('^'+prefix+'[1-9][0-9]*$');
  const useImportedIDs=lineCategory&&observedCategories.every(c=>standardID.test(c.legacy));
  const lineIds=new Map(observedCategories.map((c,i)=>[c.key,useImportedIDs?c.legacy:prefix+(i+1)]));
  const categoryKey=k=>lineCategory?lineIds.get(k):prefix+(categoryKeys.indexOf(k)+1);
  const endpoints=stack&&!extra&&!percent&&p.stackEndpointMode==='explicit'&&stackNeedsEndpoints(p);
  const optional=percent||extra?[]:['lower','upper','start','end','path_order','stack_order'].filter(k=>!(isScatterPoint(p)&&['lower','upper'].includes(k))&&ordered.every(r=>present(r[k]))&&(!stack||(['start','end'].includes(k)?endpoints:k==='stack_order'?!endpoints:true)));
  const stackKeys=p.series.map(s=>s.key);
  const ranks=percent||extra?new Map(p.series.map((s,i)=>[s.key,stackRank(s,i)])):null;
  const rows=ordered.map(r=>{
    const out=bar?{...(!single?{category:r.category}:{}),value:r.value}:{x:r.x,y:r.y};
    if(colored)out.color=r.color;
    if(extra&&p.stackEntry.mode==='dual'&&finite(r.absolute_value))out.absolute_value=r.absolute_value;
    if(lineCategory)out[lineCategory]=categoryLabel(categoryIdentity(r));
    if(useCategoryIDs)out[categoryID]=categoryKey(categoryIdentity(r));
    for(const k of optional)out[k]=r[k];
    if(percent)out.stack_order=ranks.get(identity(r));
    else if(stack&&!optional.includes('start')&&!optional.includes('stack_order'))out.stack_order=extra?(r.stack_order??ranks.get(identity(r))):stackKeys.indexOf(identity(r));
    if(withSeries){out.series=!colored&&!scatter&&!extra&&p.legend===false?'Series '+(seriesKeys.indexOf(identity(r))+1):r.series;if(repeatedSeries&&(colored||scatter||extra||p.legend!==false))out.series_id='S'+(seriesKeys.indexOf(identity(r))+1);}
    const result=observation(orderRow(out),r);
    if(right&&measurementAxis(p,identity(r))==='r')right.add(result);
    return result;
  });
  const axis=(channel,field,type)=>{
    const out={field,type};
    const title=channel==='x'?p.xTitle:p.yTitle;
    if(present(title)&&(!percent||typeof title!=='string'||title.trim()))out.title=copy(title);
    if(type==='quantitative') {if((!extra||p.stackEntry.calibration==='axis')&&p.axes[channel].type==='log')out.scale=logScale(p.axes[channel]);}
    else if(type!=='temporal')out.sort=null;
    return out;
  };
  const cat=horizontal?'y':'x',val=horizontal?'x':'y';
  const enc=bar?{...(!single?{[cat]:axis(cat,useCategoryIDs?'category_id':'category','nominal')}:{}),[val]:axis(val,'value','quantitative')}:
    Object.fromEntries(['x','y'].map(ch=>[ch,axis(ch,useCategoryIDs&&ch===categoryField?categoryID:ch,
      ch===time?'temporal':ch===lineCategory?'nominal':ch==='x'&&p.xType==='ordinal'?'ordinal':'quantitative')]));
  if((line||scatter)&&!right)for(const ch of lineCategory?requiredAxes(p):['x']){
    const scale=p.axes[ch];
    const calibratedReverse=scale.calibrated&&(scale.v2-scale.v1)/(scale.p2-scale.p1)*(ch==='x'?1:-1)<0;
    const reverse=lineCategory&&scale.calibrated?calibratedReverse:scale.reverse||calibratedReverse;
    if(reverse)enc[ch].scale={...enc[ch].scale,reverse:true};
  }
  if(right&&!bar&&axisScreenReversed(p.axes.x,'x')&&!lineCategory)enc.x.scale={...enc.x.scale,reverse:true};
  if(time&&isScatterPoint(p))for(const ch of requiredAxes(p)){
    if(ch==='r'||right&&ch==='y')continue;
    if(axisScreenReversed(p.axes[ch],ch))enc[ch].scale={...enc[ch].scale,reverse:true};
  }
  if(lineCategory){
    const order=observedCategories.map(c=>useCategoryIDs?categoryKey(c.key):categoryLabel(c.key));
    const seen=right?unique(rows.map(row=>row[enc.x.field])):[];
    if(optional.includes('path_order')||right&&order.some((value,i)=>value!==seen[i]))enc[lineCategory].sort=order;
  }
  const seriesEncoding={field:rows[0]?.series_id?'series_id':'series',type:'nominal',sort:null};
  if(withSeries&&!colored)enc.color=seriesEncoding;
  if(colored&&!optional.includes('lower'))enc.color=continuousColorEncoding(p.barColor);
  if(scatter){
    scatterDomain(enc[lineCategory],p.categoryObjects,rows,categoryKey,'axis');
    if(enc.color){
      scatterDomain(enc.color,p.series,rows,(_,i)=>'S'+(i+1),'legend');
      // Empty duplicate series have no observation row to carry their label.
      if(!p.legend&&!enc.color.legend?.labelExpr)enc.color.legend=null;
    }
  }
  if(['barh_n','barv_n'].includes(p.kind))enc[cat+'Offset']={...(colored?seriesEncoding:enc.color)};
  if(stack) {
    if(optional.includes('start')) {enc[val].field='end';enc[val].stack=null;enc[val+'2']={field:'start'};}
    else {enc[val].stack='zero';enc.order={field:'stack_order',type:'quantitative'};}
  }
  const mark={type:bar?'bar':line?'line':'point'};
  if(line&&unique(p.rows.map(identity)).some(id=>p.rows.filter(r=>identity(r)===id).length===1))mark.point=true;
  if(line&&optional.includes('path_order'))enc.order={field:'path_order',type:'quantitative'};
  else if(line&&!lineCategory){const last=new Map();if(ordered.some(r=>{const id=identity(r),x=r.x;const same=last.has(id)&&x<=last.get(id);last.set(id,x);return same;}))mark.order=false;}
  const out={};
  if(present(p.title))out.title=copy(p.title);
  out.data={values:rows};
  if(bar&&optional.includes('lower')) {
    if(isCurrencyFormat({format:p.valueFormat}))enc[val].axis={format:p.valueFormat};
    out.encoding=orderEncoding(enc);
    const bars={mark:{type:'bar'}};
    if(colored)bars.encoding={color:continuousColorEncoding(p.barColor)};
    out.layer=[bars,{mark:{type:'errorbar'},encoding:orderEncoding({[val]:{field:'lower',type:'quantitative',...(stack?{stack:null}:{})},[val+'2']:{field:'upper'}})}];
  } else {out.mark=mark;out.encoding=orderEncoding(enc);}
  return right?makeSeriesAxisSpec(p,out,right):out;
}

function scatterAbsent(project,target){
  const category=project.categoryObjects.find(c=>c.key===target.category);
  return !!(category?.absent||category?.emptySeries?.includes(target.series)||
    project.series.find(s=>s.key===target.series)?.absent);
}

const blankScatterLabel='datum.value === "null" ? "" : datum.value';
function scatterDomain(def,objects,rows,id,guide){
  const ids=def.field.endsWith('_id');
  const domain=objects.map((o,i)=>ids?id(o.key,i):o.name);
  const seen=unique(rows.map(row=>row[def.field]));
  if(seen.length<domain.length){
    delete def.sort;
    def.scale={domain};
  }else if(domain.some((value,i)=>seen[i]!==value))def.sort=domain;
  if(ids){
    const labels=Object.fromEntries(objects.map((o,i)=>[domain[i],o.name===UNNAMED_CATEGORY?'':o.name]));
    def[guide]={labelExpr:JSON.stringify(labels)+'[datum.value]'};
  }else if(domain.includes(UNNAMED_CATEGORY))def[guide]={labelExpr:blankScatterLabel};
}

function importCategoryScatter(spec,preferredKind){
  const {encoding:enc,data:{values}}=spec;
  const cat=enc.x.type==='nominal'?'x':'y',num=otherAxis(cat);
  if(!['quantitative','temporal'].includes(enc[num].type)||enc[num].field!==num||
      Object.entries(enc).some(([ch,d])=>!['x','y','color'].includes(ch)||d.aggregate||d.bin||d.condition||d.timeUnit))
    throw Error('离散散点图需要一个类别轴和一个连续轴，仅支持按系列着色');
  const scale=enc[num].scale;
  if(scale?.type&&(!['linear','log'].includes(scale.type)||enc[num].type==='temporal'&&scale.type==='log'))throw Error('连续数值轴仅支持线性或对数刻度');
  function dimension(def,field,guide){
    const ids=def.field===field+'_id',expr=def[guide]?.labelExpr;
    if(def.type!=='nominal'||!ids&&def.field!==field)throw Error('离散散点图字段不匹配：'+field);
    const labels=new Map(),suffix='[datum.value]';
    if(expr&&expr!==blankScatterLabel){
      if(!ids||!expr.endsWith(suffix))throw Error('无法恢复离散散点标签映射');
      for(const [key,name] of Object.entries(JSON.parse(expr.slice(0,-suffix.length))))labels.set(key,barCategoryLabel(name));
    }
    const seen=new Set();
    for(const row of values){
      const key=row[def.field],name=barCategoryLabel(row[field]);
      if(!present(key)||!Object.hasOwn(row,field)||labels.has(key)&&labels.get(key)!==name)throw Error('散点身份缺失或标签冲突');
      seen.add(key);labels.set(key,name);
    }
    const order=def.scale?.domain??def.sort??[...seen];
    if(!Array.isArray(order)||unique(order).length!==order.length||[...seen].some(key=>!order.includes(key)))
      throw Error('类别或系列顺序必须完整覆盖散点');
    return new Map(order.map(key=>{
      const name=ids?labels.get(key):barCategoryLabel(key);
      if(typeof name!=='string')throw Error('空类别或空系列缺少标签映射');
      return [key,{key:newKey(field==='series'?'series':'category'),name,...(!seen.has(key)?{absent:true}:{})}];
    }));
  }
  const categories=dimension(enc[cat],cat,'axis'),series=enc.color&&dimension(enc.color,'series','legend');
  const multi=series&&(series.size>1||preferredKind==='scatter_category_n'||enc.color.legend===null);
  const project=defaultProject(multi?'scatter_category_n':'scatter_category_1');
  project.title=spec.title?.text??spec.title??'';
  for(const ch of ['x','y']){
    project[ch+'Type']=enc[ch].type;
    project[ch+'Title']=enc[ch].title??enc[ch].axis?.title??'';
  }
  Object.assign(project.axes[num],{type:scale?.type??'linear',reverse:!!scale?.reverse});
  restoreLogBase(project.axes[num],scale);
  if(scale?.type==='log')project.axes[num].v1=1;
  project.categoryObjects=[...categories.values()];
  project.legend=!!series&&enc.color.legend!==null;
  if(series)project.series=[...series.values()].map((s,i)=>({...s,color:['#4263eb','#e8590c','#12b886','#ae3ec9'][i%4]}));
  project.rows=values.map(row=>{
    if(enc[num].type==='temporal')row[num]=parseSmoothTime(row[num]).label;
    else if(!finite(row[num]))throw Error('每个散点都需要有效数值');
    const category=categories.get(row[enc[cat].field]),s=series?series.get(row[enc.color.field]):project.series[0];
    return {[cat]:category.name,[num]:row[num],series:s.name,_categoryKey:category.key,_seriesKey:s.key};
  });
  return ensureIdentities(project);
}

function baseImport(input,preferredKind,percentAxes={}) {
  if(input?.data?.values?.some?.(r=>r&&Object.hasOwn(r,'series_role')))return importCompositeSpec(input);
  const s=copy(input);
  if(!s||typeof s!=='object'||Array.isArray(s))throw Error('GT 必须为 JSON 对象');
  if(!s.data||!Array.isArray(s.data.values)||!s.data.values.length)throw Error('只支持包含 data.values 的非空内联 Vega-Lite 图表');
  if(markType(s.mark)==='rect')return importHeatmapSpec(s,percentAxes);
  if(markType(s.mark)==='area')return importAreaSpec(s);
  if(markType(s.mark)==='bar'&&isHistogramSpec(s))return importHistogramSpec(s);
  if(markType(s.mark)==='arc'||Array.isArray(s.layer)&&s.layer.some(l=>markType(l.mark)==='tick'))return importStatSpec(s);
  if(s.transform||s.concat||s.hconcat||s.vconcat||s.facet||s.repeat)throw Error('当前工具不支持变换或组合图表导入');
  if(s.usermeta?.semantic)throw Error('请导入合成数据的精简 GT，而不是包含 plot_* 布局字段的完整渲染 spec');
  if(markType(s.mark)==='point'&&s.encoding?.size)return importBubbleSpec(s);
  if(s.layer&&(!Array.isArray(s.layer)||s.layer.some(l=>l.transform||l.data||l.layer||l.resolve)))throw Error('不支持带独立数据、变换或嵌套结构的图层');
  const primary=s.layer?.find(l=>['bar','line','point'].includes(typeof l.mark==='string'?l.mark:l.mark?.type));
  const enc={...(s.encoding||{}),...(primary?.encoding||{})};
  const mark=primary?.mark??s.mark;
  const type=typeof mark==='string'?mark:mark?.type;
  if(!['bar','line','point'].includes(type)||!enc.x||!enc.y)throw Error('仅支持柱、折线、散点图的 x/y 编码');
  if(type==='point'&&!s.layer&&!enc.size&&[enc.x,enc.y].some(d=>d.type==='nominal'))return importCategoryScatter(s,preferredKind);
  if(type==='point'&&enc.size)throw Error('Compact GT 气泡图仅支持单层 point');
  if(type==='line'&&mark?.interpolate==='monotone')return importSmoothSpec(s,percentAxes);
  if(type==='line'&&mark?.interpolate!==undefined&&mark.interpolate!=='linear')
    throw Error('只支持 linear 折线和 monotone 平滑曲线，请检查阶梯或闭合曲线');
  const lineCategory=type==='line'?(nominalType(enc.x.type)?'x':enc.y.type==='nominal'?'y':null):null;
  const curveTime=preferredKind==='scatter_line'&&type==='line'&&enc.x.type==='temporal'&&enc.y.type==='quantitative';
  if(type==='line'&&(['x','y'].some(ch=>ch!==lineCategory&&!(curveTime&&ch==='x')&&enc[ch].type!=='quantitative'))){
    throw Error('折线图支持双数值轴，或一个 Nominal 类别轴与一个 Quantitative 数值轴');
  }
  if(typeof mark==='object'&&Object.keys(mark).some(k=>!['type','order','point'].includes(k)&&!(k==='interpolate'&&type==='line')&&!(k==='orient'&&lineCategory)))throw Error('导入包含额外标记属性，请先转换为精简 GT');
  if(lineCategory&&mark?.orient&&mark.orient!==(lineCategory==='y'?'horizontal':'vertical')&&!enc.order&&mark.order!==false){
    throw Error('折线方向与类别轴的默认路径不一致，请用 path_order 明确路径后导入');
  }
  if(type==='line'&&enc.order&&(enc.order.field!=='path_order'||enc.order.type!=='quantitative'))throw Error('折线顺序只绑定 path_order');
  if(Object.keys(enc).some(k=>!['x','y','x2','y2','color','xOffset','yOffset','order'].includes(k)))throw Error('导入包含当前十类工具尚不支持的视觉编码');
  for(const [channel,def] of Object.entries(enc)) {
    const lineDomain=channel===lineCategory&&Array.isArray(def.sort);
    if(lineDomain&&(new Set(def.sort).size!==def.sort.length||def.sort.length!==unique(s.data.values.map(r=>r[def.field])).length||s.data.values.some(r=>!def.sort.includes(r[def.field]))))throw Error('折线显式类别顺序必须恰好覆盖观测位置');
    if(def.condition||def.aggregate||def.bin||def.timeUnit||def.datum!==undefined||def.value!==undefined||def.sort!=null&&!lineDomain)throw Error('导入包含条件、聚合、分箱、常数或不支持的排序编码，不进行有损转换');
    if(def.axis?.labelExpr||def.legend?.labelExpr)throw Error('请使用当前规范的 category_id / x_id / series_id 身份字段，不导入旧版标签表达式');
  }
  const horizontal=type==='bar'&&['nominal','ordinal'].includes(enc.y.type);
  const val=horizontal?'x':'y',cat=horizontal?'y':'x';
  const colored=type==='bar'&&enc.color?.type==='quantitative';
  const offset=enc[cat+'Offset'];
  const seriesField=colored?offset?.field:enc.color?.field;
  const ids=unique(s.data.values.map(r=>seriesField?r[seriesField]:'Series 1'));
  const stacked=type==='bar'&&(present(enc[val].stack)&&enc[val].stack!==null||enc[val+'2']||enc.order?.field==='stack_order');

  if(enc[val].stack&&!['zero'].includes(enc[val].stack))throw Error('当前规范仅支持 zero 堆叠；百分比图需直接标注图中归一化数值');
  const prefix=horizontal?'barh':'barv',percentKind=prefix+'_stack_percent';
  // A scientific title alone says nothing about the scale used by the ticks.
  const formattedPercent=preferredKind!==prefix+'_stack'&&percentAxes[val]&&
    !s.data.values.some(row=>finite(row?.value)&&row.value<0);
  const percent=type==='bar'&&!s.layer&&!enc[val+'2']&&!enc[cat+'Offset']&&
    enc[val].field==='value'&&enc[val].type==='quantitative'&&enc[val].stack==='zero'&&
    ['category','category_id','category_instance'].includes(enc[cat].field)&&
    ['series','series_id','series_instance'].includes(seriesField)&&
    enc.order?.field==='stack_order'&&enc.order.type==='quantitative'&&
    (preferredKind===percentKind||formattedPercent);
  const kind=type==='bar'?(stacked?(percent?percentKind:prefix+'_stack'):`${prefix}_${ids.length>1||enc[cat+'Offset']?'n':'1'}`):`${type==='line'?'line':'scatter'}_${ids.length>1?'n':'1'}`;
  const p=defaultProject(kind);
  p.title=typeof s.title==='object'&&!Array.isArray(s.title)?s.title.text??'':s.title??'';
  p.xTitle=enc.x.title??enc.x.axis?.title??'';p.yTitle=enc.y.title??enc.y.axis?.title??'';
  p.xType=enc.x.type==='quantitative'?'quantitative':type==='line'?'nominal':'ordinal';
  if(type==='line')p.yType=lineCategory==='y'?'nominal':'quantitative';
  if(type==='point'&&enc.x.type==='temporal'&&enc.y.type==='temporal')throw Error('散点图仅支持一条时间轴');
  if(type==='point'||curveTime)for(const ch of ['x','y'])if(enc[ch].type==='temporal'){
    if(enc[ch].field!==ch||enc[ch].scale?.type==='log')throw Error('时间轴须直接绑定时间字段并使用线性时间刻度');
    p[ch+'Type']='temporal';
  }
  if(colored){
    if(!supportsBarColor(p)||enc.color.field!=='color'||!['linear','log'].includes(enc.color.scale?.type??'linear')||
       offset&&(offset.type!=='nominal'||!['series','series_id'].includes(offset.field)))
      throw Error('连续色标柱图需使用数值 color 和独立的分组位置编码');
    p.barColor={...newBarColor(),type:enc.color.scale?.type??'linear',title:enc.color.title??enc.color.legend?.title??''};
  }
  p.legend=!!seriesField&&(colored||enc.color.legend!==null);
  p.series=ids.map((name,i)=>({name:s.data.values.find(r=>r[seriesField]===name)?.series??name,color:['#4263eb','#e8590c','#12b886','#ae3ec9'][i%4]}));
  for(const channel of ['x','y']) {
    const scale=enc[channel].scale;
    if(scale?.type&&!['linear','log'].includes(scale.type))throw Error('当前测量工具仅支持线性/对数轴；不转换其他非线性轴');
    p.axes[channel].type=scale?.type??'linear';
    p.axes[channel].reverse=!!scale?.reverse;
    restoreLogBase(p.axes[channel],scale);
    if(scale?.type==='log')p.axes[channel].v1=1;
  }
  // Legacy rule intervals are accepted only on import and always re-exported as native errorbar.
  const errorLayer=s.layer?.find(l=>['errorbar','rule'].includes(typeof l.mark==='string'?l.mark:l.mark?.type));
  if(s.layer&&(type!=='bar'||s.layer.length>(errorLayer?2:1)||s.layer.some(l=>l!==primary&&l!==errorLayer)))throw Error('只支持主柱图层与显式误差区间 errorbar 图层（兼容导入旧版 rule）');
  if(errorLayer&&(!errorLayer.encoding?.[val]?.field||!errorLayer.encoding?.[val+'2']?.field||Object.keys(errorLayer.encoding).some(k=>![val,val+'2'].includes(k))))throw Error('误差图层只允许数值轴的 lower/upper 区间编码');
  if(errorLayer){
    if(colored)p.errorBars=true;
    const root=s.encoding?.[val],interval=errorLayer.encoding[val];
    p[val+'Title']=root?.axis?.title??root?.title??enc[val].axis?.title??enc[val].title??interval.axis?.title??interval.title??'';
  }
  p.rows=s.data.values.map(r=>{
    if(percent&&(!r||!present(r[seriesField])))throw Error('百分比堆叠记录缺少系列');
    const row=type==='bar'?{category:r[enc[cat].field],value:r[enc[val].field]}:{x:r[enc.x.field],y:r[enc.y.field]};
    const time=smoothTimeAxis(p);
    if(time)row[time]=parseSmoothTime(row[time]).label;
    if(colored)row.color=r.color;
    row.series=seriesField?(r.series??r[seriesField]):'Series 1';
    for(const k of ['category_id','x_id','y_id','series_id','category_instance','x_instance','y_instance','series_instance','path_order','stack_order','start','end','lower','upper'])if(present(r[k]))row[k]=r[k];
    const field=type==='bar'?'category':lineCategory??'x';
    if([field+'_instance',field+'_id'].includes(enc[type==='bar'?cat:field].field))row[field]=r[field];
    if(lineCategory==='x'&&enc.x.type==='ordinal'&&finite(row.x))row.x=String(row.x);
    if(stacked&&enc[val+'2']) {row.start=r[enc[val+'2'].field];row.end=r[enc[val].field];row.value=r.value??row.end-row.start;}
    if(errorLayer) {row.lower=r[errorLayer.encoding?.[val]?.field];row.upper=r[errorLayer.encoding?.[val+'2']?.field];}
    return row;
  });
  p.categories=unique(p.rows.map(r=>r[type==='bar'?'category':lineCategory??'x']));delete p.categoryObjects;ensureIdentities(p);
  if(type==='bar'&&enc[cat].field==='category_id'&&p.categoryObjects.every(c=>standardBarPosition(c.legacy))){
    p.categoryObjects.sort((a,b)=>compareBarPositions(a.legacy,b.legacy));
    p.categories=p.categoryObjects.map(c=>c.name);
  }
  if(percent){
    const ranks=new Map();
    for(const row of p.rows){
      const key=identity(row),rank=row.stack_order;
      if(!Number.isSafeInteger(rank)||rank<0||ranks.has(key)&&ranks.get(key)!==rank)
        throw Error('同一系列的 stack_order 必须为一致的非负整数');
      ranks.set(key,rank);
      delete row.stack_order;
    }
    for(const series of p.series)series.stackOrder=ranks.get(series.key);
    p.series.sort((a,b)=>a.stackOrder-b.stackOrder);
    const errors=validate(p).filter(issue=>issue.severity==='error');
    if(errors.length)throw Error(errors.map(issue=>issue.message).join('\n'));
  }
  if(lineCategory){
    const def=enc[lineCategory];
    if(Array.isArray(def.sort)){
      const refs=new Map(s.data.values.map((r,i)=>[r[def.field],p.rows[i]._categoryKey]));
      const ranks=new Map(def.sort.map((value,i)=>[refs.get(value),i]));
      p.categoryObjects.sort((a,b)=>ranks.get(a.key)-ranks.get(b.key));p.categories=p.categoryObjects.map(c=>c.name);
    }
    if(!enc.order&&mark?.order!==false&&!p.rows.some(row=>present(row.path_order))){
      const ranks=new Map(p.categoryObjects.map((c,i)=>[c.key,i]));
      p.rows.sort((a,b)=>ranks.get(a._categoryKey)-ranks.get(b._categoryKey));
    }
  }
  if(stacked&&enc[val+'2']&&stackNeedsEndpoints(p))p.stackEndpointMode='explicit';
  // Compact-v4 omits display reversal; its observation table still follows screen order.
  // Recover a descending reading direction from that table for lossless re-export.
  if(type==='point'&&!smoothTimeAxis(p)&&p.xType==='quantitative'&&!enc.x.scale?.reverse) {
    const xs=unique(p.rows.map(r=>r.x));
    if(xs.length>1&&xs.every((v,i)=>!i||v<xs[i-1]))p.axes.x.reverse=true;
  }
  if(type==='point'&&!smoothTimeAxis(p)&&!enc.y.scale?.reverse) {
    const tie=p.rows.findIndex((r,i)=>i>0&&r.x===p.rows[i-1].x&&r.y!==p.rows[i-1].y);
    if(tie>0)p.axes.y.reverse=p.rows[tie].y>p.rows[tie-1].y;
  }

  return p;
}

// Use the main chart pipeline once so category identities, path ranks and series
// IDs are assigned across the entire chart before distributing observations.
function seriesAxisOrder(p,rows){
  if(!hasSeriesAxes(p))return rows;
  const left=[],right=[];
  for(const row of rows)(measurementAxis(p,identity(row))==='r'?right:left).push(row);
  return [...left,...right];
}
function seriesYEncoding(p,axis){
  const cal=p.axes[axis],title=axis==='y'?p.yTitle:p.rightYTitle;
  const scale={
    ...(cal.type==='log'?logScale(cal):{}),
    ...(axisScreenReversed(cal,'y')?{reverse:true}:{}),
    ...(cal.domain?{domain:copy(cal.domain)}:{})
  };
  return {field:'y',type:'quantitative',...(present(title)?{title:copy(title)}:{}),
    ...(Object.keys(scale).length?{scale}:{}),...(cal.tickValues?{axis:{values:copy(cal.tickValues)}}:{})};
}
function makeSeriesAxisSpec(p,spec,rightRows){
  const {mark,layer,...out}=spec;
  const values=out.data.values;
  out.data={values:values.filter(row=>!rightRows.has(row))};
  const field=isBar(p)?'value':'y';
  out.encoding.y=dualEncoding(p,'y',field);
  if(p.legend===false&&out.encoding.color?.type==='nominal'&&!categoryScatter(p))out.encoding.color.legend=null;
  const branch=layer?{layer}:{mark};
  out.layer=[branch,{data:{values:values.filter(row=>rightRows.has(row))},...copy(branch),
    encoding:{y:dualEncoding(p,'r',field)}}];
  if(isBar(p)||categoryScatter(p)){
    const {x,xOffset,color}=out.encoding;
    if(!x.scale?.domain&&!x.sort)preserveSplitOrder(out,x,unique(values.map(row=>row[x.field])));
    const def=xOffset??color;
    if(!def.scale?.domain){
      const order=p.series.map((s,i)=>def.field==='series_id'?'S'+(i+1):!p.legend&&isBar(p)&&!barColorActive(p)?'Series '+(i+1):s.name);
      if(order.length>unique(values.map(row=>row[def.field])).length){delete def.sort;def.scale={domain:order};}
      else preserveSplitOrder(out,def,order);
    }
  }
  out.resolve={scale:{y:'independent'}};
  return out;
}
function isSeriesAxisSpec(gt){
  return Array.isArray(gt?.layer)&&!areaLineGT(gt)&&!scatterLineGT(gt)&&['line','point'].includes(markType(gt.layer[0]?.mark))&&
    (gt.resolve?.scale?.y==='independent'||gt.layer[1]?.data!==undefined)&&
    !gt.data?.values?.some?.(row=>row&&Object.hasOwn(row,'series_role'));
}
function validateSeriesAxes(p,issue){
  const error=message=>issue('error',message);
  if((p.yType??'quantitative')!=='quantitative')error('双 Y 轴模式要求左右 Y 轴都是连续数值轴');
  const allowed=p.kind==='scatter_n'?['quantitative','temporal']:['quantitative','nominal','ordinal',
    ...(isSmoothLine(p)?['temporal']:[])];
  if(!allowed.includes(p.xType??'quantitative'))error('双 Y 轴模式下的 X 轴类型无效');
  if(!['y','r'].every(axis=>['linear','log'].includes(p.axes?.[axis]?.type)))error('左右 Y 轴仅支持线性或对数');
  if(present(p.rightYTitle)&&!(typeof p.rightYTitle==='string'||Array.isArray(p.rightYTitle)&&p.rightYTitle.every(t=>typeof t==='string')))
    error('右 Y 轴标题需要文字或文字数组');
  if(p.series.some(series=>!['left','right'].includes(series.yAxis)))error('请选择系列对应的左或右 Y 轴');
  const observed=new Set();
  const uncalibrated=new Set();
  for(const [index,row] of p.rows.entries()){
    const axis=measurementAxis(p,identity(row));
    observed.add(axis);
    if(hasYPixels(p.evidence?.[index])&&!p.axes[axis]?.calibrated)uncalibrated.add(axis);
  }
  if(observed.size!==2)error('左右 Y 轴各需要至少一个有观测数据的系列');
  for(const axis of uncalibrated)error('请先完成'+axisDisplayName(p,axis)+'的校准，以重新计算已取点记录');
}
const onlyKeys=(obj,keys)=>!!obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(key=>keys.includes(key));
function importSeriesAxisSpec(gt,percentAxes){
  const fail=()=>{throw Error('双 Y 轴 GT 需要共享 X 和系列编码，以及两个独立的 Y 轴数据表');};
  const [left,right]=gt.layer;
  if(!onlyKeys(gt,['$schema','title','data','encoding','layer','resolve','usermeta'])||
      gt.layer.length!==2||!onlyKeys(left,['mark'])||!onlyKeys(right,['data','mark','encoding'])||
      !onlyKeys(gt.resolve,['scale'])||!onlyKeys(gt.resolve.scale,['y'])||gt.resolve.scale.y!=='independent'||
      !onlyKeys(gt.encoding,['x','y','color','order'])||!onlyKeys(right.encoding,['y'])||
      !onlyKeys(gt.usermeta??{},['x_labels']))fail();
  const {x,y,color,order}=gt.encoding,other=right.encoding.y;
  const type=markType(left.mark),smooth=smoothGT(left);
  if(!smooth&&gt.usermeta?.x_labels!==undefined)fail();
  if(!['line','point'].includes(type)||type!==markType(right.mark)||smooth!==smoothGT(right)||
      ![left.mark,right.mark].every(mark=>onlyKeys(mark,smooth?['type','interpolate']:
        type==='line'?['type','interpolate','point','order']:['type'])&&
        (smooth||mark.interpolate===undefined||mark.interpolate==='linear'))||
      !x||(x.field!=='x'&&!(x.field==='x_id'&&(nominalType(x.type)&&type==='line'||smooth&&x.type==='quantitative')))||
      !(type==='point'?['quantitative','temporal'].includes(x.type):x.type==='quantitative'||nominalType(x.type)||smooth&&x.type==='temporal')||
      !onlyKeys(color,['field','type','sort','legend'])||!['series','series_id'].includes(color.field)||
      color.type!=='nominal'||color.sort!=null||
      order&&(type!=='line'||smooth||!onlyKeys(order,['field','type'])||order.field!=='path_order'||order.type!=='quantitative'))fail();
  const leftAxis=readDualY(y,'y',percentAxes,fail),rightAxis=readDualY(other,'r',percentAxes,fail);
  const sides=new Map(),rows=[];
  const fields=['x','y','series',...(color.field==='series_id'?['series_id']:[]),
    ...(x.field==='x_id'?['x_id']:[]),...(order?['path_order']:[])];
  for(const [data,side] of [[gt.data,'left'],[right.data,'right']]){
    if(!onlyKeys(data,['values'])||!Array.isArray(data.values)||!data.values.length)fail();
    for(const row of data.values){
      if(!onlyKeys(row,fields)||typeof row.series!=='string'||!present(row.series)||!finite(row.y)||
        typeof row[color.field]!=='string'||!present(row[color.field])||
        sides.has(row[color.field])&&sides.get(row[color.field]).side!==side||
        sides.has(row[color.field])&&sides.get(row[color.field]).name!==row.series)fail();
      sides.set(row[color.field],{side,name:row.series});
      rows.push(row);
    }
  }
  // The shared importer can validate observations and path order without forcing
  // the right-hand data through the left-hand scale (notably a log scale).
  const flat={...(present(gt.title)?{title:gt.title}:{}),mark:left.mark,data:{values:rows},
    encoding:{...gt.encoding,y:{field:'y',type:'quantitative'}},...(gt.usermeta?{usermeta:gt.usermeta}:{})};
  const p=smooth?importSmoothSpec(flat,percentAxes):baseImport(flat,undefined,percentAxes);
  if(!supportsSeriesAxes(p)||p.series.length!==sides.size)fail();
  const assignments=[...sides.values()];
  p.series.forEach((series,i)=>series.yAxis=assignments[i].side);
  p.dualYAxis=true;
  p.axes.y=leftAxis;p.axes.r=rightAxis;
  p.axes.x.reverse=!!x.scale?.reverse;
  p.yTitle=y.title??y.axis?.title??'';p.rightYTitle=other.title??other.axis?.title??'';
  const errors=validate(p).filter(issue=>issue.severity==='error');
  if(errors.length)throw Error(errors.map(issue=>issue.message).join('\n'));
  return p;
}

function markType(mark){return typeof mark==='string'?mark:mark?.type;}

function measurePieSectors(center,boundaries,apportion=true){
  if(!boundaries.length)return [];
  const turn=2*Math.PI,epsilon=1e-10;
  const angle=point=>{
    const dx=point?.x-center?.x,dy=point?.y-center?.y;
    if(!finite(dx)||!finite(dy)||(!dx&&!dy))throw Error('请点击与圆心分开的扇区分界点');
    // In image coordinates positive Y points down, so atan2 increases clockwise.
    return Math.atan2(dy,dx);
  };
  const start=angle(boundaries[0]),offsets=[0];
  for(const point of boundaries.slice(1)){
    const difference=angle(point)-start;
    const offset=difference<0?difference+turn:difference;
    if(offset<=offsets.at(-1)+epsilon||offset>=turn-epsilon){
      throw Error('请从第一条分界线起沿顺时针点一圈，每条分界线只点一次');
    }
    offsets.push(offset);
  }
  const spans=offsets.map((offset,i)=>(offsets[i+1]??turn)-offset);
  const values=apportion?percentageParts(spans):
    spans.map(span=>quantizeMeasurement(span/turn*100,{percent:true}));
  return spans.map((span,i)=>({degrees:span*180/Math.PI,value:values[i]}));
}

function validateArea(p,issue,times){
  const multi=!p.kind.endsWith('_1'),stacked=isAreaStack(p),nominal=isNominalArea(p);
  const ranks=new Map(p.series.map((s,i)=>[s.key,stackRank(s,i)]));
  if(nominal){
    const names=p.categoryObjects.map(c=>c.name);
    if(names.some(name=>typeof name!=='string'||!name.trim())||!p._areaLinePart&&new Set(names).size!==names.length){
      issue('error','Nominal 面积图的类别位置须使用非空且唯一的文字标签');
    }
  }
  if(!multi&&p.series.length!==1)issue('error','单系列面积图只允许一个系列');
  if(multi&&(p.series.some(s=>typeof s.name!=='string'||!s.name.trim())||
      new Set(p.series.map(s=>s.name)).size!==p.series.length)){
    issue('error','面积图系列名称必须非空且唯一');
  }
  if(stacked&&p.series.some((s,i)=>{
    const rank=ranks.get(s.key);
    return !Number.isSafeInteger(rank)||rank<0||i>0&&rank<=ranks.get(p.series[i-1].key);
  }))issue('error','堆叠顺序须为从底层到顶层递增的非负整数');
  const bySeries=new Map(),byX=new Map();
  p.rows.forEach((r,i)=>{
    const prefix=`第 ${i+1} 行：`;
    for(const field of nominal||times?['y','baseline']:['x','y','baseline']){
      if(!finite(r[field]))issue('error',prefix+field+' 必须是有限数字');
      else if(p.axes[field==='x'?'x':'y'].type==='log'&&r[field]<=0)issue('error',prefix+field+' 在对数轴上必须大于零');
    }
    if(stacked&&finite(r.y)&&finite(r.baseline)&&r.y<r.baseline)issue('error',prefix+'上边界 y 不能小于下边界 baseline');
    const id=identity(r);
    if(!bySeries.has(id))bySeries.set(id,[]);
    const x=nominal?categoryIdentity(r):times?times.get(r)?.time:r.x;
    bySeries.get(id).push(x);
    if(stacked&&(nominal||finite(x))&&finite(r.y)&&finite(r.baseline)){
      if(!byX.has(x))byX.set(x,new Map());
      byX.get(x).set(ranks.get(id),r);
    }
  });
  if(multi&&bySeries.size<2)issue('warning','当前只有一个系列，请确认面积图子类型');
  if([...bySeries.values()].some(xs=>new Set(nominal?xs:xs.filter(finite)).size<2)){
    issue('warning',nominal?'部分系列不足两个类别，无法显示有宽度的面积':'部分系列不足两个不同的 X，无法显示有宽度的面积');
  }
  if([...bySeries.values()].some(xs=>xs.length!==new Set(xs).size)){
    if(nominal)issue('error','每个类别和系列只允许一条面积边界记录');
    else issue('warning','同一系列存在重复 X，请核对边界取样顺序');
  }
  if(stacked&&p.series.slice(1).some((s,i)=>{
    const lower=ranks.get(p.series[i].key),upper=ranks.get(s.key);
    return [...byX.values()].some(layers=>{
      const y=layers.get(lower)?.y,baseline=layers.get(upper)?.baseline;
      return finite(y)&&finite(baseline)&&Math.abs(y-baseline)>1e-8*Math.max(1,Math.abs(y),Math.abs(baseline));
    });
  }))issue('warning','部分堆叠层在共同 X 处的相邻边界未对齐，请核对原图或堆叠顺序');
}

function makeAreaSpec(p,observation=row=>row){
  const stacked=isAreaStack(p),multi=!p.kind.endsWith('_1'),nominal=isNominalArea(p);
  const xField=categoryField(p);
  const ranks=new Map(p.series.map((s,i)=>[s.key,stackRank(s,i)]));
  const times=smoothTimeAxis(p)?smoothTimeProjection(p):null;
  let rows=p.rows;
  if(times)rows=[...rows].sort((a,b)=>times.get(a).time-times.get(b).time||
    (stacked?ranks.get(identity(a))-ranks.get(identity(b)):0));
  if(nominal){
    const positions=new Map(p.categoryObjects.map((c,i)=>[c.key,i]));
    rows=[...rows].sort((a,b)=>positions.get(categoryIdentity(a))-positions.get(categoryIdentity(b))||
      (stacked?ranks.get(identity(a))-ranks.get(identity(b)):0));
  }
  const values=rows.map(r=>observation({[xField]:times?times.get(r).label:r[xField],y:r.y,baseline:r.baseline,
    ...(multi?{series:r.series}:{}),...(stacked?{stack_order:ranks.get(identity(r))}:{})},r));
  // Vega-Lite uses order for path sorting. Equal ranks within a series therefore need X-ordered input.
  if(stacked&&!nominal&&!times)values.sort((a,b)=>a.x-b.x||a.stack_order-b.stack_order);
  const encoding={};
  for(const axis of ['x','y']){
    const title=p[axis+'Title'];
    if(axis==='x'&&nominal){
      encoding.x={field:xField,type:'nominal',sort:null,...(present(title)?{title:copy(title)}:{})};
      continue;
    }
    const def=encoding[axis]={field:axis,type:axis==='x'&&times?'temporal':'quantitative'};
    if(present(title))def.title=copy(title);
    const {type,reverse:importedReverse,calibrated,p1,p2,v1,v2}=p.axes[axis];
    // Calibration takes precedence over the axis direction from an imported GT.
    const slope=(v2-v1)/(p2-p1);
    const reverse=calibrated?(axis==='x'?slope<0:slope>0):importedReverse;
    if(type==='log'||reverse)def.scale={...(type==='log'?logScale(p.axes[axis]):{}),...(reverse?{reverse:true}:{})};
  }
  encoding.y.stack=null;
  encoding.y2={field:'baseline'};
  if(multi)encoding.color={field:'series',type:'nominal',sort:null};
  if(stacked)encoding.order={field:'stack_order',type:'quantitative'};
  return {...(present(p.title)?{title:copy(p.title)}:{}),data:{values},
    mark:{type:'area',...(isSmoothArea(p)?{interpolate:'monotone'}:{})},encoding};
}

function importAreaSpec(s){
  if(['transform','layer','concat','hconcat','vconcat','facet','repeat'].some(k=>k in s)){
    throw Error('面积图 GT 只支持直接记录上下边界的单图');
  }
  const smooth=s.mark?.interpolate==='monotone';
  if(typeof s.mark==='object'&&Object.keys(s.mark).some(k=>k!=='type'&&!(smooth&&k==='interpolate')))
    throw Error('面积图 GT 仅支持 area 标记及可选的 monotone 插值');
  const enc=s.encoding;
  if(!enc||typeof enc!=='object'||Array.isArray(enc))throw Error('面积图 GT 缺少 encoding 对象');
  const stacked='order' in enc,multi='color' in enc,nominal=enc.x?.type==='nominal';
  const xField=nominal?'category':'x';
  const channels=['x','y','y2',...(multi?['color']:[]),...(stacked?['order']:[])];
  const matches=(def,fields,optional=[])=>def&&Object.keys(def).every(k=>k in fields||optional.includes(k))&&
    Object.entries(fields).every(([k,v])=>def[k]===v);
  if(Object.keys(enc).some(k=>!channels.includes(k))||
      !(nominal?matches(enc.x,{field:xField,type:'nominal',sort:null},['title']):
        matches(enc.x,{field:xField,type:enc.x?.type==='temporal'?'temporal':'quantitative'},['title','scale']))||
      !matches(enc.y,{field:'y',type:'quantitative',stack:null},['title','scale'])||
      !matches(enc.y2,{field:'baseline'})||
      multi&&!matches(enc.color,{field:'series',type:'nominal',sort:null})||
      stacked&&(!multi||!matches(enc.order,{field:'stack_order',type:'quantitative'},['sort'])||
        enc.order.sort!==undefined&&enc.order.sort!=='ascending')){
    throw Error('面积图 GT 须使用数值或时间 x，或 Nominal category，并绑定 y、y2=baseline、y.stack=null；多系列绑定 series，堆叠顺序绑定 stack_order');
  }
  const p=defaultProject((smooth?'area_smooth_':'area_')+(stacked?'stack':multi?'n':'1'));
  p.xType=enc.x.type;
  p.title=s.title??'';
  for(const axis of ['x','y']){
    const def=enc[axis],scale=def.scale??{};
    if(Object.keys(scale).some(k=>!['type','base','reverse'].includes(k))||def.type==='temporal'&&scale.type==='log'||
        !['linear','log'].includes(scale.type??'linear')||typeof (scale.reverse??false)!=='boolean'){
      throw Error('面积图时间轴仅支持线性刻度，数值轴支持线性或对数刻度');
    }
    p[axis+'Title']=def.title??'';
    p.axes[axis].type=scale.type??'linear';
    p.axes[axis].reverse=scale.reverse??false;
    restoreLogBase(p.axes[axis],scale);
    if(scale.type==='log')p.axes[axis].v1=1;
  }
  const series=new Map(),fields=[xField,'y','baseline',...(multi?['series']:[]),...(stacked?['stack_order']:[])];
  p.rows=s.data.values.map(r=>{
    if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!fields.includes(k))||
        multi&&(typeof r.series!=='string'||!r.series.trim())){
      throw Error('面积图数据行须使用 '+xField+'、y、baseline 及该子类型的系列字段');
    }
    const name=multi?r.series:'Series 1';
    if(!series.has(name))series.set(name,{key:newKey('series'),name,
      color:['#4263eb','#e8590c','#12b886','#ae3ec9'][series.size%4],...(stacked?{stackOrder:r.stack_order}:{})});
    const item=series.get(name);
    if(stacked&&(!Number.isSafeInteger(r.stack_order)||r.stack_order<0||item.stackOrder!==r.stack_order)){
      throw Error('同一系列的 stack_order 必须为一致的非负整数');
    }
    return {[xField]:p.xType==='temporal'?parseSmoothTime(r.x).label:r[xField],y:r.y,baseline:r.baseline,series:name,_seriesKey:item.key};
  });
  p.series=[...series.values()];
  if(stacked)p.series.sort((a,b)=>a.stackOrder-b.stackOrder);
  if(nominal){
    if(p.rows.some(r=>typeof r.category!=='string'||!r.category.trim()))throw Error('Nominal 面积图的 category 必须为非空字符串');
    ensureIdentities(p);
  }
  const errors=validate(p).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  return p;
}
// Histogram GT stores observed bins and statistic values directly.
const HISTOGRAM_FIELDS=['bin_start','bin_end','value'];
const HISTOGRAM_BOUNDARIES=['bin_start','bin_end'];
const HISTOGRAM_BOUNDARY_HANDLES=['bin_startPixel','bin_endPixel'];
const histogramBinAxis=p=>isHorizontal(p)?'y':'x';
const histogramFieldAxis=(p,field)=>field==='value'?measurementAxis(p):histogramBinAxis(p);
const histogramHandles=(p,field)=>field==='value'&&isHistogramStack(p)?
  ['valueStartPixel','valueEndPixel']:[field+'Pixel'];
const histogramHasEvidence=(p,field,e)=>histogramHandles(p,field).some(k=>e?.[k]);
const validHistogramRank=rank=>Number.isSafeInteger(rank)&&rank>=0;
const isHistogramSpec=s=>['x','y'].some(k=>{
  const def=s.encoding?.[k];
  return def?.bin==='binned'||def?.type==='quantitative'&&def.field==='bin_start'&&
    s.encoding?.[k+'2']?.field==='bin_end';
});

function validateHistogram(p,issue){
  const multi=!p.kind.endsWith('_1'),stacked=isHistogramStack(p);
  const names=p.series.map(s=>s.name),ranks=p.series.map(s=>s.stackOrder);
  if(multi&&(names.length<(stacked?1:2)||names.some(name=>typeof name!=='string'||!name.trim())||
      new Set(names).size!==names.length)){
    issue('error',stacked?'堆叠图须使用非空且唯一的系列名称':'多系列直方图至少需要两个非空且唯一的系列名称');
  }
  if(!multi&&names.length!==1)issue('error','单系列直方图只允许一个系列');
  if(stacked&&(ranks.some(rank=>!validHistogramRank(rank))||new Set(ranks).size!==ranks.length)){
    issue('error','各系列的 stack_order 必须是不同的非负整数');
  }
  const bySeries=new Map(p.series.map(s=>[s.key,[]])),uncalibrated=new Set();
  const binKeys=new Set(p.histogramBins?.map(bin=>bin.key)),observations=new Set();
  for(const [i,row] of p.rows.entries()){
    const prefix=`第 ${i+1} 行：`;
    const assigned=!stacked||!p.histogramBins||binKeys.has(row._histogramBin);
    if(stacked&&p.histogramBins){
      if(!assigned)issue('error',prefix+'请选择所属分箱');
      else{
        const observation=JSON.stringify([row._histogramBin,identity(row)]);
        if(observations.has(observation))issue('error',prefix+'同一分箱内不能重复记录同一系列');
        observations.add(observation);
      }
    }
    for(const field of HISTOGRAM_FIELDS){
      if(!assigned&&field!=='value')continue;
      if(!finite(row[field]))issue('error',prefix+field+' 必须是有限数字');
      const axis=histogramFieldAxis(p,field);
      if(p.axes[axis].type==='log'&&finite(row[field])&&row[field]<=0&&!(stacked&&field==='value'&&row[field]===0))
        issue('error',prefix+field+' 在对数轴上必须大于零');
      if((!row._histogramBin||field==='value')&&!p.axes[axis].calibrated&&histogramHasEvidence(p,field,p.evidence?.[i])){
        uncalibrated.add(axis);
      }
    }
    if(finite(row.bin_start)&&finite(row.bin_end)&&row.bin_end<=row.bin_start){
      issue('error',prefix+'bin_end 必须大于 bin_start，请复核分箱或手填原始边界');
    }
    if(stacked&&finite(row.value)&&row.value<0)issue('error',prefix+'堆叠段 value 不能为负数');
    bySeries.get(identity(row)).push(row);
  }
  if(stacked){
    const binAxis=histogramBinAxis(p),used=new Set(p.rows.map(row=>row._histogramBin));
    if(!p.axes[binAxis].calibrated&&p.histogramBins?.some(bin=>used.has(bin.key)&&
        ['bin_start','bin_end'].some(field=>histogramHasEvidence(p,field,bin.evidence))))uncalibrated.add(binAxis);
    if(histogramBinsOverlap(p.rows,true)||histogramBinsOverlap(p.histogramBins??[])){
      issue('error','堆叠分箱边界不一致或有重叠');
    }
  }
  for(const axis of uncalibrated)issue('error',`${axis.toUpperCase()} 轴上的测量记录需要重新校准或手动填写`);
  for(const {key,name} of p.series){
    const rows=bySeries.get(key);
    if(multi&&!stacked&&!rows.length)issue('error',`系列「${name}」缺少分箱记录`);
    if(histogramBinsOverlap(rows)){
      issue('error',`系列「${name}」的分箱边界有重叠或重复记录`);
    }
  }
  validateAxes(p,issue);
}

const completeHistogramBin=bin=>finite(bin?.bin_start)&&finite(bin.bin_end)&&bin.bin_end>bin.bin_start;
const sameHistogramBin=(a,b)=>a.bin_start===b.bin_start&&a.bin_end===b.bin_end;
function newHistogramBin({bin_start=null,bin_end=null}={}){
  return {key:newKey('histogram-bin'),bin_start,bin_end,evidence:{}};
}

function restoreHistogramBins(p){
  if(!isHistogramStack(p))return p;
  const bins=p.histogramBins??=[],created=new Map();
  const boundsKey=bin=>JSON.stringify([bin.bin_start??null,bin.bin_end??null]);
  const known=new Map(bins.map(bin=>[boundsKey(bin),bin]));
  const byKey=new Map(bins.map(bin=>[bin.key,bin]));
  for(const [i,row] of p.rows.entries()){
    if(row._histogramBin){
      const bin=byKey.get(row._histogramBin);
      if(bin)Object.assign(row,{bin_start:bin.bin_start,bin_end:bin.bin_end});
      continue;
    }
    if(!HISTOGRAM_BOUNDARIES.some(field=>present(row[field])))continue;
    const hash=boundsKey(row);
    let bin=known.get(hash);
    if(!bin){
      bin=newHistogramBin(row);
      bins.push(bin);
      known.set(hash,bin);
      created.set(bin,[]);
    }
    row._histogramBin=bin.key;
    created.get(bin)?.push(p.evidence?.[i]);
  }
  const axis=histogramBinAxis(p);
  for(const [bin,records] of created){
    for(const handle of HISTOGRAM_BOUNDARY_HANDLES){
      const point=records[0]?.[handle];
      if(point&&records.every(record=>record?.[handle]?.[axis]===point[axis]))bin.evidence[handle]=point;
    }
  }
  if(created.size===bins.length)bins.sort((a,b)=>a.bin_start-b.bin_start);
  const run=p.histogramRun;
  if(run?.stacked&&!run.phase){
    run.phase=run.step<run.count?'bounds':'segment';
    if(run.phase==='bounds')run.series=[];
    if(run.phase==='segment'){
      run.step-=run.count;
      for(const key of ['pending','skipped']){
        run[key]=Object.fromEntries(Object.entries(run[key]).map(([step,value])=>[Number(step)-run.count,value]));
      }
    }
  }
  return p;
}

function histogramBinsOverlap(bins,shared=false){
  const ordered=bins.filter(completeHistogramBin).sort((a,b)=>a.bin_start-b.bin_start||a.bin_end-b.bin_end);
  return ordered.some((bin,i)=>i>0&&bin.bin_start<ordered[i-1].bin_end&&
    !(shared&&sameHistogramBin(bin,ordered[i-1])));
}

function histogramEncoding(p){
  const bin=histogramBinAxis(p),value=valueAxis(p),stacked=isHistogramStack(p),multi=!p.kind.endsWith('_1');
  const axis=(channel,field)=>{
    const title=p[channel+'Title'];
    const cal=p.axes[channel];
    return {field,type:'quantitative',...(field==='bin_start'?{bin:'binned'}:{}),
      ...(cal.type==='log'?{scale:logScale(cal)}:{}),
      ...(present(title)||title===null?{title:copy(title)}:{})};
  };
  return {
    [bin]:axis(bin,'bin_start'),[bin+'2']:{field:'bin_end'},
    [value]:{...axis(value,'value'),...(multi?{stack:stacked?'zero':null}:{})},
    ...(multi?{color:{field:'series',type:'nominal',sort:null}}:{}),
    ...(stacked?{order:{field:'stack_order',type:'quantitative'}}:{})
  };
}

function makeHistogramSpec(p,observation=row=>row){
  const ranks=new Map(p.series.map(s=>[s.key,s.stackOrder]));
  const values=p.rows.map(r=>observation({bin_start:r.bin_start,bin_end:r.bin_end,value:r.value,
    ...(isHistogramStack(p)?{stack_order:ranks.get(identity(r))}:{}),
    ...(!p.kind.endsWith('_1')?{series:r.series}:{})},r));
  return {...(present(p.title)?{title:copy(p.title)}:{}),data:{values},mark:{type:'bar'},encoding:histogramEncoding(p)};
}

function importHistogramSpec(s){
  const matchesKeys=(record,keys)=>record&&typeof record==='object'&&!Array.isArray(record)&&
    Object.keys(record).length===keys.length&&keys.every(key=>Object.hasOwn(record,key));
  if(Object.keys(s).some(k=>!['title','data','mark','encoding','$schema'].includes(k))||
      !matchesKeys(s.data,['values'])||!matchesKeys(s.mark,['type'])){
    throw Error('直方图 GT 仅支持预分箱的单个 bar 标记和内联分箱数据');
  }
  const enc=s.encoding,bin=enc.x?.field==='bin_start'?'x':'y',value=bin==='x'?'y':'x';
  const stacked=enc[value]?.stack==='zero',multi=Object.hasOwn(enc,'color');
  const p=defaultProject('histogram_'+(bin==='x'?'v':'h')+(stacked?'_stack':multi?'_n':'_1'));
  p.title=s.title??'';
  p.xTitle=Object.hasOwn(enc.x??{},'title')?enc.x.title:'';
  p.yTitle=Object.hasOwn(enc.y??{},'title')?enc.y.title:'';
  const expected=histogramEncoding(p);
  for(const axis of ['x','y']){
    const scale=enc[axis]?.scale;
    if(scale?.type==='log'&&onlyKeys(scale,['type','base'])){
      restoreLogBase(p.axes[axis],scale);
      p.axes[axis].type='log';
      delete enc[axis].scale;
    }
  }
  if(!matchesKeys(enc,Object.keys(expected))||Object.entries(expected).some(([channel,def])=>
    !matchesKeys(enc[channel],Object.keys(def))||Object.keys(def).some(k=>k!=='title'&&enc[channel][k]!==def[k]))){
    throw Error('直方图 GT 编码不符合 bin_start / bin_end / value 规范');
  }
  const fields=[...HISTOGRAM_FIELDS,...(multi?['series']:[]),...(stacked?['stack_order']:[])],byName=new Map();
  p.series=[];
  p.rows=s.data.values.map((row,i)=>{
    if(!matchesKeys(row,fields)||multi&&(typeof row.series!=='string'||!row.series.trim())){
      throw Error(`第 ${i+1} 行：直方图字段应为 ${fields.join('、')}`);
    }
    const name=multi?row.series:'Series 1';
    if(!byName.has(name)){
      const series=addObject(p,'series',name);
      if(stacked)series.stackOrder=row.stack_order;
      byName.set(name,series);
    }
    const series=byName.get(name);
    if(stacked&&(!validHistogramRank(row.stack_order)||row.stack_order!==series.stackOrder)){
      throw Error(`第 ${i+1} 行：同一系列的 stack_order 必须是相同的非负整数`);
    }
    const {bin_start,bin_end,value}=row;
    return {bin_start,bin_end,value,series:name,_seriesKey:series.key};
  });
  if(stacked)p.series.sort((a,b)=>a.stackOrder-b.stackOrder);
  const errors=validate(p).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  return restoreHistogramBins(p);
}

function multiRingPieGT(spec){
  return markType(spec?.mark)==='arc'&&['nominal','ordinal'].includes(spec.encoding?.radius?.type);
}
const pieObservationKey=(series,category)=>JSON.stringify([series,category]);
const pieRingRows=(p,key)=>p.rows.filter(row=>row._seriesKey===key);
const activePieRing=p=>p.series.find(ring=>ring.key===p.activePieRing)??p.series[0];
function tableRowIndices(p){
  if(isBox(p)&&p.boxGrid){
    const cats=new Map(p.categoryObjects.map((o,i)=>[o.key,i])),series=new Map(p.series.map((o,i)=>[o.key,i]));
    const order=p.rows.map(row=>cats.get(categoryIdentity(row))*series.size+series.get(identity(row)));
    return p.rows.map((_,i)=>i).sort((a,b)=>order[a]-order[b]);
  }
  const ring=isMultiRingPie(p)?activePieRing(p):null;
  return p.rows.flatMap((row,i)=>!ring||row._seriesKey===ring.key?[i]:[]);
}
const multiRingObservations=p=>p.series.flatMap(ring=>pieRingRows(p,ring.key).filter(row=>!row._pieAbsent));

function fillPieRingRows(p,absent=false){
  const existing=new Set(p.rows.map(row=>pieObservationKey(row._seriesKey,row._categoryKey)));
  for(const ring of p.series)for(const category of p.categoryObjects){
    if(existing.has(pieObservationKey(ring.key,category.key)))continue;
    p.rows.push({series:ring.name,_seriesKey:ring.key,category:category.name,_categoryKey:category.key,
      value:null,...(absent?{_pieAbsent:true}:{})});
    if(p.evidence)p.evidence[p.rows.length-1]={role:'transcribed',source:'manual_entry'};
  }
}

function validateMultiRingPie(p){
  const issues=[];
  const error=message=>issues.push({severity:'error',message});
  const namesValid=names=>names.every(name=>typeof name==='string'&&name.trim())&&unique(names).length===names.length;
  if(p.series.length<2)error('多环饼图至少需要两个环');
  if(!namesValid(p.series.map(ring=>ring.name)))error('环名称必须非空且唯一');
  if(!namesValid(p.categoryObjects.map(category=>category.name)))error('共享类别名称必须非空且唯一');
  for(const ring of p.series){
    const all=pieRingRows(p,ring.key),rows=all.filter(row=>!row._pieAbsent);
    if(all.length!==p.categoryObjects.length||new Set(all.map(row=>row._categoryKey)).size!==p.categoryObjects.length)
      error(`环「${ring.name}」必须为每个共享类别保留唯一的标注状态`);
    if(!rows.length){
      error(`环「${ring.name}」至少需要一个有效类别`);
      continue;
    }
    if(rows.every(row=>finite(row.value))&&!finite(rows.reduce((sum,row)=>sum+row.value,0)))
      error(`环「${ring.name}」的数值总和必须有限`);
    issues.push(...validateStat({...p,kind:'pie',rows}).map(issue=>({
      ...issue,message:`环「${ring.name}」${issue.message}`
    })));
  }
  return issues;
}

function renderMultiRingPie(spec,p){
  const {theta,radius,color}=spec.encoding;
  const {format,title,field}=theta;
  delete theta.format;
  // Vega-Lite stacks theta by radius. Explicit band endpoints keep each ring in its own radial interval.
  spec.encoding.radius={...radius,bandPosition:1,scale:{
    type:'band',paddingInner:.035,paddingOuter:0,range:[p?.donut?28:0,{expr:'min(width,height)/2'}]
  }};
  spec.encoding.radius2={field:radius.field,bandPosition:0};
  spec.data.values.forEach((row,index)=>row._sectorOrder=index);
  spec.encoding.order={field:'_sectorOrder',type:'quantitative',sort:'ascending'};
  spec.encoding.tooltip=[
    {field:radius.field,type:'nominal',title:'环'},
    {field:color.field,type:'nominal',title:color.title??'类别'},
    {field,type:'quantitative',title:title??'数值',...(format?{format}:{})}
  ];
  return spec;
}

function emptyBox(category){return {category,...Object.fromEntries(BOX_FIELDS.map(k=>[k,null])),outliers:[]};}
function boxPending(row){
  return row.mean==null&&!row.samples?.length&&!row.outliers?.length&&BOX_FIELDS.every(k=>row[k]==null);
}
function skipBox(p,row){
  return row._boxAbsent||p.boxGrid&&boxPending(row);
}
function boxObservations(p){
  return p.rows.filter(row=>!skipBox(p,row));
}
function fillBoxRows(p){
  const key=(category,series)=>JSON.stringify([category,groupedBox(p)?series:null]);
  const existing=new Set(p.rows.map(row=>key(categoryIdentity(row),identity(row))));
  const series=groupedBox(p)?p.series:p.series.slice(0,1);
  p.evidence??=[];
  for(const c of p.categoryObjects)for(const s of series){
    if(existing.has(key(c.key,s.key)))continue;
    p.evidence[p.rows.length]={};
    p.rows.push({...emptyBox(c.name),_categoryKey:c.key,_seriesKey:s.key,series:s.name});
  }
}
function validateStat(p){
  const issues=[],issue=(severity,message)=>issues.push({severity,message});
  const text=v=>typeof v==='string'||Array.isArray(v)&&v.length>0&&v.every(x=>typeof x==='string');
  for(const k of ['title','xTitle','yTitle','valueTitle','valueFormat'])if(present(p[k])&&!text(p[k]))issue('error',k+' 需要文字');
  if(isPie(p)&&!['percent','absolute'].includes(p.valueMode))issue('error','请选择百分比或绝对数值模式');
  const seen=new Set();
  if(isBox(p)&&!boxObservations(p).length)issue('error','请至少填写一个箱体的五数统计');
  p.rows.forEach((r,i)=>{
    if(isBox(p)&&skipBox(p,r))return;
    const prefix=`第 ${i+1} 行：`;
    if(typeof r.category!=='string'||!r.category.trim())issue('error',prefix+'类别不能为空');
    const key=groupedBox(p)?JSON.stringify([categoryIdentity(r),identity(r)]):r.category;
    if(groupedBox(p)&&(typeof r.series!=='string'||!r.series.trim()))issue('error',prefix+'系列不能为空');
    if(seen.has(key))issue('error',prefix+(groupedBox(p)?'同一类别和系列只能有一个箱体':'类别重复，请核对'));
    seen.add(key);
    for(const k of isPie(p)?['value']:BOX_FIELDS)if(!finite(r[k]))issue('error',prefix+k+' 必须是有限数字');
    if(isPie(p)){if(finite(r.value)&&r.value<0)issue('error',prefix+'饼图数值不能为负数');}
    else{
      if(r.mean!=null&&!finite(r.mean))issue('error',prefix+'mean 必须是有限数字');
      if(r.samples!==undefined&&(!Array.isArray(r.samples)||!r.samples.every(finite)))issue('error',prefix+'samples 必须是有限数字数组');
      if(!Array.isArray(r.outliers)||!r.outliers.every(finite))issue('error',prefix+'outliers 必须是有限数字数组');
      if(BOX_FIELDS.every(k=>finite(r[k]))&&BOX_FIELDS.some((k,j)=>j&&r[BOX_FIELDS[j-1]]>r[k]))issue('error',prefix+'必须满足 lower ≤ q1 ≤ median ≤ q3 ≤ upper');
      if(p.axes?.[valueAxis(p)]?.type==='log'&&[...BOX_FIELDS.map(k=>r[k]),...(Array.isArray(r.samples)?r.samples:[]),...(Array.isArray(r.outliers)?r.outliers:[])].some(v=>finite(v)&&v<=0))issue('error',prefix+'对数轴数值必须大于零');
    }
  });
  if(isPie(p)){
    const total=p.rows.reduce((n,r)=>n+r.value,0);
    if(finite(total)&&total<=0)issue('error','饼图至少需要一个正数值');
    if(p.valueMode==='percent'&&p.rows.every(r=>finite(r.value))&&Math.abs(total-100)>1e-8)issue('warning',`百分比总和为 ${total}，不等于 100；请核对原图，数据未被修改。`);
  }
  for(const a of requiredAxes(p))if(p.axes?.[a]?.calibrated)try{axisTransform(p.axes[a]);}catch(e){issue('error',a.toUpperCase()+' 轴：'+e.message);}
  return issues;
}
// Summary and outlier rows share the same projected identities. A sparse first
// category must not determine the series order for the rest of the chart.
function groupedBoxLayout(p){
  const dimension=(objects,getKey,prefix)=>{
    const used=new Set(p.rows.map(getKey)),items=objects.filter(o=>used.has(o.key));
    const ids=new Set(items.map(o=>o.name)).size<items.length;
    return new Map(items.map((o,i)=>[o.key,{index:i,id:ids?prefix+(i+1):undefined}]));
  };
  const cats=dimension(p.categoryObjects,categoryIdentity,'C'),series=dimension(p.series,identity,'S');
  const cat=r=>cats.get(categoryIdentity(r)),group=r=>series.get(identity(r));
  const rows=[...p.rows].sort((a,b)=>cat(a).index-cat(b).index||group(a).index-group(b).index);
  const category=cat(rows[0]).id?'category_id':'category',field=group(rows[0]).id?'series_id':'series';
  const names=p.series.filter(s=>series.has(s.key)).map(s=>series.get(s.key).id??s.name);
  const first=unique(rows.map(r=>group(r).id??r.series));
  const sort=names.some((name,i)=>name!==first[i])?names:null;
  const keys=r=>({category:r.category,...(cat(r).id?{category_id:cat(r).id}:{}),
    series:r.series,...(group(r).id?{series_id:group(r).id}:{})});
  return {rows,keys,category,series:{field,type:'nominal',sort}};
}

function makeStatSpec(p,observation=row=>row){
  if(isBox(p))p={...p,rows:boxObservations(p)};
  const multi=isMultiRingPie(p);
  const fields=multi?['category','value','series']:isPie(p)?['category','value']:['category',...BOX_FIELDS];
  const layout=groupedBox(p)?groupedBoxLayout(ensureIdentities(copy(p))):null;
  const rows=layout?.rows??(multi?multiRingObservations(p):p.rows);
  const keys=layout?.keys??(r=>({category:r.category}));
  const spec={data:{values:rows.map(r=>{
    const record={...keys(r),...Object.fromEntries(fields.slice(1).map(k=>[k,copy(r[k])]))};
    if(isBox(p)&&finite(r.mean))record.mean=r.mean;
    return observation(record,r);
  })}};
  if(present(p.title))spec.title=copy(p.title);
  if(isPie(p)){
    const metricTitle=pieMetricTitle(p.valueTitle);
    spec.mark={type:'arc'};
    spec.encoding={theta:{field:'value',type:'quantitative',...(multi?{stack:'normalize'}:{}),
      ...(present(metricTitle)?{title:copy(metricTitle)}:{})},
      ...(multi?{radius:{field:'series',type:'nominal',sort:null}}:{}),
      color:{field:'category',type:'nominal',...(present(p.pieColorTitle)?{title:copy(p.pieColorTitle)}:{})}};
  }else{
    const v=valueAxis(p),c=v==='x'?'y':'x',title=p[v+'Title'];
    const format=boxAxisFormat({format:p.valueFormat});
    const position={field:'lower',type:'quantitative',...(present(title)?{title:copy(title)}:{}),...(format?{axis:{format}}:{})};
    if(p.axes[v].type==='log')position.scale=logScale(p.axes[v]);
    spec.encoding={[c]:{field:layout?.category??'category',type:'nominal',sort:null,...(present(p[c+'Title'])?{title:copy(p[c+'Title'])}:{})}};
    if(layout){
      spec.encoding[c+'Offset']={...layout.series};
      spec.encoding.color=layout.series;
    }
    spec.layer=[
      {mark:{type:'rule'},encoding:{[v]:position,[v+'2']:{field:'upper'}}},
      {mark:{type:'bar'},encoding:{[v]:{field:'q1',type:'quantitative'},[v+'2']:{field:'q3'}}},
      {mark:{type:'tick'},encoding:{[v]:{field:'median',type:'quantitative'}}},
      {data:{values:rows.flatMap(r=>r.outliers.map((value,index)=>observation({...keys(r),value},r,index)))},mark:{type:'point'},encoding:{[v]:{field:'value',type:'quantitative'}}}
    ];
    const samples=rows.flatMap(r=>(r.samples??[]).map((sample,index)=>observation({...keys(r),sample},r,index)));
    if(samples.length)spec.layer.push({data:{values:samples},mark:{type:'point'},encoding:{[v]:{field:'sample',type:'quantitative'}}});
    if(rows.some(r=>finite(r.mean)))spec.layer.push({mark:{type:'point',shape:'cross'},encoding:{[v]:{field:'mean',type:'quantitative'}}});
  }
  return spec;
}
function importStatSpec(s){
  if(s.transform||s.concat||s.hconcat||s.vconcat||s.facet||s.repeat||s.usermeta?.semantic)throw Error('请使用内联数据的 Pie / 预计算 Box Plot Compact GT');
  const pie=markType(s.mark)==='arc',layers=s.layer||[],enc=s.encoding||{};
  const v=boxValueChannel(enc),horizontal=v==='x',c=horizontal?'y':'x';
  const multi=multiRingPieGT(s);
  const offset=!pie&&enc[c+'Offset'];
  const grouped=!!offset;
  const p=defaultProject(multi?'pie_multi_ring':pie?'pie':(horizontal?'boxplot_h':'boxplot_v')+(grouped?'_n':''));
  if(grouped&&(offset.type!=='nominal'||!['series','series_id'].includes(offset.field)||
      enc.color?.field!==offset.field||enc.color.type!=='nominal'||!['category','category_id'].includes(enc[c]?.field)))
    throw Error('多系列箱线图需要共用类别、系列偏移和系列颜色编码');
  const title=d=>d?.title??d?.axis?.title??'';
  const checkDef=d=>{if(!d||typeof d.field!=='string'||d.aggregate||d.bin||d.timeUnit||d.condition||d.datum!==undefined||d.value!==undefined||d.sort!=null)throw Error('只支持无统计变换和显式排序的字段映射');};
  let mapping;
  if(pie){
    if(s.layer||!enc.theta||!enc.color||Object.keys(enc).some(k=>!['theta','color',...(multi?['radius']:[])].includes(k)))
      throw Error('Pie 需要 theta 数值和 color 类别映射；多环饼图使用离散 radius');
    if(multi)checkDef(enc.radius);
    checkDef(enc.theta);checkDef(enc.color);
    if(enc.theta.type!=='quantitative'||!['nominal','ordinal'].includes(enc.color.type))throw Error('Pie 字段类型不正确');
    mapping={category:enc.color.field,value:enc.theta.field,...(multi?{series:enc.radius.field}:{})};
    p.valueTitle=pieMetricTitle(title(enc.theta));p.valueMode='absolute';p.donut=!!s.mark?.innerRadius;
    if(present(enc.color.title))p.pieColorTitle=copy(enc.color.title);
  }else if(layers.some(l=>markType(l.mark)==='point'&&Array.isArray(l.data?.values))){
    if(layers.some(l=>l.transform||l.layer)||layers.some(l=>l.data&&markType(l.mark)!=='point'))throw Error('独立离群点表必须直接绑定到点层');
    const points=layers.filter(l=>markType(l.mark)==='point'),rules=layers.filter(l=>markType(l.mark)==='rule'),
      bars=layers.filter(l=>markType(l.mark)==='bar'),ticks=layers.filter(l=>markType(l.mark)==='tick');
    if(bars.length!==1||!rules.length||!ticks.length||layers.length!==points.length+bars.length+rules.length+ticks.length)throw Error('箱线图缺少明确的五数统计或离群点映射');
    const limits=bars[0].encoding,q1=limits[v]?.field,q3=limits[v+'2']?.field;
    const ends=rules.map(l=>[l.encoding[v]?.field,l.encoding[v+'2']?.field]);
    const lower=ends.length===1?ends[0][0]:ends.find(pair=>pair[1]===q1)?.[0];
    const upper=ends.length===1?ends[0][1]:ends.find(pair=>pair[0]===q3)?.[1];
    const medians=ticks.map(l=>l.encoding[v]?.field).filter(field=>field!==lower&&field!==upper);
    if(medians.length!==1)throw Error('箱线图中位数映射不明确');
    mapping={category:enc[c]?.field,lower,q1,median:medians[0],q3,upper};
    const means=points.filter(l=>!l.data&&l.encoding?.[v]?.field==='mean');
    const samples=points.filter(l=>l.data&&l.encoding?.[v]?.field==='sample');
    const outliers=points.filter(l=>l.data&&l.encoding?.[v]?.field!=='sample');
    if(means.length>1||samples.length>1||outliers.length!==1||points.length!==means.length+samples.length+1)
      throw Error('箱线图点层映射不明确');
    if(grouped){
      if(mapping.category==='category_id')mapping.category_id='category_id';
      mapping.category='category';mapping.series='series';
      if(offset.field==='series_id')mapping.series_id='series_id';
    }
    const groupKey=(row,category)=>grouped?JSON.stringify([row[category],row[offset.field]]):row[category];
    const groups=new Map(s.data.values.map(r=>[groupKey(r,enc[c].field),{outliers:[]}]));
    for(const layer of [...outliers,...samples]){
      const category=(layer.encoding[c]??enc[c]).field,field=layer.encoding[v]?.field;
      if(!Array.isArray(layer.data.values)||!field)throw Error('箱线图散点表无效');
      for(const observation of layer.data.values){
        const group=groups.get(groupKey(observation,category));
        if(!group||!finite(observation[field]))throw Error('离群点或样本的类别、系列或数值无效');
        (group[field==='sample'?'samples':'outliers']??=[]).push(observation[field]);
      }
    }
    const pos=rules[0].encoding[v];
    p[v+'Title']=pos.axis?.title??title(pos);p[c+'Title']=title(enc[c]);p.valueFormat=boxAxisFormat(pos.axis)??'';
    p.axes[v].type=pos.scale?.type??'linear';
    restoreLogBase(p.axes[v],pos.scale);
    p.rows=s.data.values.map(r=>({...Object.fromEntries(Object.entries(mapping).map(([k,f])=>[k,r[f]])),...(means.length&&r.mean!=null?{mean:r.mean}:{}),...groups.get(groupKey(r,enc[c].field))}));
    if(grouped){
      const ids=unique(s.data.values.map(row=>row[offset.field]));
      const order=offset.sort??ids;
      if(!Array.isArray(order)||order.length!==ids.length||ids.some(id=>!present(id)||!order.includes(id)))
        throw Error('系列偏移顺序应覆盖所有已标注系列');
      p.series=order.map((id,i)=>({key:newKey('series'),legacy:id,name:s.data.values.find(r=>r[offset.field]===id).series,
        color:['#4263eb','#e8590c','#12b886','#ae3ec9'][i%4]}));
      const byId=new Map(p.series.map(s=>[s.legacy,s]));
      for(const row of p.rows){
        const series=byId.get(row[offset.field]);
        if(row.series!==series.name)throw Error('系列 ID 对应的标签冲突');
        row._seriesKey=series.key;
      }
    }
  }else{
    if(layers.length!==4||!['rule','bar','tick','point'].every((k,i)=>markType(layers[i].mark)===k)||!enc[c]||Object.keys(enc).some(k=>![c,v].includes(k)))throw Error('Box Plot 需要类别映射和 rule + bar + tick + point 四层');
    checkDef(enc[c]);
    const defs=layers.map(l=>({...enc,...l.encoding}));
    const pos=defs[0][v];checkDef(pos);
    if(pos.type!=='quantitative')throw Error('箱线图数值轴必须为 quantitative');
    mapping={category:enc[c].field,lower:pos.field,upper:defs[0][v+'2']?.field,q1:defs[1][v]?.field,q3:defs[1][v+'2']?.field,median:defs[2][v]?.field};
    for(const l of layers){if(l.data||l.layer||l.resolve||Object.keys(l.encoding||{}).some(k=>![v,v+'2'].includes(k)))throw Error('箱线图层只支持数值轴映射');for(const d of Object.values(l.encoding||{}))checkDef(d);}
    if(layers.slice(0,3).some(l=>l.transform))throw Error('五数统计量必须预先计算');
    const ts=layers[3].transform,flat=ts?.[0];
    if(!Array.isArray(ts)||ts.length>2||flat?.flatten?.length!==1||Object.keys(flat).some(k=>!['flatten','as'].includes(k)))throw Error('异常值图层需要单列 flatten');
    const output=flat.as?.[0]??flat.flatten[0];
    if(defs[3][v]?.field!==output||ts[1]&&ts[1].filter!==`isValid(datum.${output})`)throw Error('不支持该异常值过滤或字段映射');
    mapping.outliers=flat.flatten[0];p[v+'Title']=pos.axis?.title??title(pos);p[c+'Title']=title(enc[c]);p.valueFormat=boxAxisFormat(pos.axis)??'';
    const scale=pos.scale;
    if(scale?.type&&!['linear','log'].includes(scale.type))throw Error('仅支持线性和对数数值轴');
    restoreLogBase(p.axes[v],scale);
    p.axes[v].type=scale?.type??'linear';if(p.axes[v].type==='log')p.axes[v].v1=1;
  }
  if(Object.values(mapping).some(k=>typeof k!=='string'))throw Error('统计字段映射不完整');
  p.title=typeof s.title==='object'&&!Array.isArray(s.title)?s.title.text??'':s.title??'';
  if(!p.rows.length)p.rows=s.data.values.map(r=>Object.fromEntries(Object.entries(mapping).map(([k,f])=>[k,copy(r[f]===undefined?null:r[f])])));
  if(multi&&p.rows.some(r=>typeof r.series!=='string'||!r.series.trim()))
    throw Error('环名称必须非空且唯一');
  p.categories=multi||grouped?unique(p.rows.map(r=>r.category)):p.rows.map(r=>r.category);
  delete p.categoryObjects;
  ensureIdentities(p);
  if(multi)fillPieRingRows(p,true);
  const errors=validate(p).filter(i=>i.severity==='error');if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  return p;
}

// Composite projects share the same category/series objects, evidence and editors.
// Each role delegates scientific validation and path ordering to an existing chart.
function compositePart(p,role){
  const part=copy(p);part.series=part.series.filter(s=>s.role===role);
  const keys=new Set(part.series.map(s=>s.key));
  const selected=part.rows.map((row,index)=>({row,evidence:part.evidence?.[index]}))
    .filter(({row})=>keys.has(identity(row)));
  part.rows=selected.map(({row})=>row);
  part.evidence=selected.map(({evidence})=>evidence);
  part.kind=role==='bar'?(part.series.length>1?'barv_n':'barv_1'):(part.series.length>1?'line_n':'line_1');
  part.errorBars=role==='bar'&&!!p.errorBars;part.xType='ordinal';
  if(role==='line'){
    part.rows=part.rows.map(r=>{const row={...r,x:r.category,y:r.value};delete row.category;delete row.value;return row;});
    if(p.dualYAxis){part.axes.y=copy(p.axes.r);part.yTitle=p.rightYTitle;}
  }
  delete part.dualYAxis;
  return part;
}
function validateComposite(p){
  const issues=[],error=message=>issues.push({severity:'error',message});
  if(typeof p.dualYAxis!=='boolean')error('请选择共享或独立 Y 轴');
  if(p.dualYAxis&&!p.axes?.r){error('双 Y 轴缺少右轴校准配置');return issues;}
  if(p.rightYTitle!==undefined&&typeof p.rightYTitle!=='string'&&!(Array.isArray(p.rightYTitle)&&p.rightYTitle.every(v=>typeof v==='string')))error('右轴标题需要文字');
  for(const axis of requiredAxes(p))if(!['linear','log'].includes(p.axes?.[axis]?.type))error('复合数值轴只支持线性或对数');
  if(p.series.some(s=>!['bar','line'].includes(s.role)))error('每个系列必须选择柱或线');
  for(const role of ['bar','line']){
    const part=compositePart(p,role);
    if(!part.series.length){error('复合图至少需要一个'+(role==='bar'?'柱':'折线')+'系列');continue;}
    if(!part.rows.length){error((role==='bar'?'柱':'折线')+'系列至少需要一条记录');continue;}
    for(const issue of validate(part))issues.push({...issue,message:(role==='bar'?'柱：':'折线：')+issue.message});
  }
  for(const row of p.rows){
    const role=compositeRole(p,identity(row));
    if(role==='line'&&['lower','upper','start','end','stack_order'].some(k=>present(row[k])))error('折线记录不能包含柱误差或堆叠字段');
    if(role==='bar'&&present(row.path_order))error('柱记录不能包含折线路径顺序');
  }
  return issues;
}
function makeCompositeSpec(input,observation=row=>row){
  const p=ensureIdentities(copy(input)),errors=validateComposite(p).filter(i=>i.severity==='error');
  if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));
  const categories=p.categoryObjects.filter(c=>p.rows.some(r=>categoryIdentity(r)===c.key));
  const parts=Object.fromEntries(['bar','line'].map(role=>[role,compositePart(p,role)]));
  const ordered={bar:orderedRows(parts.bar),line:orderedRows(parts.line,true)};
  const seriesKeys=unique([...ordered.bar,...ordered.line].map(identity));
  const duplicateCategory=unique(categories.map(c=>c.name)).length!==categories.length;
  const duplicateSeries=p.legend&&unique(seriesKeys.map(k=>seriesName(p,k))).length!==seriesKeys.length;
  const categoryID=key=>'C'+(categories.findIndex(c=>c.key===key)+1);
  const seriesLabel=key=>p.legend?seriesName(p,key):'Series '+(seriesKeys.indexOf(key)+1);
  const seriesID=key=>'S'+(seriesKeys.indexOf(key)+1);
  const rows=['bar','line'].flatMap(role=>ordered[role].map(r=>{
    const row={category:categoryName(p,categoryIdentity(r)),...(duplicateCategory?{category_id:categoryID(categoryIdentity(r))}:{}),value:role==='bar'?r.value:r.y};
    for(const key of role==='bar'?['lower','upper']:['path_order'])if(present(r[key]))row[key]=r[key];
    row.series_role=role;row.series=seriesLabel(identity(r));if(duplicateSeries)row.series_id=seriesID(identity(r));return observation(row,r);
  }));
  const field=duplicateSeries?'series_id':'series';
  const x={field:duplicateCategory?'category_id':'category',type:'nominal',sort:null,...(present(p.xTitle)?{title:copy(p.xTitle)}:{})};
  const y=(axis,title)=>{const calibration=p.axes[axis],reverse=!!calibration.reverse||calibration.calibrated&&(calibration.v2-calibration.v1)/(calibration.p2-calibration.p1)>0;return {field:'value',type:'quantitative',...(present(title)?{title:copy(title)}:{}),...(calibration.type==='log'||reverse?{scale:{...(calibration.type==='log'?logScale(calibration):{}),...(reverse?{reverse:true}:{})}}:{})};};
  const color={field,type:'nominal',sort:null,...(!p.legend?{legend:null}:{})};
  const barKeys=seriesKeys.filter(key=>compositeRole(p,key)==='bar');
  const offset=barKeys.length>1?{field,type:'nominal',sort:null,scale:{domain:barKeys.map(key=>duplicateSeries?seriesID(key):seriesLabel(key))}}:null;
  const barRows=rows.filter(r=>r.series_role==='bar'),lineRows=rows.filter(r=>r.series_role==='line');
  const bars=[{mark:{type:'bar'},...(offset?{encoding:{xOffset:copy(offset)}}:{})}];
  if(rows.some(r=>r.series_role==='bar'&&present(r.lower)))bars.push({mark:{type:'errorbar'},encoding:orderEncoding({y:{field:'lower',type:'quantitative'},y2:{field:'upper'},...(offset?{xOffset:copy(offset)}:{})})});
  const lineGT=baseSpec(parts.line),lineMark=copy(lineGT.mark);
  const line={data:{values:lineRows},mark:lineMark};
  const overrides={};if(p.dualYAxis)overrides.y={...y('r',p.rightYTitle),scale:{...y('r',p.rightYTitle).scale,type:p.axes.r.type}};
  if(JSON.stringify(unique(rows.map(r=>r.category_id??r.category)))!==JSON.stringify(categories.map(c=>duplicateCategory?categoryID(c.key):c.name)))x.sort=categories.map(c=>duplicateCategory?categoryID(c.key):c.name);
  if(rows.some(r=>r.series_role==='line'&&present(r.path_order))){overrides.order={field:'path_order',type:'quantitative'};x.sort=categories.map(c=>duplicateCategory?categoryID(c.key):c.name);}
  if(Object.keys(overrides).length)line.encoding=orderEncoding(overrides);
  const out={...(present(p.title)?{title:copy(p.title)}:{}),data:{values:barRows},encoding:{x,y:y('y',p.yTitle),color}};
  if(p.dualYAxis){out.layer=[{layer:bars},line];out.resolve={scale:{y:'independent'}};}
  else out.layer=[...bars,line];
  return out;
}
function importCompositeSpec(input){
  const s=copy(input),allowed=new Set(['$schema','title','data','encoding','layer','resolve']);
  if(Object.keys(s).some(k=>!allowed.has(k))||!Array.isArray(s.data?.values)||!s.data.values.length||!Array.isArray(s.layer))throw Error('仅支持内联柱线复合精简 GT');
  const enc=s.encoding||{},lineNode=s.layer.find(l=>markType(l.mark)==='line');
  const separate=Array.isArray(lineNode?.data?.values);
  const rows=separate?[...s.data.values,...lineNode.data.values]:s.data.values;
  if(separate&&(s.data.values.some(r=>r.series_role!=='bar')||lineNode.data.values.some(r=>r.series_role!=='line')))throw Error('柱线层与数据角色不符');
  if(!['category','category_id','category_instance'].includes(enc.x?.field)||!['nominal','ordinal'].includes(enc.x?.type)||enc.y?.field!=='value'||enc.y?.type!=='quantitative'||!['series','series_id','series_instance'].includes(enc.color?.field))throw Error('复合图必须映射 category/value 和 series');
  if(Object.keys(enc).some(k=>!['x','y','color'].includes(k)))throw Error('复合图含不支持的共享编码');
  const dual=!!s.resolve;
  if(dual&&JSON.stringify(s.resolve)!==JSON.stringify({scale:{y:'independent'}}))throw Error('仅支持独立 Y 轴');
  const bars=[],lines=[];
  function visit(node,inheritedRole){
    if(Object.keys(node).some(k=>!['transform','layer','mark','encoding',...(separate&&node===lineNode?['data']:[])].includes(k)))throw Error('复合图层包含未知配置');
    let role=separate?(node===lineNode?'line':'bar'):inheritedRole;
    if(separate&&node.transform)throw Error('独立柱线表不能包含 transform');
    if(node.transform){const f=node.transform;if(f.length!==1||f[0].filter?.field!=='series_role'||!['bar','line'].includes(f[0].filter.equal)||Object.keys(f[0]).length!==1||Object.keys(f[0].filter).length!==2)throw Error('复合图只接受明确的 series_role 筛选');role=f[0].filter.equal;}
    if(node.layer){if(role!=='bar'||node.mark||node.encoding||!Array.isArray(node.layer))throw Error('仅柱和误差棒可共用嵌套轴');for(const child of node.layer)visit(child,role);return;}
    const type=markType(node.mark);if(role==='bar'&&['bar','rule','errorbar'].includes(type))bars.push(node);else if(role==='line'&&type==='line')lines.push(node);else throw Error('图层角色与标记不匹配');
    if(typeof node.mark==='object'&&Object.keys(node.mark).some(k=>!['type','point','order'].includes(k)))throw Error('请导入精简标记');
    const encoding=node.encoding||{},keys=Object.keys(encoding);
    if(keys.some(k=>!(role==='line'?['y','order']:type==='bar'?['xOffset']:['xOffset','y','y2']).includes(k)))throw Error('图层编码无法无损导入');
    if(type==='line'&&encoding.y&&encoding.y.field!=='value'||['rule','errorbar'].includes(type)&&(encoding.y?.field!=='lower'||encoding.y2?.field!=='upper'))throw Error('复合图数值映射不匹配');
  }
  for(const layer of s.layer)visit(layer);
  if(lines.length!==1||bars.filter(l=>markType(l.mark)==='bar').length!==1||bars.length>2)throw Error('需要一个柱层、一个折线层及可选误差层');
  const barLayer=bars.find(l=>markType(l.mark)==='bar');
  for(const def of [enc.x,enc.y,enc.color,...bars.flatMap(l=>Object.values(l.encoding||{})),...Object.values(lines[0].encoding||{})]){
    if(!def||Object.keys(def).some(k=>!['field','type','title','sort','scale','legend','axis'].includes(k))||def.axis?.labelExpr||def.legend?.labelExpr)throw Error('复合图包含不支持的编码属性');
    if(def.scale?.type&&!['linear','log'].includes(def.scale.type)||def.scale&&Object.keys(def.scale).some(k=>!['type','base','domain','reverse'].includes(k)))throw Error('复合图只支持线性和对数尺度');
    if(def.scale?.domain&&!bars.some(layer=>layer.encoding?.xOffset===def))throw Error('数值域不属于精简 GT');
  }
  if(enc.y.sort!=null||enc.color.sort!=null)throw Error('不支持值轴或系列排序');
  const seriesField=enc.color.field;
  const barIDs=unique(rows.filter(r=>r.series_role==='bar').map(r=>r[seriesField]));
  if(barIDs.length>1&&!barLayer.encoding?.xOffset)throw Error('多柱系列需明确分组 offset，不将重叠柱猜成分组');
  for(const layer of bars){
    const offset=layer.encoding?.xOffset;
    if(offset&&(offset.field!==seriesField||offset.type!=='nominal'||offset.sort!=null||offset.scale?.domain&&(offset.scale.domain.length!==barIDs.length||barIDs.some((key,i)=>offset.scale.domain[i]!==key))))throw Error('柱分组必须与系列身份一致');
  }
  const lineEncoding=lines[0].encoding||{};
  if(lineEncoding.order&&(lineEncoding.order.field!=='path_order'||lineEncoding.order.type!=='quantitative'))throw Error('折线顺序只绑定 path_order');
  if(lineEncoding.y&&!dual)throw Error('共享轴不接受单独的折线值轴覆盖');
  if(dual&&(s.layer.length!==2||!s.layer[0].layer||s.layer[1]!==lines[0]))throw Error('双轴需要柱与误差层共用左轴，折线独立右轴');
  const p=defaultProject('barline_n');p.rows=[];p.series=[];delete p.categoryObjects;p.categories=[];
  p.title=typeof s.title==='object'&&!Array.isArray(s.title)?s.title.text??'':s.title??'';
  p.xTitle=enc.x.title??'';p.yTitle=enc.y.title??'';p.rightYTitle=lines[0].encoding?.y?.title??p.yTitle;p.dualYAxis=dual;p.legend=enc.color.legend!==null;
  restoreLogBase(p.axes.y,enc.y.scale);
  restoreLogBase(p.axes.r,dual?lineEncoding.y?.scale:enc.y.scale);
  p.axes.y.type=enc.y.scale?.type??'linear';p.axes.y.reverse=!!enc.y.scale?.reverse;p.axes.r.reverse=!!lines[0].encoding?.y?.scale?.reverse;p.axes.r.type=lines[0].encoding?.y?.scale?.type??(dual?'linear':p.axes.y.type);
  const fields=new Set(['category','category_id','category_instance','value','lower','upper','path_order','series_role','series','series_id','series_instance']);
  const series=new Map();
  for(const r of rows){
    if(!r||Object.keys(r).some(k=>!fields.has(k))||!['bar','line'].includes(r.series_role))throw Error('复合图包含未知科学字段或角色');
    const key=r[enc.color.field];if(!present(key))throw Error('系列身份缺失');
    if(series.has(key)&&series.get(key).role!==r.series_role)throw Error('同一系列不能同时为柱和线');
    if(!series.has(key))series.set(key,{name:r.series??key,role:r.series_role,color:SERIES_COLORS[series.size%SERIES_COLORS.length]});
    p.rows.push({...r});
  }
  p.series=[...series.values()];ensureIdentities(p);
  // Identity restoration may rebuild series objects; role belongs to the stable object.
  for(const obj of p.series){const row=p.rows.find(r=>identity(r)===obj.key);obj.role=row.series_role;obj.yAxis=obj.role==='line'?'right':'left';}
  if(Array.isArray(enc.x.sort)){
    const keys=enc.x.sort;if(keys.length!==p.categoryObjects.length||new Set(keys).size!==keys.length)throw Error('类别顺序必须覆盖所有位置');
    const lookup=new Map(rows.map((r,i)=>[r[enc.x.field],categoryIdentity(p.rows[i])]));
    if(keys.some(k=>!lookup.has(k)))throw Error('类别顺序包含未知位置');p.categoryObjects.sort((a,b)=>keys.indexOf([...lookup].find(([,v])=>v===a.key)?.[0])-keys.indexOf([...lookup].find(([,v])=>v===b.key)?.[0]));
  }else if(enc.x.sort!=null)throw Error('不支持复合类别排序');
  for(const row of p.rows)delete row.series_role;
  p.errorBars=bars.some(l=>['rule','errorbar'].includes(markType(l.mark)));
  const errors=validate(p).filter(i=>i.severity==='error');if(errors.length)throw Error(errors.map(i=>i.message).join('\n'));return p;
}

function requiredAxes(p){if(isMosaic(p))return [];if(extendedStack(p)&&p.stackEntry.calibration==='ratio')return [];if(isForest(p))return [valueAxis(p)];if(isRadar(p))return [];if(isHeatmap(p))return heatmapAxes.filter(axis=>heatmapContinuous(p,axis));if(isBubble(p))return bubbleNumericAxes(p);if(isComposite(p))return p.dualYAxis?['y','r']:['y'];if(hasSeriesAxes(p))return isBar(p)||isNominalArea(p)||lineCategoryAxis(p)==='x'?['y','r']:['x','y','r'];if(isLine(p)||categoryScatter(p))return ['x','y'].filter(axis=>axis!==lineCategoryAxis(p));return isPie(p)?[]:isHistogram(p)?['x','y']:isBar(p)||isBox(p)||isViolin(p)?[valueAxis(p)]:isNominalArea(p)||!isArea(p)&&p.xType==='ordinal'?['y']:['x','y'];}

function percentStackCalibration(project,category){
  const axis=valueAxis(project);
  // Reading older projects still uses their recorded calibration until the category is measured again.
  if(usesPercentBarLength(project,category)){
    const bounds=project.percentStackBars?.[category],p1=bounds?.start?.[axis],p2=bounds?.end?.[axis];
    if(finite(p1)&&finite(p2)&&(axis==='x'?p2>p1:p2<p1))return {p1,p2,v1:0,v2:100,type:'linear'};
  }
  const calibration=project.axes[axis];
  return calibration.calibrated?calibration:null;
}

function percentStackMeasurement(project,row,evidence,numericAxis=false){
  const axis=valueAxis(project),calibration=numericAxis?project.axes[axis]:percentStackCalibration(project,categoryIdentity(row));
  const coordinate=(field,pixel)=>{
    if(!pixel)return row[field];
    if(!calibration||numericAxis&&!calibration.calibrated||!finite(pixel[axis]))return null;
    try{return pixelToValue(pixel[axis],calibration);}catch{return null;}
  };
  const start=coordinate('start',evidence?.startPixel),end=coordinate('end',evidence?.pixel);
  return {start,end,difference:finite(start)&&finite(end)?Math.abs(decimalDifference(end,start)):null};
}

const positiveHeight=value=>finite(value)&&value>0;
const percentStackHeightSelected=(project,category)=>project.percentStackCategoryHeights?.[category]?.selected===true;
const firstPercentStackHeightCategory=project=>project.categoryObjects.find(c=>percentStackHeightSelected(project,c.key))?.key;
function percentStackHeightSource(project,category,first){
  if(!percentStackHeightSelected(project,category))return null;
  return project.percentStackSharedHeight?first:category;
}
function percentStackHeightFromPoints(project,start,end){
  const axis=valueAxis(project),calibration=project.axes[axis];
  if(!calibration.calibrated||!finite(start?.[axis])||!finite(end?.[axis]))return null;
  try{
    const height=Math.abs(pixelToValue(end[axis],calibration)-pixelToValue(start[axis],calibration));
    return positiveHeight(height)?height:null;
  }catch{return null;}
}
function recordedPercentStackHeight(project,category){
  const record=project.percentStackCategoryHeights?.[category];
  if(positiveHeight(record?.value))return record.value;
  return percentStackHeightFromPoints(project,record?.startPixel,record?.endPixel);
}
function percentStackRatioInputs(project){
  const groups=new Map(),first=firstPercentStackHeightCategory(project);
  for(const [i,row] of project.rows.entries()){
    const category=categoryIdentity(row),evidence=project.evidence?.[i];
    const {start,end,difference}=percentStackMeasurement(project,row,evidence);
    if(!groups.has(category)){
      const source=percentStackHeightSource(project,category,first);
      const height=source===null?null:recordedPercentStackHeight(project,source);
      groups.set(category,{height,total:0,complete:true,automatic:false,rows:[]});
    }
    const group=groups.get(category);
    // Older projects can contain a height for an individual segment.
    const segment=group.height===null?(present(row.height)?row.height:difference):
      usesPercentBarLength(project,category)?percentStackMeasurement(project,row,evidence,true).difference:difference;
    if(validPercent(segment))group.total+=segment;
    else group.complete=false;
    const override=!!evidence?.valueOverride;
    if(!override)group.automatic=true;
    group.rows.push({row,start,end,difference,segment,override});
  }
  return groups;
}

const validPercentStackRatioTotal=group=>group.height!==null||group.complete&&positiveHeight(group.total);
function closedPercentStack(group){
  if(!group?.rows.length||group.rows.some(({start,end,override})=>override||!finite(start)||!finite(end)||end<start))
    return false;
  const segments=[...group.rows].sort((a,b)=>a.start-b.start||a.end-b.end);
  return segments[0].start===0&&segments.at(-1).end===100&&
    segments.every(({start},i)=>i===0||start===segments[i-1].end);
}

function syncPercentStackRatios(project,previous){
  const oldGroups=previous&&isPercentStack(previous)?percentStackRatioInputs(previous):new Map();
  const signature=group=>JSON.stringify([group.height,group.complete,group.rows.map(
    ({row,start,end,segment,override})=>[identity(row),start,end,segment,override])]);
  for(const [category,group] of percentStackRatioInputs(project)){
    const ratio=usesPercentStackRatio(project,category),oldRatio=previous&&usesPercentStackRatio(previous,category);
    const oldGroup=oldGroups.get(category);
    if(oldGroup&&ratio===oldRatio&&signature(group)===signature(oldGroup))continue;
    const divisor=group.height??group.total;
    let apportioned,precisionError=false;
    if(group.rows.every(({override})=>!override)){
      const wholeRatio=group.complete&&validPercentStackRatioTotal(group)&&
        (group.height===null||Math.abs(group.total-divisor)<=Number.EPSILON*8*divisor);
      if(ratio?wholeRatio:closedPercentStack(group)){
        try{apportioned=percentageParts(group.rows.map(({difference,segment})=>ratio?segment:difference));}
        catch{precisionError=true;}
      }
    }
    // A formerly complete bar can become partial after an edit or removal.
    if(!ratio&&!apportioned&&!precisionError&&(oldRatio||!closedPercentStack(oldGroup)))continue;
    for(const [i,{row,segment,difference,override}] of group.rows.entries()){
      if(!finite(row.difference))row.difference=finite(row.start)&&finite(row.end)?Math.abs(decimalDifference(row.end,row.start)):null;
      if(override)continue;
      if(apportioned||precisionError||ratio){
        row.value=apportioned?.[i]??(!precisionError&&validPercent(segment)&&validPercentStackRatioTotal(group)?
          quantizeMeasurement(segment/divisor*100,{percent:true}):null);
      }else if(finite(difference))row.value=quantizeMeasurement(difference,{percent:true});
    }
  }
}
function hasRows(p){
  if(isWaterfall(p))return p.rows.some(row=>finite(row.value)||finite(row.measuredEnd)||row.missing);
  if(p.layerPeer&&hasRows(p.layerPeer))return true;
  return p.rows.length>0||isViolin(p)&&Object.values(p.violin.stats).some(s=>Object.values(s.values).some(finite))||isMultiRingPie(p)&&!!(p.series.length||p.categoryObjects.length)||isArea(p)&&Object.values(p.areaModes??{}).some(mode=>mode.rows.length>0)||
    (isLine(p)||isScatterPoint(p))&&Object.values(p.lineModes??{}).some(mode=>mode.rows.length>0)||
    isPercentStack(p)&&Object.values(p.percentStackCategoryHeights??{}).some(record=>positiveHeight(record?.value)||record?.startPixel&&record.endPixel)||
    isHistogram(p)&&!!(p.histogramRun||p.histogramBins?.length)||
    isHeatmap(p)&&!!(p.heatmap.x.length||p.heatmap.y.length||p.heatmap.colorPoints.length);
}
const AREA_MODE_FIELDS=['rows','evidence','categoryObjects','series','axes','assist','title','xTitle','yTitle',
  'percentLabels','percentGuides','percentExact'];
const areaMode=p=>p.xType??'quantitative';
const areaModeData=p=>Object.fromEntries(AREA_MODE_FIELDS.map(k=>[k,p[k]]));
function switchAreaMode(p,next){
  const current=areaMode(p);
  if(current===next)return;
  p.areaModes??={};
  const active=p.areaModes[next]??{rows:[],evidence:[],categoryObjects:[],series:copy(p.series),axes:copy(p.axes),
    title:p.title,xTitle:p.xTitle,yTitle:p.yTitle};
  if(!p.areaModes[next]&&[current,next].includes('temporal'))active.axes.x=defaultProject(p.kind).axes.x;
  p.areaModes[current]=areaModeData(p);
  delete p.areaModes[next];
  for(const field of AREA_MODE_FIELDS)p[field]=active[field];
  p.xType=next;
  ensureIdentities(p);
}
function keepOtherAreaMode(p,next){
  if(isAreaLine(p)||isAreaLine(next)){
    if(isAreaLine(p)&&isAreaLine(next)){
      const {areaLineModes,...state}=p;
      next.areaLineModes={...areaLineModes};
      if(next.xType!==p.xType)next.areaLineModes[p.xType]=state;
      delete next.areaLineModes[next.xType];
    }
    return;
  }
  if(!isArea(next)||areaVariant(next.kind)!==areaVariant(p.kind))return;
  next.areaModes={...p.areaModes};
  if(areaMode(next)!==areaMode(p))next.areaModes[areaMode(p)]=areaModeData(p);
  delete next.areaModes[areaMode(next)];
}
const LINE_MODE_FIELDS=[...AREA_MODE_FIELDS,'legend','smoothPositioned','smoothPhase','smoothSkipped','errorFlow'];
const lineModeFields=p=>supportsSeriesAxes(p)?[...LINE_MODE_FIELDS,'dualYAxis','rightYTitle']:LINE_MODE_FIELDS;
const lineMode=p=>smoothTimeAxis(p)?smoothTimeAxis(p)+'-temporal':lineCategoryAxis(p)??'quantitative';
const lineModeData=p=>Object.fromEntries(lineModeFields(p).map(key=>[key,p[key]]));
function switchLineMode(p,next){
  const current=lineMode(p);
  if(current===next)return;
  if(isScatterLine(p)){
    const peer=pairedLayers(p)[isLine(p)?0:1];
    switchLineMode(peer,next);
    p.layerPeer=localLayer(peer);
  }
  p.lineModes??={};
  const active=p.lineModes[next]??{rows:[],evidence:[],categoryObjects:categoryScatter(p)?copy(p.categoryObjects):[],series:copy(p.series),
    axes:defaultProject(p.kind).axes,title:p.title,xTitle:p.xTitle,yTitle:p.yTitle,legend:p.legend,
    ...(hasSeriesAxes(p)&&!next.startsWith('y')&&!(categoryScatter(p)&&next!=='x')?{dualYAxis:true,rightYTitle:p.rightYTitle}:{})};
  if(active.dualYAxis)active.axes.r??=newRightAxis();
  p.lineModes[current]=lineModeData(p);
  delete p.lineModes[next];
  for(const key of lineModeFields(p))p[key]=active[key];
  for(const axis of ['x','y'])p[axis+'Type']=next===axis?'nominal':next===axis+'-temporal'?'temporal':'quantitative';
  if(categoryScatter(p)&&next.endsWith('-temporal'))p[otherAxis(next[0])+'Type']='nominal';
  if(categoryScatter(p))for(const series of p.series){
    if(series.scatterErrors)series.scatterErrors=scatterEnabled(p,series,otherAxis(lineCategoryAxis(p)))?otherAxis(lineCategoryAxis(p)):'none';
  }
  ensureIdentities(p);
}
function keepOtherLineModes(p,next){
  if(isScatterLine(next)&&isScatterLine(p)){
    const before=pairedLayers(p),after=pairedLayers(next);
    after.forEach((part,i)=>keepOtherLineModes(before[i],part));
    next.lineModes=after[0].lineModes;next.layerPeer.lineModes=after[1].lineModes;
    return;
  }
  if(next.layerPeer||p.layerPeer||!isLine(next)&&!isScatterPoint(next)||next.kind!==p.kind)return;
  next.lineModes={...p.lineModes};
  if(lineMode(p)!==lineMode(next))next.lineModes[lineMode(p)]=lineModeData(p);
  delete next.lineModes[lineMode(next)];
}
function appendLinePathRank(p,row){
  if(p.layerPeer)return;
  if(!p.rows.every(r=>finite(r.path_order)))return;
  const last=p.rows.reduce((rank,r)=>identity(r)===identity(row)?Math.max(rank,r.path_order):rank,-1);
  row.path_order=last+1;
}
function hasErrors(p){return !!p.errorBars||isBar(p)&&p.rows.some(r=>present(r.lower)||present(r.upper));}
function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
// ZIP stored entries with UTF-8 names: a single download, no runtime dependencies.
function zipBytes(entries){const encoder=new TextEncoder(),parts=[],directory=[];let offset=0;
for(const entry of entries){const name=encoder.encode(entry.name),data=encoder.encode(entry.text),crc=crc32(data);if(name.length>65535||data.length>0xffffffff)throw Error('ZIP 条目过大');const local=new Uint8Array(30+name.length),v=new DataView(local.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);local.set(name,30);const central=new Uint8Array(46+name.length),c=new DataView(central.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);central.set(name,46);parts.push(local,data);directory.push(central);offset+=local.length+data.length;}
if(entries.length>65535||offset>0xffffffff)throw Error('ZIP 超过容量限制，请拆分项目');const size=directory.reduce((n,b)=>n+b.length,0),end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,size,true);e.setUint32(16,offset,true);const out=new Uint8Array(offset+size+22);let at=0;for(const b of [...parts,...directory,end]){out.set(b,at);at+=b.length;}return out;}
function safeExportName(name){return String(name||'chart').replace(/\\/g,'/').split('/').filter(v=>v&&v!=='.'&&v!=='..').map(v=>v.replace(/[<>:"|?*\u0000-\u001f]/g,'_')).join('/').replace(/\.[^/.]+$/,'')+'.gt.json';}

// Heatmap coordinates belong to grid bands. A cell stores two stable keys and a value.
const heatmapAxes=['x','y'];
const heatmapContinuous=(p,axis)=>p.kind==='heatmap_cc'||p.kind==='heatmap_'+(axis==='x'?'cd':'dc');
const heatmapState=p=>p.kind==='heatmap_binary'||p.kind==='heatmap_state';
const heatmapBinary=p=>p.kind==='heatmap_binary';
const heatmapStateValue=(p,value)=>value===null||(heatmapBinary(p)?value===0||value===1:heatmapLabel(value));
const heatmapStates=p=>heatmapBinary(p)?[0,1]:unique([
  ...(p.heatmap.states??[]),...p.rows.map(row=>row.value).filter(heatmapLabel)
]);
const heatmapCategory=label=>label==null||typeof label==='string'&&!label.trim()?'':label;
const heatmapCoordinateKey=coordinates=>JSON.stringify(coordinates);
const heatmapCellKey=(x,y)=>JSON.stringify([x,y]);
const heatmapId=(axis,index)=>axis.toUpperCase()+(index+1);
const heatmapTitle=value=>typeof value==='string'||Array.isArray(value)&&value.length>0&&value.every(v=>typeof v==='string');
const heatmapLabel=value=>typeof value==='string'&&value.trim()!==''||finite(value);
const heatmapValueToken=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function checkHeatmapSize(x,y) {
  if(![x,y].every(n=>Number.isInteger(n)&&n>=0&&n<=1000)||x*y>10000)
    throw Error('热力图每轴最多 1000 个位置，网格最多 10000 格');
}

function heatmapIdIndex(id,axis) {
  if(typeof id!=='string'||!new RegExp('^'+axis.toUpperCase()+'[1-9][0-9]*$').test(id))
    throw Error('热力图需要按视觉位置编号的 '+axis+'_id，如 '+heatmapId(axis,0));
  const index=Number(id.slice(1))-1;
  checkHeatmapSize(index+1,1);
  return index;
}

function newHeatmapBand(p,axis) {
  return {key:newKey(axis),...(heatmapContinuous(p,axis)?{start:null,end:null,fromPixels:true}:{label:''})};
}

function heatmapPixelBoundaries(p,axis) {
  const pixels=[...p.heatmap.pixels[axis]];
  let previous=-1;
  for(let i=0;i<pixels.length;i++){
    if(!finite(pixels[i]))continue;
    if(previous>=0&&pixels[i]>pixels[previous]){
      const step=(pixels[i]-pixels[previous])/(i-previous);
      for(let j=previous+1;j<i;j++)pixels[j]=pixels[previous]+step*(j-previous);
    }
    previous=i;
  }
  return pixels;
}

function heatmapAxisCalibration(p,axis) {
  const calibration=p.axes[axis];
  const pixels=p.heatmap.pixels[axis],p1=pixels[0],p2=pixels.at(-1);
  return !finite(calibration.p1)&&!finite(calibration.p2)&&finite(p1)&&finite(p2)&&p1<p2?
    {...calibration,p1,p2}:calibration;
}

function validHeatmapCalibration(calibration) {
  try{axisTransform(calibration);return true;}
  catch{return false;}
}

function heatmapIntervals(p,axis){
  return projectHeatmapIntervals(p,axis,(pixel,calibration)=>
    measuredAxisValue(pixel,calibration,percentLabels(p,axis)));
}

function projectHeatmapIntervals(p,axis,measure){
  const bands=p.heatmap[axis];
  if(!bands.some(band=>band.fromPixels&&!band.savedInterval))
    return bands.map(band=>band.savedInterval??[band.start,band.end]);
  const calibration=heatmapAxisCalibration(p,axis),pixels=heatmapPixelBoundaries(p,axis);
  const values=validHeatmapCalibration(calibration)?
    pixels.map(pixel=>{
      if(!finite(pixel))return null;
      try{return measure(pixel,calibration);}catch{return null;}
    }):[];
  return bands.map((band,i)=>{
    if(!band.fromPixels||band.savedInterval)return band.savedInterval??[band.start,band.end];
    const start=values[i],end=values[i+1];
    return finite(start)&&finite(end)&&pixels[i]<pixels[i+1]?[Math.min(start,end),Math.max(start,end)]:[null,null];
  });
}

function preserveLegacyHeatmapIntervals(project){
  if(!isHeatmap(project)||project.precisionVersion===2)return;
  for(const channel of heatmapAxes){
    if(!heatmapContinuous(project,channel))continue;
    const intervals=projectHeatmapIntervals(project,channel,(pixel,axis)=>{
      const value=pixelToValue(pixel,axis);
      // Recover saved scientific values using the archive's original display rule.
      if(project.precisionVersion!==1)return Number(value.toFixed(2));
      if(!value||pixel===axis.p1||pixel===axis.p2)return value;
      const uncertainty=axis.type==='log'?Math.abs(value)*Math.expm1(
        Math.abs(Math.log(axis.v2)-Math.log(axis.v1))/Math.abs(axis.p2-axis.p1)):
        Math.abs((axis.v2-axis.v1)/(axis.p2-axis.p1));
      const parts=decimalParts(value),significant=parts.exponent+parts.digits.length-4;
      const resolution=uncertainty>0&&finite(uncertainty)?Math.floor(Math.log10(uncertainty)):-Infinity;
      const rounded=roundMeasurementAt(value,parts,Math.max(significant,resolution));
      return rounded||axis.type!=='log'?rounded:roundMeasurementAt(value,parts,significant);
    });
    project.heatmap[channel].forEach((band,i)=>{
      if(band.fromPixels)band.savedInterval=intervals[i];
    });
  }
  project.precisionVersion=2;
}

function updateHeatmapIntervals(project,axis){
  if(!heatmapContinuous(project,axis))return;
  const bands=project.heatmap[axis];
  for(const band of bands)delete band.savedInterval;
  const intervals=heatmapIntervals(project,axis);
  bands.forEach((band,i)=>{
    if(band.fromPixels)band.savedInterval=intervals[i];
  });
}

function heatmapRecords(p) {
  return new Map(p.rows.map((row,i)=>[heatmapCellKey(row._xKey,row._yKey),{row,evidence:p.evidence?.[i],index:i}]));
}

function checkHeatmapProject(p) {
  const h=p.heatmap;
  if(!h||!heatmapAxes.every(a=>Array.isArray(h[a])&&Array.isArray(h.pixels?.[a])&&h.pixels[a].length===h[a].length+1)||
      !Array.isArray(h.colorPoints)||!Array.isArray(p.rows))throw Error('热力图工程结构不完整');
  checkHeatmapSize(h.x.length,h.y.length);
  const ids={};
  for(const axis of heatmapAxes){
    ids[axis]=new Set(h[axis].map(b=>b?.key));
    if(ids[axis].size!==h[axis].length||[...ids[axis]].some(k=>typeof k!=='string'||!k))
      throw Error('热力图行列对象身份无效或重复');
    if(h.pixels[axis].some(v=>v!==null&&(!finite(v)||v<0)))throw Error('热力图像素边界无效');
  }
  if(h.colorPoints.length>64||h.colorPoints.some(q=>!finite(q?.x)||!finite(q.y)||q.value!==null&&!finite(q.value)))
    throw Error('热力图色标校准点无效');
  if(p.evidence!==undefined&&(!Array.isArray(p.evidence)||p.evidence.length!==p.rows.length))
    throw Error('热力图像素证据与单元格记录不一致');
  if(p.rows.some(r=>!ids.x.has(r?._xKey)||!ids.y.has(r?._yKey))||heatmapRecords(p).size!==p.rows.length)
    throw Error('热力图单元格引用无效或重复');
  return p;
}

function validateHeatmap(p,{allowLegacyGaps=false}={}) {
  const out=[];
  const issue=(severity,message)=>out.push({severity,message});
  try{checkHeatmapProject(p);}catch(e){return [{severity:'error',message:e.message}];}
  for(const title of ['title','xTitle','yTitle','heatmapTitle'])
    if(present(p[title])&&!heatmapTitle(p[title]))issue('error',title+' 需要文字或非空文字数组');
  const rows=p.rows.filter(r=>Object.hasOwn(r,'value'));
  if(!rows.length)issue('error','至少录入一个热力图数值或显式缺测（null）');
  if(heatmapState(p)){
    if(rows.some(r=>!heatmapStateValue(p,r.value)))issue('error',heatmapBinary(p)?'二元格值只允许 0、1 或 null':'状态须为非空文字、有限数字或 null');
  }else if(rows.some(r=>r.value!==null&&!finite(r.value)))issue('error','热力图格值必须是有限数字或 null');
  for(const axis of heatmapAxes){
    const name=axis.toUpperCase(),bands=p.heatmap[axis];
    if(!heatmapContinuous(p,axis)){
      if(bands.some(band=>!heatmapLabel(band.label)&&heatmapCategory(band.label)!==''))
        issue('error',name+' 轴有无效类别标签');
    }else if(rows.length){
      const used=new Set(rows.map(row=>row['_'+axis+'Key']));
      const intervals=heatmapIntervals(p,axis),ordered=[];
      let incomplete=0,collapsed=0,identical=0,unknown=0;
      for(const [i,band] of bands.entries()){
        const [start,end]=intervals[i];
        if(!finite(start)&&!finite(end)&&!used.has(band.key)){unknown++;continue;}
        if(!finite(start)||!finite(end)||start>end){incomplete++;continue;}
        if(p.axes[axis].type==='log'&&start<=0)issue('error',name+' 对数轴区间必须大于零');
        if(start===end){
          if(band.fromPixels)collapsed++;
          else identical++;
          continue;
        }
        ordered.push(intervals[i]);
      }
      if(unknown&&!allowLegacyGaps)
        issue('error',name+' 轴有 '+unknown+' 个空区间无法恢复边界，请补录真实区间');
      if(incomplete)issue('error',name+' 轴有 '+incomplete+' 个区间缺少有效的起止值（起点须小于终点）');
      if(collapsed)issue('error',name+' 轴有 '+collapsed+' 个自动区间在 Precision V2 舍入后起止值相同，请手填更高精度的起止值');
      if(identical)issue('error',name+' 轴有 '+identical+' 个区间起止值相同，请手填不同的起止值');
      if(!heatmapIntervalsOrdered(ordered))
        issue('error',name+' 轴区间不能重叠或完全相同，须按视觉方向排列，请核对区间或手填更高精度的起止值');
    }
    const pixels=p.heatmap.pixels[axis].filter(finite);
    if(pixels.some((v,i)=>i>0&&v<=pixels[i-1]))issue('warning',name+' 轴像素边界须从左到右或从上到下排列');
  }
  const unconfirmed=p.evidence?.filter(e=>e?.source==='heatmap_color'&&e.warning&&!e.accepted).length??0;
  if(unconfirmed)issue('warning',unconfirmed+' 格色标估值待核对，未采用的估值不会进入 GT');
  const signature=JSON.stringify(p.heatmap.colorPoints);
  if(p.evidence?.some(e=>e?.source==='heatmap_color'&&e.calibration!==signature))
    issue('warning','色标校准已改动，请复核现有估值或重新测量');
  validateAxes(p,issue);
  return out;
}

function heatmapAxisCoordinates(p,axis){
  return heatmapContinuous(p,axis)?heatmapIntervals(p,axis):p.heatmap[axis].map(band=>[heatmapCategory(band.label)]);
}

function heatmapIntervalsOrdered(intervals){
  let direction=0;
  for(let i=1;i<intervals.length;i++){
    const [previousStart,previousEnd]=intervals[i-1],[start,end]=intervals[i];
    const step=Math.sign(start-previousStart);
    if(!step||direction&&step!==direction||(step>0?previousEnd>start:end>previousStart))return false;
    direction=step;
  }
  return true;
}

function heatmapRetainsIntervalDomain(p,axis){
  const observed=new Set(p.rows.filter(row=>Object.hasOwn(row,'value')).map(row=>row['_'+axis+'Key']));
  return observed.size<p.heatmap[axis].length;
}

function heatmapAxisSpec(p,axis,rows){
  const continuous=heatmapContinuous(p,axis),bands=p.heatmap[axis],coordinates=heatmapAxisCoordinates(p,axis);
  const withId=!continuous&&new Set(coordinates.map(([label])=>String(label))).size<bands.length;
  const title=p[axis+'Title'],id=axis+'_id';
  const def=continuous?{field:axis,type:'quantitative'}:{field:withId?id:axis,type:withId?'ordinal':'nominal',sort:null};
  if(present(title))def.title=copy(title);
  const cal=p.axes[axis];
  if(continuous&&cal.type==='log')def.scale=logScale(cal);
  if(!continuous){
    const used=new Set(rows.map(row=>row['_'+axis+'Key']));
    if(bands.some(band=>!used.has(band.key))){
      def.scale={domain:coordinates.map(([label],i)=>withId?heatmapId(axis,i):label)};
      if(withId)def.axis={values:coordinates.map(([label])=>label)};
    }
  }
  return {def,coordinates,withId};
}

// Validate the scientific endpoints after percentage conversion and exact-value restoration.
function finalizeHeatmapIntervals(p,spec,sources){
  for(const axis of heatmapAxes){
    if(!heatmapContinuous(p,axis))continue;
    const field='_'+axis+'Key',byKey=new Map(),def=spec.encoding[axis],percent=percentLabels(p,axis);
    for(const [i,row] of spec.data.values.entries()){
      const key=sources[i][field],pair=[row[axis],row[axis+'2']],previous=byKey.get(key);
      if(previous&&(previous[0]!==pair[0]||previous[1]!==pair[1]))
        throw Error(axis.toUpperCase()+' 轴同一位置的导出区间不一致，请核对区间并手填更高精度的起止值');
      byKey.set(key,pair);
    }
    const intervals=heatmapIntervals(p,axis).map((pair,i)=>byKey.get(p.heatmap[axis][i].key)??
      (percent?pair.map(value=>shiftDecimal(value,-2)):pair));
    if(intervals.some(([start,end])=>!finite(start)||!finite(end)||start>=end)||!heatmapIntervalsOrdered(intervals))
      throw Error(axis.toUpperCase()+' 轴换算后区间无法区分、坍缩或重叠，请手填更高精度的起止值');
    const first=intervals[0][0],last=intervals.at(-1)[0];
    const reverse=axis==='x'?first>last:first<last;
    if(reverse)def.scale={...def.scale,reverse:true};
    const recorded=[...byKey.values()].flat();
    const observedDomain=[Math.min(...recorded),Math.max(...recorded)];
    if(byKey.size<intervals.length){
      const values=intervals.flat(),domain=[Math.min(...values),Math.max(...values)];
      if(domain.some((value,i)=>value!==observedDomain[i]))def.scale={...def.scale,domain};
      def.axis={...def.axis,values};
    }
    const domain=def.scale?.domain;
    if(domain?.length===2&&domain.every((value,i)=>value===observedDomain[i])){
      delete def.scale.domain;
      if(!Object.keys(def.scale).length)delete def.scale;
    }
  }
}

function makeHeatmapSpec(p,observation=row=>row) {
  const rows=p.rows.filter(row=>Object.hasOwn(row,'value'));
  const axes=Object.fromEntries(heatmapAxes.map(axis=>[axis,heatmapAxisSpec(p,axis,rows)]));
  const records=heatmapRecords(p),values=[];
  for(const [j,yBand] of p.heatmap.y.entries())for(const [i,xBand] of p.heatmap.x.entries()){
    const record=records.get(heatmapCellKey(xBand.key,yBand.key))?.row;
    if(!record||!Object.hasOwn(record,'value'))continue;
    const row={};
    for(const [axis,index] of [['x',i],['y',j]]){
      const {coordinates,withId}=axes[axis],[first,last]=coordinates[index];
      row[axis]=first;
      if(withId)row[axis+'_id']=heatmapId(axis,index);
      if(last!==undefined)row[axis+'2']=last;
    }
    values.push(observation({...row,value:record.value},record));
  }
  const encoding={};
  for(const axis of heatmapAxes){
    const {def,coordinates,withId}=axes[axis];
    encoding[axis]=def;
    if(heatmapContinuous(p,axis))encoding[axis+'2']={field:axis+'2'};
    else if(!def.scale?.domain){
      const observed=unique(values.map(row=>row[def.field]));
      const order=coordinates.map(([label],i)=>withId?heatmapId(axis,i):label);
      if(order.some((key,i)=>key!==observed[i]))def.sort=order;
    }
  }
  const state=heatmapState(p);
  encoding.color=state?{field:'value',type:!heatmapBinary(p)&&p.heatmap.stateOrdinal?'ordinal':'nominal',sort:null}:
    {field:'value',type:'quantitative'};
  if(state&&!heatmapBinary(p)){
    const states=heatmapStates(p),observed=unique(values.map(row=>row.value).filter(heatmapLabel));
    if(states.some(value=>!observed.includes(value)))encoding.color.scale={domain:states};
    if(p.heatmap.stateOrdinal&&states.some((value,i)=>value!==observed[i]))encoding.color.sort=states;
  }
  if(present(p.heatmapTitle))encoding.color.title=copy(p.heatmapTitle);
  return {...(present(p.title)?{title:copy(p.title)}:{}),data:{values},mark:{type:'rect'},encoding};
}

function heatmapImportAxis(rows,enc,axis,continuous,percent){
  const def=enc[axis],id=axis+'_id';
  const hasIds=def.field===id||rows.some(row=>Object.hasOwn(row,id));
  const placement=row=>{
    const coordinates=continuous?[row[axis],row[axis+'2']]:[heatmapCategory(row[axis])];
    if(continuous?(!coordinates.every(finite)||coordinates[0]>=coordinates[1]):
      (!Object.hasOwn(row,axis)||(!heatmapLabel(coordinates[0])&&coordinates[0]!=='')))
      throw Error('热力图原始标签或连续区间无效');
    return coordinates;
  };
  const token=row=>hasIds?row[id]:continuous?heatmapCoordinateKey(placement(row)):heatmapCategory(row[axis]);
  const observed=new Map();
  for(const row of rows){
    const coordinates=placement(row),key=token(row);
    if(hasIds)heatmapIdIndex(key,axis);
    if(observed.has(key)&&heatmapCoordinateKey(observed.get(key))!==heatmapCoordinateKey(coordinates))
      throw Error(key+' 对应的原始标签或区间不一致');
    observed.set(key,coordinates);
  }
  let domain,bands;
  if(continuous){
    const ticks=def.axis?.values;
    const pairs=Array.isArray(ticks)&&ticks.length%2===0&&ticks.length&&ticks.every(finite)?
      Array.from({length:ticks.length/2},(_,i)=>ticks.slice(i*2,i*2+2).map(value=>percent?shiftDecimal(value,2):value)):[];
    const preserve=pairs.length&&pairs.every(([a,b])=>a<b)&&
      [...observed].every(([key,pair])=>hasIds?
        pairs[heatmapIdIndex(key,axis)]?.every((value,i)=>value===pair[i]):
        pairs.some(p=>heatmapCoordinateKey(p)===heatmapCoordinateKey(pair)));
    if(hasIds){
      const count=preserve?pairs.length:Math.max(...[...observed.keys()].map(key=>heatmapIdIndex(key,axis)))+1;
      domain=Array.from({length:count},(_,i)=>heatmapId(axis,i));
      bands=domain.map((key,i)=>observed.get(key)??(preserve?pairs[i]:null));
    }else{
      const sign=(axis==='x'?1:-1)*(def.scale?.reverse?-1:1);
      bands=(preserve?pairs:[...observed.values()]).sort((a,b)=>sign*(a[0]-b[0]));
      domain=bands.map(heatmapCoordinateKey);
    }
  }else{
    domain=def.scale?.domain??(Array.isArray(def.sort)?[...def.sort]:null);
    if(!domain&&hasIds){
      const count=Math.max(...[...observed.keys()].map(key=>heatmapIdIndex(key,axis)))+1;
      domain=Array.from({length:count},(_,i)=>heatmapId(axis,i));
    }
    domain??=[...observed.keys()];
    if(!Array.isArray(domain)||domain.some(value=>!heatmapLabel(value)&&value!==''))
      throw Error('热力图离散类别域无效');
    if(hasIds)domain.forEach(key=>heatmapIdIndex(key,axis));
    if(Array.isArray(def.sort)&&!def.scale?.domain&&!hasIds)
      for(const key of observed.keys())if(!domain.includes(key))domain.push(key);
    const ticks=def.axis?.values,usesEmptyLabels=hasIds&&Array.isArray(def.scale?.domain)&&
      domain.some(key=>!observed.has(key))&&Array.isArray(ticks)&&ticks.length===domain.length;
    let labels=null;
    if(usesEmptyLabels&&!(new Set(ticks).size===domain.length&&ticks.every(value=>domain.includes(value)))){
      const matches=domain.every((key,i)=>(heatmapLabel(ticks[i])||ticks[i]==='')&&
        (!observed.has(key)||observed.get(key)[0]===ticks[i]));
      if(!matches)throw Error(axis.toUpperCase()+' 轴的空位标签与类别域或观测标签不一致');
      labels=ticks;
    }
    bands=domain.map((key,i)=>observed.get(key)??[hasIds?labels?.[i]??'':key]);
  }
  const indices=new Map(domain.map((key,i)=>[key,i]));
  if(indices.size!==domain.length||[...observed.keys()].some(key=>!indices.has(key)))
    throw Error('热力图轴域重复或无法覆盖观测位置');
  return {bands,domain,position:row=>indices.get(token(row))};
}

function importHeatmapSpec(s,percentAxes={}) {
  if(['transform','layer','concat','hconcat','vconcat','facet','repeat','resolve'].some(k=>Object.hasOwn(s,k)))
    throw Error('热力图 GT 需要单图层内联数据和直接字段编码');
  const enc=s.encoding??{},channels=['x','x2','y','y2','color'];
  for(const [channel,def] of Object.entries(enc)){
    if(!def||typeof def!=='object'||Array.isArray(def)||['condition','aggregate','bin','timeUnit','datum'].some(k=>Object.hasOwn(def,k))||
        (channels.includes(channel)?Object.hasOwn(def,'value'):!Object.hasOwn(def,'value')))
      throw Error('热力图仅支持直接的轴、区间边界和颜色编码');
  }
  const axes=heatmapAxes.map(axis=>{
    const primary=enc[axis],secondary=enc[axis+'2'];
    if(primary?.field===axis&&primary.type==='quantitative'&&secondary?.field===axis+'2')return 'c';
    if([axis,axis+'_id'].includes(primary?.field)&&['ordinal','nominal'].includes(primary.type)&&!secondary)return 'd';
    throw Error(axis.toUpperCase()+' 轴需要类别或连续区间编码');
  }).join('');
  if(enc.color?.field!=='value'||!['quantitative','nominal','ordinal'].includes(enc.color.type))
    throw Error('热力图由 value 字段编码颜色');
  const rows=s.data.values;
  if(rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(row,'value')))
    throw Error('热力图 GT 的每条观测需要 value（缺测为 null）');
  const state=enc.color.type!=='quantitative',states=unique(rows.map(row=>row.value).filter(value=>value!==null));
  if(state&&axes!=='dd')throw Error('状态矩阵需要双离散轴');
  const binary=state&&enc.color.type==='nominal'&&states.length>0&&states.every(value=>value===0||value===1)&&
    (!Array.isArray(enc.color.scale?.domain)||enc.color.scale.domain.every(value=>value===0||value===1));
  const p=defaultProject(state?binary?'heatmap_binary':'heatmap_state':'heatmap_'+axes);
  const titleText=title=>Array.isArray(title)||typeof title!=='object'?title??'':title?.text??'';
  p.title=titleText(s.title);
  p.heatmapTitle=titleText(enc.color.title??enc.color.legend?.title);
  if(state&&!binary){
    p.heatmap.stateOrdinal=enc.color.type==='ordinal';
    p.heatmap.states=unique([...(Array.isArray(enc.color.sort)?enc.color.sort:[]),
      ...(Array.isArray(enc.color.scale?.domain)?enc.color.scale.domain:[]),...states]);
    if(p.heatmap.states.some(value=>!heatmapStateValue(p,value)||value===null))throw Error('状态域无效');
  }
  const placements=heatmapAxes.map(axis=>
    heatmapImportAxis(rows,enc,axis,heatmapContinuous(p,axis),percentAxes[axis]));
  checkHeatmapSize(...placements.map(axis=>axis.bands.length));
  for(const [i,axis] of heatmapAxes.entries()){
    p[axis+'Title']=titleText(enc[axis].title??enc[axis].axis?.title);
    if(heatmapContinuous(p,axis)&&enc[axis].scale?.type==='log'){
      p.axes[axis].type='log';
      restoreLogBase(p.axes[axis],enc[axis].scale);
    }
    p.heatmap[axis]=placements[i].bands.map(pair=>{
      const band=newHeatmapBand(p,axis);
      if(heatmapContinuous(p,axis))return {...band,start:pair?.[0]??null,end:pair?.[1]??null,fromPixels:false};
      return {...band,label:pair[0]};
    });
    p.heatmap.pixels[axis]=Array(p.heatmap[axis].length+1).fill(null);
  }
  p.rows=rows.map(row=>({
    _xKey:p.heatmap.x[placements[0].position(row)].key,
    _yKey:p.heatmap.y[placements[1].position(row)].key,value:row.value
  }));
  const errors=validateHeatmap(p,{allowLegacyGaps:true}).filter(issue=>issue.severity==='error');
  if(errors.length)throw Error(errors.map(issue=>issue.message).join('\n'));
  return p;
}

function renderHeatmapSpec(gt,p) {
  const out=copy(gt),{color,...position}=out.encoding,tooltips=[];
  const state=color.type!=='quantitative',axisText=axis=>position[axis].title??axis.toUpperCase();
  const describe=(row,axis)=>axisText(axis)+' '+row[axis]+(position[axis+'2']?' – '+row[axis+'2']:'');
  const displayRows=out.data.values.map(row=>({...row,
    __heatmapDescription:describe(row,'x')+'，'+describe(row,'y')+'，'+
      (row.value===null?'缺测':(color.title??(state?'状态':'数值'))+' '+row.value)}));
  for(const axis of heatmapAxes){
    const def=position[axis],id=axis+'_id',continuous=def.type==='quantitative',title=axisText(axis);
    tooltips.push({field:axis,type:continuous?'quantitative':'nominal',title});
    if(!continuous){
      const {domain,bands}=heatmapImportAxis(out.data.values,gt.encoding,axis,false);
      def.scale={domain};
      def.axis={labelOverlap:false,labelLimit:0};
      if(def.field===id){
        const labels=Object.fromEntries(domain.map((key,i)=>[key,String(bands[i][0])]));
        def.axis.labelExpr='('+JSON.stringify(labels)+'[datum.value] || "")';
        def.axis.description=title+' 轴，标签：'+domain.map(key=>labels[key]).join('、');
      }else for(const row of displayRows)row[axis]=heatmapCategory(row[axis]);
      def.title??=null;
      continue;
    }
    def.scale={zero:false,nice:false,...def.scale};
    previewLogBase(def.scale);
    if(!Object.hasOwn(def.scale,'reverse')&&out.data.values.some(row=>Object.hasOwn(row,id))){
      // Historical GT recorded visual direction in the position IDs.
      const positions=heatmapImportAxis(out.data.values,gt.encoding,axis,true).bands.filter(Boolean);
      const first=positions[0]?.[0],last=positions.at(-1)?.[0];
      if(axis==='x'?first>last:first<last)def.scale.reverse=true;
    }
    if(!def.scale.domain){
      const intervals=out.data.values.flatMap(row=>[row[axis],row[axis+'2']]);
      def.scale.domain=[Math.min(...intervals),Math.max(...intervals)];
    }
    const axisValues=def.axis?.values;
    const observedIntervals=new Set(out.data.values.map(row=>heatmapCoordinateKey([row[axis],row[axis+'2']])));
    if(axisValues&&(p?heatmapRetainsIntervalDomain(p,axis):
        !!def.scale.domain&&axisValues.length%2===0&&axisValues.length/2>observedIntervals.size))
      delete def.axis.values;
    tooltips.push({field:axis+'2',type:'quantitative',title:axis.toUpperCase()+' 结束'});
  }
  color.title??=state?'状态':'数值';
  const tooltip=[...tooltips,{field:'value',type:state?'nominal':'quantitative',title:color.title}];
  if(state){
    const values=unique(out.data.values.map(row=>row.value).filter(heatmapLabel));
    const binary=p?heatmapBinary(p):color.type==='nominal'&&values.length&&values.every(value=>value===0||value===1);
    const states=binary?[0,1]:color.scale?.domain??color.sort??values;
    // Typed preview tokens distinguish numeric states from strings with the same text.
    const label=Object.fromEntries(states.map(value=>[JSON.stringify(value),String(value)]));
    for(const row of displayRows)row.__heatmapState=JSON.stringify(row.value);
    color.field='__heatmapState';
    color.sort=null;
    color.scale={domain:states.map(value=>JSON.stringify(value)),range:binary?['#efc773','#086b73']:
      states.map((_,i)=>SERIES_COLORS[i]??hslHex((i*137.508)%360,.56,.49))};
    color.legend={labelExpr:JSON.stringify(label)+'[datum.value]'};
  }
  const description={field:'__heatmapDescription',type:'nominal'};
  delete out.mark;
  out.encoding=position;
  out.layer=[];
  if(displayRows.some(row=>row.value===null))out.layer.push({
    mark:{type:'rect'},data:{values:displayRows.filter(row=>row.value===null)},
    encoding:{color:{value:'#d8dee5'},tooltip:tooltips,description}
  });
  if(displayRows.some(row=>row.value!==null))out.layer.push({
    mark:{type:'rect'},data:{values:displayRows.filter(row=>row.value!==null)},encoding:{color,tooltip,description}
  });
  return out;
}

function printedPercent(raw){
  const text=String(raw).trim().replaceAll('−','-').replaceAll('％','%');
  const match=/^(\()?([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*%(\))?$/i.exec(text);
  if(!match||Boolean(match[1])!==Boolean(match[3])||match[1]&&/^[+-]/.test(match[2]))return null;
  const value=Number(match[2])*(match[1]?-1:1);
  return finite(value)?value:null;
}
function recordPercentScale(key,value){
  if(key==='theta')p.valueMode='percent';
  else if(key){
    (p.percentLabels??={})[key]=true;
    if(finite(value)){
      const guide=(p.percentGuides??={})[key]??={};
      guide.digits=Math.max(guide.digits??0,percentDigits(value));
      delete guide.format;
    }
  }
}
function clearMeasuredField(row,field){
  if(row._percentData)delete row._percentData[field];
  if(row._exactFractions)delete row._exactFractions[field.replace(/^(outlier|sample)s:/,'$1:')];
}
function recordTablePercent(row,field,key){
  clearMeasuredField(row,field);
  if(key==='theta'){
    if(p.valueMode!=='percent'&&p.rows.some(other=>other!==row&&finite(other.value)&&!other._pieAbsent))
      throw Error('请核对饼图其它数值并明确选择百分比模式');
    p.valueMode='percent';
  }
  if(key&&key!=='theta'&&!isPercentStack(p))(row._percentData??={})[field]=key;
  if(key&&percentLabels(p,key)&&p.percentGuides?.[key])delete p.percentGuides[key].format;
}
function percentCells(p){
  if(!Array.isArray(p?.rows))return [];
  return [...p.rows,...(p.histogramBins??[])].flatMap(row=>row?._boxAbsent||row?._forestAbsent?[]:Object.entries(row?._percentData??{}).map(([key,channel])=>{
    const [field,index]=key.split(':');
    return {row,field,index,channel:['y','value','lower','upper','samples'].includes(field)&&supportsSeriesAxes(p)?fieldScale(p,row,field):channel,
      value:index===undefined?row[field]:row[field]?.[index]};
  }));
}
function percentLabelIssues(p){
  if(p.layerPeer&&p.dualYAxis)return dualParts(p).flatMap(percentLabelIssues);
  const conflicts=new Set();
  for(const {channel,value} of percentCells(p)){
    if(percentLabels(p,channel)||!finite(value)||value===0)continue;
    const axis=p.axes?.[channel],points=channel==='color'?p.heatmap?.colorPoints:[];
    const ends=channel==='color'?(points??[]).map(q=>q.value).filter(finite):
      axis?.calibrated?[axis.v1,axis.v2].filter(finite):[];
    if(ends.length<2)continue;
    const lo=Math.min(...ends),hi=Math.max(...ends),fraction=shiftDecimal(value,-2);
    const tolerance=Math.abs(hi-lo)*1e-9;
    const fits=x=>x>=lo-tolerance&&x<=hi+tolerance;
    if(!fits(fraction)||fits(value))conflicts.add(channel);
  }
  return [...conflicts].map(channel=>({severity:'error',
    message:channel.toUpperCase()+' 数值标签带 %，但当前刻度无法确认比例尺度，请核对原图刻度与标签后再导出'}));
}
function projectWithFractionLabels(p){
  if(!percentCells(p).length)return p;
  const result=copy(p);
  for(const {row,field,index,channel,value} of percentCells(result)){
    if(percentLabels(result,channel)||!finite(value))continue;
    if(index===undefined)row[field]=shiftDecimal(value,-2);
    else row[field][index]=shiftDecimal(value,-2);
  }
  for(const {row} of percentCells(result))delete row._percentData;
  return result;
}
function fieldScale(project,row,key){
  if(isPie(project))return key==='value'?'theta':null;
  if(isHistogram(project)&&['bin_start','bin_end'].includes(key))return isHorizontal(project)?'y':'x';
  if(key==='x'||key==='y')return numericChannelAxis(project,key,identity(row));
  if(canScatterErrors(project)&&scatterBound(key))return numericChannelAxis(project,scatterAxis(key),identity(row));
  if(supportsBarSamples(project)&&key==='samples')return measurementAxis(project,identity(row));
  if(isBox(project)&&['mean','samples'].includes(key))return valueAxis(project);
  if(['baseline','value','start','end','lower','upper','median','q1','q3','outliers'].includes(key))
    return measurementAxis(project,identity(row));
  return null;
}
function readHeatmapValue(raw) {
  const value=raw.trim().replaceAll('−','-');
  if(!value)return undefined;
  if(/^(?:null|na|n\/a|[-–—])$/i.test(value))return null;
  const percent=printedPercent(value);if(percent!==null)return percent;
  if(!heatmapValueToken.test(value)||!finite(Number(value)))throw Error('请输入有限数值、null 或留空');
  return Number(value);
}

function parseHeatmapMatrix(raw,state) {
  const lines=raw.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  const separator=raw.includes('\t')?'\t':raw.includes(',')?',':state?'\t':/ +/;
  return lines.map((line,y)=> (typeof separator==='string'?line:line.trim()).split(separator).map((token,x)=>{
    try{return state?{value:readHeatmapState(state,token)}:
      {value:readHeatmapValue(token),percent:printedPercent(token)!==null};}
    catch(e){throw Error('粘贴区域第 '+(y+1)+' 行、第 '+(x+1)+' 列：'+e.message);}
  }));
}

// Sample the image along the colorbar itself, so intermediate hues work across
// diverging and multihue ramps. Values are linear between adjacent anchors.
function heatmapColorDistance(a,b) {
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
}

function dominantHeatmapColor(read,points) {
  const pixels=new Map();
  for(const {x,y} of points){
    const point={x:Math.floor(x),y:Math.floor(y)};
    const key=heatmapCellKey(point.x,point.y);
    if(!pixels.has(key))pixels.set(key,{...point,rgb:read(point.x,point.y)});
  }
  const samples=[...pixels.values()].filter(q=>q.rgb);
  let cluster=[];
  for(const sample of samples){
    const near=samples.filter(q=>heatmapColorDistance(sample.rgb,q.rgb)<=18);
    if(near.length>cluster.length)cluster=near;
  }
  if(!cluster.length)return null;
  const rgb=[0,1,2].map(i=>cluster.map(q=>q.rgb[i]).sort((a,b)=>a-b)[Math.floor(cluster.length/2)]);
  const point=cluster.reduce((best,q)=>heatmapColorDistance(q.rgb,rgb)<heatmapColorDistance(best.rgb,rgb)?q:best);
  return {rgb,pixel:{x:point.x,y:point.y},agreement:cluster.length/pixels.size,samples:samples.length};
}

function heatmapColorRamp(points,read) {
  if(points.length<2||points.some(q=>!finite(q.value)))throw Error('请至少标注色标两端并填写每个校准点的数值');
  const [a,b]=points,axis=Math.abs(a.x-b.x)>=Math.abs(a.y-b.y)?'x':'y',cross=axis==='x'?'y':'x';
  const anchors=[...points].sort((a,b)=>a[axis]-b[axis]);
  const first=anchors[0],last=anchors.at(-1),length=last[axis]-first[axis],sign=Math.sign(last.value-first.value);
  if(length<4||Math.abs(last[cross]-first[cross])>length/2||!sign||
      anchors.some((p,i)=>i>0&&(p[axis]-anchors[i-1][axis]<1||Math.sign(p.value-anchors[i-1].value)!==sign)))
    throw Error('色标校准点须沿水平或垂直色带分布，数值按位置严格递增或递减');
  const steps=Math.min(512,Math.ceil(length)),ramp=[];
  let index=1;
  for(let i=0;i<=steps;i++){
    const t=i/steps,coordinate=first[axis]+t*length;
    while(index<anchors.length-1&&coordinate>anchors[index][axis])index++;
    const start=anchors[index-1],end=anchors[index];
    const fraction=(coordinate-start[axis])/(end[axis]-start[axis]);
    const value=start.value*(1-fraction)+end.value*fraction;
    const middle=first[cross]+t*(last[cross]-first[cross]);
    const sample=dominantHeatmapColor(read,[0,-1,1].map(offset=>({[axis]:coordinate,[cross]:middle+offset})));
    if(sample)ramp.push({t,value,...sample});
  }
  if(ramp.length<2||Math.max(...ramp.map(q=>heatmapColorDistance(q.rgb,ramp[0].rgb)))<12)
    throw Error('色标取样没有足够的颜色变化，请沿色带内部重新定位两端');
  return ramp;
}

function measureHeatmapColor(read,ramp,bounds,point,percent=false) {
  const positions=[.12,.24,.37,.50,.63,.76,.88];
  const points=bounds?positions.flatMap(fy=>positions.map(fx=>({
    x:bounds.x[0]+fx*(bounds.x[1]-bounds.x[0]),y:bounds.y[0]+fy*(bounds.y[1]-bounds.y[0])
  }))):[-1,0,1].flatMap(dy=>[-1,0,1].map(dx=>({x:point.x+dx,y:point.y+dy})));
  const sample=dominantHeatmapColor(read,points);
  if(!sample)return {warning:'区域无可用像素',bounds,point};
  let best, distance=Infinity;
  for(let i=1;i<ramp.length;i++){
    const a=ramp[i-1],b=ramp[i],delta=b.rgb.map((v,j)=>v-a.rgb[j]);
    if(b.t-a.t>.05)continue;
    const dot=(a,b)=>a.reduce((sum,v,j)=>sum+v*b[j],0),length=dot(delta,delta);
    const t=length?Math.max(0,Math.min(1,dot(sample.rgb.map((v,j)=>v-a.rgb[j]),delta)/length)):.5;
    const d=heatmapColorDistance(sample.rgb,a.rgb.map((v,j)=>v+t*delta[j]));
    if(d<distance){
      distance=d;
      best={t:a.t+t*(b.t-a.t),value:a.value*(1-t)+b.value*t,pixel:t<.5?a.pixel:b.pixel};
    }
  }
  if(!best)return {warning:'色标上缺少连续可用像素',...sample,bounds,point};
  const ambiguous=ramp.some(q=>Math.abs(q.t-best.t)>.08&&heatmapColorDistance(sample.rgb,q.rgb)<=distance+6);
  const warning=distance>36?'格内颜色偏离色标':sample.agreement<.60?'格内颜色不一致':ambiguous?'相似颜色对应多个色标位置':'';
  return {value:quantizeMeasurement(best.value,{percent,computed:true}),...sample,bounds,point,distance,legendPixel:best.pixel,warning};
}

function heatmapPixelRanges(p,axis) {
  const picked=p.heatmap.pixels[axis],pixels=heatmapPixelBoundaries(p,axis);
  const calibration=heatmapAxisCalibration(p,axis);
  const projectIntervals=heatmapContinuous(p,axis)&&validHeatmapCalibration(calibration);
  return p.heatmap[axis].map((band,i)=>{
    let range=pixels.slice(i,i+2);
    if(projectIntervals&&!band.fromPixels&&finite(band.start)&&finite(band.end)&&
        (!finite(picked[i])||!finite(picked[i+1]))){
      try{
        const projected=[valueToPixel(band.start,calibration),valueToPixel(band.end,calibration)].sort((a,b)=>a-b);
        const combined=projected.map((pixel,j)=>picked[i+j]??pixel);
        if(combined.every(finite)&&combined[0]<combined[1])range=combined;
      }catch{/* The table remains editable while the numeric calibration is incomplete. */}
    }
    return range.every(finite)&&range[0]<range[1]?range:null;
  });
}

const $=id=>document.getElementById(id), clone=x=>structuredClone(x);
const labels={
  mosaic_h:'横向分组马赛克图',mosaic_v:'纵向分组马赛克图',
  radar_1:'单系列雷达图',radar_n:'多系列雷达图',polar_bar_1:'单系列极坐标柱状图',
  polar_bar_n:'多系列极坐标柱状图',polar_bar_stack:'极坐标堆叠柱状图',
  heatmap_dd:'数值 · 离散 × 离散',heatmap_cc:'数值 · 连续 × 连续',heatmap_dc:'数值 · 横轴离散、纵轴连续',heatmap_cd:'数值 · 横轴连续、纵轴离散',heatmap_binary:'二元状态矩阵',heatmap_state:'离散状态矩阵',
  forest_1:'普通森林图',forest_pooled:'合并效应森林图',forest_grouped:'分组森林图',forest_n:'多系列森林图',
  forest_v_1:'纵向普通森林图',forest_v_pooled:'纵向合并效应森林图',forest_v_grouped:'纵向分组森林图',forest_v_n:'纵向多系列森林图',
  violin_1:'普通小提琴图',violin_split:'分裂小提琴图',violin_n:'多系列小提琴图',
  barline_n:'柱线复合图 / 共用类别轴',histogram_line:'直方图与曲线复合图',barh_1:'单系列横向柱图',barh_n:'分组横向柱图',barv_1:'单系列纵向柱图',barv_n:'分组纵向柱图',barv_stack:'堆叠纵向柱图',barh_stack:'堆叠横向柱图',barv_stack_percent:'纵向百分比堆叠',barh_stack_percent:'横向百分比堆叠',line_1:'单系列折线图',line_n:'多系列折线图',line_smooth_1:'单系列平滑曲线',line_smooth_n:'多系列平滑曲线',scatter_1:'单系列散点图',scatter_n:'多系列散点图',scatter_category_1:'单系列离散散点图',scatter_category_n:'多系列离散散点图',scatter_line:'散点与曲线复合图',bubble_qq:'双数值轴气泡图',bubble_nq:'单离散轴气泡图',bubble_nn:'双离散轴气泡图',bubble_n:'单类别轴气泡图',area_1:'单系列面积图',area_n:'多系列面积图',area_stack:'堆叠面积图',area_smooth_1:'单系列平滑面积图',area_smooth_n:'多系列平滑面积图',area_smooth_stack:'堆叠平滑面积图',area_line:'面积与曲线复合图',pie:'饼图（含环形）',pie_multi_ring:'多环饼图',boxplot_v:'纵向箱线图',boxplot_h:'横向箱线图',boxplot_v_n:'纵向多系列箱线图',boxplot_h_n:'横向多系列箱线图',
  barh_stack_ratio:'横向无轴比例堆叠',barv_stack_ratio:'纵向无轴比例堆叠',
  histogram_v_1:'单系列纵向直方图',histogram_h_1:'单系列横向直方图',
  histogram_v_n:'重叠纵向直方图',histogram_h_n:'重叠横向直方图',
  histogram_v_stack:'堆叠纵向直方图',histogram_h_stack:'堆叠横向直方图'};
for(const kind of ['barh_1','barh_n','barv_1','barv_n'])labels[kind+'_error']=labels[kind]+' · 误差棒';
Object.assign(labels,{
  barv_waterfall_1:'纵向瀑布图',barh_waterfall_1:'横向瀑布图',
  barv_waterfall_stack:'纵向堆叠瀑布图',barh_waterfall_stack:'横向堆叠瀑布图'
});
let projects=[],currentProjectId=null,focusMode=false,focusZoom=1,imageLoadVersion=0,activationVersion=0;
let hover=null,selectedHandle='pixel',dragOrigin=null,projectionInfo=null;
let spaceHeld=false,hideAnnotations=false,viewDrag=null,activeShortcutScope=null;
let p=defaultProject('scatter_1'),image=null,imageData=null,fileName='',tool='select',selected=-1,zoom=1,calTarget='x1',pendingStart=null,drag=null,queue=[],activeId=null,renderTimer,saveTimer,renderOk=false,lastSpec=null;
const canvas=$('canvas'),ctx=canvas.getContext('2d');
const bar=()=>p.kind.startsWith('bar'), horizontal=()=>isHorizontal(p), categorical=()=>!isPie(p)&&!isBubble(p)&&(isViolin(p)||isRadar(p)||bar()||isBox(p)||isNominalArea(p)||lineCategoryAxis(p)||!isHistogram(p)&&p.xType==='ordinal');
const categoryPixelAxis=()=>lineCategoryAxis(p)??(horizontal()?'y':'x');
function freshForImage(kind,xType,yType){
  const project=fresh(kind,xType,yType);
  if(isBubble(p)&&isBubble(project)){
    project.bubble.axisTypes={...p.bubble.axisTypes};
    project.bubble.color.mode=p.bubble.color.mode;
  }
  return project;
}
function fresh(kind,xType,yType){
  const q=editorProject(defaultProject(kind));
  if(isArea(q)&&['nominal','temporal'].includes(xType)){q.xType=xType;if(q.layerPeer)q.layerPeer.xType=xType;}
  if(categoryScatter(q)&&yType==='nominal'){q.xType='quantitative';q.yType='nominal';}
  if(isScatterPoint(q)){
    if(xType==='temporal'&&q.xType!=='nominal')q.xType='temporal';
    if(yType==='temporal'&&q.yType!=='nominal'&&!isScatterLine(q))q.yType='temporal';
    if(q.layerPeer)q.layerPeer.xType=q.xType;
  }
  if(isLine(q))for(const [axis,type] of [['x',xType],['y',yType]])
    q[axis+'Type']=nominalType(type)?'nominal':isSmoothLine(q)&&type==='temporal'?'temporal':'quantitative';
  q.rows=[];q.evidence=[];q.reviewed=false;for(const a of Object.values(q.axes))a.calibrated=false;return q;
}
p=fresh('scatter_1');
function toast(message){$('toast').textContent=message;$('toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').style.display='none',4500);}
// History entries retain only changed paths. Calibration replay recalculates live
// observations from their evidence instead of restoring historical data rows.
const annotationHistory={
  data:{past:[],next:[]},calibration:{past:[],next:[]},size:{past:[],next:[]},color:{past:[],next:[]}
};
const historyTargetFields=['series','category','boxField','violinField','outlierTarget','histogramBin',
  'histogramHandle','percentStackEndpoint'];
function interactionState(){
  return clone({selected,selectedHandle,tool,calTarget,pendingStart,heatmapCapture,percentStackHeightCapture,
    histogramStep:p.histogramRun?.step,histogramHandle:p.histogramRun?.handle,
    target:Object.fromEntries(historyTargetFields.map(key=>[key,p.assist?.[key]]))});
}
function checkpoint(){return {project:clone(p),interaction:interactionState()};}
function historyDelta(before,after,path=[],out=[]){
  if(Object.is(before,after))return out;
  if(Array.isArray(before)&&Array.isArray(after)&&before.length!==after.length){
    const limit=Math.min(before.length,after.length),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    let index=0,suffix=0;
    while(index<limit&&same(before[index],after[index]))index++;
    while(index+suffix<limit&&same(before.at(-1-suffix),after.at(-1-suffix)))suffix++;
    out.push({path,index,before:clone(before.slice(index,before.length-suffix)),
      after:clone(after.slice(index,after.length-suffix))});
  }else if(before&&after&&typeof before==='object'&&typeof after==='object'&&
      Array.isArray(before)===Array.isArray(after)){
    for(const key of new Set([...Object.keys(before),...Object.keys(after)]))
      historyDelta(before[key],after[key],[...path,key],out);
  }else out.push({path,before:clone(before),after:clone(after)});
  return out;
}
function applyHistoryDelta(delta,direction){
  const opposite=direction==='before'?'after':'before';
  for(const entry of delta){
    const {path,index,[direction]:value}=entry;
    let item=p;
    for(let i=0;i<path.length-1;i++)item=item[path[i]]??={};
    const field=path.at(-1);
    if(index!==undefined){
      const array=item[field];
      item[field]=array.slice(0,index).concat(clone(value),array.slice(index+entry[opposite].length));
    }else if(value===undefined)delete item[field];
    else item[field]=clone(value);
  }
}
function clearAnnotationHistory(scope){
  for(const key of scope?[scope]:Object.keys(annotationHistory)){
    annotationHistory[key].past.length=0;
    annotationHistory[key].next.length=0;
  }
}
function historySchema(project){return [areaVariant(project.kind),project.xType,project.yType,isBubble(project)?JSON.stringify(project.bubble.axisTypes):''].join('|');}
function historyStructure(project){
  return JSON.stringify([project.categoryObjects?.map(item=>item.key),
    project.heatmap?.x.map(item=>item.key),project.heatmap?.y.map(item=>item.key)]);
}
function discardStructuralCalibration(){
  const dependent=entry=>entry.delta.some(({path})=>['categoryObjects','heatmap','violin'].includes(path[0])||
    path[0]==='assist'&&path[1]==='categoryPixels');
  const stack=annotationHistory.calibration;
  stack.past=stack.past.filter(entry=>!dependent(entry));
  stack.next=stack.next.filter(entry=>!dependent(entry));
}
function calibrationChanges(delta){
  return delta.some(({path:[root,field,key]})=>root==='axes'&&key!=='point1'&&key!=='point2'&&key!=='base'||
    ['percentLabels','percentGuides','percentFormats'].includes(root)||
    root==='violin'&&['anchors','centers','groupFrame','seriesCenters'].includes(field)||
    root==='radar'&&['center','centerZero','scaleType','tickPoints','tickValues','domain','anchor'].includes(field)||
    root==='heatmap'&&['pixels','colorPoints'].includes(field)||
    root==='categoryObjects'&&key?.startsWith('curve')||
    root==='assist'&&['categoryPixels','fixedXPixel','fixedXValue'].includes(field)||
    root==='pieMeasurement');
}
function invalidateDataHistory(entry){
  if(isBubble(p))return; // Bubble rows resolve their live measurements when read.
  if(!calibrationChanges(entry.delta))return;
  const stack=annotationHistory.data;
  if(entry.delta.every(({path})=>path[0]==='pieMeasurement')){
    // The prior draft depends on its circle. Applied values and their pixel evidence
    // remain independent and can still be undone after starting a new draft.
    const removeDraft=entries=>entries.flatMap(item=>{
      const delta=item.delta.filter(({path})=>path[0]!=='pieMeasurement');
      if(delta.length===item.delta.length)return [item];
      if(!delta.length)return [];
      return [{...item,delta,before:{...item.before,tool:item.after.tool}}];
    });
    stack.past=removeDraft(stack.past);
    stack.next=removeDraft(stack.next);
    return;
  }
  const independent=new Set(['title','xTitle','yTitle','rightYTitle','heatmapTitle','notes','legend','donut']);
  const stillValid=item=>item.delta.length&&item.delta.every(({path})=>independent.has(path[0]));
  stack.past=stack.past.filter(stillValid);
  stack.next=stack.next.filter(stillValid);
  discardPendingDataCapture();
}
function discardPendingDataCapture(){
  pendingStart=null;
  percentStackHeightCapture=null;
  const run=activeHistogramRun();
  if(run?.pending?.[run.step])delete run.pending[run.step];
}
function ringHistoryKey(delta){
  if(!isMultiRingPie(p))return;
  const key=activePieRing(p)?.key;
  if(key&&delta.length&&delta.every(({path:[root,index]})=>
    ['pieRingTotals','pieRingDrafts'].includes(root)&&index===key||
    ['rows','evidence'].includes(root)&&p.rows[index]?._seriesKey===key))return key;
}
function historyEntryIndex(entries,scope){
  if(scope==='data'&&p.layerPeer)return entries.findLastIndex(entry=>entry.layer===isLine(p));
  if(scope!=='data'||!isMultiRingPie(p))return entries.length-1;
  const key=activePieRing(p)?.key;
  return entries.findLastIndex(entry=>entry.ring===key);
}
function finishHistory(before,scope){
  if(historySchema(before.project)!==historySchema(p)){
    clearAnnotationHistory();
    discardPendingDataCapture();
    heatmapCapture=null;
    return true;
  }
  const after=interactionState();
  const delta=historyDelta(before.project,p).filter(({path:[root,field]})=>root!=='reviewed'&&
    (scope!=='calibration'||!['rows','evidence','histogramBins','histogramRun','layerPeer','smoothPositioned'].includes(root)&&
      !(root==='heatmap'&&['x','y'].includes(field))&&
      !(root==='assist'&&historyTargetFields.includes(field))));
  const interactionChanged=scope==='calibration'?
    JSON.stringify(before.interaction.heatmapCapture)!==JSON.stringify(after.heatmapCapture):
    ['pendingStart','percentStackHeightCapture'].some(key=>JSON.stringify(before.interaction[key])!==JSON.stringify(after[key]));
  if(!delta.length&&!interactionChanged)return;
  const entry={delta,layer:p.layerPeer?isLine(p):undefined,before:before.interaction,after,ring:scope==='data'?ringHistoryKey(delta):undefined};
  if(isMultiRingPie(p)&&scope==='data'&&!entry.ring){
    // Shared edits stay out of the ring's undo stack. Membership and mode changes
    // can invalidate saved row positions or the units of a previous measurement.
    const old=before.project,oldRings=new Set(old.series.map(ring=>ring.key));
    if(historyStructure(old)!==historyStructure(p)||old.valueMode!==p.valueMode||
        oldRings.size!==p.series.length||p.series.some(ring=>!oldRings.has(ring.key)))
      clearAnnotationHistory('data');
    return historyTouchesReview(entry);
  }
  if(scope==='calibration')invalidateDataHistory(entry);
  else if(historyStructure(before.project)!==historyStructure(p))discardStructuralCalibration();
  const stack=annotationHistory[scope];
  stack.past.push(entry);
  if(stack.past.length>80)stack.past.shift();
  if(p.layerPeer&&scope==='data')stack.next=stack.next.filter(e=>e.layer!==entry.layer);
  else if(entry.ring)stack.next=stack.next.filter(item=>item.ring!==entry.ring);
  else stack.next.length=0;
  return historyTouchesReview(entry);
}
const historyTouchesReview=entry=>entry.delta.some(({path})=>!['pieMeasurement','pieRingDrafts','pieCenter','pieRingTotals'].includes(path[0]));
function restoreInteraction(state,scope,entry){
  const changed=key=>!entry||JSON.stringify(entry.before[key])!==JSON.stringify(entry.after[key]);
  if(scope==='data'||!entry){
    selected=state.selected;
    selectedHandle=state.selectedHandle;
    if(p.histogramRun&&p.histogramRun.step===state.histogramStep)p.histogramRun.handle=state.histogramHandle;
    for(const [key,value] of Object.entries(state.target)){
      if(value===undefined)delete assist()[key];
      else assist()[key]=clone(value);
    }
  }
  if(scope==='calibration'&&entry?.before.tool==='anchor-run'){
    const a=assist();
    a.category=state.target.category;
    a.series=state.target.series;
  }
  const restoreTool=state.tool==='anchor-run'||changed('tool')||scope==='data'&&(changed('pendingStart')||changed('percentStackHeightCapture'))||
    scope==='calibration'&&changed('heatmapCapture');
  if(!entry||scope==='calibration'&&(restoreTool||tool==='calibrate'))calTarget=state.calTarget;
  if(restoreTool)setTool(state.tool);
  if(scope==='data'||!entry){
    pendingStart=clone(state.pendingStart);
    percentStackHeightCapture=clone(state.percentStackHeightCapture);
  }
  if((scope==='calibration'||!entry)&&changed('heatmapCapture'))heatmapCapture=clone(state.heatmapCapture);
  if(tool==='heatmap-corners'&&heatmapCapture?.first)$('hint').textContent='点击网格的另一个对角。';
  if(tool==='heatmap-boundary'&&heatmapCapture){
    $('heatmapBoundaryAxis').value=heatmapCapture.axis;
    syncHeatmapBoundaryOptions();
    $('heatmapBoundaryIndex').value=heatmapCapture.index;
  }
}
function recalculateCalibrationHistory(entry,previous){
  const roots=new Set(entry.delta.map(({path})=>path[0]));
  const axes=new Set(entry.delta.filter(({path})=>path[0]==='axes'&&path[2]!=='base').map(({path})=>path[1]));
  if(roots.has('percentLabels'))for(const axis of requiredAxes(p)){
    if(!hasSeriesAxes(p)||percentLabels(p,axis)!==percentLabels(previous,axis))axes.add(axis);
  }
  for(const axis of axes){
    if(!p.axes[axis])continue;
    if(isHeatmap(p))updateHeatmapCalibration(axis);
    else if(axis===smoothTimeAxis(p))updateSmoothTimeCalibration(axis);
    else if(p.layerPeer||isHistogram(p))updateHistogramCalibration(axis);
    else if(isPercentStack(p))updatePercentStackCalibration(axis);
    else recalculate(axis);
  }
  if(isViolin(p)&&roots.has('violin'))recalculateViolinWidths();
  if(isRadar(p)&&(roots.has('radar')||roots.has('percentLabels')||roots.has('percentGuides')))recalculateRadar(p);
  if(isHeatmap(p)&&roots.has('heatmap'))for(const axis of heatmapAxes)updateHeatmapIntervals(p,axis);
  if(discreteSmooth(p)&&roots.has('categoryObjects'))refreshSmoothPositions(p);
  if(isPercentStack(p)&&!extendedStack(p))syncPercentStackRatios(p,previous);
}
function navigateHistory(scope,redo=false){
  if(drag)endDrag();
  const stack=annotationHistory[scope],from=redo?stack.next:stack.past,to=redo?stack.past:stack.next;
  const index=historyEntryIndex(from,scope),entry=from[index];
  if(!entry)return;
  const old=checkpoint(),direction=redo?'after':'before';
  try{
    applyHistoryDelta(entry.delta,direction);
    if(scope==='calibration')recalculateCalibrationHistory(entry,old.project);
    restoreInteraction(entry[direction],scope,entry);
    if(isMultiRingPie(p)&&p.rows[selected]?._seriesKey!==activePieRing(p)?.key)selected=-1;
  }catch(error){
    p=old.project;
    restoreInteraction(old.interaction,scope);
    toast(error.message);
    return;
  }
  if(scope==='calibration')invalidateDataHistory(entry);
  else if(historyStructure(old.project)!==historyStructure(p))discardStructuralCalibration();
  from.splice(index,1);
  to.push(entry);
  if(historyTouchesReview(entry))dirty();
  refresh(true);
}
function dirty(){p.reviewed=false;$('reviewed').checked=false;}
function change(fn,{form=false,keepTable=false,scope='data',resetHistory=false}={}){
  const old=checkpoint();
  try{
    fn();
    if(isWaterfall(p))ensureIdentities(p);
    if(isPercentStack(p)&&!extendedStack(p))syncPercentStackRatios(p,old.project);
  }catch(error){
    p=old.project;
    restoreInteraction(old.interaction,scope);
    toast(error.message);
    return false;
  }
  if(resetHistory){
    clearAnnotationHistory();
    discardPendingDataCapture();
    heatmapCapture=null;
    dirty();
  }else if(finishHistory(old,scope))dirty();
  refresh(form,keepTable);
  return true;
}
function calibrateChange(fn,options){return change(fn,{...options,scope:'calibration'});}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function options(el,values,chosen){el.innerHTML=values.map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('');if(values.some(([v])=>String(v)===String(chosen)))el.value=chosen;}
const familyOf=kind=>isViolin({kind})?'violin':isMosaic({kind})?'mosaic':isForest({kind})?'forest':isRadar({kind})?'radar':isHeatmap({kind})?'heatmap':isBubble({kind})?'bubble':['barline_n','histogram_line'].includes(kind)?'composite':isPie({kind})?'pie':kind.startsWith('boxplot')?'boxplot':kind.startsWith('bar')?'bar':kind.startsWith('line')?'line':kind.startsWith('area_')?'area':isHistogram({kind})?'histogram':'scatter';
function chartSubtype(project){
  const kind=chartKind(project);
  return Object.hasOwn(labels,kind+'_error')&&hasErrors(project)?kind+'_error':kind;
}
function syncTypes(){
  const kind=chartSubtype(p),family=familyOf(kind);
  $('family').value=family;
  options($('kind'),Object.entries(labels).filter(([k])=>familyOf(k)===family),kind);
}
syncTypes();
let heatmapCapture=null;
const heatmapAxisName=axis=>axis==='x'?'列':'行';
const displayHeatmapBoundary=(band,value)=>value;

function heatmapBandLabels(axis) {
  const bands=p.heatmap[axis];
  if(!heatmapContinuous(p,axis))return bands.map(band=>String(band.label??''));
  return heatmapIntervals(p,axis).map(([start,end],i)=>finite(start)&&finite(end)?
    displayHeatmapBoundary(bands[i],start)+' – '+displayHeatmapBoundary(bands[i],end):'');
}

function heatmapCell(index) {
  const {x,y}=p.heatmap, column=index%x.length, row=Math.floor(index/x.length);
  return index>=0&&x[column]&&y[row]?{column,row,x:x[column].key,y:y[row].key}:null;
}

function heatmapCellInput(index) {
  return $('tableBody').querySelector('[data-heatmap-cell="'+index+'"]');
}

function heatmapCellRecord(cell) {
  const index=p.rows.findIndex(r=>r._xKey===cell.x&&r._yKey===cell.y);
  return {row:p.rows[index],evidence:p.evidence?.[index]};
}

function heatmapCellDisplay(row,evidence) {
  if(row?.value===null)return 'null';
  if(evidence?.source==='heatmap_color'&&(!evidence.warning||evidence.accepted)&&finite(row?.value))
    return String(row.value);
  return heatmapState(p)&&row&&Object.hasOwn(row,'value')?heatmapStateText(row.value):row?.value??'';
}

function updateHeatmapCellInput(input,row,evidence) {
  input.value=heatmapCellDisplay(row,evidence);
  const omitted=evidence?.source==='heatmap_omitted';
  input.placeholder=omitted?'跳过':'';
  input.toggleAttribute('data-heatmap-missing',row?.value===null||omitted);
  input.toggleAttribute('data-heatmap-warning',!!(evidence?.warning&&!evidence.accepted));
  input.title=evidence?.source==='heatmap_color'?
    (evidence.warning&&!evidence.accepted?evidence.warning:'色标估值'):omitted?'结构空格':row?.value===null?'显式缺测':'';
}

function syncHeatmapTable() {
  const {x,y}=p.heatmap, records=heatmapRecords(p);
  const columns=heatmapBandLabels('x').map(esc),rows=heatmapBandLabels('y').map(esc);
  $('tableHead').innerHTML='<tr><th scope="col">行 / 列</th>'+columns.map((label,i)=>'<th scope="col"><small>'+heatmapId('x',i)+'</small>'+label+'</th>').join('')+'</tr>';
  $('tableBody').innerHTML=y.map((yBand,j)=>'<tr><th scope="row"><small>'+heatmapId('y',j)+'</small>'+rows[j]+'</th>'+
    x.map((xBand,i)=>{
      const {row,evidence}=records.get(heatmapCellKey(xBand.key,yBand.key))??{};
      const pending=evidence?.warning&&!evidence.accepted,omitted=evidence?.source==='heatmap_omitted';
      return '<td><input type="text" inputmode="'+(p.kind==='heatmap_state'?'text':'decimal')+'" data-heatmap-cell="'+(j*x.length+i)+'"'+
        ' aria-label="第 '+(j+1)+' 行第 '+(i+1)+' 列 '+rows[j]+' '+columns[i]+'"'+
        (row?.value===null||omitted?' data-heatmap-missing':'')+(pending?' data-heatmap-warning':'')+
        (omitted?' placeholder="跳过"':'')+
        ' title="'+esc(pending?evidence.warning:evidence?.source==='heatmap_color'?'色标估值':omitted?'结构空格':row?.value===null?'显式缺测':'')+'" value="'+
        esc(heatmapCellDisplay(row,evidence))+'"></td>';
    }).join('')+'</tr>').join('');
  syncHeatmapSelection();
  syncHistoryControls();
}

function syncHeatmapSelection() {
  const cell=heatmapCell(selected),total=p.heatmap.x.length*p.heatmap.y.length;
  const current=$('tableBody').querySelector('[data-heatmap-active]'),input=heatmapCellInput(selected);
  current?.removeAttribute('data-heatmap-active');
  input?.parentElement.setAttribute('data-heatmap-active','');
  const {row,evidence}=cell?heatmapCellRecord(cell):{};
  const estimate=evidence?.source==='heatmap_color'?evidence:null;
  const pending=estimate?.warning&&!estimate.accepted;
  const recorded=p.rows.filter(r=>Object.hasOwn(r,'value')).length;
  $('countBadge').textContent=recorded+' / '+total+' 格已记录';
  if(heatmapState(p))document.querySelector('[data-tool="heatmap-state"]')
    .setAttribute('aria-pressed',tool==='heatmap-state');
  $('heatmapSelection').textContent=cell?
    '第 '+(cell.row+1)+' 行、第 '+(cell.column+1)+' 列'+(pending?' · '+estimate.warning+(finite(estimate.value)?' · 建议值 '+estimate.value:''):estimate?' · 色标估值':'')+
    (row?.value===null?' · 缺测':evidence?.source==='heatmap_omitted'?
      (heatmapState(p)?' · 结构空格':' · 跳过批量测量'):''):'点击单元格选中。';
  $('targetTop').textContent=cell?'第 '+(cell.row+1)+' 行 · 第 '+(cell.column+1)+' 列':'';
  $('heatmapMissing').disabled=$('heatmapOmit').disabled=!cell;
  $('heatmapClearCell').disabled=!row;
  $('heatmapMeasureCell').disabled=!cell||!image;
  $('heatmapAcceptEstimate').hidden=!pending||!finite(estimate.value)||estimate.calibration!==JSON.stringify(p.heatmap.colorPoints);
}

function syncHeatmapBoundaryOptions() {
  const axis=$('heatmapBoundaryAxis').value, el=$('heatmapBoundaryIndex');
  const indices=p.heatmap[axis].length?Array.from({length:p.heatmap[axis].length+1},(_,i)=>[
    i, (i===0?'起边':i===p.heatmap[axis].length?'末边':i+' / '+(i+1))+
      (finite(p.heatmap.pixels[axis][i])?' · '+p.heatmap.pixels[axis][i].toFixed(1)+' px':'')
  ]):[];
  options(el,indices,el.value);
  $('heatmapBoundary').disabled=!image||!indices.length;
}

function syncHeatmapForm() {
  const heatmap=isHeatmap(p);
  for(const id of ['heatmapTitleLabel','heatmapStructure','heatmapMeasurement','heatmapCellControls'])$(id).hidden=!heatmap;
  $('heatmapCalibrationNote').hidden=!heatmap||!requiredAxes(p).length;
  for(const id of ['addRow','deleteRow'])$(id).hidden=heatmap||isMultiRingPie(p);
  $('dataTable').classList.toggle('heatmap-matrix',heatmap);
  const state=heatmap&&heatmapState(p);
  document.querySelector('[data-tool="heatmap-measure"]').hidden=!heatmap||state;
  $('heatmapNumericMeasurement').hidden=state;
  $('heatmapStateControls').hidden=!state;
  if(!heatmap)return;
  $('heatmapMeasurement').querySelector('summary').textContent=state?'原图网格定位':'原图网格与色标测量';
  const {x,y,pixels,colorPoints}=p.heatmap;
  $('heatmapTitle').value=p.heatmapTitle??'';
  $('seriesSection').hidden=$('legend').parentElement.hidden=$('activeSeries').parentElement.hidden=true;
  document.querySelector('.assist-panel').hidden=true;
  document.querySelector('[data-tool="point"]').hidden=true;
  document.querySelector('[data-tool="calibrate"]').hidden=$('calibrationPanel').hidden=!requiredAxes(p).length;
  $('orderGuide').textContent='列按左到右、行按上到下。标签可以重名。';
  $('tableNote').textContent='方向键切换相邻格，Enter 前进到下一格。留空省略该格，null 表示显式缺测。'+
    (state?'启用「点击标注状态」可直接在网格或原图标注。':'自动测量采用 Precision V2。');
  if(state)syncHeatmapStateForm();
  $('heatmapRows').value=y.length||'';
  $('heatmapColumns').value=x.length||'';
  $('heatmapAxes').innerHTML=heatmapAxes.map(axis=>{
    const bands=p.heatmap[axis], continuous=heatmapContinuous(p,axis), name=heatmapAxisName(axis);
    const intervals=continuous?heatmapIntervals(p,axis):[];
    const bandRows=bands.map((band,i)=>{
      const attrs=' data-hm-axis="'+axis+'" data-hm-index="'+i+'"';
      const input=(field,label,value)=>'<input'+attrs+' data-hm-field="'+field+'" aria-label="'+label+'" '+
        (continuous?'type="number" step="any" placeholder="'+(field==='start'?'起点':'终点')+'"':'type="text" placeholder="原始标签"')+' value="'+esc(value)+'">';
      const [start,end]=intervals[i]??[];
      const button=(action,text,title,disabled=false)=>'<button class="small"'+attrs+' data-hm-action="'+action+'" title="'+title+'" aria-label="'+title+'" '+(disabled?'disabled':'')+'>'+text+'</button>';
      return '<div class="heatmap-band"><span>'+heatmapId(axis,i)+'</span>'+
        (continuous?input('start',name+(i+1)+' 起点',displayHeatmapBoundary(band,start))+
          input('end',name+(i+1)+' 终点',displayHeatmapBoundary(band,end))+
          button('pixels','↺','使用校准后的像素边界',band.fromPixels):input('label',name+(i+1)+' 标签',band.label))+
        button('previous','↑','前移'+name,i===0)+button('next','↓','后移'+name,i===bands.length-1)+button('delete','×','删除'+name)+'</div>';
    }).join('');
    const action=(value,text)=>'<button class="small" data-hm-axis="'+axis+'" data-hm-action="'+value+'">'+text+'</button>';
    const bulk=continuous?'': '<details><summary>批量输入'+name+'标签</summary><label>一行一个标签<textarea rows="3" data-hm-names="'+axis+'">'+
      esc(bands.map(b=>b.label).join('\n'))+'</textarea></label>'+action('names','应用'+name+'标签')+'</details>';
    return '<section><div class="section-head"><h3>'+axis.toUpperCase()+' · '+name+(continuous?'区间':'标签')+'</h3><div>'+
      action('add','＋ 添加'+name)+(continuous?action('ascending','递增')+action('descending','递减'):action('ascending','按标签排序'))+
      '</div></div>'+bulk+'<div class="heatmap-bands">'+bandRows+'</div></section>';
  }).join('');
  syncHeatmapBoundaryOptions();
  syncHeatmapGridStatus();
  $('heatmapCorners').disabled=!image||!x.length||!y.length;
  $('heatmapClearGrid').disabled=!Object.values(pixels).some(axis=>axis.some(finite));
  $('heatmapColorPoint').disabled=!image;
  document.querySelector('[data-tool="heatmap-measure"]').disabled=!image;
  $('heatmapColorPoints').innerHTML=colorPoints.map((q,i)=>'<div class="heatmap-band"><span>点 '+(i+1)+' · '+q.x.toFixed(1)+', '+q.y.toFixed(1)+' px</span>'+
    '<input type="text" inputmode="decimal" data-hm-color="'+i+'" aria-label="校准点 '+(i+1)+' 数值" value="'+esc(q.value)+'">'+
    '<button class="small" data-hm-retake="'+i+'" '+(image?'':'disabled')+'>重取</button>'+
    '<button class="small" data-hm-remove-color="'+i+'">删除</button></div>').join('');
}

function syncHeatmapGridStatus() {
  const [columns,rows]=heatmapAxes.map(axis=>heatmapPixelRanges(p,axis).filter(Boolean).length);
  $('heatmapGridStatus').textContent='已定位 '+columns+' / '+p.heatmap.x.length+' 列、'+rows+' / '+p.heatmap.y.length+
    ' 行。定位两角后自动等分。不等宽时请点取共享边界。'+
    (requiredAxes(p).length?'连续轴校准后，自动按网格边界计算各区间的起止值。':'');
  $('heatmapMeasureBatch').disabled=!image||!columns||!rows;
}

function heatmapStateText(value){
  if(value===null)return 'null';
  if(typeof value==='string'&&(/^(?:null|na|n\/a|[-–—])$/i.test(value)||heatmapValueToken.test(value)||value.startsWith('"')))
    return JSON.stringify(value);
  return String(value);
}

function readHeatmapState(project,raw){
  const text=raw.trim();
  if(!text)return undefined;
  const value=/^(?:null|na|n\/a|[-–—])$/i.test(text)?null:heatmapValueToken.test(text)?
    Number(text):text.startsWith('"')?JSON.parse(text):text;
  if(!heatmapStateValue(project,value))throw Error(heatmapBinary(project)?'只允许 0、1 或 null':'请输入一个文字或数字状态');
  return value;
}

function syncHeatmapStateForm(){
  const binary=heatmapBinary(p),states=heatmapStates(p);
  $('heatmapStateSettings').hidden=binary;
  $('heatmapStateOrdinal').checked=!!p.heatmap.stateOrdinal;
  const choices=states.map(value=>[JSON.stringify(value),heatmapStateText(value)]);
  const paint=$('heatmapPaintValue'),fill=$('heatmapFillValue');
  options(paint,binary?[['','切换 0 / 1'],...choices]:choices,paint.value);
  options(fill,choices,fill.value);
  const ready=!!states.length&&p.heatmap.x.length>0&&p.heatmap.y.length>0;
  $('heatmapFillBlank').disabled=$('heatmapFillAll').disabled=!ready;
  const button=document.querySelector('[data-tool="heatmap-state"]');
  button.disabled=!ready;
  button.classList.toggle('active',tool==='heatmap-state');
  button.setAttribute('aria-pressed',tool==='heatmap-state');
  if(!binary)$('heatmapStateList').innerHTML=states.map((value,i)=>`<div class="heatmap-band">
    <input type="text" data-hm-state="${i}" aria-label="第 ${i+1} 个状态" value="${esc(heatmapStateText(value))}">
    <button type="button" class="small" data-hm-state-action="up" data-index="${i}" aria-label="上移状态 ${i+1}"${i===0?' disabled':''}>↑</button>
    <button type="button" class="small" data-hm-state-action="down" data-index="${i}" aria-label="下移状态 ${i+1}"${i===states.length-1?' disabled':''}>↓</button>
    <button type="button" class="small" data-hm-state-action="delete" data-index="${i}">删除</button></div>`).join('');
}

function paintHeatmapState(index){
  const cell=heatmapCell(index),choice=$('heatmapPaintValue').value;
  if(!cell||!choice&&!heatmapBinary(p))return;
  const value=choice?JSON.parse(choice):heatmapCellRecord(cell).row?.value===1?0:1;
  change(()=>{
    selected=index;
    editHeatmapRecords([manualHeatmapRecord(cell,value)]);
  },{keepTable:true});
  const {row,evidence}=heatmapCellRecord(cell);
  updateHeatmapCellInput(heatmapCellInput(index),row,evidence);
}

function fillHeatmapState(overwrite){
  if(!$('heatmapFillValue').value)return;
  const value=JSON.parse($('heatmapFillValue').value),records=heatmapRecords(p),updates=[];
  for(const y of p.heatmap.y)for(const x of p.heatmap.x){
    const cell={x:x.key,y:y.key},entry=records.get(heatmapCellKey(cell.x,cell.y));
    if(overwrite||!entry)updates.push(manualHeatmapRecord(cell,value,entry?.evidence??null));
  }
  if(updates.length&&confirm(`将 ${updates.length} 格填充为「${heatmapStateText(value)}」。继续？`))
    change(()=>editHeatmapRecords(updates));
}

function editHeatmapRecords(updates) {
  const records=heatmapRecords(p);
  for(const {x,y,value,evidence,percent} of updates){
    if(p.kind==='heatmap_state'&&heatmapLabel(value)){
      const states=p.heatmap.states??=[];
      if(!states.includes(value))states.push(value);
    }
    const key=heatmapCellKey(x,y);
    const saved={...records.get(key)?.row._exactFractions};
    delete saved.value;
    if(value===undefined&&!evidence)records.delete(key);
    else records.set(key,{row:{_xKey:x,_yKey:y,...(value===undefined?{}:{value}),
      ...(percent?{_percentData:{value:'color'}}:{}),...(Object.keys(saved).length?{_exactFractions:saved}:{})},evidence});
  }
  const entries=[...records.values()];
  p.rows=entries.map(e=>e.row);
  p.evidence=entries.map(e=>e.evidence??null);
}

function manualHeatmapRecord(cell,value,evidence=heatmapCellRecord(cell).evidence) {
  const measurement=evidence?.source==='heatmap_color'?evidence:evidence?.measurement;
  return {...cell,value,evidence:value===undefined?undefined:{
    source:'manual_entry',role:'transcribed',...(measurement?{measurement}:{})
  }};
}

function editHeatmapValue(index,raw) {
  const cell=heatmapCell(index),{row,evidence}=heatmapCellRecord(cell);
  selected=index;
  if(String(heatmapCellDisplay(row,evidence))===raw)return true;
  let value;
  try{value=heatmapState(p)?readHeatmapState(p,raw):readHeatmapValue(raw);}
  catch(e){updateHeatmapCellInput(heatmapCellInput(index),row,evidence);toast(e.message);return false;}
  change(()=>editHeatmapRecords([{...manualHeatmapRecord(cell,value),percent:!heatmapState(p)&&printedPercent(raw)!==null}]),{keepTable:!heatmapState(p)});
  if(heatmapState(p))syncHeatmapStateForm();
  const result=heatmapCellRecord(cell);
  updateHeatmapCellInput(heatmapCellInput(index),result.row,result.evidence);
  return true;
}

function selectHeatmapCell(index,focus=false) {
  selected=index;
  syncHeatmapSelection();
  if(focus)heatmapCellInput(index)?.focus();
  draw();
}

function advanceHeatmapCell(focus=false) {
  const next=selected+1;
  if(heatmapCell(next))selectHeatmapCell(next,focus);
}

function keepHeatmapBands(axis,bands) {
  const keys=new Set(bands.map(b=>b.key)),ref='_'+axis+'Key',old=p.heatmap[axis];
  if(heatmapContinuous(p,axis)){
    const oldIndex=new Map(old.map((b,i)=>[b.key,i]));
    const intervals=heatmapIntervals(p,axis);
    bands.forEach(band=>{
      const index=oldIndex.get(band.key);
      if(index===undefined||!band.fromPixels)return;
      const [start,end]=intervals[index];
      delete band.savedInterval;
      if(finite(start)&&finite(end)&&start<end)Object.assign(band,{start,end,fromPixels:false});
    });
  }
  p.heatmap[axis]=bands;
  if(heatmapContinuous(p,axis)||bands.length!==old.length)p.heatmap.pixels[axis]=Array(bands.length+1).fill(null);
  p.evidence=p.rows.flatMap((r,i)=>keys.has(r[ref])?[p.evidence?.[i]??null]:[]);
  p.rows=p.rows.filter(r=>keys.has(r[ref]));
  selected=-1;
  if(tool==='heatmap-boundary'||tool==='heatmap-corners')setTool('select');
}

function canRemoveHeatmapBands(axis,bands) {
  const removed=new Set(bands.map(b=>b.key));
  return !p.rows.some(r=>removed.has(r['_'+axis+'Key']))||confirm('删除这些'+heatmapAxisName(axis)+'及其记录和证据？');
}

function resizeHeatmap(x,y) {
  checkHeatmapSize(x,y);
  const sizes={x,y};
  if(heatmapAxes.some(axis=>!canRemoveHeatmapBands(axis,p.heatmap[axis].slice(sizes[axis]))))return;
  change(()=>{
    for(const axis of heatmapAxes){
      const old=p.heatmap[axis],size=sizes[axis];
      if(old.length===size)continue;
      const bands=Array.from({length:size},(_,i)=>old[i]??newHeatmapBand(p,axis));
      keepHeatmapBands(axis,bands);
    }
  },{form:true});
}

function reshapeHeatmapAxis(axis,action,index) {
  const old=p.heatmap[axis],bands=[...old],name=heatmapAxisName(axis);
  if(action==='pixels'){
    change(()=>{old[index].fromPixels=true;delete old[index].savedInterval;old[index].savedInterval=heatmapIntervals(p,axis)[index];},{form:true});
    return;
  }
  let names;
  if(action==='names'){
    names=parseObjectNames($('heatmapAxes').querySelector('[data-hm-names="'+axis+'"]').value);
    if(!names.length)throw Error('请至少输入一个'+name+'标签');
    if(!canRemoveHeatmapBands(axis,bands.slice(names.length)))return;
    bands.length=names.length;
  }else if(action==='add')bands.push(newHeatmapBand(p,axis));
  else if(action==='delete'){
    if(!canRemoveHeatmapBands(axis,[bands[index]]))return;
    bands.splice(index,1);
  }else if(action==='ascending'||action==='descending'){
    if(heatmapContinuous(p,axis)){
      const intervals=heatmapIntervals(p,axis);
      const anchors=new Map(bands.map((b,i)=>[b.key,intervals[i][0]]));
      if([...anchors.values()].some(v=>!finite(v)))throw Error('请先填写所有区间起点');
      const sign=action==='ascending'?1:-1;
      bands.sort((a,b)=>sign*(anchors.get(a.key)-anchors.get(b.key)));
    }else bands.sort((a,b)=>String(a.label).localeCompare(String(b.label),undefined,{numeric:true}));
  }else{
    const next=index+(action==='previous'?-1:1);
    [bands[index],bands[next]]=[bands[next],bands[index]];
  }
  checkHeatmapSize(bands.length,p.heatmap[axis==='x'?'y':'x'].length);
  change(()=>{
    if(names)names.forEach((label,i)=>{bands[i]??=newHeatmapBand(p,axis);bands[i].label=label;});
    if(bands.length!==old.length||bands.some((b,i)=>b!==old[i]))keepHeatmapBands(axis,bands);
  },{form:true});
}

function pasteHeatmap(raw,start=selected) {
  if(!raw.trim()&&!raw.includes('\t')&&!raw.includes(','))return;
  const matrix=parseHeatmapMatrix(raw,heatmapState(p)?p:null),cell=heatmapCell(start);
  const row=cell?.row??0,column=cell?.column??0,{x,y}=p.heatmap;
  const width=Math.max(x.length,column+Math.max(...matrix.map(r=>r.length)));
  const height=Math.max(y.length,row+matrix.length);
  checkHeatmapSize(width,height);
  change(()=>{
    for(const [axis,size] of [['x',width],['y',height]])if(p.heatmap[axis].length<size)
      keepHeatmapBands(axis,Array.from({length:size},(_,i)=>p.heatmap[axis][i]??newHeatmapBand(p,axis)));
    const records=heatmapRecords(p);
    const updates=matrix.flatMap((line,j)=>line.map(({value,percent},i)=>{
      const cell=heatmapCell((row+j)*width+column+i);
      return {...manualHeatmapRecord(cell,value,records.get(heatmapCellKey(cell.x,cell.y))?.evidence??null),percent};
    }));
    editHeatmapRecords(updates);
    selected=row*width+column;
  },{form:true});
  toast('已应用 '+matrix.length+' 行矩阵数据');
}

function heatmapReadPixel(){return imagePixelReader(image);}

function heatmapGeometry() {
  return Object.fromEntries(heatmapAxes.map(axis=>[axis,heatmapPixelRanges(p,axis)]));
}

function heatmapBounds(geometry,cell) {
  const x=geometry.x[cell.column],y=geometry.y[cell.row];
  return x&&y?{x,y}:null;
}

function heatmapMeasure({batch=false,point,index}={}) {
  if(!image)throw Error('请先添加原图');
  const geometry=heatmapGeometry(),read=heatmapReadPixel(),calibration=JSON.stringify(p.heatmap.colorPoints);
  const ramp=heatmapColorRamp(p.heatmap.colorPoints,read);
  const targets=batch?Array.from({length:p.heatmap.x.length*p.heatmap.y.length},(_,i)=>heatmapCell(i)):[heatmapCell(index??selected)];
  if(!targets[0])throw Error('请先选中一个单元格');
  const records=heatmapRecords(p),updates=[];
  let skipped=0,ambiguous=0;
  for(const cell of targets){
    const {row,evidence}=records.get(heatmapCellKey(cell.x,cell.y))??{};
    if(batch&&(row&&Object.hasOwn(row,'value')||evidence?.source==='heatmap_omitted'))continue;
    const bounds=heatmapBounds(geometry,cell);
    if(!bounds&&!point){skipped++;continue;}
    const result=measureHeatmapColor(read,ramp,bounds,point,percentLabels(p,'color'));
    if(result.warning)ambiguous++;
    updates.push({...cell,value:result.warning?row?.value:result.value,evidence:{
      ...result,source:'heatmap_color',role:'color_estimate',calibration,measuredAt:new Date().toISOString()
    }});
  }
  if(!updates.length)throw Error(skipped?'请先定位待测单元格的原图边界':'没有待测空格');
  change(()=>{
    if(index!==undefined)selected=index;
    editHeatmapRecords(updates);
    if(!batch&&ambiguous===0)advanceHeatmapCell();
  });
  $('heatmapMeasurementStatus').textContent='已估算 '+(updates.length-ambiguous)+' 格'+(ambiguous?'；'+ambiguous+' 格待核对':'')+(skipped?'；'+skipped+' 格缺少边界':'');
}

function startHeatmapCapture(type,data={}) {
  if(!image)throw Error('请先添加原图');
  heatmapCapture=data;
  $('heatmapMeasurementStatus').textContent='';
  setTool(type);
}

function handleHeatmapPointer(raw) {
  const pt=bounded(raw);
  if(tool==='heatmap-corners'){
    const first=heatmapCapture?.first;
    if(!first){
      calibrateChange(()=>{heatmapCapture={first:pt};});
      $('hint').textContent='点击网格的另一个对角。';
      return;
    }
    if(heatmapAxes.some(axis=>Math.abs(first[axis]-pt[axis])<1))throw Error('两个角须形成有宽度和高度的区域');
    calibrateChange(()=>{
      for(const axis of heatmapAxes){
        const bounds=p.heatmap.pixels[axis];
        bounds.fill(null);
        bounds[0]=Math.min(first[axis],pt[axis]);bounds[bounds.length-1]=Math.max(first[axis],pt[axis]);
        updateHeatmapIntervals(p,axis);
      }
      setTool('select');
    },{form:true});
    if(p.heatmap[$('heatmapBoundaryAxis').value].length>1)$('heatmapBoundaryIndex').value='1';
    if(requiredAxes(p).some(axis=>!validHeatmapCalibration(heatmapAxisCalibration(p,axis))))$('calibrationPanel').open=true;
    return;
  }
  if(tool==='heatmap-boundary'){
    const {axis,index}=heatmapCapture;
    const bounds=p.heatmap.pixels[axis],previous=bounds.slice(0,index).filter(finite).at(-1),next=bounds.slice(index+1).find(finite);
    if(finite(previous)&&previous>=pt[axis]||finite(next)&&next<=pt[axis])
      throw Error('共享边界须按从左到右或从上到下排列');
    calibrateChange(()=>{
      bounds[index]=pt[axis];
      updateHeatmapIntervals(p,axis);
      const last=bounds.length-1;
      if(index===last||index+1===last&&finite(bounds[last]))setTool('select');
      else heatmapCapture.index++;
    },{form:true});
    if(heatmapCapture){
      $('heatmapBoundaryIndex').value=heatmapCapture.index;
      $('hint').textContent='继续点击 '+axis.toUpperCase()+' 轴 '+$('heatmapBoundaryIndex').selectedOptions[0].textContent+'。';
    }
    return;
  }
  if(tool==='heatmap-color'){
    const index=heatmapCapture.index??p.heatmap.colorPoints.length;
    if(index>=64)throw Error('色标最多支持 64 个校准点');
    calibrateChange(()=>{
      p.heatmap.colorPoints[index]={...pt,value:p.heatmap.colorPoints[index]?.value??null};
      setTool('select');
    },{form:true});
    $('heatmapColorPoints').querySelector('[data-hm-color="'+index+'"]').focus();
    return;
  }
  const geometry=heatmapGeometry();
  const band=axis=>geometry[axis].findIndex(range=>range&&pt[axis]>=range[0]&&pt[axis]<range[1]);
  const column=band('x'),row=band('y');
  const index=column>=0&&row>=0?row*p.heatmap.x.length+column:null;
  if(tool==='select'){
    if(index!==null)selectHeatmapCell(index);
    return;
  }
  if(tool==='heatmap-state'){
    if(index===null)throw Error('请先定位网格，再点击单元格内部');
    paintHeatmapState(index);
    return;
  }
  if(index===null&&(!heatmapCell(selected)||heatmapBounds(geometry,heatmapCell(selected))))
    throw Error('请点击已定位的格子，或选中一个尚未定位的格子再局部取色');
  if(tool==='heatmap-measure')heatmapMeasure({point:pt,index:index??selected});
}

function drawCalibrationPoints(a,mark){
  const axis=p.axes[a];
  for(const [i,scale] of (axis.segments??[axis]).entries()){
    const label=a.toUpperCase()+(axis.segments?(i+1)+'.':'');
    for(const n of [1,2])if(scale['point'+n])mark(scale['point'+n],'#007bea',label+n);
    if(axis.segments&&tool==='calibrate'){
      if(scale.startPoint)mark(scale.startPoint,'#008b7e',label+'起');
      if(scale.endPoint)mark(scale.endPoint,'#008b7e',label+'止');
    }
  }
}
function drawHeatmap(mark) {
  const geometry=heatmapGeometry(),x=geometry.x.filter(Boolean).flat(),y=geometry.y.filter(Boolean).flat();
  if(x.length&&y.length){
    ctx.strokeStyle='#172f39';
    ctx.lineWidth=1/zoom;
    ctx.setLineDash([3/zoom,3/zoom]);
    ctx.beginPath();
    const left=Math.min(...x),right=Math.max(...x),top=Math.min(...y),bottom=Math.max(...y);
    for(const v of unique(x)){ctx.moveTo(v,top);ctx.lineTo(v,bottom);}
    for(const v of unique(y)){ctx.moveTo(left,v);ctx.lineTo(right,v);}
    ctx.stroke();
    ctx.setLineDash([]);
    const cell=heatmapCell(selected),bounds=cell&&heatmapBounds(geometry,cell);
    if(bounds){
      ctx.strokeStyle='#00dfe5';ctx.lineWidth=2/zoom;
      ctx.strokeRect(bounds.x[0],bounds.y[0],bounds.x[1]-bounds.x[0],bounds.y[1]-bounds.y[0]);
    }
  }
  if(heatmapCapture?.first)mark(heatmapCapture.first,'#007bea','角1');
  p.heatmap.colorPoints.forEach((q,i)=>mark(q,'#e85b35','色'+(i+1)));
  const cell=heatmapCell(selected),evidence=cell&&heatmapCellRecord(cell).evidence;
  if(evidence?.source==='heatmap_color'&&evidence.pixel)mark(evidence.pixel,'#00b2bb','采样');
  for(const axis of requiredAxes(p))drawCalibrationPoints(axis,mark);
}

function heatmapAction(fn) {
  try{fn();}catch(e){toast(e.message);}
}

$('heatmapApplyStateNames').onclick=()=>heatmapAction(()=>{
  const input=$('heatmapStateNames');
  const states=new Set();
  input.value.split(/\r?\n/).forEach((line,i)=>{
    if(!line.trim())return;
    let value;
    try{value=readHeatmapState(p,line);}catch{throw Error(`第 ${i+1} 行的状态格式无效`);}
    if(!heatmapLabel(value))throw Error(`第 ${i+1} 行需要文字或数字状态`);
    if(states.has(value))throw Error(`第 ${i+1} 行的状态重复`);
    states.add(value);
  });
  if(!states.size)throw Error('请输入至少一个状态');
  const used=new Set(p.rows.map(row=>row.value));
  for(const value of heatmapStates(p))if(used.has(value))states.add(value);
  change(()=>{p.heatmap.states=[...states];},{form:true});
  input.value='';
});
$('heatmapAddState').onclick=()=>heatmapAction(()=>{
  const input=$('heatmapNewState'),value=readHeatmapState(p,input.value);
  if(!heatmapLabel(value))throw Error('请输入有效状态名称');
  const states=heatmapStates(p);
  if(states.includes(value))throw Error('该状态已存在');
  change(()=>{p.heatmap.states=[...states,value];},{form:true});
  input.value='';
});
$('heatmapStateOrdinal').onchange=()=>change(()=>{
  p.heatmap.stateOrdinal=$('heatmapStateOrdinal').checked;
},{form:true});
$('heatmapStateList').onchange=event=>{
  const {hmState}=event.target.dataset;
  if(hmState===undefined)return;
  const states=heatmapStates(p),before=states[+hmState];
  const changed=change(()=>{
    const value=readHeatmapState(p,event.target.value);
    if(value===before)return;
    if(!heatmapLabel(value)||states.includes(value))throw Error('状态名称必须有效且唯一');
    states[+hmState]=value;p.heatmap.states=states;
    for(const row of p.rows)if(row.value===before)row.value=value;
  },{form:true});
  if(!changed)event.target.value=heatmapStateText(before);
};
$('heatmapStateList').onclick=event=>{
  const {hmStateAction,index}=event.target.dataset;
  if(!hmStateAction)return;
  const states=heatmapStates(p),i=+index,value=states[i];
  if(hmStateAction==='delete'&&p.rows.some(row=>row.value===value)&&
      !confirm('删除此状态会将其对应的格子清空。继续？'))return;
  change(()=>{
    if(hmStateAction==='delete'){
      states.splice(i,1);
      editHeatmapRecords(p.rows.filter(row=>row.value===value).map(row=>({x:row._xKey,y:row._yKey})));
    }else{
      const j=i+(hmStateAction==='up'?-1:1);
      [states[i],states[j]]=[states[j],states[i]];
    }
    p.heatmap.states=states;
  },{form:true});
};
$('heatmapFillBlank').onclick=()=>fillHeatmapState(false);
$('heatmapFillAll').onclick=()=>fillHeatmapState(true);
$('tableBody').addEventListener('click',event=>{
  const index=event.target.dataset.heatmapCell;
  if(tool==='heatmap-state'&&index!==undefined)paintHeatmapState(+index);
});

$('heatmapResize').onclick=()=>heatmapAction(()=>{
  const x=Number($('heatmapColumns').value),y=Number($('heatmapRows').value);
  if(!x||!y)throw Error('请输入至少一行和一列');
  resizeHeatmap(x,y);
});
$('heatmapAxes').onclick=e=>{
  const {hmAxis,hmIndex,hmAction}=e.target.dataset;
  if(hmAction)heatmapAction(()=>reshapeHeatmapAxis(hmAxis,hmAction,Number(hmIndex)));
};
$('heatmapAxes').onchange=e=>{
  const {hmAxis,hmIndex,hmField}=e.target.dataset;
  if(!hmField)return;
  const band=p.heatmap[hmAxis][hmIndex],input=e.target;
  change(()=>{
    if(hmField==='label')band.label=input.value;
    else{
      const [start,end]=heatmapIntervals(p,hmAxis)[Number(hmIndex)];
      delete band.savedInterval;
      Object.assign(band,{start,end,fromPixels:false,[hmField]:input.value===''?null:input.valueAsNumber});
    }
  });
  if(hmField!=='label'){
    const fields='[data-hm-axis="'+hmAxis+'"][data-hm-index="'+hmIndex+'"]';
    const group=$('heatmapAxes');
    for(const edge of ['start','end'])group.querySelector(fields+'[data-hm-field="'+edge+'"]').value=band[edge]??'';
    group.querySelector(fields+'[data-hm-action="pixels"]').disabled=false;
    syncHeatmapGridStatus();
  }
};
$('heatmapBoundaryAxis').onchange=syncHeatmapBoundaryOptions;
$('heatmapCorners').onclick=()=>heatmapAction(()=>startHeatmapCapture('heatmap-corners'));
$('heatmapBoundary').onclick=()=>heatmapAction(()=>startHeatmapCapture('heatmap-boundary',{
  axis:$('heatmapBoundaryAxis').value,index:Number($('heatmapBoundaryIndex').value)
}));
$('heatmapClearGrid').onclick=()=>calibrateChange(()=>{
  for(const axis of heatmapAxes){p.heatmap.pixels[axis].fill(null);updateHeatmapIntervals(p,axis);}
},{form:true});
$('heatmapColorPoint').onclick=()=>heatmapAction(()=>startHeatmapCapture('heatmap-color'));
$('heatmapColorPoints').onclick=e=>{
  const {hmRetake,hmRemoveColor}=e.target.dataset;
  if(hmRetake!==undefined)heatmapAction(()=>startHeatmapCapture('heatmap-color',{index:Number(hmRetake)}));
  if(hmRemoveColor!==undefined)calibrateChange(()=>p.heatmap.colorPoints.splice(Number(hmRemoveColor),1),{form:true});
};
$('heatmapColorPoints').onchange=e=>{
  const {hmColor}=e.target.dataset;
  if(hmColor!==undefined)calibrateChange(()=>{
    const value=e.target.value.trim(),percent=printedPercent(value);
    if(value&&!finite(percent??Number(value)))throw Error('色标刻度需要有限数值');
    if(percent!==null)recordPercentScale('color',percent);
    p.heatmap.colorPoints[hmColor].value=value?percent??Number(value):null;
  });
};
$('heatmapMeasureCell').onclick=()=>heatmapAction(()=>heatmapMeasure());
$('heatmapMeasureBatch').onclick=()=>heatmapAction(()=>heatmapMeasure({batch:true}));
$('heatmapMissing').onclick=()=>{
  change(()=>{editHeatmapRecords([manualHeatmapRecord(heatmapCell(selected),null)]);advanceHeatmapCell();});
};
$('heatmapOmit').onclick=()=>{
  change(()=>{editHeatmapRecords([{...heatmapCell(selected),evidence:{source:'heatmap_omitted',role:'structure'}}]);advanceHeatmapCell();});
};
$('heatmapClearCell').onclick=()=>change(()=>editHeatmapRecords([manualHeatmapRecord(heatmapCell(selected),undefined)]));
$('heatmapAcceptEstimate').onclick=()=>{
  const cell=heatmapCell(selected),{evidence}=heatmapCellRecord(cell);
  change(()=>{editHeatmapRecords([{...cell,value:evidence.value,evidence:{...evidence,accepted:true}}]);advanceHeatmapCell();});
};
$('heatmapApplyPaste').onclick=()=>heatmapAction(()=>pasteHeatmap($('heatmapPaste').value));
$('tableBody').addEventListener('focusin',e=>{
  if(e.target.dataset.heatmapCell!==undefined)selectHeatmapCell(Number(e.target.dataset.heatmapCell));
});
$('tableBody').addEventListener('change',e=>{
  if(e.target.dataset.heatmapCell!==undefined)editHeatmapValue(Number(e.target.dataset.heatmapCell),e.target.value);
});
function moveRecordInput(input,step){
  const rows=$('tableBody').rows,origin=input.closest('tr').sectionRowIndex;
  const field=['data-key','data-wf','data-mosaic-field'].find(name=>input.hasAttribute(name));
  const selector=field?'input['+field+'="'+CSS.escape(input.getAttribute(field))+'"]':'input';
  const column=input.closest('td').cellIndex;
  const find=row=>{
    const container=field?row:row?.cells[column];
    return [...container?.querySelectorAll(selector)??[]].find(candidate=>
      ['text','number'].includes(candidate.type)&&!candidate.disabled&&!candidate.readOnly&&
      candidate.dataset.outlier===input.dataset.outlier&&candidate.getClientRects().length);
  };
  for(let index=origin+step;rows[index];index+=step){
    if(!find(rows[index]))continue;
    input.blur();
    const next=find(rows[index]);
    if(!next)return;
    next.focus({preventScroll:true});
    next.click();
    next.select();
    next.scrollIntoView({block:'nearest',inline:'nearest'});
    return;
  }
}
$('tableBody').addEventListener('keydown',e=>{
  if(!e.defaultPrevented&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&
      ['ArrowUp','ArrowDown'].includes(e.key)&&e.target instanceof HTMLInputElement&&
      ['text','number'].includes(e.target.type)&&!e.target.readOnly){
    e.preventDefault();
    moveRecordInput(e.target,e.key==='ArrowUp'?-1:1);
    return;
  }
  if(categoryScatter(p)&&e.target.dataset.key===otherAxis(lineCategoryAxis(p))&&!e.isComposing&&(e.key==='Enter'||e.key==='Tab'&&!e.shiftKey)){
    if(e.target.value!==e.target.defaultValue){
      e.preventDefault();
      if(editScatterValue(e.target)&&!focusScatterInput())e.target.blur();
    }
    return;
  }
  const index=e.target.dataset.heatmapCell;
  if(index===undefined||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  if(e.key!=='Enter')return;
  e.preventDefault();
  if(editHeatmapValue(Number(index),e.target.value))advanceHeatmapCell(true);
});
$('tableBody').addEventListener('paste',e=>{
  const index=e.target.dataset.heatmapCell,raw=e.clipboardData?.getData('text/plain');
  if(index===undefined||!raw||!/[\r\n\t,]/.test(raw))return;
  e.preventDefault();
  heatmapAction(()=>pasteHeatmap(raw,Number(index)));
});

const seriesBulkHint=$('seriesBulkHint').textContent;
function scatterName(name){return (categoryScatter(p)||isViolin(p))&&name===UNNAMED_CATEGORY?'':name;}
function syncForm(){
  $('waterfallControls').hidden=!isWaterfall(p);
  $('waterfallSeries').hidden=!stackedWaterfall(p);
  if(stackedWaterfall(p))$('waterfallCount').value=p.series.length;
  $('scatterOrientationLabel').hidden=!categoryScatter(p);
  if(categoryScatter(p))$('scatterOrientation').value=lineCategoryAxis(p);
  $('seriesBulkHint').textContent=ordinaryStack(p)?'按名称保留原有数据，重名系列按出现顺序匹配。新增系列留空，删除或改名会移除原系列的全部记录。':categoryScatter(p)||isViolin(p)?'按位置应用。空行保留为未命名系列，同名系列相互独立。':seriesBulkHint;
  ensureIdentities(p);syncTypes();$('seriesNames').value=p.series.map(s=>scatterName(s.name)).join('\n');for(const key of ['title','xTitle','yTitle','notes'])$(key).value=p[key]??'';$('legend').checked=p.legend;$('reviewed').checked=!!p.reviewed;syncCategoryList();$('xTypeLabel').hidden=!isArea(p)&&!isLine(p);
const axisTypes=[['quantitative','连续数值'],['nominal','离散类别']];
if(isSmoothLine(p)||isArea(p)||isAreaLine(p))axisTypes.push(['temporal',isArea(p)?'连续时间':'时间']);
options($('xType'),axisTypes,nominalType(p.xType)?'nominal':p.xType);
$('lineModeNote').textContent=isSmoothLine(p)?'可使用双数值轴，或一条类别／时间轴配一条数值轴。各模式分别保存记录和校准。':'折线图支持双连续轴或一个类别轴。各模式分别保存记录、校准和像素位置，切回可继续。';
$('yTypeLabel').hidden=$('lineModeNote').hidden=!isLine(p);
if(isLine(p))options($('yType'),hasSeriesAxes(p)?axisTypes.slice(0,1):axisTypes,nominalType(p.yType)?'nominal':p.yType);
$('areaModeNote').hidden=!isArea(p);$('addSeries').hidden=p.kind.endsWith('_1');$('activeSeries').closest('label').hidden=p.kind.endsWith('_1');$('seriesSection').hidden=p.kind.endsWith('_1')&&!p.legend;$('roleLabel').hidden=!p.kind.startsWith('line');$('connect').closest('label').hidden=!p.kind.startsWith('line');$('tableNote').textContent=bar()?(hasErrors(p)?'下限 / 上限是绝对数值界限，不是误差长度。':isStack(p)?'数据记录保留段起点 / 段终点供测量核对；普通堆叠的精简 GT / 导出 GT 统一使用 value、stack_order，不导出这些中间端点。':'每条记录对应一个柱子。'):p.kind.startsWith('line')?'默认按取点顺序连接；复杂路径可展开高级字段调整顺序。':'每条记录对应一个可见散点。';$('categoryLabel').hidden=!categorical();$('activeCategoryLabel').hidden=!categorical();const order=annotationOrder(p);$('orderGuide').textContent=order.records;$('seriesOrderNote').textContent=order.series;$('categoryOrderNote').textContent=order.category;
const active=$('activeSeries').value;options($('activeSeries'),p.series.map((s,i)=>[s.key,scatterName(s.name)+'（'+(i+1)+'）']),active);options($('activeCategory'),p.categoryObjects.map((c,i)=>[c.key,scatterName(c.name)+'（'+(i+1)+'）']),$('activeCategory').value);
$('seriesList').innerHTML=p.series.map((s,i)=>`<div class="series-row"><input type="color" aria-label="系列颜色" value="${esc(s.color||'#008b7e')}" data-series="${i}" data-prop="color">${typeof trainingMode!=='undefined'&&trainingMode?`<button type="button" data-eyedrop-series="${i}" title="从原图吸取该系列颜色">🎯</button>`:''}<input aria-label="系列名称" value="${esc(scatterName(s.name))}" data-series="${i}" data-prop="name">${isComposite(p)?`<select aria-label="系列角色" data-series="${i}" data-prop="role"><option value="bar" ${s.role==='bar'?'selected':''}>柱</option><option value="line" ${s.role==='line'?'selected':''}>线</option></select>`:''}${hasSeriesAxes(p)&&!isHistogram(p)&&!isArea(p)&&(!isComposite(p)||s.role==='line')?`<select aria-label="系列 Y 轴" data-series="${i}" data-prop="yAxis"><option value="left" ${seriesSide(p,s)==='left'?'selected':''}>左 Y 轴</option><option value="right" ${seriesSide(p,s)==='right'?'selected':''}>右 Y 轴</option></select>`:''}<button data-move-series="${i}" data-delta="-1" title="上移">↑</button><button data-move-series="${i}" data-delta="1" title="下移">↓</button><button data-remove-series="${i}" title="删除系列">×</button></div>${typeof trainingMode!=='undefined'&&trainingMode?`<div class="series-row" style="margin:-2px 0 8px 34px;font-size:11px"><select aria-label="线型" data-series="${i}" data-prop="strokeDash" style="padding:3px"><option value="solid" ${(s.strokeDash||'solid')==='solid'?'selected':''}>实线</option><option value="dashed" ${s.strokeDash==='dashed'?'selected':''}>虚线</option><option value="dotted" ${s.strokeDash==='dotted'?'selected':''}>点线</option><option value="dashdot" ${s.strokeDash==='dashdot'?'selected':''}>点划线</option></select><select aria-label="点形" data-series="${i}" data-prop="shape" style="padding:3px"><option value="none" ${(!s.shape||s.shape==='none')?'selected':''}>无/默认点</option><option value="circle" ${s.shape==='circle'?'selected':''}>圆点</option><option value="square" ${s.shape==='square'?'selected':''}>方块</option><option value="triangle-up" ${s.shape==='triangle-up'?'selected':''}>上三角</option><option value="triangle-down" ${s.shape==='triangle-down'?'selected':''}>下三角</option><option value="diamond" ${s.shape==='diamond'?'selected':''}>菱形</option><option value="cross" ${s.shape==='cross'?'selected':''}>十字</option></select><input type="number" aria-label="透明度" min="0.1" max="1" step="0.1" value="${s.opacity??1}" data-series="${i}" data-prop="opacity" style="width:54px;padding:3px" title="透明度 (0.1-1.0)"></div>`:''}`).join('');
syncStatForm();syncBubbleForm();syncCompositeForm();syncHeatmapForm();syncPercentStackRatioCategories();syncRadarForm();syncSmoothForm();syncForestForm();syncStackEntryForm();syncMosaicForm();syncLayerControls();syncViolinForm();if(typeof syncVisualForm==='function')syncVisualForm();
syncBandForm();
if(isWaterfall(p)){
  $('addRow').hidden=true;
  $('legend').parentElement.hidden=!stackedWaterfall(p);
  $('tableNote').textContent='选行后可重新取点。手填保留原值，取点保留终点。总量（含小计）重置累计基准。';
}
if(isScatterPoint(p)||isScatterLine(p)){
  const types=[['quantitative','连续数值'],['temporal','连续时间']];
  for(const axis of ['x','y']){
    $(axis+'TypeLabel').hidden=lineCategoryAxis(p)===axis||axis==='y'&&(hasSeriesAxes(p)||isScatterLine(p));
    options($(axis+'Type'),types,p[axis+'Type']??'quantitative');
  }
}
if(categoryScatter(p))$('tableNote').textContent='每个组合预留一行，未填写或已标空的行不导出。输入后按 Enter 或 Tab 跳到下一待标组合。选回组合后可新增记录或再次取点。';
if(stackGrid(p)){
  $('addRow').hidden=true;
  $('tableNote').textContent='每个类别与系列对应一行，可直接填写段值或选行取点。标空会移除该段，可撤销。↑ ↓ 调整记录和画布编号，堆叠顺序在系列列表中调整。';
}
if(isHistogram(p)){
  $('legend').parentElement.hidden=p.kind.endsWith('_1');
  $('seriesSection').hidden=p.kind.endsWith('_1');
  $('orderGuide').textContent='按原图或可靠数据源逐箱填写边界和统计值，并保留轴标题及单位。';
  $('tableNote').textContent=isHistogramStack(p)?
    '为每条记录选择分箱和系列。选中记录后可单独取点测量该段的统计值。':
    '每行对应一个分箱和系列。可直接录入或编辑。像素测量依图像分辨率保留有效数字，人工数值保留录入精度。';
  $('seriesOrderNote').textContent=isHistogramStack(p)?
    (horizontal()?'按从左到右排列系列。':'按从底到顶排列系列。')+'用 ↑ / ↓ 调整全局堆叠顺序。':
    '填写原图中唯一的系列名称。各系列可以使用不同的分箱边界。';
}
if(isArea(p)){
  $('legend').parentElement.hidden=!isAreaLine(p);
  $('seriesSection').hidden=p.kind.endsWith('_1')&&(!isAreaLine(p)||!p.legend);
  $('tableNote').textContent=isAreaStack(p)?'每层记录累计上界 y 和实际下界 baseline；贡献值 = y − baseline。堆叠顺序在系列列表中调整。':'每个 X 记录数据值 y 和参考基线 baseline，数据值可在基线上方或下方。';
}
if(!isHeatmap(p)&&tool.startsWith('heatmap-')||isHeatmap(p)&&!['select','calibrate'].includes(tool)&&!tool.startsWith('heatmap-')||
    isHeatmap(p)&&tool==='calibrate'&&!requiredAxes(p).length||!isArea(p)&&tool.startsWith('area-')||
    tool==='series-retake'&&!canRetakePoint(p)||
    tool==='pie-angle'&&(!isPie(p)||!isMultiRingPie(p)&&p.valueMode!=='percent'||!image))setTool('select');
else{axisForm();syncAssist();}}
function syncLayerControls(){
  $('histogramLineFields').hidden=!p.layerPeer;
  if(!p.layerPeer)return;
  const [bars,lines]=pairedLayers(p);
  const scatter=isScatterLine(p),line=isLine(p),area=isAreaLine(p);
  options($('measureLayer'),[area?['areas','面积测量']:scatter?['points','散点测量']:['bars','直方图测量'],['lines','曲线测量']],
    line?'lines':area?'areas':scatter?'points':'bars');
  const modes=area?(line?['line_1','line_n']:['area_1','area_n','area_stack']):scatter?(line?['line_1','line_n']:pointKinds):line?curveKinds:histogramLineKinds;
  options($('layerMode'),modes.map(kind=>[kind,(scatter||area)&&line?(kind==='line_1'?'单条曲线':'多条曲线'):labels[kind]]),area?areaVariant(p.kind):p.kind);
  $('layerHelp').textContent=p.dualYAxis?'两层共用 X 轴，按系列所属轴测量 Y 值。':scatter?'两层共用连续 X 轴和数值 Y 轴。切换测量对象可分别录入系列名称和采样点。':'只需校准一次 X、Y 轴。切换测量对象可分别编辑分箱和曲线点。';
  $('seriesMapping').parentElement.hidden=!scatter||(!p.legend&&p.kind.endsWith('_1'));
  options($('seriesMapping'),[['color','颜色'],line?['strokeDash','线型']:['shape','形状'],
    ['both',line?'颜色和线型':'颜色和形状']],p.seriesMapping??'color');
  $('sharedColor').checked=!!p.sharedColor;
  $('sharedColor').parentElement.hidden=scatter?
    [bars,lines].some(part=>!part.legend&&part.kind.endsWith('_1')||['shape','strokeDash'].includes(part.seriesMapping)):
    bars.kind.endsWith('_1')||(!lines.legend&&lines.kind.endsWith('_1'));
  for(const id of ['xTypeLabel','yTypeLabel','lineModeNote','advancedFieldsLabel'])$(id).hidden=true;
  if(area){
    $('xTypeLabel').hidden=false;
    $('legend').parentElement.hidden=false;
    $('sharedColor').parentElement.hidden=![bars,lines].every(areaLineNamed);
    $('layerHelp').textContent='面积和曲线共用 X 轴，分别录入系列和采样点。双 Y 轴下所有面积使用同一侧。';
    if(line)$('tableNote').textContent='按 X 单向取点，每个系列可单独选择普通折线或平滑曲线。';
    return;
  }
  if(line)$('tableNote').textContent=scatter?'直线取两个端点，折线按顺序取转折点，平滑曲线按 X 单向采样。':'按 X 单向逐条取点。曲线采样位置与直方图分箱相互独立。';
}
$('seriesMapping').onchange=()=>change(()=>p.seriesMapping=$('seriesMapping').value,{form:true});
$('curveType').onchange=()=>change(()=>{
  const key=assist().series;
  if($('curveType').value==='straight'&&p.rows.filter(r=>identity(r)===key).length>2)
    throw Error('请先将当前系列删减至两个端点');
  p.series.find(s=>s.key===key).curveType=$('curveType').value;
},{form:true})||syncAssist();
$('measureLayer').onchange=()=>{
  if(drag)endDrag();
  const picking=tool==='point';
  const [bars,lines]=pairedLayers(p);
  p={...(isLine(p)?bars:lines),layerPeer:localLayer(p)};
  selected=-1;hover=null;pendingStart=null;selectedHandle='pixel';
  setTool('select');
  refresh(true);
  resumeTool();
  if(picking&&image)setTool('point');
};
$('layerMode').onchange=()=>{
  let kind=$('layerMode').value;
  if(isAreaLine(p)&&isSmoothArea(p))kind=kind.replace('area_','area_smooth_');
  const toggle=isLine(p)&&kind.endsWith('_1')===p.kind.endsWith('_1');
  if(!toggle&&(p.rows.length||p.histogramBins?.length)&&!confirm('切换模式会清空当前测量对象的记录，保留另一层和共享轴。继续？')){
    syncLayerControls();return;
  }
  if(toggle)p.kind=kind;
  else{
    const next=fresh(kind);
    if(isLine(next))for(const series of next.series)series.yAxis='right';
    if(isAreaLine(p)){
      next.xType=p.xType;next.categoryObjects=p.categoryObjects;next.categories=p.categories;
      if(isArea(next)&&!isAreaStack(next))for(const series of next.series)series.baselineMode='fixed';
      if(p.assist)next.assist={categoryPixels:p.assist.categoryPixels};
    }
    if(isScatterLine(p)){next.xType=p.xType;next.lineModes=p.lineModes;}
    if(isScatterLine(p)&&isLine(next))for(const series of next.series)series.curveType=defaultScatterCurve;
    for(const key of sharedLayerKeys)if(key in p)next[key]=p[key];
    p={...next,layerPeer:p.layerPeer};
  }
  if(!toggle)for(const key of ['past','next'])annotationHistory.data[key]=annotationHistory.data[key].filter(e=>e.layer!==isLine(p));
  selected=-1;hover=null;pendingStart=null;
  dirty();setTool('select');refresh(true);
};
$('sharedColor').onchange=()=>{p.sharedColor=$('sharedColor').checked;dirty();refresh();};
function syncCompositeForm(){
  const composite=isComposite(p),seriesAxes=supportsSeriesAxes(p);
  $('dualAxisFields').hidden=!seriesAxes||categoryScatter(p)&&(p.xType!=='nominal'||p.yType!=='quantitative');
  $('commonBarAxisLabel').hidden=!p.dualYAxis||!composite&&!isHistogramLine(p)&&!isAreaLine(p);
  $('commonBarAxisTitle').textContent=composite?'柱子所属轴':isAreaLine(p)?'面积所属轴':'直方图所属轴';
  $('commonBarAxis').value=p.barAxis??'left';
  if(p.dualYAxis&&p.layerPeer&&!isHistogram(p))$('seriesSection').hidden=false;
  $('compositeFields').hidden=!composite;
  $('dualAxisCaption').textContent='启用双 Y 轴';
  $('dualYAxis').checked=!!p.dualYAxis;
  $('rightYTitle').value=p.rightYTitle||'';
  $('rightYTitleLabel').hidden=!p.dualYAxis;
  if(!composite)return;
  $('compositeErrors').checked=!!p.errorBars;
  $('connect').closest('label').hidden=false;$('tableNote').textContent='类别轴共用；每条记录的数值按系列角色对应柱端点或折线点。误差界限只属于柱，路径顺序只属于线。';
  if(!requiredAxes(p).includes(calTarget[0]))calTarget='y1';
}
function requireAxisCalibration(axis){
  const cal=p.axes[axis];
  if(cal?.segments&&!cal.calibrated)throw Error('请先完成 '+axisDisplayName(p,axis)+' 的所有区间校准');
  if(!cal?.calibrated)throw Error('请先校准 '+axisDisplayName(p,axis)+'的两个刻度');
  pixelToValue(cal.p1,cal);
}
function remeasureSeriesY(index,axis,part=p){
  const evidence=part.evidence?.[index],row=part.rows[index];
  if(!evidence)return;
  if(isArea(part)){
    if(evidence.pixel||evidence.baselinePixel||evidence.fixedBaselinePixel)requireAxisCalibration(axis);
    recalculateAreaRow(part,row,evidence,axis);
    return;
  }
  if(isHistogram(part)){
    if(!histogramHasEvidence(part,'value',evidence))return;
    requireAxisCalibration(axis);
    row.value=histogramMeasuredValue(part,'value',evidence);
    return;
  }
  if(row.samples&&supportsBarSamples(part))recalculateBarSamples(part,index,axis);
  const fields=isBar(part)?['value','upper','lower']:['y','upper','lower'];
  for(const field of fields){
    const point=evidence[field==='upper'||field==='lower'?field+'Pixel':'pixel'];
    if(!point||field==='y'&&evidence.manualY)continue;
    requireAxisCalibration(axis);
    row[field]=measureProjectAxis(part,axis,point.y);
    clearMeasuredField(row,field);
  }
  if(hasScatterErrors(part)){
    if(evidence.manualY)projectScatterCenter(part,index,'y');
    recalculateScatterBounds(part,index,axis);
  }
}
function changeSeriesAxis(key,side){
  if(!hasSeriesAxes(p)||!['left','right'].includes(side))throw Error('请选择左或右 Y 轴');
  const series=p.series.find(item=>item.key===key);
  if(!series||seriesSide(p,series)===side)return;
  series.yAxis=side;
  const axis=measurementAxis(p,key);
  p.rows.forEach((row,index)=>{if(identity(row)===key)remeasureSeriesY(index,axis);});
}
function toggleSeriesAxes(enabled){
  if(enabled&&(p.yType??'quantitative')!=='quantitative')throw Error('启用双 Y 轴前，请将 Y 轴切换为连续数值');
  if(enabled){
    if(p.layerPeer&&!p.axes.r)for(const s of dualParts(p)[1].series)s.yAxis='right';
    p.axes.r??=newRightAxis();
    p.rightYTitle??='';
  }
  p.dualYAxis=enabled;
  if(enabled&&!p.axes.r.calibrated)return;
  for(const part of dualParts(p)){
    const right=new Set(part.series.filter(s=>seriesSide(part,s)==='right').map(s=>s.key));
    part.rows.forEach((row,index)=>{
      if(right.has(identity(row)))remeasureSeriesY(index,enabled?'r':'y',part);
    });
  }
}
$('commonBarAxis').onchange=e=>{
  if(!change(()=>{
    p.barAxis=e.target.value;
    const [bars]=dualParts(p);
    bars.rows.forEach((row,index)=>{
      if(isArea(bars)||isHistogram(bars)||compositeRole(bars,identity(row))==='bar')
        remeasureSeriesY(index,measurementAxis(bars,identity(row)),bars);
    });
  },{form:true}))syncForm();
};
$('dualYAxis').onchange=()=>{
  if(!change(()=>toggleSeriesAxes($('dualYAxis').checked),{form:true}))syncForm();
};
$('rightYTitle').onchange=()=>change(()=>p.rightYTitle=$('rightYTitle').value,{form:true});
$('compositeErrors').onchange=()=>change(()=>{if(!$('compositeErrors').checked&&p.rows.some(r=>present(r.lower)||present(r.upper)))throw Error('请先清除已有误差上下界再关闭误差棒');p.errorBars=$('compositeErrors').checked;},{form:true});
function calibrationTargets(a){
  return p.axes[a].segments?.flatMap((_,i)=>['start','end','p1','p2'].map(field=>a+':'+i+':'+field))??[a+'1',a+'2'];
}
function switchCalibration(axis,enabled){
  if(enabled){
    const {savedSegments,...ordinary}=axis;
    return {ordinary,reverse:ordinary.reverse,type:savedSegments?.type??ordinary.type,base:savedSegments?.base??ordinary.base,
      segments:savedSegments?.segments??[{},{}]};
  }
  const {ordinary,segments,type}=axis;
  return {...ordinary,savedSegments:{segments,type,base:axis.base??10}};
}
function refreshAxisCalibration(a){
  const axis=p.axes[a];
  if(axis.segments){
    // Existing direction and projection helpers read the active axis's first tick pair.
    for(const key of ['p1','p2','v1','v2','point1','point2'])axis[key]=axis.segments[0][key]??null;
    if(!updateNumericCalibration(axis))return;
  }
  if(isHeatmap(p))updateHeatmapCalibration(a);
  else if(p.layerPeer||isHistogram(p))updateHistogramCalibration(a);
  else if(isPercentStack(p))updatePercentStackCalibration(a);
  else{
    if(!axis.segments&&(axis.calibrated||axis.point1&&axis.point2))updateNumericCalibration(axis);
    recalculate(a);
  }
}
function logBaseInput(a,axis,index){
  if(axis.type!=='log')return '';
  const segment=index===undefined?'':'data-segment="'+index+'"';
  const base=axis.segments?.[index]?.base??axis.base??10;
  return `<label>对数底数<input data-axis="${a}" ${segment} data-field="base" inputmode="decimal" placeholder="10" value="${esc(base)}" title="大于 0 且不等于 1，也可输入 e"></label>`;
}
function segmentForm(a,axis,ticks){
  const button=(i,field,label)=>{
    const target=a+':'+i+':'+field;
    return `<button data-tick="${target}" class="${tool==='calibrate'&&calTarget===target?'active':''}">${label}</button>`;
  };
  const fields=axis.segments.map((segment,i)=>{
    const edges=['start','end'].map((field,j)=>`<div class="tick-row">
      ${button(i,field,j?'取终点':'取起点')}<label>边界像素<input type="number" step="any" data-axis="${a}" data-segment="${i}" data-field="${field}" value="${segment[field]??''}"></label></div>`).join('');
    return `<h4>区间 ${i+1}</h4>${logBaseInput(a,axis,i)}${edges}${ticks(segment,i)}`;
  }).join('');
  return `<label>区间数量<input type="number" min="2" max="100" step="1" data-axis="${a}" data-field="count" value="${axis.segments.length}"></label>
    <p class="muted">每段先取两个有效边界，再取段内两个已知刻度。起止顺序不限，断轴留白请排除在外。</p>${fields}`;
}
function axisForm(){
  const required=requiredAxes(p);
  $('calibrationPanel').hidden=!required.length&&!isRadar(p);
  $('cartesianCalibration').hidden=!required.length;
  if((isLine(p)||isForest(p)||supportsSeriesAxes(p)||isBubble(p))&&required.length&&!required.includes(calTarget[0]))calTarget=required[0]+'1';
  const targets=required.flatMap(calibrationTargets);
  if(targets.length&&!targets.includes(calTarget))calTarget=targets.find(t=>t[0]===calTarget[0])??targets[0];
  const dualCategory=hasSeriesAxes(p)&&(isBar(p)||lineCategoryAxis(p)==='x');
  $('categoryAxisNote').hidden=isBubble(p)||required.length===2&&!dualCategory;
  $('categoryAxisNote').textContent=dualCategory?'X 轴是类别轴，无需数值标定。':required.length===1?
    (required[0]==='x'?'Y':'X')+' 轴是类别轴，无需数值标定；在类别顺序中填写标签即可。':'';
  $('axisFields').innerHTML=required.map(a=>{
    const axis=p.axes[a],effective=isHeatmap(p)?heatmapAxisCalibration(p,a):axis,time=a===smoothTimeAxis(p);
    const ticks=(scale,i)=>[1,2].map(n=>{
      const segment=i===undefined?'':'data-segment="'+i+'"';
      const target=segment?a+':'+i+':p'+n:a+n;
      const pixel=scale['p'+n],gridPixel=segment?null:effective['p'+n];
      const placeholder=!finite(pixel)&&finite(gridPixel)?` placeholder="网格边界 ${gridPixel.toFixed(1)}"`:'';
      return `<div class="tick-row"><button data-tick="${target}" class="${tool==='calibrate'&&calTarget===target?'active':''}">${isComposite(p)?a==='r'?'右Y':'左Y':a.toUpperCase()}${n} 取刻度</button><label>原图像素<input type="number" step="any" data-axis="${a}" ${segment} data-field="p${n}" value="${pixel??''}"${placeholder}></label><label>${time?'真实时间':'真实数值'}<input type="text" inputmode="${time?'text':'decimal'}" data-axis="${a}" ${segment} data-field="v${n}" value="${esc(time?axis.timeLabels?.[n-1]:scale['v'+n])}"${time?' placeholder="如 2024-01、1月、Jan、12:30"':''}></label></div>`;
    }).join('');
    const title=axisDisplayName(p,a);
    return `<div class="axis-group"><h4>${title} <small data-axis-status="${a}"></small></h4>${time?'':`
      <label class="check"><input type="checkbox" data-axis="${a}" data-field="type" ${axis.type==='log'?'checked':''}> 启用对数轴</label>
      ${axis.segments?'':logBaseInput(a,axis)}
      <label class="check"><input type="checkbox" data-percent-scale="${a}" ${(extendedStack(p)?p.percentLabels?.[a]:percentLabels(p,a))?'checked':''}> 原图数字带 %（25% 录入 25）</label>
      <label class="check"><input type="checkbox" data-axis="${a}" data-field="segmented" ${axis.segments?'checked':''}> 分段校准</label>`}${axis.segments?segmentForm(a,axis,ticks):ticks(axis)}</div>`;
  }).join('');
  if(tool==='calibrate'&&targets.includes(calTarget)&&calTarget.includes(':')){
    const [a,index,field]=calTarget.split(':');
    const name={start:'起始边界',end:'结束边界',p1:'刻度 1',p2:'刻度 2'}[field];
    $('hint').textContent='点击原图，选取 '+axisDisplayName(p,a)+' 区间 '+(+index+1)+' 的'+name;
  }
  if(isHeatmap(p))$('axisFields').insertAdjacentHTML('beforeend',`<label><input type="checkbox" data-percent-scale="color" ${percentLabels(p,'color')?'checked':''}> 色标数字带 %（25% 录入 25）</label>`);
  syncCalibrationStatus();
}
function updateHeatmapCalibration(axis){
  p.axes[axis].calibrated=validHeatmapCalibration(p.axes[axis]);
  updateHeatmapIntervals(p,axis);
}
function syncCalibrationStatus(){
  if(isRadar(p)){
    $('calibrationStatus').textContent='径向轴';
    return;
  }
  const required=requiredAxes(p);
  const calibrated=required.filter(axis=>isHeatmap(p)?
    validHeatmapCalibration(heatmapAxisCalibration(p,axis)):p.axes[axis].calibrated);
  for(const axis of required){
    const cal=p.axes[axis];
    const invalidLog=cal.type==='log'&&!cal.segments&&[cal.v1,cal.v2].some(value=>finite(value)&&value<=0);
    document.querySelector('[data-axis-status="'+axis+'"]').textContent=invalidLog?'对数刻度须大于零':calibrated.includes(axis)?'已校准':'待校准';
  }
  for(const a of required)if(p.axes[a].segments&&!calibrated.includes(a)){
    try{calibrationSegments(p.axes[a]);}
    catch(error){document.querySelector('[data-axis-status="'+a+'"]').textContent=error.message;}
  }
  $('calibrationStatus').textContent=calibrated.length===required.length?'所需数值轴已校准':
    required.some(a=>p.axes[a].segments)?'请完成各区间校准':'先取两个刻度再测量';
}
function columns(){if(extendedStack(p))return [
  ...(!stackEntrySingle(p)?['category']:[]),'value',...(p.stackEntry.mode==='dual'?['absolute_value']:[]),'series'
];if(isForest(p))return forestColumns(p);if(isBubble(p))return [...bubblePositionAxes(p),bubbleField(p),...(bubbleColorActive(p)?['color']:[]),...(bubbleUsesSeries(p)?['series']:[]),'bubbleStatus'];if(isSmoothLine(p)){const axis=lineCategoryAxis(p);return ['x',...(axis==='x'?['_curvePosition']:[]),'y',...(axis==='y'?['_curvePosition']:[]),...(p.kind.endsWith('_n')||p.legend?['series']:[])];}if(isRadar(p))return ['category','value',...(!isSingleRadar(p)||p.legend?['series']:[]),...(isRadarStack(p)?['stack_order']:[])];if(isComposite(p))return ['category','value','series',...(hasErrors(p)?['lower','upper']:[]),...($('advancedFields').checked?['path_order']:[])];if(isPie(p))return isMultiRingPie(p)?['category','value','pieStatus']:['category','value'];if(isBox(p))return ['category',...(groupedBox(p)?['series','boxStatus']:[]),...BOX_FIELDS,'mean','outliers','samples'];const series=p.kind.endsWith('_1')?[]:['series'];if(isArea(p))return [categoryField(p),'y','baseline',...series,...(isAreaStack(p)?['stack_order']:[])];if(isHistogramStack(p))return ['histogram_bin','value','series','stack_order'];if(isHistogram(p))return [...HISTOGRAM_FIELDS,...series];return bar()?['category','value',...series,...(isStack(p)?['start','end']:[]),...(isPercentStack(p)?['difference','stack_order']:[]),...(hasErrors(p)?['lower','upper']:[])]:['x','y',...series,...(!p.layerPeer&&p.kind.startsWith('line')&&$('advancedFields').checked?['path_order']:[])];}
const columnNames={_xSide:'X 误差形式',_ySide:'Y 误差形式',x_lower:'X 下界',x_upper:'X 上界',forestStatus:'标空',boxStatus:'标空',extra_value:'附加值',bubbleStatus:'标注状态',color:'颜色数值',pieStatus:'标注状态',absolute_value:'绝对值',role:'统计角色',group:'分组',weight:'权重',lower_clipped:'下限截断',upper_clipped:'上限截断',size:'大小',size_relative:'面积占比',_curvePosition:'采样位置',category:'类别',histogram_bin:'所属分箱',bin_start:'分箱起始 bin_start',bin_end:'分箱结束 bin_end',value:'数值',series:'系列',x:'X',y:'Y',baseline:'下界 baseline',start:'段起点',end:'段终点',difference:'端点差值',stack_order:'堆叠顺序',path_order:'路径顺序',lower:'下限',upper:'上限',q1:'Q1',median:'中位数',q3:'Q3',mean:'均值 μ',samples:'原始样本散点',outliers:'异常值'};
function table(){if(isWaterfall(p))return renderWaterfallTable();if(categoryScatter(p))return renderScatterGrid();if(isViolin(p))return violinTable();if(stackGrid(p))return renderStackGrid();if(isMosaic(p)){renderMosaicTable();return;}if(isHeatmap(p)){syncHeatmapTable();return;}const cols=columns();if(hasBarSamples(p)||samplingBars())cols.push('samples');if(hasScatterErrors(p))cols.push(...scatterErrorColumns());if(barColorActive(p))cols.push('color');if(hasLineBars(p))cols.push('_barSide');if(hasLineErrors(p))cols.push('lower','upper');const bubble=isBubble(p),forest=isForest(p)?{...forestFlags(p),groupNames:forestGroupNames(p)}:null;$('tableHead').innerHTML='<tr><th># / 来源</th>'+cols.map(k=>`<th>${hasLineErrors(p)&&bandNames[k]?bandNames[k]:forest&&k==='extra_value'?esc(p.forest.extraTitle||columnNames[k]):isArea(p)&&!isAreaStack(p)&&k==='baseline'?'基线 baseline':isArea(p)&&k==='y'?(isAreaStack(p)?'上界 Y':'数据值 Y'):isHistogram(p)&&k==='value'?'统计值 value':(extendedStack(p)?stackEntryPercent(p):isPercentStack(p))&&k==='value'?'占比 (%)':columnNames[k]}</th>`).join('')+'</tr>';
const visible=tableRowIndices(p);
$('tableBody').innerHTML=visible.map((i,j)=>{
const r=p.rows[i];
const bubbleValues=bubble?bubbleObservation(p,r,p.evidence?.[i]):null;
return `<tr class="${i===selected?'selected':''}" data-row="${i}"><td>${(isStat(p)&&!groupedBox(p)&&!p.boxGrid||isForest(p))?`<button class="small" data-move="-1" data-index="${i}" title="上移类别">↑</button><button class="small" data-move="1" data-index="${i}" title="下移类别">↓</button> `:isBubble(p)?bubbleRowOrderButtons(i):''}${j+1} ${isHistogram(p)?'<span data-row-source>'+rowSource(i)+'</span>':(isMultiRingPie(p)&&p.evidence?.[i]?.source==='pie_angle_measurement'||p.evidence?.[i]?.source==='stack_entry_measurement'||p.evidence?.[i]?.pixel&&!(isPercentStack(p)&&p.evidence[i].valueOverride))?'⌖':'✎'}${discreteSmooth(p)?
  ` <small data-smooth-sample="${freeSmoothRow(p,r)?'free':'fixed'}">${freeSmoothRow(p,r)?'自由采样':'固定点'}</small>`:''}${isBubble(p)&&r.needs_review?' <small>needs_review</small>':''}</td>${cols.map(k=>{
if(hasScatterErrors(p)&&scatterEditorKey(k))return scatterErrorCell(r,i,k);
if(k==='boxStatus')return `<td><label><input type="checkbox" data-box-empty="${i}" ${r._boxAbsent?'checked':''}>${r._boxAbsent?'已标空':'标空'}</label></td>`;
if(groupedBox(p)&&r._boxAbsent&&(BOX_FIELDS.includes(k)||k==='mean'||boxPointList(k)))return '<td>—</td>';
if(k==='color'&&barColorActive(p))return barColorCell(i);
if(forest)return forestCell(r,i,k,forest);
if(k==='_barSide')return lineBarCell(r,i);
if(hasLineBars(p)&&['lower','upper'].includes(k)&&!requiredBounds(p,r).includes(k))
  return '<td>'+esc(finite(r[k])?r[k]:'—')+'</td>';
if(isLine(p)&&['lower','upper'].includes(k)&&!seriesLineError(p,identity(r)))return '<td>—</td>';
if(isComposite(p)&&(['lower','upper'].includes(k)&&compositeRole(p,identity(r))==='line'||k==='path_order'&&compositeRole(p,identity(r))==='bar'))return '<td>—</td>';
if(isMultiRingPie(p)){
  if(k==='category')return `<td>${esc(r.category)}</td>`;
  if(k==='pieStatus'){
    const state=r._pieAbsent?'已标记为空':finite(r.value)&&r.value>=0?'已完成标注':'尚未标注';
    return `<td><span>${state}</span> <button type="button" class="small" data-pie-absent="${i}"
      aria-label="${esc(r.category)}：${r._pieAbsent?'取消空缺':'标记为空'}">${r._pieAbsent?'取消空缺':'标记为空'}</button></td>`;
  }
  if(r._pieAbsent)return '<td>—</td>';
}
if((isBox(p)||supportsBarSamples(p))&&boxPointList(k))return `<td>${boxPointCells(r,i,k)}</td>`;if(isPie(p)&&k==='category')return `<td><input aria-label="第${i+1}行 类别" data-i="${i}" data-key="category" value="${esc(r.category)}"></td>`;
if(k==='difference')return `<td data-i="${i}" data-key="difference">${finite(r.difference)?r.difference:'—'}</td>`;
if(isRadarStack(p)&&k==='stack_order')return '<td>'+(radarRows(p,categoryIdentity(r)).indexOf(r)+1)+'</td>';
if(hasLayerOrder(p)&&k==='stack_order'){const index=p.series.findIndex(s=>s.key===identity(r));return `<td>${stackRank(p.series[index],index)}</td>`;}
if(k==='histogram_bin')return `<td><select aria-label="第${i+1}行 所属分箱" data-i="${i}" data-row-bin>
  <option value="">选择分箱</option>${(p.histogramBins??[]).map((bin,j)=>
    `<option value="${esc(bin.key)}"${r._histogramBin===bin.key?' selected':''}>第 ${j+1} 箱</option>`).join('')}</select></td>`;
if(k==='_curvePosition'&&!freeSmoothRow(p,r))return `<td>${esc(smoothCategoryPositions(p,true).get(r._categoryKey))}</td>`;
if(k==='_curvePosition')return `<td><input type="number" step="any" aria-label="第${i+1}行 采样位置" data-i="${i}" data-key="${k}" value="${esc(smoothRowPosition(p,r))}"></td>`;
if(bubbleValues){
  if(k==='bubbleStatus')return bubbleRowStateCell(r,i,bubbleValues);
  if(bubbleNominalAxes(p).includes(k))return bubbleCategoryCell(p,r,i,k);
  if(r._bubbleAbsent)return '<td>—</td>';
}
if(bubbleValues&&k!=='series'){
  const value=bubbleValues[k];
  const derivedRelative=k==='size_relative'&&finite(p.evidence?.[i]?.bubbleRadius);
  return `<td><input aria-label="第 ${i+1} 行 ${columnNames[k]}" data-i="${i}" data-key="${k}"
    value="${esc(value)}" inputmode="decimal"${derivedRelative?' readonly':''}></td>`;
}
const kind=k==='series'?'series':categorical()&&k===categoryField(p)?'category':null;
if(kind&&isBox(p)&&p.boxGrid){
  const objects=kind==='series'?p.series:p.categoryObjects;
  const name=r[k],key=kind==='series'?identity(r):categoryIdentity(r);
  const suffix=objects.some(o=>o.name===name&&o.key!==key)?'（'+(objects.findIndex(o=>o.key===key)+1)+'）':'';
  return '<td>'+esc(name)+suffix+'</td>';
}
if(kind==='category'&&freeSmoothRow(p,r))return '<td>类别之间</td>';
if(kind){const list=kind==='series'?p.series:p.categoryObjects,ref=kind==='series'?'_seriesKey':'_categoryKey';return `<td><select aria-label="第${i+1}行 ${columnNames[k]}" data-i="${i}" data-object="${kind}">${list.map((o,j)=>`<option value="${esc(o.key)}" ${r[ref]===o.key?'selected':''}>${esc(scatterName(o.name))}（${j+1}）</option>`).join('')}</select></td>`;}
return `<td><input aria-label="第${i+1}行 ${columnNames[k]}" data-i="${i}" data-key="${k}"
  value="${esc(r[k])}" type="text" inputmode="${k===smoothTimeAxis(p)?'text':'decimal'}"></td>`;
}).join('')}</tr>`;}).join('');$('countBadge').textContent=`${visible.length} 条记录`;syncHistoryControls();}
function syncHistoryControls(){
  syncRecordSelection();
  for(const button of document.querySelectorAll('button[data-history-scope][data-history-action]')){
    const stack=annotationHistory[button.dataset.historyScope];
    button.disabled=historyEntryIndex(stack[button.dataset.historyAction==='redo'?'next':'past'],button.dataset.historyScope)<0;
  }
}
function rowSource(i){return histogramHandleKeys(p).some(k=>p.evidence?.[i]?.[k])?'⌖':'✎';}
function syncCategoryList(){
  const pie=isPie(p),barPositions=hasBarPositions(p),list=$('categoryObjects');
  $('barPositionTools').hidden=!barPositions;
  if(barPositions)$('barPositionCount').value=p.categoryObjects.length;
  $('categories').value=(pie&&!isMultiRingPie(p)?p.rows.map(row=>row.category):p.categoryObjects.map(c=>scatterName(c.name))).join('\n');
  $('categoryBulkLabel').textContent=pie?'批量输入类别名称':'批量输入对象名称';
  $('applyCategoryNames').textContent=pie?'应用类别名称':'应用对象名称';
  $('categoryBulkHint').textContent=categoryScatter(p)||isViolin(p)||isWaterfall(p)?'按位置应用。空行保留为未命名类别，同名类别相互独立。':isMultiRingPie(p)?
    '按行修改共享类别名称；新增类别需在各环录入数值或标记为空。名称必须唯一。':pie?'按数据表顺序改名；多出的行新增待填数值的类别。减少行数会确认删除末尾记录。空行忽略，名称必须唯一。':
    '按当前位置顺序改名；多出的行新增对象，减少行数会确认删除末尾对象及记录。空行忽略，同名对象保持独立。';
  list.hidden=pie;
  if(pie)return;
  list.innerHTML=p.categoryObjects.map((c,i)=>`<div class="series-row">${barPositions?`<span class="muted" aria-hidden="true">C${i+1}</span>`:''}<input aria-label="类别位置 ${i+1} 名称" data-category="${esc(c.key)}" value="${esc(barPositions&&c.name===UNNAMED_CATEGORY?'':scatterName(c.name))}"${barPositions?' placeholder="未命名"':''}><button data-move-category="${esc(c.key)}" data-delta="-1" title="上移">↑</button><button data-move-category="${esc(c.key)}" data-delta="1" title="下移">↓</button><button data-remove-category="${esc(c.key)}" title="删除类别及记录">×</button></div>`).join('')+'<button type="button" id="addCategory">＋ 添加类别位置</button>';
  list.onchange=e=>{if(e.target.dataset.category)change(()=>renameObject(p,'category',e.target.dataset.category,isForest(p)?barCategoryLabel(e.target.value.trim()):e.target.value),{form:true});};
  list.onclick=e=>{const d=e.target.dataset;if(e.target.id==='addCategory')change(()=>addObject(p,'category',barPositions||isForest(p)?UNNAMED_CATEGORY:'新类别'),{form:true});else if(d.moveCategory)change(()=>moveObject(p,'category',d.moveCategory,Number(d.delta)),{form:true});else if(d.removeCategory){if(p.rows.some(r=>r._categoryKey===d.removeCategory)&&!confirm('删除该类别位置及其全部记录？'))return;change(()=>{
    if(barPositions&&assist().category===d.removeCategory)pendingStart=null;
    removeObject(p,'category',d.removeCategory);selected=-1;
  },{form:true});}};
}
function scheduleDraftSave(){clearTimeout(saveTimer);saveTimer=setTimeout(saveDraft,450);}
function refresh(form=false,keepTable=false){
  ensureIdentities(p);
  syncEditorTimes(p);
  if(isAreaLine(p))syncAreaCategories(p,p.layerPeer);
  if(hasScatterErrors(p))focusScatterError();
  if(hasLineErrors(p)&&p.errorFlow==='fill'&&tool==='point')focusPendingBound();
  queueUI();if(form)syncForm();if(keepTable)syncHistoryControls();else table();syncAssist();syncPercentStackHeightPanel();if(typeof syncAiPreannotationBanner==='function')syncAiPreannotationBanner();draw();clearTimeout(renderTimer);renderTimer=setTimeout(render,130);scheduleDraftSave();}
// Keep the completed layer visible while entering the other. Partial
// previews never populate lastSpec or satisfy the export review gate.
async function previewCompletedLayer(version){
  const layers=p.dualYAxis?dualParts(p).map(part=>{
    const axes=unique(part.rows.map(row=>measurementAxis(part,identity(row))));
    if(axes.length!==1)return part;
    const axis=axes[0];
    return {...part,dualYAxis:false,axes:{...part.axes,y:part.axes[axis]},
      yTitle:axis==='r'?p.rightYTitle:p.yTitle,percentLabels:{...p.percentLabels,y:percentLabels(p,axis)}};
  }):pairedLayers(p);
  const ready=layers.filter(layer=>!validate(layer).some(i=>i.severity==='error'));
  if(ready.length!==1)return;
  const layer=ready[0],spec=makeSpec(layer);
  if(!spec.encoding)return;
  for(const ch of ['x','y'])spec.encoding[ch].title??=null;
  const holder=document.createElement('div');
  const result=await window.vegaEmbed(holder,{...spec,width:230,height:210},{actions:false,renderer:'svg'});
  result.view.finalize();
  if(version!==renderVersion)return;
  $('preview').replaceChildren(holder);
  $('renderState').textContent=labels[layer.kind]+'预览 · 待补全另一层';
}
let renderVersion=0;
async function render(){const version=++renderVersion;renderOk=false;let issues=validate(p);if(!p.layerPeer&&p.rows.length===0&&!isHeatmap(p)&&!isMultiRingPie(p))issues=[{severity:'warning',message:'添加数据记录后生成 GT。'}];$('issues').innerHTML=issues.length?issues.map(i=>`<li class="${i.severity}">${esc(i.message)}</li>`).join(''):'<li class="ok">数据结构检查通过。请继续核对原图与科学数值。</li>';$('validationBadge').textContent=issues.filter(i=>i.severity==='error').length+' 个错误';
try{const gt=typeof activeSpecForExport==='function'?activeSpecForExport(p):makeSpec(p);$('jsonPreview').textContent=JSON.stringify(gt,null,2);if(!window.vegaEmbed)throw Error('本地 Vega 渲染组件未加载');const radar=radarGT(gt),forest=forestGT(gt),mosaic=mosaicGT(gt),stackEntry=extendedStack(p),spec=radar||forest||mosaic||stackEntry||isViolin(p)?renderSpec(gt,p):{...renderSpec(gt,p),width:230,height:210};for(const a of ['x','y']){if(!isViolin(p)&&!p.layerPeer&&!radar&&!forest&&!mosaic&&!stackEntry&&!isSmoothLine(p)&&!isHeatmap(p)&&!isStat(p)&&!isArea(p)&&!isHistogram(p)&&spec.encoding[a])spec.encoding[a].title=isPercentStack(p)?spec.encoding[a].title??null:p[a+'Title']||null;}if(!isViolin(p)&&!p.layerPeer&&!radar&&!forest&&!mosaic&&!stackEntry&&!hasSeriesAxes(p)&&!isHeatmap(p)&&!isStat(p)&&!isArea(p)&&!isHistogram(p)&&spec.encoding.color&&!barColorActive(p)&&!isBubble(p)&&!isWaterfall(p)){spec.encoding.color.legend=p.legend?{...(spec.encoding.color.legend||{}),title:null}:null;if(categoryScatter(p)){
  const ids=spec.encoding.color.field==='series_id';
  spec.encoding.color.scale={domain:p.series.map((s,i)=>ids?'S'+(i+1):s.name),range:p.series.map(s=>s.color||'#008b7e')};
}else{
  const keys=unique((isComposite(p)?['bar','line'].flatMap(role=>orderedRows(compositePart(p,role))):orderedRows(p)).map(identity));
  spec.encoding.color.scale={domain:unique(allTableRows(gt).map(r=>r.series_id??r.series)),range:keys.map(k=>p.series.find(s=>s.key===k)?.color||'#008b7e')};
}}if(p.layerPeer&&p.dualYAxis){
  if(isHistogramLine(p))for(const group of spec.layer)for(const node of group.layer??[group])if(markType(node.mark)==='bar')node.mark.opacity=.6;
}else if(isScatterLine(p)||isAreaLine(p)){
  for(const ch of ['x','y'])spec.encoding[ch].title??=null;
}else if(p.layerPeer){
  const [bars,lines]=pairedLayers(p);
  spec.layer[0].mark.opacity=.6;
  for(const axis of ['x','y'])spec.layer[0].encoding[axis].title??=null;
  for(const [index,layer] of [bars,lines].entries()){
    const color=spec.layer[index].encoding.color;
    if(color)color.legend=layer.legend?{...color.legend,title:null}:null;
  }
}else if(isHistogram(p))styleHistogramPreview(spec);if(p.kind==='pie'&&p.donut)spec.mark={type:'arc',innerRadius:55};if(isBox(p)&&!groupedBox(p)){const v=valueAxis(p);spec.layer[1].mark={type:'bar',size:26};spec.layer[2].mark={type:'tick',orient:horizontal()?'vertical':'horizontal',color:'#243344',size:26,thickness:2};if(p.axes[v].type==='log')for(const l of spec.layer)l.encoding[v].scale={...spec.layer[0].encoding[v].scale};}const holder=document.createElement('div');const vertical=smoothGT(gt)&&verticalSmooth(gt);
const native=vertical?compileStudioVega(spec,window.vegaLite):spec;
const previewSpec=typeof sanitizeSpecLatexForPreview==='function'?sanitizeSpecLatexForPreview(native):native;
const result=await window.vegaEmbed(holder,previewSpec,{actions:false,renderer:'svg',...(radar||vertical?{mode:'vega'}:{})});result.view.finalize();if(version!==renderVersion)return;$('preview').replaceChildren(holder);globalThis.VegaLiteTableExport.exportTables(gt);lastSpec=gt;renderOk=true;$('renderState').textContent=radar?'Vega · 极坐标渲染成功':'Vega-Lite v6 · 语义渲染成功';}catch(e){if(version!==renderVersion)return;lastSpec=null;$('jsonPreview').textContent='请先修正数据结构。';$('preview').replaceChildren();$('renderState').textContent=p.rows.length?'无法渲染：'+e.message:'添加记录后显示语义重绘';
  if(p.layerPeer&&window.vegaEmbed)try{await previewCompletedLayer(version);}
  catch(error){if(version===renderVersion)$('renderState').textContent=error.message;}
}}
function assist(){
  if(!isWaterfall(p))ensureIdentities(p);
  p.assist??={};const a=p.assist;
  a.sequence??=bar()||isNominalArea(p)||groupedBox(p)?'category':'series';if(isPercentStack(p)||isStack(p)&&a.sequence!=='manual')a.sequence='category';a.errorOrder??='per-bar';a.projections??=true;a.magnify??=true;a.dragAxis??='free';a.categoryPixels??={};if(isBox(p)){a.boxField??='lower';a.outlierTarget??='new';}
  if(isRadar(p))a.sequence=isRadarStack(p)?'category':'series';
  if(discreteSmooth(p))a.sequence='series';
  if(categoryScatter(p)||isViolin(p)){a.sequence='manual';a.lockCategory=false;}
  else if(lineCategoryAxis(p))a.lockCategory??=true;
  if(!p.series.some(s=>s.key===a.series))a.series=p.series.find(s=>s.name===a.series)?.key??p.series[0]?.key??'';
  if(!p.categoryObjects.some(c=>c.key===a.category))a.category=p.categoryObjects.find(c=>c.name===a.category)?.key??p.categoryObjects[0]?.key??'';
  if(extendedStack(p)&&stackEntrySingle(p))a.category=stackEntryCategory(p)?.key??'';
  if(isWaterfall(p)){
    const valid=p.rows.filter(row=>!row.missing&&row._categoryKey===a.category);
    if(!valid.some(row=>row._seriesKey===a.series))a.series=valid[0]?._seriesKey??'';
  }
  return a;
}
function targetPairs(){if(isWaterfall(p))return waterfallTargets(p);const a=assist(),cats=(extendedStack(p)?stackEntryTargets(p):p.categoryObjects).map(c=>c.key),series=p.series.map(s=>s.key);if(isRadarStack(p))return cats.flatMap(category=>radarSeriesOrder(p,category).map(series=>({category,series})));if(isBox(p)&&!groupedBox(p))return cats.map(category=>({category,series:a.series}));return a.sequence==='series'?series.flatMap(series=>cats.map(category=>({series,category}))):cats.flatMap(category=>series.map(series=>({series,category})));}
function targetIndex(t){if(isBox(p)&&!groupedBox(p))return p.rows.findIndex(r=>categoryIdentity(r)===t.category);return p.rows.findIndex(r=>identity(r)===t.series&&categoryIdentity(r)===t.category);}
const percentTargetKey=t=>JSON.stringify([t.category,t.series]);
const stackSkipField=()=>isPercentStack(p)?'skippedPercentSegments':'skippedStackSegments';
const skippedStackTarget=t=>isStack(p)&&!!p.assist?.[stackSkipField()]?.[percentTargetKey(t)];
function clearStackSkip(t){
  if(isStack(p))delete p.assist?.[stackSkipField()]?.[percentTargetKey(t)];
}
function previousStackBoundary(target){
  if(pendingStart)return pendingStart;
  for(let i=p.series.findIndex(s=>s.key===target.series)-1;i>=0;i--){
    const previous={category:target.category,series:p.series[i].key};
    const point=p.evidence?.[targetIndex(previous)]?.pixel;
    if(point||!skippedStackTarget(previous))return point;
  }
}
function pendingStackEnd(target){
  const end=p.assist?.stackPendingEnd;
  return end?.target===percentTargetKey(target)?end.pixel:undefined;
}
const percentEndpointLabel={start:'段起点',end:'段终点'};
function inheritedPercentStart(target){
  const series=p.series.map(s=>s.key),current=series.indexOf(target.series);
  let previous=-1,highest=-1;
  for(const [i,row] of p.rows.entries()){
    const rank=series.indexOf(identity(row));
    if(categoryIdentity(row)===target.category&&rank>highest&&rank<current){
      previous=i;highest=rank;
    }
  }
  const value=p.rows[previous]?.end;
  return finite(value)?{value,pixel:p.evidence?.[previous]?.pixel}:null;
}
function percentStackEndpoint(target){
  const choice=target.percentStackEndpoint;
  if(choice?.target===percentTargetKey(target)&&Object.hasOwn(percentEndpointLabel,choice.field))return choice.field;
  const row=p.rows[targetIndex(target)];
  if(!isPercentStack(p))return !pendingStackEnd(target)&&(pendingStart||finite(row?.start)||previousStackBoundary(target))?'end':'start';
  return (finite(row?.start)||!finite(row?.end)&&inheritedPercentStart(target))?'end':'start';
}
function syncPercentStackRatioCategories(){
  const percentStack=isPercentStack(p)&&!extendedStack(p);
  $('percentStackRatioControls').hidden=!percentStack;
  if(!percentStack)return;
  $('percentStackRatioCategories').innerHTML=p.categoryObjects.map((c,i)=>
    `<label class="target-cell check"><input type="checkbox" data-percent-ratio-category="${esc(c.key)}">
      ${esc(c.name)}（${i+1}）</label>`).join('');
}
let percentStackHeightCapture=null,percentStackHeightLayout='';
function syncPercentStackHeightPrompt(){
  const status=$('percentStackHeightStatus'),capture=percentStackHeightCapture;
  status.hidden=$('cancelPercentStackHeight').hidden=!capture;
  if(!capture)return;
  status.textContent=`「${categoryName(p,capture.category)}」在原图点击整柱${capture.start?'终点':'起点'}。`;
  $('hint').textContent=status.textContent;
  $('targetTop').textContent=`类别高度 · ${categoryName(p,capture.category)}`;
}
function syncPercentStackHeightPanel(){
  const panel=$('percentStackHeightControls');
  panel.hidden=!isPercentStack(p)||extendedStack(p);
  if(panel.hidden)return;
  const first=firstPercentStackHeightCategory(p),categories=p.categoryObjects;
  if(percentStackHeightCapture&&
      percentStackHeightSource(p,percentStackHeightCapture.category,first)!==percentStackHeightCapture.category){
    setTool('select');
    return;
  }
  const list=$('percentStackHeightCategories');
  const layout=JSON.stringify(categories.map(c=>[c.key,c.name]));
  if(layout!==percentStackHeightLayout){
    percentStackHeightLayout=layout;
    list.innerHTML=categories.map((c,i)=>{
      const key=esc(c.key),name=esc(c.name)+'（'+(i+1)+'）';
      return `<div class="assist-controls">
        <label class="check"><input type="checkbox" data-height-selection="${key}"> ${name}</label>
        <input type="number" min="0" step="any" aria-label="${name}的类别高度" placeholder="可手填高度" data-height-value="${key}">
        <button type="button" class="small" aria-label="取点测量 ${name}" data-height-pick="${key}">原图取点</button>
        <small class="muted" data-height-source></small>
      </div>`;
    }).join('');
  }
  $('percentStackSharedHeight').checked=p.percentStackSharedHeight===true;
  $('selectAllPercentStackHeights').disabled=categories.every(c=>percentStackHeightSelected(p,c.key));
  $('clearPercentStackHeights').disabled=!first;
  for(const [i,row] of [...list.children].entries()){
    const key=categories[i].key,source=percentStackHeightSource(p,key,first);
    const check=row.querySelector('[data-height-selection]'),input=row.querySelector('[data-height-value]');
    const button=row.querySelector('[data-height-pick]'),note=row.querySelector('[data-height-source]');
    const record=p.percentStackCategoryHeights?.[source??key],height=recordedPercentStackHeight(p,source??key);
    const editable=source===key;
    check.checked=source!==null;
    input.disabled=!editable;
    const value=height===null?'':positiveHeight(record?.value)?String(height):
      String(quantizeMeasurement(height,{percent:percentLabels(p,valueAxis(p)),computed:true}));
    if(input.value!==value)input.value=value;
    button.disabled=!editable||!image;
    note.textContent=source&&source!==key?`沿用「${categoryName(p,source)}」`:record?.startPixel&&height!==null?'原图取点':'';
  }
  syncPercentStackHeightPrompt();
}
function syncPercentStackAssist(target){
  $('percentStackEndpoints').hidden=$('skipPercentStack').hidden=!isStack(p)||extendedStack(p);
  if(!isStack(p)||extendedStack(p))return;
  if(isPercentStack(p)){
    const checks=[...$('percentStackRatioCategories').querySelectorAll('[data-percent-ratio-category]')];
    for(const input of checks)input.checked=usesPercentStackRatio(p,input.dataset.percentRatioCategory);
    $('selectAllPercentRatios').disabled=checks.every(input=>input.checked);
    $('clearPercentRatios').disabled=checks.every(input=>!input.checked);
    $('tableNote').textContent='自动占比用段差值除以类别高度。类别高度留空时使用各段差值之和。手填占比优先。';
  }
  const disabled=!target.category||!target.series,field=percentStackEndpoint(target);
  $('skipPercentStack').disabled=disabled||targetIndex(target)>=0||skippedStackTarget(target);
  for(const button of $('percentStackEndpoints').querySelectorAll('[data-percent-endpoint]')){
    const active=button.dataset.percentEndpoint===field;
    button.disabled=disabled;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  }
  if(disabled)return;
  $('targetHint').textContent+=' · 取'+percentEndpointLabel[field];
  if(tool==='point'){
    const row=p.rows[targetIndex(target)];
    const inherited=isPercentStack(p)&&field==='end'&&!finite(row?.start)&&inheritedPercentStart(target);
    $('hint').textContent=(inherited?'起点沿用上一段终点（'+inherited.value+'）。':'')+'点击原图取'+percentEndpointLabel[field]+'。';
  }
}
function areaComplete(row){return finite(row?.y)&&finite(row?.baseline);}
function targetComplete(t){
  if(seriesLineError(p,t.series)){
    const row=p.rows[targetIndex(t)];
    return smoothTargetSkipped(p,t)||linePointDone(p,row);
  }
  if(isWaterfall(p)){
    const row=p.rows[targetIndex(t)];
    return finite(row?.value)||finite(row?.measuredEnd);
  }
  if(isViolin(p))return p.rows.filter(r=>violinMatches(r,t)&&[r.value,r.width_left,r.width_right].every(finite)).length>=2;
  if(categoryScatter(p)&&scatterAbsent(p,t))return true;
  if(discreteSmooth(p))return smoothFixedDone(p,t);
  if(isRadar(p))return radarTargetDone(t);
  const row=p.rows[targetIndex(t)];
  if(extendedStack(p))return row?finite(row.value):skippedStackTarget(t);
  if(isPercentStack(p))return row?validPercent(row.value)||usesPercentStackRatio(p,t.category)&&finite(row.difference):skippedStackTarget(t);
  if(stackGrid(p))return finite(row?.value)||skippedStackTarget(t);
  if(isStack(p))return !!row||skippedStackTarget(t);
  if(isNominalArea(p))return areaComplete(row);
  if(isBox(p))return !!row&&(row._boxAbsent||BOX_FIELDS.every(k=>finite(row[k])));
  if(row?.samples&&supportsBarSamples(p)&&!finite(row.value))return false;
  return hasErrors(p)&&(!isComposite(p)||compositeRole(p,t.series)==='bar')?errorComplete(t):!!row;
}
function nextTarget(){const a=assist(),pairs=targetPairs(),at=pairs.findIndex(t=>t.series===a.series&&t.category===a.category);for(let offset=1;offset<=pairs.length;offset++){const t=pairs[(Math.max(at,0)+offset)%pairs.length];if(isViolin(p)||categoryScatter(p)||discreteSmooth(p)||isRadar(p)||isWaterfall(p)||hasLineErrors(p)||isStack(p)?!targetComplete(t):targetIndex(t)<0||(supportsBarSamples(p)||isBox(p)||isNominalArea(p))&&!targetComplete(t)){if(isBox(p))a.boxField='lower';if(isStack(p))delete a.percentStackEndpoint;a.series=t.series;a.category=t.category;syncAssist();return true;}}syncAssist();return false;}
function errorTask(){if(samplingBars()||!hasErrors(p)||isStack(p))return null;const a=assist(),pairs=targetPairs();
  const fields=t=>isComposite(p)&&compositeRole(p,t.series)==='line'?['value']:['value','upper','lower'];
  const missing=t=>{const i=targetIndex(t);return i<0||!finite(p.rows[i][t.field]);};
  if(!pairs.length)return {category:'',series:a.series,field:'value'};
  if(a.errorOrder==='passes')return ['value','upper','lower'].flatMap(field=>pairs.filter(t=>fields(t).includes(field)).map(t=>({...t,field}))).find(missing)||null;
  const current={category:a.category,series:a.series},own=fields(current).map(field=>({...current,field})).find(missing);
  return own||pairs.flatMap(t=>fields(t).map(field=>({...t,field}))).find(missing)||null;
}
function syncErrorTarget(){const t=errorTask();if(t){assist().series=t.series;assist().category=t.category;}return t;}
function errorComplete(t){const i=targetIndex(t);return i>=0&&['value','lower','upper'].every(k=>finite(p.rows[i][k]));}
function measureError(raw){const t=syncErrorTarget();if(!t){toast('误差棒全部标注完成；选择 / 拖动可复查');return;}calibrated();if(!t.category)throw Error('请先填写类别');const i=targetIndex(t),axis=horizontal()?'x':'y';const pt=t.field==='value'?constrainAdd(raw):{...raw,...(p.evidence?.[i]?.pixel?{[horizontal()?'y':'x']:p.evidence[i].pixel[horizontal()?'y':'x']}:{})};const value=measureProjectAxis(p,measurementAxis(p,t.series),pt[axis]);change(()=>{let index=i;if(t.field==='value'&&i<0){p.rows.push({category:categoryName(p,t.category),series:seriesName(p,t.series),_categoryKey:t.category,_seriesKey:t.series,value});p.evidence??=[];p.evidence.push({role:'observation',source:'pixel_measurement',createdAt:new Date().toISOString()});index=p.rows.length-1;}p.rows[index][t.field]=value;clearMeasuredField(p.rows[index],t.field);p.evidence??=[];p.evidence[index]??={role:'observation',source:'pixel_measurement'};const key=t.field==='value'?'pixel':t.field+'Pixel';p.evidence[index][key]=pt;if(t.field==='value'&&barColorActive(p))captureBarColor(p.rows[index],p.evidence[index],pt);if(t.field==='value'&&assist().lockCategory){if(horizontal())p.evidence[index].fixedY={pixel:pt.y};else p.evidence[index].fixedX={pixel:pt.x};}selected=index;selectedHandle=key;syncErrorTarget();});}
function anchorKey(){if(isComposite(p)){const a=assist();return JSON.stringify([a.category,compositeRole(p,a.series)==='bar'?a.series:'line']);}const a=assist();return JSON.stringify(p.kind==='barv_n'||p.kind==='barh_n'||groupedBox(p)?[a.category,a.series]:[a.category]);}
function scatterTargetObjects(a){
  return [p.categoryObjects.find(c=>c.key===a.category),p.series.find(s=>s.key===a.series)];
}
function scatterTargetLabel(t){
  const [c,s]=scatterTargetObjects(t);
  const label=(obj,list,prefix)=>obj?prefix+(list.indexOf(obj)+1)+' '+(scatterName(obj.name)||'未命名'):'未选择';
  return label(c,p.categoryObjects,'C')+(p.kind.endsWith('_n')?' · '+label(s,p.series,'S'):'');
}
// Empty grid slots are editable without adding incomplete observations to GT.
let scatterDisplayNumbers=[];
function scatterSlot(tr){
  return {category:tr.dataset.category,series:tr.dataset.series};
}
function selectScatterSlot(tr){
  Object.assign(assist(),scatterSlot(tr));
  selected=tr.dataset.row===undefined?-1:Number(tr.dataset.row);
  selectedHandle='pixel';
  for(const row of $('tableBody').rows)row.classList.toggle('selected',row===tr);
  syncAssist();draw();
}
function renderScatterGrid(keepInputs=false,extra=false){
  const slots=categorySeriesSlots(),body=$('tableBody'),cat=lineCategoryAxis(p),axis=otherAxis(cat);
  const cols=columns(),current=percentTargetKey(assist());
  if(extra){
    const last=slots.findLastIndex(slot=>slot.key===current);
    if(last>=0&&slots[last].i>=0)slots.splice(last+1,0,{...slots[last],i:-1});
  }
  scatterDisplayNumbers=[];
  if(!keepInputs||body.rows.length!==slots.length){
    $('tableHead').innerHTML='<tr><th>#</th>'+cols.concat(scatterErrorColumns()).map(k=>`<th>${columnNames[k]}</th>`).join('')+'<th>状态</th></tr>';
    body.innerHTML=slots.map(({category,series,i},j)=>`<tr data-category="${esc(category)}" data-series="${esc(series)}"><td>${j+1}</td>`+
      cols.map(k=>k===axis?`<td><input type="text" inputmode="${smoothTimeAxis(p)?'text':'decimal'}" data-key="${axis}" aria-label="第${j+1}行 ${axis.toUpperCase()}"></td>`:
        `<td data-scatter-label="${k===cat?'category':'series'}"></td>`).join('')+
      scatterErrorColumns().map(k=>scatterErrorCell(p.rows[i],i,k)).join('')+
      '<td data-status></td></tr>').join('');
  }
  const labelsFor=list=>new Map(list.map((o,j)=>[o.key,(scatterName(o.name)||'未命名')+'（'+(j+1)+'）']));
  const labels={category:labelsFor(p.categoryObjects),series:labelsFor(p.series)};
  const choices={};
  slots.forEach((slot,j)=>{
    const tr=body.rows[j],i=slot.i,row=p.rows[i],absent=scatterAbsent(p,slot);
    if(row){
      tr.dataset.row=i;
      scatterDisplayNumbers[i]=j+1;
    }else delete tr.dataset.row;
    for(const cell of tr.querySelectorAll('[data-scatter-label]')){
      const kind=cell.dataset.scatterLabel;
      if(!row){cell.textContent=labels[kind].get(slot[kind]);continue;}
      let select=cell.querySelector('select');
      if(!select){
        choices[kind]??=[...labels[kind]].map(([key,label])=>`<option value="${esc(key)}">${esc(label)}</option>`).join('');
        cell.innerHTML=`<select data-object="${kind}" aria-label="第${j+1}行 ${kind==='category'?'类别':'系列'}">${choices[kind]}</select>`;
        select=cell.firstElementChild;
      }
      select.value=slot[kind];select.dataset.i=i;
    }
    const input=tr.querySelector('input[data-key]');
    input.dataset.i=i;input.disabled=absent;input.value=input.defaultValue=row?.[axis]??'';
    tr.classList.toggle('selected',slot.key===current&&(i===selected||!row));
    tr.querySelector('[data-status]').textContent=absent?'已标空':!row?'待填写':p.evidence?.[i]?.pixel?'已测量':'已录入';
  });
  $('countBadge').textContent=p.rows.length+' 个散点 / '+slots.length+' 行';
  syncHistoryControls();
}
function focusScatterInput(){
  const key=percentTargetKey(assist());
  const tr=[...$('tableBody').rows].find(tr=>tr.dataset.row===undefined&&percentTargetKey(scatterSlot(tr))===key);
  const input=tr?.querySelector('input[data-key]:not(:disabled)');
  input?.focus();
  return !!input;
}
function editScatterValue(input){
  const {key}=input.dataset,tr=input.closest('tr'),t=scatterSlot(tr),i=Number(input.dataset.i);
  const raw=input.value.trim(),time=smoothTimeAxis(p),percent=time?null:printedPercent(raw),value=percent??Number(raw);
  if(!raw&&i<0)return;
  if(raw&&!time&&!finite(value)){toast('请输入有限数值或带 % 的原图标签');renderScatterGrid();return;}
  const ok=change(()=>{
    if(scatterAbsent(p,t))throw Error('当前目标已标空，请先取消标空');
    Object.assign(assist(),t);
    selected=-1;
    if(!raw){
      p.rows.splice(i,1);p.evidence.splice(i,1);
      return;
    }
    const index=i<0?p.rows.length:i;
    const row=p.rows[index]??={_categoryKey:t.category,_seriesKey:t.series,
      [lineCategoryAxis(p)]:categoryName(p,t.category),series:seriesName(p,t.series)};
    if(time){
      row[key]=parseSmoothTime(raw).label;
      delete row._smoothTime;
      refreshSmoothTime(p);
    }else{
      row[key]=value;
      recordTablePercent(row,key,percent!==null?key:undefined);
    }
    if(hasScatterErrors(p))manualScatterCenter(index,key);
    else (p.evidence??=[])[index]={role:'transcribed',source:'manual_edit'};
    nextTarget();
  },{keepTable:true});
  renderScatterGrid(ok&&!hasScatterErrors(p));
  draw();
  return ok;
}
function syncScatterTargets(a,pairs){
  const [c,s]=scatterTargetObjects(a);
  $('sequenceLabel').hidden=$('categoryLock').hidden=true;
  const category=$('scatterEmptyCategory'),series=$('scatterEmptySeries'),pair=$('scatterEmptyPair');
  category.checked=!!c?.absent;
  series.checked=!!s?.absent;
  pair.checked=!!c?.emptySeries?.includes(a.series);
  category.disabled=!c||p.rows.some(r=>categoryIdentity(r)===a.category);
  series.disabled=!s||p.rows.some(r=>identity(r)===a.series);
  pair.disabled=!c||!s||category.checked||series.checked||targetIndex(a)>=0;
  const counts=new Map();
  for(const row of p.rows){
    const key=percentTargetKey({category:categoryIdentity(row),series:identity(row)});
    counts.set(key,(counts.get(key)??0)+1);
  }
  const status=t=>{
    const n=counts.get(percentTargetKey(t));
    return scatterAbsent(p,t)?'已标空':n?n+' 点':'待标注';
  };
  $('targetHint').textContent=$('targetTop').textContent=scatterTargetLabel(a)+' · '+status(a);
  $('targetProgress').textContent=p.rows.length+' 个散点 · '+pairs.filter(t=>scatterAbsent(p,t)).length+' 个空组合';
  if(tool==='point')$('hint').textContent=scatterAbsent(p,a)?'当前目标已标空，请切换目标或取消标空。':'点击散点中心后自动跳到下一待标组合。选回已填组合即可追加散点。';
  for(const button of $('targetGrid').children){
    const t=pairs[button.dataset.target];
    button.title=button.textContent=scatterTargetLabel(t)+' · '+status(t);
  }
}
$('scatterEmpty').onchange=e=>change(()=>{
  const [c,s]=scatterTargetObjects(assist()),checked=e.target.checked;
  if(e.target.id==='scatterEmptyPair'){
    const keys=new Set(c.emptySeries);
    if(checked)keys.add(s.key);else keys.delete(s.key);
    c.emptySeries=[...keys];
  }else{
    const obj=e.target.id==='scatterEmptyCategory'?c:s;
    if(checked)obj.absent=true;else delete obj.absent;
  }
  if(checked){selected=-1;nextTarget();}
});
function syncAssist(){
  $('scatterEmpty').hidden=!categoryScatter(p);
  $('targetProgress').hidden=false;
  if(isHeatmap(p))syncHeatmapSelection();
  const retake=document.querySelector('[data-tool="series-retake"]');
  retake.hidden=!canRetakePoint(p);
  retake.disabled=!image||!p.rows[selected];
  syncAreaControls();
  $('curveType').parentElement.hidden=!(isScatterLine(p)||isAreaLine(p))||!isLine(p);
  $('curveType').querySelector('[value="straight"]').hidden=isAreaLine(p);
  if((isScatterLine(p)||isAreaLine(p))&&isLine(p)){
    const series=p.series.find(s=>s.key===assist().series);
    $('curveType').value=isAreaLine(p)?series?.curveType??'linear':curveMode(series);
    if(tool==='curve-insert'&&!activeSmooth(p))setTool('point');
    syncSmoothForm();
  }
  const a=assist(),task=tool==='anchor-run'?null:syncErrorTarget();$('errorOrderLabel').hidden=!hasErrors(p)||isStack(p);$('errorOrder').value=a.errorOrder;for(const k of ['lower','upper'])document.querySelector('[data-tool='+k+']').hidden=!hasErrors(p);
  for(const k of ['area-upper','area-baseline']){
    const button=document.querySelector('[data-tool='+k+']');
    button.textContent=k==='area-upper'?(isAreaStack(p)?'重取上界':'重取数据值'):(isAreaStack(p)?'重取下界':'重取基线');
    button.hidden=!isArea(p);button.disabled=!p.rows[selected]||!(isNominalArea(p)?present(p.rows[selected].category):smoothTimeAxis(p)?present(p.rows[selected].x):finite(p.rows[selected].x));
  }$('advancedFieldsLabel').hidden=!!p.layerPeer||!p.kind.startsWith('line')&&!isComposite(p);$('activeSeries').value=a.series;$('activeCategory').value=a.category;
  $('sequence').value=a.sequence;$('sequenceLabel').hidden=!categorical()||isBox(p)&&!groupedBox(p)||isPercentStack(p);$('nextTarget').hidden=!categorical();$('numericLock').hidden=categorical()||isPie(p)||isHistogram(p)||isBubble(p)||!!smoothTimeAxis(p)&&!isArea(p);$('unlockPoint').hidden=isHistogram(p);$('categoryLock').hidden=!categorical();
  for(const [id,key]of [['projections','projections'],['magnify','magnify'],['lockX','lockX'],['lockCategory','lockCategory']])$(id).checked=!!a[key];
  const timeLock=isArea(p)&&smoothTimeAxis(p);
  $('fixedX').type=timeLock?'text':'number';
  $('fixedX').placeholder=timeLock?'已知时间，如 08:30':'已知 X 数值';
  if(document.activeElement!==$('fixedX')){
    $('fixedX').value=isArea(p)&&(tool==='lock-x'||finite(a.fixedXPixel))?'':(timeLock?a.fixedTime:a.fixedXValue)??'';
  }
  $('dragAxis').value=a.dragAxis;
  const pairs=categorical()?targetPairs():[],done=pairs.filter(targetComplete).length;
  const boxSeriesLabel=key=>{
    const name=seriesName(p,key);
    return p.series.some(s=>s.key!==key&&s.name===name)?'S'+(p.series.findIndex(s=>s.key===key)+1)+' · '+name:name;
  };
  const targetLabel=key=>{
    const name=categoryName(p,key);
    if(!hasBarPositions(p)&&!groupedBox(p)||!key)return name;
    const index=p.categoryObjects.findIndex(category=>category.key===key);
    if(name===UNNAMED_CATEGORY)return 'C'+(index+1)+' · 未命名';
    if(p.categoryObjects.some(category=>category.key!==key&&category.name===name))return 'C'+(index+1)+' · '+name;
    return name;
  };
  syncPieRingProgress();
  let fixedLabel=timeLock?a.fixedTime:a.fixedXValue;
  if(timeLock&&a.lockX&&!fixedLabel&&finite(a.fixedXPixel)&&p.axes.x.calibrated){
    try{fixedLabel=measuredSmoothTime(p,'x',a.fixedXPixel).x;}
    catch{fixedLabel='请重新定位';}
  }
  $('targetHint').textContent=isMultiRingPie(p)?(activePieRing(p)?.name??'请先设置环名称'):isPie(p)?'Pie：在数据表录入类别及原始数值':isBox(p)?`当前目标：${targetLabel(a.category)||'请填写类别'} · ${groupedBox(p)?boxSeriesLabel(a.series)+' · ':''}${a.boxField}`:categorical()?`当前目标：${targetLabel(a.category)||'请先填写类别'} · ${seriesName(p,a.series)}`:`当前系列：${seriesName(p,a.series)}${a.lockX?' · 固定 X = '+(fixedLabel??'待填写'):''}`;
  if(hasSeriesAxes(p))$('targetHint').textContent+=' · '+axisDisplayName(p,measurementAxis(p,a.series));
  syncPercentStackAssist(a);
  if(isArea(p)){
    if(tool==='point'){
      const row=p.rows[areaTargetIndex()];
      $('targetHint').textContent+=isNominalArea(p)&&areaComplete(row)?' · 边界已完成':
        finite(row?.y)?(isAreaStack(p)?' · 取下界 baseline（同一 X）':' · 取基线（同一 X）'):isAreaStack(p)?' · 取上界 Y':fixedAreaMode()?' · 取数据值（固定基线）':' · 取数据值 Y';
    }else if(tool==='area-upper'||tool==='area-baseline'){
      $('targetHint').textContent=p.rows[selected]?`第 ${selected+1} 行 · X = ${p.rows[selected][categoryField(p)]} · ${tool==='area-upper'?'重取数据值':'重取基线'}`:'请先选中有 X 数值的记录';
    }
  }
  syncHistogramAssist();
  if(!samplingBars()&&hasErrors(p)&&!isStack(p))$('targetHint').textContent=task?'下一点：'+targetLabel(task.category)+' · '+seriesName(p,task.series)+' · '+({value:isComposite(p)&&compositeRole(p,task.series)==='line'?'折线点':'柱子数值端点',upper:'误差上界（较大值）',lower:'误差下界（较小值）'}[task.field]):'误差棒取点完成，可选择标记复查';if(isComposite(p))$('targetHint').textContent+=' · '+(compositeRole(p,a.series)==='line'?'折线':'柱')+' / '+(measurementAxis(p,a.series)==='r'?'右 Y':'左 Y');if(!isHeatmap(p))$('targetTop').textContent=$('targetHint').textContent; $('targetProgress').textContent=pairs.length?`${done} / ${pairs.length} 已标注`:'';
  syncHistogramWorkflow();
  $('targetGrid').hidden=!categorical();$('targetGrid').innerHTML=pairs.map((t,i)=>`<button class="target-cell ${targetComplete(t)?'done':''} ${t.series===a.series&&t.category===a.category?'current':''}" data-target="${i}" title="${esc(targetLabel(t.category)+' · '+seriesName(p,t.series))}">${(isRadar(p)&&radarTargetPrefix(t))||((skippedStackTarget(t)||discreteSmooth(p)&&smoothTargetSkipped(p,t))?'缺 ':targetComplete(t)?'✓ ':'')}${esc(targetLabel(t.category))} <small>${groupedBox(p)?esc(boxSeriesLabel(t.series))+' ':''}${isBox(p)?p.rows[targetIndex(t)]?._boxAbsent?'已标空':BOX_FIELDS.filter(k=>finite(p.rows[targetIndex(t)]?.[k])).length+'/5':esc(seriesName(p,t.series))}</small></button>`).join('');
  if(categoryScatter(p))syncScatterTargets(a,pairs);
  if(isWaterfall(p))syncWaterfallAssist(a,pairs);
  const anchor=a.categoryPixels[anchorKey()];$('anchorStatus').textContent=Number.isFinite(anchor)?`已定位 ${anchor.toFixed(1)} px`:'尚未定位';
  $('unlockPoint').disabled=selected<0||!p.evidence?.[selected]?.fixedX;
  syncBoxTarget();syncPieAngles();syncRadarAssist();syncSmoothAssist();syncBarColorControls();syncBubbleControls();syncForestAssist();syncStackEntryAssist();syncMosaicAssist();if(isViolin(p))syncViolinAssist(a);$('magnifier').hidden=hideAnnotations||!image||!a.magnify||!hover;document.querySelector('.lens-dock').hidden=!a.magnify;document.querySelector('.image-stage').classList.toggle('no-lens',!a.magnify);
  syncBandAssist();
  if(samplingBars()&&tool==='point')$('hint').textContent='连续测量当前柱的原始样本，切换目标可重测。';
  const running=tool==='anchor-run';
  $('pickCategories').disabled=!image||!a.category;
  $('pickCategories').textContent=running?'结束连续定位':'连续定位刻度';
  if(running){
    const index=p.categoryObjects.findIndex(c=>c.key===a.category);
    const label=`连续定位 ${index+1}/${p.categoryObjects.length} · ${targetLabel(a.category)}`;
    $('targetTop').textContent=$('targetHint').textContent=label;
    $('hint').textContent=label+' · 点击原图刻度后自动切换，Esc 结束';
  }
}
function constrainAdd(pt){
  if(samplingBars()||isBox(p)&&assist().boxField==='samples')return bounded(pt);
  const axis=discreteSmooth(p);
  if(axis){
    const pixel=p.categoryObjects.find(category=>category.key===assist().category)?.curvePixel;
    return bounded(!freeSmoothPhase(p)&&finite(pixel)?{...pt,[axis]:pixel}:pt);
  }
  const a=assist(),out={...pt};if(categorical()&&a.lockCategory){const pixel=a.categoryPixels[anchorKey()];if(finite(pixel))out[categoryPixelAxis()]=pixel;else if(!lineCategoryAxis(p))throw Error('请先定位当前类别刻度（分组柱需定位当前系列的柱中心）');}
  if(!categorical()&&a.lockX){if(!Number.isFinite(a.fixedXValue))throw Error('请先填写固定 X 的真实数值');if(p.axes.x.type==='log'&&a.fixedXValue<=0)throw Error('对数 X 数值必须大于零');if(Number.isFinite(a.fixedXPixel))out.x=a.fixedXPixel;else{if(!p.axes.x.calibrated)throw Error('请在原图定位 X 刻度，或先校准 X 轴');out.x=valueToPixel(a.fixedXValue,p.axes.x);}}
  return bounded(out);
}
function bounded(pt){return{x:Math.max(0,Math.min(image.width,pt.x)),y:Math.max(0,Math.min(image.height,pt.y))};}
function constrainDrag(pt,i,kind='pixel',shift=false){if(isRadar(p))return bounded(pt);const out=bounded(pt),e=p.evidence[i],old=e[kind]||e.pixel,a=assist();if(kind==='pixel'&&e.fixedX)out.x=old.x;if(kind==='pixel'&&e.fixedY)out.y=old.y;if((isBar(p)||isForest(p))&&(kind==='lowerPixel'||kind==='upperPixel')){const category=otherAxis(valueAxis(p));out[category]=(e.pixel||old)[category];}
  const lineCategory=lineCategoryAxis(p);
  if(kind==='pixel'&&lineCategory&&!categoryScatter(p)&&!freeSmoothRow(p,p.rows[i]))out[lineCategory]=old[lineCategory];
  if(kind==='baselinePixel'||kind==='pixel'&&isNominalArea(p)||kind==='startPixel'&&e.fixedX)out.x=old.x;
  if(a.dragAxis==='y')out.x=old.x;if(a.dragAxis==='x')out.y=old.y;
  if(shift&&dragOrigin){if(Math.abs(out.x-dragOrigin.x)>=Math.abs(out.y-dragOrigin.y))out.y=dragOrigin.y;else out.x=dragOrigin.x;}return out;
}
function editHandle(i,kind,pt){
  if(hasScatterErrors(p))return editScatterHandle(i,kind,pt);
  if(supportsBarSamples(p)&&/^sample[0-9]+Pixel$/.test(kind)){
    const row=p.rows[i],j=Number(kind.slice(6,-5)),axis=measurementAxis(p,identity(row));
    requireAxisCalibration(axis);
    row.samples[j]=measureProjectAxis(p,axis,pt[valueAxis(p)]);
    clearMeasuredField(row,'samples:'+j);p.evidence[i][kind]=pt;return;
  }
  if(isLine(p)&&seriesLineError(p,identity(p.rows[i])))return editBandHandle(i,kind,pt);
  if(isViolin(p))return editViolinHandle(i,kind,pt);
  if(isForest(p)){
    calibrated();
    const handle=forestHandle(storeForestPoint(i,forestField(kind),pt));
    selectedHandle=handle;
    if(drag)drag.kind=handle;
    return;
  }
  if(isBubble(p)){
    calibrated();
    setBubbleCenter(p.rows[i],p.evidence[i],pt);
    captureBubbleColor(p.rows[i],p.evidence[i],pt);
    return;
  }
  if(freeSmoothRow(p,p.rows[i])){editSmoothFreePoint(i,pt);return;}
  const temporal=smoothTimeAxis(p);
  if(temporal&&!isArea(p)){
    const row=p.rows[i],draft={...row,...measureAt(pt,i)};
    refreshSmoothTime({...p,rows:p.rows.map(entry=>entry===row?draft:entry)});
    Object.assign(row,draft);
    p.evidence[i].pixel=pt;p.evidence[i].modifiedAt=new Date().toISOString();
    return;
  }
  if(isRadar(p)){retakeRadarEndpoint(i,pt);return;}
  if(isWaterfall(p)){setWaterfallPoint(p,i,pt);return;}
  if(isHistogram(p)){applyHistogramMeasurement(i,histogramMeasurementUpdate(i,kind,pt));return;}
  if(isArea(p)){editAreaHandle(i,kind,pt);return;}
  if(isBox(p)){
    calibrated();
    const row=p.rows[i],field=boxHandleField(kind),value=boxValueAt(pt,p);
    if(boxPointList(field)){
      const index=Number(kind.match(/\d+/)[0]);
      clearMeasuredField(row,field+':'+index);
      row[field][index]=value;
    }
    else {clearMeasuredField(row,field);row[field]=value;}
    p.evidence[i][kind]=pt;
    p.evidence[i].modifiedAt=new Date().toISOString();
    return;
  }
  if(isBar(p)){
    const scale=p.axes[measurementAxis(p,identity(p.rows[i]))];
    if(scale.segments)pixelCalibration(pt[valueAxis(p)],scale);
  }
  if(isPercentStack(p)){
    requirePercentStackCalibration(p);
    useNumericPercentStack(categoryIdentity(p.rows[i]));
  }
  const old=p.evidence[i][kind],axis=horizontal()?'x':'y';
  const related=isStack(p)&&['pixel','startPixel'].includes(kind)&&old?p.rows.flatMap((r,j)=>j!==i&&categoryIdentity(r)===categoryIdentity(p.rows[i])?['pixel','startPixel'].filter(k=>{const q=p.evidence?.[j]?.[k];return q&&q.x===old.x&&q.y===old.y;}).map(k=>({j,k})):[]):[];
  const update=(j,k)=>{
    if(isPercentStack(p)){
      p.evidence[j][k]={...pt};
      updatePercentStackValue(p,p.rows[j],p.evidence[j],k);
    }else if(k==='pixel')applyPixel(j,pt);else if(k==='startPixel'){p.evidence[j].startPixel={...pt};p.rows[j].start=measureProjectAxis(p,axis,pt[axis]);updateStackAmount(p.rows[j]);}else{const key=k==='lowerPixel'?'lower':'upper';p.evidence[j][k]={...pt};p.rows[j][key]=measureProjectAxis(p,measurementAxis(p,identity(p.rows[j])),pt[axis]);}p.evidence[j].modifiedAt=new Date().toISOString();};
  update(i,kind);for(const {j,k} of related)update(j,k);pendingStart=null;
}
function drawMagnifier(pt,visible){
  $('magnifier').hidden=!visible;
  if(!visible)return;
  const lc=$('lens').getContext('2d');
  lc.clearRect(0,0,140,140);lc.fillStyle='white';lc.fillRect(0,0,140,140);
  lc.imageSmoothingEnabled=false;lc.drawImage(image,pt.x-14,pt.y-14,28,28,0,0,140,140);
  lc.strokeStyle='#f05c35';lc.lineWidth=1;lc.beginPath();lc.moveTo(58,70);lc.lineTo(82,70);lc.moveTo(70,58);lc.lineTo(70,82);lc.stroke();
}
// Canvas-only labels. Field selectors and exported data retain their full names.
const showAnnotationLabels=()=>$('annotationLabels').checked;
const statPointLabels={lower:'L',q1:'Q1',median:'M',q3:'Q3',upper:'U',mean:'μ'};
function canvasCategoryLabel(name,id){
  const text=String(name??'');
  return !text||text===UNNAMED_CATEGORY||text.replace(/[^\x00-\x7f]/gu,'  ').length>8?id:text;
}
function drawGuides(){
  if(isMosaic(p)){drawMagnifier(hover,!!hover&&assist().magnify);return;}
  if(extendedStack(p)&&p.stackEntry.calibration==='ratio'){drawMagnifier(hover,!!hover&&assist().magnify);return;}
  if(isPie(p)||isHeatmap(p)||isRadar(p))return;
  const a=assist(),e=visibleLinePoint(selected)&&p.evidence?.[selected],selectedPt=e?.[selectedHandle]||e?.pixel;
  let pt=drag!==null||tool==='select'&&selectedPt?selectedPt:hover||selectedPt;if(!pt&&tool==='point'){try{if(a.lockX||a.lockCategory)pt=constrainAdd({x:p.axes.x.p1,y:p.axes.y.p1});}catch{}}if(!pt)return;
  if(hover&&drag===null)try{
    const measuring=tool==='point'||tool.startsWith('band-');
    const task=hasLineErrors(p)&&measuring&&bandTask();
    const scatter=hasScatterErrors(p)&&measuring&&scatterErrorTask();
    if(scatter&&scatter.field!=='y')pt=scatterBoundPoint(scatter.index,scatter.field,hover);
    else if(task&&task.field!=='y')pt=bandPoint(task.index,hover);
    else if(isArea(p)&&areaTool())pt=areaPoint(hover);else if(tool==='point'&&!isHistogram(p))pt=constrainAdd(hover);}catch{}
  const target=isArea(p)&&areaTool()?areaTargetIndex():hover&&tool==='point'&&drag===null?-1:selected;
  const followsRow=hasSeriesAxes(p)&&target>=0||isComposite(p)&&selected>=0&&tool==='select';
  const key=followsRow?identity(p.rows[selected]):a.series;
  const guideAxis=isComposite(p)||hasSeriesAxes(p)?p.axes[measurementAxis(p,key)]:p.axes.y;
  const baseX=guideAxis.point1?.x??p.axes.x.p1,baseY=p.axes.x.point1?.y??p.axes.y.p1;
  let values={};try{values=measureAt(pt,target>=0?target:null);}catch{}
  projectionInfo={point:{...pt},baseX,baseY,values};
  if(a.projections&&Object.keys(values).length){ctx.save();ctx.strokeStyle='#ed8b32';ctx.fillStyle='#9f5414';ctx.lineWidth=1/zoom;ctx.setLineDash([5/zoom,4/zoom]);ctx.beginPath();ctx.moveTo(baseX,pt.y);ctx.lineTo(pt.x,pt.y);ctx.lineTo(pt.x,baseY);ctx.stroke();ctx.setLineDash([]);ctx.font=`${11/zoom}px monospace`;const format=v=>String(v??'');const x=isBox(p)?(horizontal()?values.value:values.category):bar()?(horizontal()?values.value:values.category):values[isNominalArea(p)?'category':'x'],y=isBox(p)?(horizontal()?values.category:values.value):bar()?(horizontal()?values.category:values.value):values.y;
  const text=(s,x,y)=>{if(!showAnnotationLabels())return;const w=ctx.measureText(s).width;ctx.fillStyle='#fffef3';ctx.fillRect(Math.max(0,x-3/zoom),Math.max(0,y-12/zoom),w+6/zoom,16/zoom);ctx.fillStyle='#9f5414';ctx.fillText(s,Math.max(0,Math.min(x,image.width-w)),Math.max(12/zoom,Math.min(y,image.height-3/zoom)));};
  text('X: '+format(x),pt.x+4/zoom,Math.min(image.height-4/zoom,baseY+18/zoom));text((hasSeriesAxes(p)?(guideAxis===p.axes.r?'右 Y':'左 Y'):'Y')+': '+format(y),Math.max(2/zoom,baseX+5/zoom),pt.y-6/zoom);ctx.restore();}
  const fixed=(!categorical()&&a.lockX)||categorical()&&a.lockCategory;if(fixed&&tool==='point'||isArea(p)&&areaTool()&&target>=0){let guide;try{guide=isArea(p)?areaPoint(pt):constrainAdd(pt);}catch{}if(guide){ctx.save();ctx.strokeStyle='#008b7e';ctx.lineWidth=1.5/zoom;ctx.setLineDash([3/zoom,3/zoom]);ctx.beginPath();if(categorical()&&categoryPixelAxis()==='y'){ctx.moveTo(0,guide.y);ctx.lineTo(image.width,guide.y);}else{ctx.moveTo(guide.x,0);ctx.lineTo(guide.x,image.height);}ctx.stroke();ctx.restore();}}
  drawMagnifier(pt,a.magnify&&!!hover);
}
$('errorOrder').onchange=()=>{assist().errorOrder=$('errorOrder').value;syncErrorTarget();refresh();};$('advancedFields').onchange=table;
$('sequence').onchange=()=>{assist().sequence=$('sequence').value;refresh();};
for(const id of ['projections','magnify','lockX','lockCategory'])$(id).onchange=()=>{assist()[id]=$(id).checked;refresh();};
$('fixedX').onchange=()=>calibrateChange(()=>{
  const a=assist(),input=$('fixedX');
  if(isArea(p)&&smoothTimeAxis(p)){
    const parsed=input.value.trim()?parseSmoothTime(input.value):null;
    if(parsed&&p.axes.x.calibrated&&parsed.family!==smoothTimeProfile(p.axes.x).family)
      throw Error('固定时间与时间刻度须属于同一类型');
    a.fixedTime=parsed?.label;a.fixedXValue=parsed?.time??null;
    input.value=a.fixedTime??'';
  }else a.fixedXValue=input.value===''?null:Number(input.value);
  a.fixedXPixel=null;
  a.lockX=true;
});
$('dragAxis').onchange=()=>{assist().dragAxis=$('dragAxis').value;refresh();};
for(const id of ['activeSeries','activeCategory'])$(id).onchange=()=>{const a=assist();a[id==='activeSeries'?'series':'category']=$(id).value;
if(id==='activeSeries'&&isolateLineSeries()){
  previousBarPoint=null;
  if(!visibleLinePoint(selected)){selected=-1;selectedHandle='pixel';hover=null;}
  if(tool.startsWith('band-'))setTool('point');
}
if(isStack(p))delete a.percentStackEndpoint;pendingStart=null;if(stackGrid(p)){selected=targetIndex(a);selectedHandle='pixel';}if(isViolin(p)||categoryScatter(p)||id==='activeSeries'&&(isScatterLine(p)||isBubble(p)||isHistogram(p)&&!isHistogramStack(p)))selected=-1;if(isBox(p)||samplingBars()){selectBoxTarget(a);selectedHandle=boxHandle(a.boxField);hover=null;}refresh();};
$('nextTarget').onclick=()=>{if(isStack(p)){delete assist().percentStackEndpoint;if(!isPercentStack(p))pendingStart=null;}if(!nextTarget())toast('所有类别和系列均已标注，可点击进度格复查');refresh();};
$('skipPercentStack').onclick=()=>{
  if(isAxislessStack(p)){skipStackEntrySeries();return;}
  const a=assist();
  change(()=>{
    (a[stackSkipField()]??={})[percentTargetKey(a)]=true;
    if(!isPercentStack(p)){
      pendingStart=null;
      if(pendingStackEnd(a))delete a.stackPendingEnd;
    }
    delete a.percentStackEndpoint;
    nextTarget();
  });
};
$('percentStackEndpoints').onclick=e=>{
  const field=e.target.dataset.percentEndpoint;
  if(!field)return;
  const a=assist();
  a.percentStackEndpoint={target:percentTargetKey(a),field};
  selected=targetIndex(a);selectedHandle=field==='start'?'startPixel':'pixel';
  setTool('point');
  table();
};
function setPercentStackRatioCategories(keys,enabled){
  const changed=keys.filter(key=>usesPercentStackRatio(p,key)!==enabled);
  if(!changed.length)return;
  change(()=>{
    const categories=p.percentStackRatioCategories??={};
    for(const key of changed){
      if(enabled)categories[key]=true;
      else delete categories[key];
    }
    if(!enabled)recalculatePercentStack(new Set(changed),true);
  });
}
$('percentStackRatioCategories').onchange=e=>{
  const key=e.target.dataset.percentRatioCategory;
  if(key)setPercentStackRatioCategories([key],e.target.checked);
};
$('selectAllPercentRatios').onclick=()=>setPercentStackRatioCategories(p.categoryObjects.map(c=>c.key),true);
$('clearPercentRatios').onclick=()=>setPercentStackRatioCategories(p.categoryObjects.map(c=>c.key),false);
function setPercentStackHeightSelection(keys,enabled){
  const changed=keys.filter(key=>percentStackHeightSelected(p,key)!==enabled);
  if(!changed.length)return;
  change(()=>{
    const records=p.percentStackCategoryHeights??={};
    for(const key of changed)(records[key]??={}).selected=enabled;
  });
}
$('selectAllPercentStackHeights').onclick=()=>setPercentStackHeightSelection(p.categoryObjects.map(c=>c.key),true);
$('clearPercentStackHeights').onclick=()=>setPercentStackHeightSelection(p.categoryObjects.map(c=>c.key),false);
$('percentStackSharedHeight').onchange=e=>change(()=>{p.percentStackSharedHeight=e.target.checked;});
$('cancelPercentStackHeight').onclick=()=>setTool('select');
$('percentStackHeightCategories').onchange=e=>{
  const input=e.target,{heightSelection,heightValue}=input.dataset;
  if(heightSelection){setPercentStackHeightSelection([heightSelection],input.checked);return;}
  if(!heightValue||input.disabled)return;
  const value=input.value===''?null:Number(input.value);
  if(input.validity.badInput||value!==null&&!positiveHeight(value)){
    input.value='';
    syncPercentStackHeightPanel();
    toast('类别高度必须为有限的正数');
    return;
  }
  change(()=>{
    p.percentStackCategoryHeights[heightValue]=value===null?{selected:true}:{selected:true,value};
  });
};
$('percentStackHeightCategories').onclick=e=>{
  const category=e.target.dataset.heightPick;
  if(!category||!image)return;
  try{requirePercentStackCalibration(p);}catch(error){toast(error.message);return;}
  percentStackHeightCapture={category,start:null};
  setTool('percent-stack-height');
};
$('targetGrid').onclick=e=>{const button=e.target.closest('[data-target]');if(!button)return;const t=targetPairs()[+button.dataset.target],a=assist();a.series=t.series;a.category=t.category;if(isBox(p)||samplingBars())selectBoxTarget(a);if(categoryScatter(p)){selected=-1;refresh();return;}if(isStack(p))delete a.percentStackEndpoint;pendingStart=null;const i=targetIndex(t);if(stackGrid(p))selected=i;if(i>=0){selected=i;selectedHandle=isBox(p)?boxHandle(a.boxField):'pixel';hover=null;}$('hint').textContent=i>=0?'该目标已标注：拖动高亮标记或编辑表格修正。':'点击原图标注当前目标';refresh();};
$('pickX').onclick=()=>setTool('lock-x');$('pickCategory').onclick=()=>setTool('anchor');
$('pickCategories').onclick=()=>{
  setTool(tool==='anchor-run'?'point':'anchor-run');
  canvas.focus({preventScroll:true});
};
$('unlockPoint').onclick=()=>{if(selected<0)return;change(()=>{delete p.evidence[selected].fixedX;});toast('选中点已解除 X 约束，可自由拖动');};
$('canvasWrap').addEventListener('scroll',()=>{if(hover)draw();});

function currentAreaSeries(){
  return p.series.find(s=>s.key===assist().series);
}
function fixedAreaMode(){
  return isArea(p)&&!isAreaStack(p)&&currentAreaSeries()?.baselineMode==='fixed';
}
function areaBaselineValue(){
  const s=currentAreaSeries(),axis=measurementAxis(p,s.key);
  if(s.fixedBaselinePixel)requireAxisCalibration(axis);
  const value=s.fixedBaselinePixel?measureProjectAxis(p,axis,s.fixedBaselinePixel.y):s.fixedBaseline??0;
  if(!finite(value)||p.axes[axis].type==='log'&&value<=0)throw Error('请先设置有效的固定基线，对数轴基线必须大于零');
  return value;
}
function syncAreaControls(){
  $('areaControls').hidden=!isArea(p);
  if(!isArea(p))return;
  $('areaInterpolationLabel').hidden=!isAreaLine(p);
  $('areaInterpolation').value=isSmoothArea(p)?'monotone':'linear';
  $('areaBaselineControls').hidden=isAreaStack(p);
  const fixed=fixedAreaMode();
  $('areaBaselineMode').value=fixed?'fixed':'point';
  $('areaFixedControls').hidden=!fixed;
  if(!fixed&&tool==='area-fixed')setTool('point');
  if(fixed){
    try{$('areaFixedValue').value=areaBaselineValue();}
    catch{$('areaFixedValue').value='';}
  }
}
$('areaInterpolation').onchange=()=>change(()=>{
  const kind=areaVariant(p.kind);
  p.kind=$('areaInterpolation').value==='monotone'?kind.replace('area_','area_smooth_'):kind;
},{form:true});
$('areaBaselineMode').onchange=()=>{
  change(()=>currentAreaSeries().baselineMode=$('areaBaselineMode').value);
  if(tool==='area-fixed'||tool==='point')setTool('point');
};
$('areaFixedValue').onchange=()=>{
  if(!change(()=>{
    const value=$('areaFixedValue').valueAsNumber,s=currentAreaSeries();
    if(!finite(value)||p.axes[measurementAxis(p,s.key)].type==='log'&&value<=0)
      throw Error('固定基线需要有限数值，对数轴必须大于零');
    s.fixedBaseline=value;delete s.fixedBaselinePixel;
  }))syncAreaControls();
};
function pendingAreaIndex(){
  if(fixedAreaMode())return -1;
  const series=assist().series;
  return p.rows.findLastIndex((r,i)=>{
    const e=p.evidence?.[i];
    return identity(r)===series&&finite(r.y)&&!finite(r.baseline)&&
      (e?.pixel||finite(e?.xPixel)||e?.fixedX);
  });
}
function areaTool(){return ['point','area-upper','area-baseline'].includes(tool);}
function areaTargetIndex(){
  if(tool!=='point')return selected;
  return isNominalArea(p)?targetIndex(assist()):pendingAreaIndex();
}
function areaPoint(raw){
  const i=areaTargetIndex(),r=p.rows[i];
  if(!r&&tool==='point')return constrainAdd(raw);
  if(isNominalArea(p)&&r){
    const e=p.evidence?.[i],a=assist();
    const anchor=a.categoryPixels[JSON.stringify([categoryIdentity(r)])];
    const x=e?.pixel?.x??e?.baselinePixel?.x??anchor;
    return finite(x)?bounded({x,y:raw.y}):tool==='point'?constrainAdd(raw):bounded(raw);
  }
  if(!r||!(smoothTimeAxis(p)?present(r.x):finite(r.x)))throw Error('请先选中有 X 坐标的记录');
  const e=p.evidence?.[i];
  let x=e?.xPixel??e?.fixedX?.pixel??e?.pixel?.x??e?.baselinePixel?.x;
  if(!finite(x)){
    if(!p.axes.x.calibrated)throw Error('请先校准 X 轴以定位该记录');
    x=valueToPixel(smoothTimeAxis(p)?timeCoordinate(r,'x'):r.x,p.axes.x);
    if(x<0||x>image.width)throw Error('该记录的 X 位于原图范围外');
  }
  return bounded({x,y:raw.y});
}
function addAreaRow(data,evidence){
  const {series,category}=assist();
  if(isNominalArea(p)){
    if(!category)throw Error('请先填写类别并选择当前类别');
    data={...data,category:categoryName(p,category),_categoryKey:category};
  }
  if(isAreaLine(p)&&isNominalArea(p)&&evidence.pixel)
    assist().categoryPixels[anchorKey()]??=evidence.pixel.x;
  if(fixedAreaMode()){
    data.baseline=areaBaselineValue();
    const pixel=currentAreaSeries().fixedBaselinePixel;
    if(pixel)evidence.fixedBaselinePixel={...pixel};
  }
  selected=p.rows.length;
  p.rows.push({...data,series:seriesName(p,series),_seriesKey:series});
  p.evidence??=[];
  p.evidence[selected]=evidence;
  if(smoothTimeAxis(p))refreshSmoothTime(p);
  selectedHandle='pixel';
}
function measureArea(raw){
  const nominal=isNominalArea(p),i=areaTargetIndex(),row=p.rows[i];
  if(nominal&&tool==='point'){
    if(!assist().category)throw Error('请先填写类别并选择当前类别');
    if(areaComplete(row))throw Error('当前类别和系列已完成。请选择下一目标，或重取选中记录的边界');
  }
  const pt=areaPoint(raw);
  if(tool==='point'&&i<0){
    const a=assist(),data=measureAt(pt);
    change(()=>{
      addAreaRow({...data,baseline:null},{
        pixel:pt,...(nominal?{}:a.lockX?{fixedX:{value:a.fixedXValue,pixel:pt.x,...(a.fixedTime&&finite(a.fixedXPixel)?{located:true}:{})}}:{xPixel:pt.x}),
        role:'observation',source:'pixel_measurement',createdAt:new Date().toISOString()
      });
      if(nominal&&finite(p.rows[selected].baseline)&&a.sequence!=='manual')nextTarget();
    });
    return;
  }
  requireAxisCalibration(measurementAxis(p));
  const handle=tool==='area-upper'||tool==='point'&&nominal&&!finite(row.y)?'pixel':'baselinePixel';
  change(()=>{
    p.evidence??=[];
    const e=p.evidence[i]??={};
    editAreaHandle(i,handle,pt);
    if(tool==='point'&&handle==='pixel'&&fixedAreaMode()&&!finite(row.baseline)){
      row.baseline=areaBaselineValue();
      if(currentAreaSeries().fixedBaselinePixel)e.fixedBaselinePixel={...currentAreaSeries().fixedBaselinePixel};
    }
    e.role='observation';e.source='pixel_measurement';
    selected=i;selectedHandle=handle;
    if(nominal&&tool==='point'&&areaComplete(row)&&assist().sequence!=='manual')nextTarget();
  });
}
function editAreaHandle(i,handle,pt){
  const r=p.rows[i],e=p.evidence[i];
  const axis=measurementAxis(p,identity(r));
  requireAxisCalibration(axis);
  const y=measureProjectAxis(p,axis,pt.y);
  if(handle==='baselinePixel')delete e.fixedBaselinePixel;
  if(!isNominalArea(p)&&handle==='pixel'&&e.pixel&&pt.x!==e.pixel.x){
    if(!p.axes.x.calibrated)throw Error('请先校准 X 轴的两个刻度');
    if(smoothTimeAxis(p)){
      Object.assign(r,measuredSmoothTime(p,'x',pt.x));refreshSmoothTime(p);
    }else r.x=measureProjectAxis(p,'x',pt.x);
    clearMeasuredField(r,'x');
    e.xPixel=pt.x;
    if(e.baselinePixel)e.baselinePixel.x=pt.x;
  }
  const field=handle==='pixel'?'y':'baseline';
  r[field]=y;clearMeasuredField(r,field);
  e[handle]=pt;e.modifiedAt=new Date().toISOString();
}
function recalculateAreaRow(part,row,e,axis){
  if(e.pixel)row.y=measureProjectAxis(part,axis,e.pixel.y);
  const baseline=e.baselinePixel??e.fixedBaselinePixel;
  if(baseline)row.baseline=measureProjectAxis(part,axis,baseline.y);
}
function recalculateArea(axis,part=p){
  if(!part.axes[axis]?.calibrated)return;
  for(const [i,r] of part.rows.entries()){
    const e=part.evidence?.[i];
    if(!e)continue;
    if(axis==='x'&&!isNominalArea(part)&&finite(e.xPixel))r.x=measureProjectAxis(part,'x',e.xPixel);
    if(axis===measurementAxis(part,identity(r)))recalculateAreaRow(part,r,e,axis);
  }
}
function editAreaCell(i,key,raw,scale){
  change(()=>{
    recordTablePercent(p.rows[i],key,scale);
    p.rows[i][key]=raw===''?null:Number(raw);
    p.evidence??=[];
    const e=p.evidence[i]??={};
    if(key==='x'){
      for(const field of ['pixel','baselinePixel','xPixel','fixedX'])delete e[field];
    }else delete e[key==='y'?'pixel':'baselinePixel'];
    if(key==='baseline')delete e.fixedBaselinePixel;
    e.role='transcribed';e.source='manual_edit';
  });
}

// Histogram measurement uses the shared calibration and canvas with per-field evidence.
const histogramHandleLabels={
  bin_startPixel:'分箱起始边界',bin_endPixel:'分箱结束边界',valuePixel:'柱子的统计值端点',
  valueStartPixel:'堆叠段起点（靠近零端）',valueEndPixel:'堆叠段终点（远离零端）'
};
const histogramPointLabels={bin_startPixel:'L',bin_endPixel:'R',valuePixel:'',valueStartPixel:'S',valueEndPixel:'E'};
const histogramValueField=handle=>handle.startsWith('value')?'value':handle.replace(/Pixel$/,'');
const histogramHandleKeys=p=>HISTOGRAM_FIELDS.flatMap(field=>histogramHandles(p,field));

function styleHistogramPreview(spec){
  if(!spec.encoding.color)return;
  const domain=unique(spec.data.values.map(row=>row.series));
  spec.encoding.color.scale={domain,range:domain.map(name=>p.series.find(s=>s.name===name)?.color||'#008b7e')};
  spec.encoding.color.legend=p.legend?{title:null}:null;
  if(!isHistogramStack(p))spec.mark.opacity=.6;
}

function selectedHistogramBin(){
  if(!isHistogramStack(p)||selected>=0)return;
  return p.histogramBins?.find(bin=>bin.key===p.assist?.histogramBin);
}

function histogramManualHandles(){
  if(!isHistogramStack(p))return histogramHandleKeys(p);
  return selectedHistogramBin()?HISTOGRAM_BOUNDARY_HANDLES:histogramHandles(p,'value');
}

function syncHistogramAssist(){
  const active=isHistogram(p);
  $('histogramFieldLabel').hidden=!active;
  if(!active)return;
  const a=assist(),handles=histogramManualHandles(),row=p.rows[selected],bin=selectedHistogramBin();
  if(!handles.includes(a.histogramHandle))a.histogramHandle=handles[0];
  options($('histogramField'),handles.map(k=>[k,histogramHandleLabels[k]]),a.histogramHandle);
  $('histogramField').disabled=!row&&!bin;
  const item=histogramHandleLabels[a.histogramHandle];
  if(bin)$('targetHint').textContent=`第 ${p.histogramBins.indexOf(bin)+1} 箱 · ${item}`;
  else if(row)$('targetHint').textContent=`第 ${selected+1} 行${p.kind.endsWith('_1')?'':' · '+row.series} · ${item}`;
  else if(isHistogramStack(p))$('targetHint').textContent='选择分箱测量边界，或选择记录测量堆叠段';
  else $('targetHint').textContent=p.kind.endsWith('_n')?
    `当前系列：${seriesName(p,a.series)} · 可连续录入或逐条标定`:'添加或选中一条直方图记录，再选择测量项';
}

function appendHistogramRow(series,data={},evidence={role:'transcribed',source:'manual_entry'}){
  const index=p.rows.length;
  p.rows.push({bin_start:null,bin_end:null,value:null,series:seriesName(p,series),_seriesKey:series,...data});
  p.evidence??=[];
  p.evidence[index]=evidence;
  return index;
}

function addHistogramRow(){
  const a=assist(),bin=selectedHistogramBin();
  if(bin&&hasHistogramSegment(bin.key,a.series)){
    toast('该分箱和系列已有记录，请选择已有记录或切换系列');
    return;
  }
  change(()=>{
    if(isHistogramStack(p))p.histogramBins??=[];
    selected=appendHistogramRow(a.series,bin?{_histogramBin:bin.key}:{});
    if(bin)syncHistogramBoundaries(p);
    delete a.histogramBin;
    selectedHandle=a.histogramHandle=histogramManualHandles()[0];
  });
  document.querySelector(isHistogramStack(p)?`[data-i="${selected}"][data-row-bin]`:
    `[data-i="${selected}"][data-key="bin_start"]`)?.focus();
}

function histogramTickValue(axis,pixel,project=p){
  const calibration=project.axes[axis];
  if(!calibration.calibrated)throw Error('请先用两个真实刻度校准 '+axis.toUpperCase()+' 轴');
  const value=pixelToValue(pixel,calibration);
  if(!finite(value))throw Error('当前标定无法得到有限数值，请核对刻度或手动填写');
  return value;
}

function histogramMeasuredValue(p,field,evidence){
  const axis=histogramFieldAxis(p,field),handles=histogramHandles(p,field);
  if(!handles.every(handle=>evidence[handle]))return null;
  const [first,last]=handles.map(handle=>histogramTickValue(axis,evidence[handle][axis==='r'?'y':axis],p));
  const value=last===undefined?first:last-first;
  if(!finite(value))throw Error('测得的差值超出数值范围，请核对刻度或手动填写');
  if(field==='value'&&isHistogramStack(p)&&value<0)throw Error('堆叠段高度不能为负数，请核对起点和终点');
  if(last===undefined)return measureProjectAxis(p,axis,evidence[handles[0]][axis==='r'?'y':axis]);
  return quantizeMeasurement(decimalDifference(last,first),{percent:percentLabels(p,axis),computed:true});
}

function histogramMeasurement(row,previous,handle,pt,inherited=false){
  const field=histogramValueField(handle),axis=histogramFieldAxis(p,field);
  if(finite(row?.[field])&&!inherited&&!histogramHasEvidence(p,field,previous)){
    throw Error('此值由手动录入或 GT 导入。清空该单元格后才可用像素测量填入');
  }
  histogramTickValue(axis,pt[axis==='r'?'y':axis]);
  const evidence={...previous,[handle]:pt,role:'observation',source:'pixel_measurement'};
  const value=histogramMeasuredValue(p,field,evidence);
  return {field,value,evidence};
}

function histogramMeasurementUpdate(i,handle,pt){
  const row=p.rows[i];
  if(isHistogramStack(p)&&histogramValueField(handle)!=='value'){
    throw Error('请在「堆叠共享分箱边界」中调整边界');
  }
  return histogramMeasurement(row,p.evidence?.[i],handle,pt,handle==='bin_startPixel'&&!!row._histogramPrevious);
}

function applyHistogramMeasurement(i,{field,value,evidence}){
  const row=p.rows[i];
  row[field]=value;
  if(field==='bin_start')delete row._histogramPrevious;
  p.evidence??=[];
  p.evidence[i]=evidence;
  if(field!=='value')syncHistogramBoundaries(p);
}

function measureHistogram(pt){
  if(activeHistogramRun())return measureHistogramRun(pt);
  const a=assist(),handle=a.histogramHandle,handles=histogramManualHandles(),bin=selectedHistogramBin();
  if(bin){
    const update=histogramMeasurement(bin,bin.evidence,handle,pt,handle==='bin_startPixel'&&bin.inheritStart);
    change(()=>{
      applyHistogramBinMeasurement(bin,update);
      selectedHandle=handle;
      a.histogramHandle=handles[handles.indexOf(handle)+1]??handle;
    });
    return;
  }
  if(!p.rows[selected])throw Error('请先添加或选中一条数据记录');
  const update=histogramMeasurementUpdate(selected,handle,pt);
  change(()=>{
    applyHistogramMeasurement(selected,update);
    selectedHandle=handle;
    a.histogramHandle=handles[handles.indexOf(handle)+1]??handle;
  });
}

function editHistogramCell(i,field,raw,scale){
  const row=p.rows[i],run=activeHistogramRun();
  const value=raw===''?null:Number(raw);
  const candidate={...row,[field]:value};
  const willAdvance=run&&!run.stacked&&histogramRunTarget(run).row===row&&
    completeHistogramBin(candidate)&&finite(candidate.value);
  change(()=>{
    recordTablePercent(row,field,scale);
    row[field]=value;
    if(field==='bin_start')delete row._histogramPrevious;
    p.evidence??=[];
    const evidence=p.evidence[i]??={};
    for(const handle of histogramHandles(p,field))delete evidence[handle];
    evidence.role='transcribed';evidence.source='manual_edit';
    if(field!=='value')syncHistogramBoundaries(p);
    if(run&&!run.stacked&&histogramRunTarget(run).row===row){
      run.handle=null;
      if(willAdvance)advanceHistogramRun(run);
    }
  },{keepTable:!willAdvance});
  if(!willAdvance){
    document.querySelector(`[data-row="${i}"] [data-row-source]`).textContent=rowSource(i);
    p.rows.forEach((item,index)=>{
      if(item._histogramPrevious)document.querySelector(`[data-i="${index}"][data-key="bin_start"]`).value=item.bin_start??'';
    });
  }
}

function updateHistogramCalibration(axis){
  if(!p.layerPeer)return recalibrateBins(p,axis);
  const [bars,lines]=dualParts(p);
  if(isAreaLine(p)){
    if(axis===smoothTimeAxis(p))return updateSmoothTimeCalibration(axis);
    if(!updateNumericCalibration(bars.axes[axis]))return;
    recalculateArea(axis,bars);
  }else if(isScatterLine(p)){
    if(!updateNumericCalibration(bars.axes[axis]))return;
    recalculateRows(bars,axis);
  }else recalibrateBins(bars,axis);
  if(lines.axes[axis].calibrated)recalculateRows(lines,axis);
}
function updateNumericCalibration(calibration){
  try{
    axisTransform(calibration);
    calibration.calibrated=true;
  }catch{
    calibration.calibrated=false;
  }
  return calibration.calibrated;
}
function recalibrateBins(p,axis){
  if(!updateNumericCalibration(p.axes[axis]))return;
  for(const [i,row] of p.rows.entries()){
    const evidence=p.evidence?.[i];
    for(const field of HISTOGRAM_FIELDS){
      if(row._histogramBin&&field!=='value'||histogramFieldAxis(p,field)!==axis||
          !histogramHasEvidence(p,field,evidence))continue;
      try{row[field]=histogramMeasuredValue(p,field,evidence);}
      catch{row[field]=null;}
    }
  }
  if(axis===histogramBinAxis(p)){
    for(const bin of p.histogramBins??[]){
      for(const field of ['bin_start','bin_end']){
        if(!histogramHasEvidence(p,field,bin.evidence))continue;
        try{bin[field]=histogramMeasuredValue(p,field,bin.evidence);}
        catch{bin[field]=null;}
      }
    }
  }
  syncHistogramBoundaries(p);
}

// Guided histogram state belongs to the project so it survives undo and restore.
const histogramRunSize=run=>run.count*(run.phase==='segment'?run.series.length:1);
const histogramRunSeriesExist=run=>run.series.every(key=>p.series.some(series=>series.key===key));
function activeHistogramRun(){
  const run=isHistogram(p)?p.histogramRun:null;
  return run&&run.step<histogramRunSize(run)&&histogramRunSeriesExist(run)?run:null;
}

function histogramRunTarget(run){
  const binIndex=run.step%run.count;
  if(!run.stacked){
    const key=run.entries[binIndex],rowIndex=key?p.rows.findIndex(row=>row._histogramEntry===key):-1;
    return {phase:'row',binIndex,rowIndex,row:p.rows[rowIndex],series:run.series[0],handles:histogramHandleKeys(p)};
  }
  const bin=p.histogramBins[binIndex];
  if(run.phase==='bounds')return {phase:'bounds',binIndex,bin,handles:HISTOGRAM_BOUNDARY_HANDLES};
  const series=run.series[Math.floor(run.step/run.count)];
  const rowIndex=p.rows.findIndex(row=>row._histogramBin===bin.key&&identity(row)===series);
  return {phase:'segment',binIndex,bin,rowIndex,row:p.rows[rowIndex],series,handles:histogramHandles(p,'value')};
}

function histogramRunHandle(run,target){
  if(run.handle)return run.handle;
  if(target.phase==='segment'){
    const evidence=run.pending[run.step]??p.evidence?.[target.rowIndex];
    return finite(target.row?.value)||evidence?.valueStartPixel?'valueEndPixel':'valueStartPixel';
  }
  const item=target.row??target.bin;
  if(target.phase==='row'&&finite(item?.bin_start)&&!completeHistogramBin(item))return 'bin_endPixel';
  return target.handles.find(handle=>!finite(item?.[histogramValueField(handle)]))??target.handles.at(-1);
}

function selectHistogramRunTarget(){
  const run=activeHistogramRun();
  if(!run)return;
  const target=histogramRunTarget(run);
  delete assist().histogramBin;
  selected=target.rowIndex??-1;
  selectedHandle=histogramRunHandle(run,target);
  if(target.series)assist().series=target.series;
}

function syncHistogramBoundaries(p){
  const entries=new Map(p.rows.filter(row=>row._histogramEntry).map(row=>[row._histogramEntry,row]));
  const bins=new Map();
  const copyBoundary=(target,field,source,origin)=>{
    target[field]=source[origin];
    if(source._percentData?.[origin]||target._percentData?.[field])
      recordTablePercent(target,field,source._percentData?.[origin]);
    if(source._exactFractions?.[origin]){
      (target._exactFractions??={})[field]=source._exactFractions[origin];
    }else if(target._exactFractions?.[field]?.displayed!==target[field]){
      if(target._exactFractions)delete target._exactFractions[field];
    }
  };
  for(const [i,bin] of (p.histogramBins??[]).entries()){
    if(bin.inheritStart&&i>0)copyBoundary(bin,'bin_start',p.histogramBins[i-1],'bin_end');
    bins.set(bin.key,bin);
  }
  for(const row of p.rows){
    if(row._histogramPrevious){
      const previous=entries.get(row._histogramPrevious);
      if(previous)copyBoundary(row,'bin_start',previous,'bin_end');
      else delete row._histogramPrevious;
    }
    const bin=bins.get(row._histogramBin);
    if(bin)for(const field of ['bin_start','bin_end'])copyBoundary(row,field,bin,field);
  }
}

function prepareHistogramTarget(run){
  const target=histogramRunTarget(run),i=target.binIndex;
  if(target.phase==='row'&&!target.row){
    const key=newKey('histogram-entry');
    appendHistogramRow(target.series,{_histogramEntry:key,...(i?{_histogramPrevious:run.entries[i-1]}:{})});
    run.entries[i]=key;
  }
  if(target.phase==='bounds'&&!target.bin){
    p.histogramBins.push({...newHistogramBin(),inheritStart:i>0});
  }
  syncHistogramBoundaries(p);
}

function histogramGeometryReady(count=p.histogramBins?.length){
  const bins=p.histogramBins;
  return !!count&&bins?.length===count&&bins.every(completeHistogramBin)&&!histogramBinsOverlap(bins);
}

function histogramTargetFinished(run,target){
  if(target.phase==='row')return completeHistogramBin(target.row)&&finite(target.row.value);
  if(target.phase==='bounds')return completeHistogramBin(target.bin)&&
    (target.binIndex<run.count-1||histogramGeometryReady(run.count));
  return run.skipped[run.step]||finite(target.row?.value)&&target.row.value>=0;
}

function advanceHistogramRun(run){
  run.handle=null;
  while(run.step<histogramRunSize(run)){
    prepareHistogramTarget(run);
    if(!histogramTargetFinished(run,histogramRunTarget(run)))break;
    run.step++;
  }
  selectHistogramRunTarget();
  if(!activeHistogramRun()){
    selected=-1;
    if(tool==='point')setTool('select');
  }
}

function histogramBinCount(input){
  const count=$(input).valueAsNumber;
  if(!Number.isSafeInteger(count)||count<1)throw Error('请输入正整数数量');
  return count;
}

function changeHistogramSeriesCount(){
  const active=activeHistogramRun();
  if(active&&active.phase!=='bounds')return;
  const count=histogramBinCount('histogramSeriesCount');
  const removed=new Set(p.series.slice(count).map(s=>s.key));
  const observations=p.rows.filter(row=>removed.has(identity(row))).length;
  if(observations&&!confirm(`将移除末尾系列及其 ${observations} 条记录。继续？`))return;
  change(()=>{
    while(p.series.length>count)removeObject(p,'series',p.series.at(-1).key);
    let n=p.series.length+1;
    while(p.series.length<count){
      const name='Series '+n++;
      if(!p.series.some(s=>s.name===name))addObject(p,'series',name);
    }
    selected=-1;
  },{form:true});
}

function startHistogramRun(phase=isHistogramStack(p)?'bounds':'row'){
  if(activeHistogramRun())return;
  const stacked=isHistogramStack(p),bins=p.histogramBins??[];
  const count=phase==='segment'?bins.length:histogramBinCount('histogramBinCount');
  if(phase==='bounds'&&bins.length>count)throw Error(`分箱数量至少为 ${bins.length}。可在共享分箱表删除分箱`);
  if(phase==='segment'&&!histogramGeometryReady())throw Error('请先完成共享分箱边界');
  const names=p.series.map(s=>s.name);
  if(phase!=='bounds'&&!p.kind.endsWith('_1')&&
      (names.some(name=>typeof name!=='string'||!name.trim())||new Set(names).size!==names.length)){
    throw Error('请先填写非空且唯一的系列名称');
  }
  if(phase==='segment'&&histogramBinCount('histogramSeriesCount')!==p.series.length){
    throw Error('请先点击「设置系列数量」并核对系列名称和顺序');
  }
  const series=phase==='segment'?[...p.series].sort((a,b)=>a.stackOrder-b.stackOrder).map(s=>s.key):
    phase==='row'?[assist().series]:[];
  const run={stacked,phase,count,series,step:0,entries:[],pending:{},skipped:{},handle:null};
  if(!Number.isSafeInteger(histogramRunSize(run)))throw Error('分箱和系列数量过多');
  change(()=>{
    if(stacked)p.histogramBins=bins;
    if(phase!=='segment')p.histogramBinCount=count;
    p.histogramRun=run;
    delete assist().histogramBin;
    advanceHistogramRun(run);
  });
  if(image&&activeHistogramRun())setTool('point');
}

function previousHistogramStep(){
  const run=p.histogramRun;
  if(!run||!histogramRunSeriesExist(run))return;
  const active=activeHistogramRun(),target=active?histogramRunTarget(run):null;
  const handle=target&&histogramRunHandle(run,target);
  const inherits=target?.row?._histogramPrevious||target?.bin?.inheritStart;
  const handles=target?.handles.filter(k=>!inherits||k!=='bin_startPixel'||k===handle);
  const earlier=handles?.[handles.indexOf(handle)-1];
  if(!earlier&&!run.step)return;
  change(()=>{
    if(earlier)run.handle=earlier;
    else{
      run.step--;
      prepareHistogramTarget(run);
      const target=histogramRunTarget(run);
      run.handle=run.skipped[run.step]?target.handles[0]:target.handles.at(-1);
    }
    selectHistogramRunTarget();
  });
  if(image)setTool('point');
}

function storeHistogramSegment(target,value,evidence){
  if(target.row)applyHistogramMeasurement(target.rowIndex,{field:'value',value,evidence});
  else appendHistogramRow(target.series,{
    _histogramBin:target.bin.key,bin_start:target.bin.bin_start,bin_end:target.bin.bin_end,value
  },evidence);
}

function measureHistogramRun(pt){
  const run=activeHistogramRun(),target=histogramRunTarget(run),handle=histogramRunHandle(run,target);
  const {phase,row,rowIndex,bin}=target;
  let update;
  if(phase==='row'){
    update=histogramMeasurementUpdate(rowIndex,handle,pt);
    if(update.field==='bin_end'&&finite(row.bin_start)&&update.value<=row.bin_start){
      throw Error('结束边界必须大于起始边界。请重取结束边界，或手动填入更精确的边界。');
    }
  }else if(phase==='bounds'){
    update=histogramMeasurement(bin,bin.evidence,handle,pt,handle==='bin_startPixel'&&bin.inheritStart);
  }else{
    if(!histogramGeometryReady(run.count))throw Error('请先在共享分箱边界表修正边界');
    update=histogramMeasurement(row,run.pending[run.step]??p.evidence?.[rowIndex],handle,pt);
  }
  change(()=>{
    if(phase==='row')applyHistogramMeasurement(rowIndex,update);
    else if(phase==='bounds')applyHistogramBinMeasurement(bin,update);
    else if(update.value===null)run.pending[run.step]=update.evidence;
    else{
      storeHistogramSegment(target,update.value,update.evidence);
      delete run.skipped[run.step];
      delete run.pending[run.step];
    }
    advanceHistogramRun(run);
  });
}

function applyHistogramBinMeasurement(bin,{field,value,evidence}){
  bin[field]=value;
  bin.evidence=evidence;
  if(field==='bin_start')bin.inheritStart=false;
  syncHistogramBoundaries(p);
}

function hasHistogramSegment(bin,series,except){
  return !!bin&&p.rows.some(row=>row!==except&&row._histogramBin===bin&&identity(row)===series);
}

function assignHistogramBin(input){
  const row=p.rows[Number(input.dataset.i)],key=input.value;
  if(hasHistogramSegment(key,identity(row),row)){
    input.value=row._histogramBin??'';
    toast('该分箱和系列已有记录');
    return;
  }
  change(()=>{
    row._histogramBin=key||null;
    row.bin_start=row.bin_end=null;
    syncHistogramBoundaries(p);
  });
}

function selectHistogramBin(bin,handle=HISTOGRAM_BOUNDARY_HANDLES[0]){
  selected=-1;
  const a=assist();
  a.histogramBin=bin.key;
  a.histogramHandle=selectedHandle=handle;
}

function addHistogramBin(){
  if(activeHistogramRun())return;
  change(()=>{
    const bin=newHistogramBin();
    (p.histogramBins??=[]).push(bin);
    delete p.histogramRun;
    selectHistogramBin(bin);
  });
}

function removeHistogramBin(index){
  if(activeHistogramRun())return;
  const bin=p.histogramBins[index],rows=p.rows.filter(row=>row._histogramBin===bin.key);
  change(()=>{
    const next=p.histogramBins[index+1];
    if(next?.inheritStart)next.inheritStart=false;
    p.histogramBins.splice(index,1);
    for(const row of rows){
      row._histogramBin=null;
      row.bin_start=row.bin_end=null;
    }
    delete p.histogramRun;
    if(assist().histogramBin===bin.key)delete assist().histogramBin;
    syncHistogramBoundaries(p);
  });
  if(rows.length)toast(`请为 ${rows.length} 条受影响的记录重新选择分箱，统计值已保留`);
}

function editHistogramBin(input){
  const bin=p.histogramBins[Number(input.dataset.bin)],field=input.dataset.field;
  change(()=>{
    const display=printedPercent(input.value);
    recordTablePercent(bin,field,display!==null?isHorizontal(p)?'y':'x':null);
    const value=input.value===''?null:display??Number(input.value);
    if(value!==null&&!finite(value))throw Error('分箱边界需要有限数值');
    bin[field]=value;
    delete bin.evidence[field+'Pixel'];
    if(field==='bin_start')bin.inheritStart=false;
    syncHistogramBoundaries(p);
    const run=activeHistogramRun();
    if(run?.phase==='bounds'&&histogramRunTarget(run).bin===bin)advanceHistogramRun(run);
  });
}

function syncHistogramBinTable(){
  const bins=isHistogramStack(p)?p.histogramBins??[]:[];
  $('histogramBinsPanel').hidden=!isHistogramStack(p);
  if(!isHistogramStack(p))return;
  const body=$('histogramBinsBody'),run=activeHistogramRun(),selectedBin=selectedHistogramBin();
  $('addHistogramBin').disabled=!!run;
  $('measureHistogramBin').disabled=!!run||!selectedBin;
  if(body.rows.length!==bins.length||bins.some((bin,i)=>body.rows[i].dataset.key!==bin.key)){
    body.innerHTML=bins.map(({key},i)=>`<tr data-key="${esc(key)}"><td><button type="button" class="small"
      data-select-bin="${i}" aria-label="选中第 ${i+1} 箱">${i+1}</button></td>${
      HISTOGRAM_BOUNDARIES.map((field,j)=>`<td><input type="text" inputmode="decimal" data-bin="${i}"
        data-field="${field}" aria-label="第 ${i+1} 箱${j?'结束':'起始'}边界"></td>`).join('')
    }<td><button type="button" class="small" data-delete-bin="${i}" aria-label="删除第 ${i+1} 箱">删除</button></td></tr>`).join('');
  }
  bins.forEach((bin,i)=>{
    const row=body.rows[i],highlight=run?i===run.step%run.count:bin===selectedBin;
    row.classList.toggle('selected',highlight);
    row.querySelector('[data-select-bin]').setAttribute('aria-pressed',String(highlight));
    for(const button of row.querySelectorAll('button'))button.disabled=!!run;
    for(const input of body.rows[i].querySelectorAll('input')){
      const field=input.dataset.field,value=bin[field];
      input.value=value??'';
    }
  });
}

function syncHistogramWorkflow(){
  const histogram=isHistogram(p),stacked=isHistogramStack(p),stored=histogram?p.histogramRun:null;
  const active=activeHistogramRun(),lockSeries=!!active&&active.phase!=='bounds';
  const run=stored&&(stacked||stored.series[0]===assist().series)?stored:null;
  const target=active?histogramRunTarget(active):null;
  $('histogramWorkflow').hidden=!histogram;
  $('histogramWorkflowControls').hidden=!run;
  $('activeSeries').disabled=lockSeries;
  for(const id of ['addRow','deleteRow'])$(id).disabled=!!active;
  for(const id of ['addSeries','applySeriesNames'])$(id).disabled=lockSeries;
  if(histogram){
    for(const input of document.querySelectorAll('#seriesList [data-prop="name"], #seriesList button'))input.disabled=lockSeries;
    for(const input of document.querySelectorAll('#tableBody [data-object="series"], #tableBody [data-row-bin]'))input.disabled=!!active;
  }
  syncHistogramBinTable();
  if(!histogram)return;
  const binSetup=$('histogramBinSetup'),dock=$(stacked?'histogramStackBinSetup':'histogramOrdinarySetup');
  if(binSetup.parentElement!==dock)dock.append(binSetup);
  const seriesCount=$('histogramSeriesCount'),seriesKeys=p.series.map(series=>series.key).join();
  if(seriesCount.dataset.series!==seriesKeys){
    seriesCount.value=p.series.length;
    seriesCount.dataset.series=seriesKeys;
  }
  $('histogramSeriesSetup').hidden=!stacked;
  $('histogramStart').textContent=stacked?'连续标注分箱':'开始连续录入';
  $('histogramStartSeries').disabled=!!active||!histogramGeometryReady();
  $('histogramManualRow').hidden=stacked||!p.kind.endsWith('_n');
  for(const id of ['histogramBinCount','histogramStart','histogramManualRow'])$(id).disabled=!!active;
  for(const id of ['histogramSeriesCount','histogramApplySeries'])$(id).disabled=lockSeries;
  const countInput=$('histogramBinCount');
  if(document.activeElement!==countInput)countInput.value=active?.count??p.histogramBinCount??'';
  if(!run)return;
  const progress=$('targetProgress'),hint=$('targetHint');
  $('histogramPrevious').disabled=!histogramRunSeriesExist(run)||
    !run.step&&(!target||histogramRunHandle(run,target)===target.handles[0]);
  $('histogramRetake').hidden=$('histogramNext').hidden=!active;
  $('histogramSkip').hidden=target?.phase!=='segment'||!!target.row;
  $('histogramSegmentLabel').hidden=target?.phase!=='segment';
  if(target?.phase==='segment')$('histogramSegmentValue').value=target.row?.value??'';
  if(active){
    const handle=histogramRunHandle(run,target);
    options($('histogramField'),target.handles.map(k=>[k,histogramHandleLabels[k]]),handle);
    $('histogramField').disabled=false;
    $('histogramNext').disabled=!histogramTargetFinished(run,target);
    const stage=target.phase==='bounds'?'校准分箱边界':target.phase==='segment'?'堆叠段':'连续录入';
    const series=target.series&&!p.kind.endsWith('_1')?' · '+seriesName(p,target.series):'';
    let invalid='';
    if(target.phase==='row'&&finite(target.row.bin_end)&&!completeHistogramBin(target.row)){
      invalid=' · 结束边界必须大于起始边界';
    }
    if(target.phase==='bounds'&&finite(target.bin.bin_end)&&!histogramTargetFinished(run,target)){
      invalid=' · 请核对边界及重叠';
    }
    hint.textContent=`${stage}${series} · 第 ${target.binIndex+1} 箱 · ${histogramHandleLabels[handle]}${invalid}`;
    progress.textContent=`${target.binIndex}/${run.count}`;
  }else{
    if(!p.rows[selected]&&!selectedHistogramBin())hint.textContent=stacked?
      (run.phase==='bounds'?'分箱边界录入完成，可开始连续标注系列':'堆叠系列连续标注完成'):
      '连续录入完成 · '+seriesName(p,run.series[0]);
    progress.textContent=`${run.count}/${run.count}`;
  }
  $('targetTop').textContent=hint.textContent;
}

function editHistogramSegment(input){
  const run=activeHistogramRun();
  if(!run)return;
  const target=histogramRunTarget(run),value=input.value===''?null:input.valueAsNumber;
  if(target.phase!=='segment')return;
  if(!histogramGeometryReady(run.count)||value!==null&&(!finite(value)||value<0)){
    input.value=target.row?.value??'';
    throw Error('共享分箱边界须有效，堆叠段统计值须为非负数');
  }
  if(value===null&&!target.row)return;
  change(()=>{
    const evidence={...p.evidence?.[target.rowIndex],role:'transcribed',source:'manual_edit'};
    for(const handle of target.handles)delete evidence[handle];
    storeHistogramSegment(target,value,evidence);
    delete run.skipped[run.step];
    delete run.pending[run.step];
    advanceHistogramRun(run);
  });
}

function drawHistogramRun(mark){
  const run=activeHistogramRun(),target=run?histogramRunTarget(run):null;
  for(const [i,bin] of (p.histogramBins??[]).entries()){
    const chosen=(target?.bin??selectedHistogramBin())===bin;
    mark(bin.evidence.bin_startPixel,'#008b7e',`${i+1}L`,chosen&&selectedHandle==='bin_startPixel');
    mark(bin.evidence.bin_endPixel,'#008b7e',`${i+1}R`,chosen&&selectedHandle==='bin_endPixel');
  }
  if(target?.phase==='segment'){
    const evidence=run.pending[run.step];
    const color=p.series.find(s=>s.key===target.series)?.color||'#008b7e';
    const rowNumber=(target.rowIndex>=0?target.rowIndex:p.rows.length)+1;
    for(const handle of target.handles)mark(evidence?.[handle],color,`${rowNumber}${histogramPointLabels[handle]}`);
  }
}

function histogramAction(fn){
  try{fn();}catch(error){toast(error.message);}
}
$('histogramStart').onclick=()=>histogramAction(startHistogramRun);
$('histogramStartSeries').onclick=()=>histogramAction(()=>startHistogramRun('segment'));
$('histogramManualRow').onclick=()=>{
  addHistogramRow();
  if(image)setTool('point');
};
$('histogramBinCount').onchange=e=>{
  const value=e.target.valueAsNumber;
  if(Number.isSafeInteger(value)&&value>0)p.histogramBinCount=value;
  else delete p.histogramBinCount;
  scheduleDraftSave();
};
$('histogramApplySeries').onclick=()=>histogramAction(changeHistogramSeriesCount);
$('histogramPrevious').onclick=previousHistogramStep;
$('histogramNext').onclick=()=>{
  const run=activeHistogramRun();
  if(run)change(()=>advanceHistogramRun(run));
};
$('histogramRetake').onclick=()=>setTool('point');
$('histogramSkip').onclick=()=>{
  const run=activeHistogramRun();
  if(!run)return;
  const target=histogramRunTarget(run);
  if(target.phase!=='segment'||target.row)return;
  change(()=>{
    run.skipped[run.step]=true;
    delete run.pending[run.step];
    advanceHistogramRun(run);
  });
};
$('histogramStop').onclick=()=>{
  change(()=>{delete p.histogramRun;});
  setTool('select');
};
$('histogramBinsBody').onchange=e=>editHistogramBin(e.target);
$('addHistogramBin').onclick=addHistogramBin;
$('measureHistogramBin').onclick=()=>setTool('point');
$('histogramBinsBody').onclick=e=>{
  if(activeHistogramRun())return;
  const {deleteBin,field}=e.target.dataset;
  if(deleteBin!==undefined){removeHistogramBin(+deleteBin);return;}
  const selectedRow=e.target.closest('tr[data-key]');
  if(!selectedRow)return;
  const item=p.histogramBins.find(bin=>bin.key===selectedRow.dataset.key);
  selectHistogramBin(item,field&&field+'Pixel');
  document.querySelector('#tableBody tr.selected')?.classList.remove('selected');
  syncAssist();draw();scheduleDraftSave();
};
$('histogramSegmentValue').onchange=e=>histogramAction(()=>editHistogramSegment(e.target));

function reorderPieRows(destinations,sources){
  const rows=sources.map(i=>p.rows[i]),evidence=sources.map(i=>p.evidence[i]);
  destinations.forEach((i,j)=>{p.rows[i]=rows[j];p.evidence[i]=evidence[j];});
}

function syncPieRingProgress(){
  if(!isMultiRingPie(p))return;
  const ring=activePieRing(p);
  const rows=pieRingRows(p,ring?.key),active=rows.filter(row=>!row._pieAbsent);
  const complete=active.filter(row=>finite(row.value)&&row.value>=0).length;
  $('pieRingProgress').textContent=ring?`已完成 ${complete} / ${active.length} · 空缺 ${rows.length-active.length}`:'请先设置环名称';
}
function syncPieRingForm(){
  const multi=isMultiRingPie(p);
  $('pieRings').hidden=$('pieRingControls').hidden=!multi;
  if(!multi)return;
  const ring=activePieRing(p);
  $('addRow').hidden=$('deleteRow').hidden=true;
  $('pieRingNames').value=p.series.map(ring=>ring.name).join('\n');
  $('pieLegendTitle').value=p.pieColorTitle??'';
  $('pieRingList').innerHTML=p.series.map((ring,i)=>`<div class="series-row">
    <span>${esc(ring.name)}</span>
    <button type="button" class="small" data-ring-index="${i}" data-delta="-1" aria-label="上移 ${esc(ring.name)}"${i===0?' disabled':''}>↑</button>
    <button type="button" class="small" data-ring-index="${i}" data-delta="1" aria-label="下移 ${esc(ring.name)}"${i===p.series.length-1?' disabled':''}>↓</button>
  </div>`).join('');
  options($('activePieRing'),p.series.map(ring=>[ring.key,ring.name]),ring?.key);
  $('activePieRing').disabled=!ring;
  $('pieRingTotalLabel').hidden=!ring||p.valueMode!=='absolute';
  $('pieRingKnownTotal').value=p.pieRingTotals[ring?.key]??'';
  syncPieRingProgress();
}
$('applyPieRingNames').onclick=()=>{
  const names=$('pieRingNames').value.trim().split(/\r\n?|\n/).map(name=>name.trim());
  if(names.length<2||names.some(name=>!name)||unique(names).length!==names.length){
    toast('请输入至少两个非空且不重复的环名称');return;
  }
  const byName=new Map(p.series.map(ring=>[ring.name,ring]));
  const unmatched=p.series.filter(ring=>!names.includes(ring.name));
  const ordered=names.map(name=>byName.get(name)??unmatched.shift()??newObject(p,'series',name));
  if(unmatched.length&&!confirm('将删除 '+unmatched.length+' 个环及其标注结果。继续？'))return;
  change(()=>{
    const previous=activePieRing(p)?.key;
    for(const ring of unmatched){
      removeObject(p,'series',ring.key);
      delete p.pieRingDrafts[ring.key];
      delete p.pieRingTotals[ring.key];
    }
    const byKey=new Map(ordered.map((ring,i)=>[ring.key,names[i]]));
    for(const ring of ordered)ring.name=byKey.get(ring.key);
    p.series=ordered;
    p.activePieRing=ordered.some(ring=>ring.key===previous)?previous:ordered[0].key;
    for(const row of p.rows)row.series=byKey.get(row._seriesKey);
    fillPieRingRows(p);
    selected=-1;
  },{form:true});
};
$('pieRingList').onclick=event=>{
  const {ringIndex,delta}=event.target.dataset;
  if(ringIndex!==undefined)change(()=>moveSeries(p,+ringIndex,+delta),{form:true});
};
$('pieLegendTitle').onchange=()=>change(()=>{p.pieColorTitle=$('pieLegendTitle').value;},{form:true});
$('activePieRing').onchange=()=>{
  p.activePieRing=$('activePieRing').value;selected=-1;hover=null;
  if(tool==='select'&&image&&pieRingDraft())setTool('pie-angle');
  refresh(true);
};
$('pieRingKnownTotal').onchange=()=>{
  const key=activePieRing(p)?.key,raw=$('pieRingKnownTotal').value.trim(),total=Number(raw);
  if(!key)return;
  if(raw&&(!finite(total)||total<=0)){
    toast('当前环已知总量必须为有限正数');syncPieRingForm();return;
  }
  change(()=>{
    if(raw)p.pieRingTotals[key]=total;
    else delete p.pieRingTotals[key];
  });
};

function pieMeasurementIndices(){
  if(!isMultiRingPie(p))return tableRowIndices(p);
  return tableRowIndices(p).filter(i=>!p.rows[i]._pieAbsent&&
    !(p.rows[i].value===0&&p.evidence?.[i]?.source!=='pie_angle_measurement'));
}
function pieAngleAssignment(draft,count,eligible){
  if(!count||count!==eligible.length)return null;
  const categories=eligible.map(i=>p.rows[i].category);
  if(categories.some(name=>typeof name!=='string'||!name.trim())||new Set(categories).size!==count)return null;
  if(count===1&&isMultiRingPie(p))return eligible;
  const byKey=new Map(eligible.map(i=>[p.rows[i]._categoryKey,i]));
  const indices=Array.from({length:count},(_,i)=>byKey.get(draft.targets[i]));
  return indices.every(i=>i!==undefined)&&new Set(indices).size===count?indices:null;
}
function exactPieMeasurementRows(eligible=pieMeasurementIndices()){
  const exact=new Set(eligible.filter(index=>
    finite(p.rows[index].value)&&p.evidence?.[index]?.source!=='pie_angle_measurement'));
  // Single pies allow explicitly replacing a fully transcribed set.
  return isMultiRingPie(p)||exact.size<eligible.length?exact:new Set();
}
function pieRingDraft(create=false){
  const key=activePieRing(p)?.key;
  if(!key)return;
  if(create)p.pieRingDrafts[key]??={boundaries:[],targets:[]};
  return p.pieRingDrafts[key];
}
function currentPieMeasurement(){
  if(!isMultiRingPie(p))return p.pieMeasurement;
  return {...(p.pieCenter??{}),...(pieRingDraft()??{boundaries:[],targets:[]})};
}
function currentPieSectors(draft,eligible,exact){
  if(!draft)return [];
  if(isMultiRingPie(p)&&eligible.length===1)return [{degrees:360,value:100}];
  return draft.center?measurePieSectors(draft.center,draft.boundaries,!exact.size):[];
}
const PIE_CENTER_POINTS={lines:4,circle:3};
const pieCenterMode=draft=>draft?.centerMode??'manual';

function locateCenterFromPoints(mode,points,minimumAngle=10){
  const last=points.at(-1);
  if(points.slice(0,-1).some(point=>Math.hypot(point.x-last.x,point.y-last.y)<1))
    throw Error('取点重合或相距不足 1 像素，请换一个位置');
  if(points.length<PIE_CENTER_POINTS[mode])return null;

  const [a,b,c,d]=points;
  const u={x:b.x-a.x,y:b.y-a.y},v={x:c.x-a.x,y:c.y-a.y};
  const cross=(left,right)=>left.x*right.y-left.y*right.x;
  const norm=point=>Math.hypot(point.x,point.y);
  if(mode==='lines'){
    const direction={x:d.x-c.x,y:d.y-c.y},det=cross(u,direction);
    const sine=Math.abs(det)/(norm(u)*norm(direction));
    if(sine<=Number.EPSILON||sine<Math.sin(minimumAngle*Math.PI/180))
      throw Error(minimumAngle===0?'两条径向轴平行，请改选另一条轴':'两条直线平行或夹角小于 10°，请改选夹角更大的分界线');
    const distance=cross(v,direction)/det;
    return {x:a.x+distance*u.x,y:a.y+distance*u.y};
  }

  const det=cross(u,v),longest=Math.max(norm(u),norm(v),Math.hypot(b.x-c.x,b.y-c.y));
  // Compare triangle height to its longest side in original image pixels.
  if(Math.abs(det)/longest**2<.04)
    throw Error('三个圆周点共线或接近共线，请在同一圆周上均匀选点');
  const uu=u.x*u.x+u.y*u.y,vv=v.x*v.x+v.y*v.y;
  return {x:a.x+(uu*v.y-vv*u.y)/(2*det),y:a.y+(u.x*vv-v.x*uu)/(2*det)};
}

function pieCenterPrompt(draft){
  const mode=pieCenterMode(draft),count=draft?.centerPoints?.length??0;
  if(mode==='lines')return `已取 ${count}/4 点。请在第 ${count<2?1:2} 条扇区分界线上点击第 ${count%2+1} 个点。`;
  if(mode==='circle')return `已取 ${count}/3 点。请点击同一圆周上的第 ${count+1} 个点，尽量让三点均匀分布。`;
  return '在原图点击圆心。';
}

function syncPieAngles(renderRows=true,centerError=''){
  const active=isPie(p)&&tool==='pie-angle';
  $('pieAnglePanel').hidden=!active;
  if(!active)return;
  const multi=isMultiRingPie(p),draft=currentPieMeasurement(),eligible=pieMeasurementIndices();
  const exact=exactPieMeasurementRows(eligible),fullRing=multi&&eligible.length===1;
  const needsTotal=multi&&p.valueMode==='absolute'&&!finite(p.pieRingTotals[activePieRing(p)?.key]);
  let sectors=[],error='';
  try{sectors=currentPieSectors(draft,eligible,exact);}catch(e){error=e.message;}
  const assignment=sectors.length&&pieAngleAssignment(draft,sectors.length,eligible);
  $('pieCenterMode').value=pieCenterMode(draft);
  $('undoPieAngle').disabled=multi?!draft.boundaries.length&&(!!draft.center||!draft.centerPoints?.length):
    !(draft?.center||draft?.centerPoints?.length);
  $('resetPieAngle').disabled=!(draft?.center||draft?.centerPoints?.length);
  $('hint').textContent=fullRing?'当前环为完整圆环，可直接应用测量。':
    draft?.center?'圆心已定位。请从任意分界线开始沿顺时针取点。':pieCenterPrompt(draft);
  $('pieAngleResults').hidden=!sectors.length;
  $('applyPieAngle').disabled=!assignment||needsTotal;
  $('pieAngleTotal').textContent=sectors.length&&!exact.size?`合计 ${quantizeMeasurement(sectors.reduce((sum,s)=>sum+s.value,0),{percent:true})}%`:'';
  let status;
  if(multi&&!eligible.length)status='当前环没有可测扇区，请先设置类别并核对空缺和零值。';
  else if(fullRing)status='当前环只有一个可测扇区，占整环 100%。';
  else if(!draft?.center)status=[centerError,pieCenterPrompt(draft)].filter(Boolean).join(' ');
  else if(!sectors.length)status='从任意一条分界线开始，沿顺时针逐条点击。';
  else status=`已取 ${sectors.length} 条分界线，最后一段自动闭合。现有 ${eligible.length} 个类别。`+
    (sectors.length===eligible.length?'请为每个扇区选择一个名称不同的类别。':'请将分界线数量调整为与数据表中的类别数一致。');
  $('pieAngleStatus').textContent=(error||status)+
    (needsTotal?' 请先填写当前环已知总量。':'')+
    (exact.size&&sectors.length?' 应用时保留原有手填或导入值，质量检查会显示合计偏差。':'');
  if(renderRows)$('pieAngleRows').innerHTML=sectors.map(({degrees,value},i)=>`<tr>
    <td>${fullRing?'完整圆环':`${i+1} → ${(i+1)%sectors.length+1}`}</td><td>${degrees.toFixed(2)}°</td><td>${value}%</td>
    <td><select data-pie-sector="${i}" aria-label="第 ${i+1} 个扇区的类别"${fullRing?' disabled':''}>${fullRing?'':'<option value="">选择类别</option>'}${
      eligible.map(index=>{
        const r=p.rows[index];
        return `<option value="${esc(r._categoryKey)}" ${draft.targets[i]===r._categoryKey?'selected':''}>${esc(r.category)}</option>`;
      }).join('')
    }</select></td></tr>`).join('');
}
function pieAngleChanged(){
  syncPieAngles();draw();scheduleDraftSave();
}
function recordPieAngle(point){
  const draft=currentPieMeasurement();
  if(isMultiRingPie(p)){
    if(!draft.center){
      const mode=pieCenterMode(draft),centerPoints=[...(draft.centerPoints??[]),point];
      let center;
      try{center=mode==='manual'?point:locateCenterFromPoints(mode,centerPoints);}
      catch(error){syncPieAngles(true,error.message);return;}
      calibrateChange(()=>{p.pieCenter={center,centerMode:mode,centerPoints};});
      return;
    }
    const eligible=pieMeasurementIndices();
    if(eligible.length<=1)return;
    if(draft.boundaries.length>=eligible.length)throw Error('分界线已取齐，可撤销上一点后重取');
    const boundaries=[...draft.boundaries,point];
    measurePieSectors(draft.center,boundaries);
    change(()=>Object.assign(pieRingDraft(true),{boundaries,targets:[]}));
    return;
  }
  if(!draft){
    calibrateChange(()=>{p.pieMeasurement={center:point,boundaries:[],targets:[]};});
  }else if(!draft.center){
    const points=[...draft.centerPoints,point];
    let center;
    try{center=locateCenterFromPoints(draft.centerMode,points);}
    catch(error){syncPieAngles(true,error.message);return;}
    calibrateChange(()=>{draft.center=center;draft.centerPoints=points;});
  }else{
    const boundaries=[...draft.boundaries,point];
    measurePieSectors(draft.center,boundaries,!exactPieMeasurementRows().size);
    change(()=>{draft.boundaries=boundaries;draft.targets=[];});
  }
}
function resetPieCenter(mode){
  calibrateChange(()=>{
    if(isMultiRingPie(p)){
      p.pieCenter={center:null,centerMode:mode,centerPoints:[]};
      return;
    }
    if(mode==='manual')delete p.pieMeasurement;
    else p.pieMeasurement={center:null,boundaries:[],targets:[],centerMode:mode,centerPoints:[]};
  });
}
function cancelPieAngles(){
  if(isMultiRingPie(p)){
    change(()=>{delete p.pieRingDrafts[activePieRing(p)?.key];setTool('select');});
    return;
  }
  calibrateChange(()=>{delete p.pieMeasurement;setTool('select');});
}
$('undoPieAngle').onclick=()=>{
  if(isMultiRingPie(p)){
    const draft=pieRingDraft(),key=activePieRing(p)?.key;
    if(draft?.boundaries.length){
      const from=annotationHistory.data.past,entry=from[historyEntryIndex(from,'data')];
      if(entry?.delta.some(({path:[root,ring,field]})=>root==='pieRingDrafts'&&ring===key&&(!field||field==='boundaries')))
        navigateHistory('data');
      else change(()=>{draft.boundaries.pop();draft.targets=[];});
    }else if(!p.pieCenter?.center&&p.pieCenter?.centerPoints?.length){
      if(annotationHistory.calibration.past.at(-1)?.delta.some(({path})=>path[0]==='pieCenter'))
        navigateHistory('calibration');
      else calibrateChange(()=>{p.pieCenter.centerPoints.pop();});
    }
    return;
  }
  const draft=p.pieMeasurement;
  if(!draft)return;
  const scope=draft.boundaries.length?'data':'calibration';
  const isPoint=({path:[root,field]})=>root==='pieMeasurement'&&
    (field===undefined||(scope==='data'?field==='boundaries':['center','centerPoints'].includes(field)));
  if(annotationHistory[scope].past.at(-1)?.delta.some(isPoint)){
    navigateHistory(scope);
    return;
  }
  // Imported drafts have no session history. Preserve the existing point-by-point correction.
  change(()=>{
    if(draft.boundaries.length){draft.boundaries.pop();draft.targets=[];}
    else if(draft.centerPoints?.length){draft.centerPoints.pop();draft.center=null;}
    else delete p.pieMeasurement;
  },{scope});
};
$('resetPieAngle').onclick=()=>resetPieCenter(pieCenterMode(currentPieMeasurement()));
$('pieCenterMode').onchange=event=>resetPieCenter(event.target.value);
$('cancelPieAngle').onclick=cancelPieAngles;
$('pieAngleRows').onchange=e=>{
  const i=e.target.dataset.pieSector;
  const draft=isMultiRingPie(p)?pieRingDraft():p.pieMeasurement;
  if(i===undefined||!draft)return;
  change(()=>{draft.targets[+i]=e.target.value;});
};
$('applyPieAngle').onclick=()=>{
  const multi=isMultiRingPie(p),draft=currentPieMeasurement();
  if(!draft||!isPie(p)||!multi&&p.valueMode!=='percent')return;
  const eligible=pieMeasurementIndices(),exact=exactPieMeasurementRows(eligible);
  const sectors=currentPieSectors(draft,eligible,exact);
  const indices=pieAngleAssignment(draft,sectors.length,eligible);
  const absolute=multi&&p.valueMode==='absolute';
  const key=multi?activePieRing(p)?.key:null,total=absolute?p.pieRingTotals[key]:null;
  if(!indices||absolute&&!finite(total))return;
  if(indices.some(index=>!exact.has(index)&&finite(p.rows[index].value))&&
      !confirm(exact.size?'将重新测量已有的自动估值，并保留手填或导入值。继续？':
        multi?'将重新测量当前环的自动估值。继续？':'将用整图测量替换现有类别的数值。继续？'))return;
  change(()=>{
    p.evidence??=[];
    indices.forEach((rowIndex,i)=>{
      if(exact.has(rowIndex))return;
      const sector=sectors[i];
      p.rows[rowIndex].value=absolute?
        (sector.degrees===360?total:quantizeMeasurement(sector.degrees/360*total,{computed:true})):sector.value;
      delete p.rows[rowIndex]._pieFraction;
      p.evidence[rowIndex]={role:'observation',source:'pie_angle_measurement',
        ...(draft.boundaries.length&&(!multi||eligible.length>1)?{pieAngle:{center:draft.center,from:draft.boundaries[i],
          to:draft.boundaries[(i+1)%sectors.length]}}:{})};
    });
    if(multi){
      reorderPieRows(eligible,indices);
      delete p.pieRingDrafts[key];
      selected=-1;
    }else delete p.pieMeasurement;
    setTool('select');
  });
  toast('角度测量结果已应用，可撤销');
};

// Statistical charts share the canvas, calibration, history, evidence and project lifecycle.
function syncStatForm(){
  const pie=isPie(p),box=isBox(p),stat=isStat(p);
  $('pieFields').hidden=!pie;$('valueMode').value=p.valueMode||'percent';$('valueTitle').value=pieMetricTitle(p.valueTitle);$('donut').checked=!!p.donut;
  $('confirmPieFractions').hidden=!pie||!canConfirmPieFractions(p);
  $('pieScaleReview').hidden=!pie||!p.pieFractionImport;
  $('valueFormatLabel').hidden=!box;$('valueFormat').value=p.valueFormat??'';
  for(const id of ['xTitle','yTitle'])$(id).parentElement.hidden=pie;
  if(stat&&!groupedBox(p)){$('seriesSection').hidden=true;$('activeSeries').closest('label').hidden=true;}
  $('legend').parentElement.hidden=stat;$('categoryLabel').hidden=!pie&&!categorical();
  $('activeCategoryLabel').hidden=pie||!categorical();$('boxFieldLabel').hidden=!box;
  if(stat)$('connect').parentElement.hidden=true;$('calibrationPanel').hidden=pie;
  document.querySelector('.assist-panel').hidden=pie;
  document.querySelectorAll('[data-tool]').forEach(b=>b.hidden=b.dataset.tool==='pie-angle'?!pie:
    pie&&b.dataset.tool!=='select'||stat&&['lower','upper'].includes(b.dataset.tool));
  syncPieRingForm();
  if(stat)$('tableNote').textContent=isMultiRingPie(p)?
    '用 ↑ / ↓ 调整当前环的扇区顺序。原图中的零值请录入 0；原图没有的类别请标记为空。':pie?'数值按原图录入，不自动归一化。使用 ↑ / ↓ 调整类别顺序；GT 不保存像素与环形外观。' : 'lower ≤ q1 ≤ median ≤ q3 ≤ upper；只校准数值轴。自动测量采用 Precision V2，人工录入及 GT 导入保留原精度。不按 1.5×IQR 重算。异常值可逐个编辑、添加或删除。';
  if(box&&p.boxGrid){
    $('addRow').hidden=true;
    $('tableNote').textContent=groupedBox(p)?'每个类别和系列预留一行。未填写和已标空的箱体不导出，取消标空可恢复原值。':'每个类别预留一行，未填写的箱体不导出。';
  }
}
function boxHandle(field){const a=assist();return boxPointList(field)?`${boxPointPrefix(field)}${a.outlierTarget}Pixel`:field+'Pixel';}
function boxHandleField(key){return key.startsWith('sample')?'samples':key.startsWith('outlier')?'outliers':key.replace(/Pixel$/,'');}
function handleKeys(i){
  const row=p.rows[i];
  if(row?.samples&&supportsBarSamples(p))return ['pixel','lowerPixel','upperPixel',...row.samples.map((_,j)=>'sample'+j+'Pixel')];
  if(row&&hasScatterErrors(p))return ['pixel',...scatterAxes(p).flatMap(a=>scatterBounds(p,row,a).map(k=>k+'Pixel'))];
  if(groupedBox(p)&&p.rows[i]?._boxAbsent)return [];if(isWaterfall(p)&&p.rows[i]?.missing)return [];return isViolin(p)?['pixel','second']:extendedStack(p)||isBubble(p)&&p.rows[i]?._bubbleAbsent?[]:isHistogram(p)?p.rows[i]?._histogramBin?histogramHandles(p,'value'):histogramHandleKeys(p):isArea(p)?['pixel','baselinePixel']:isBox(p)?Object.keys(p.evidence?.[i]||{}).filter(k=>/^(lower|q1|median|q3|upper|mean|sample\d+|outlier\d+)Pixel$/.test(k)&&p.evidence[i][k]):['pixel','startPixel','lowerPixel','upperPixel'];}
function selectBoxTarget(a){
  selected=targetIndex(a);
  a.outlierTarget='new';
  if(groupedBox(p)&&BOX_FIELDS.includes(a.boxField))a.boxField=BOX_FIELDS.find(k=>!finite(p.rows[selected]?.[k]))??'lower';
}
function syncBoxTarget(){
  $('barMeasureLabel').hidden=!supportsBarSamples(p);
  $('barMeasure').value=samplingBars()?'samples':'value';
  if(!isBox(p)&&!samplingBars()){$('outlierTargetLabel').hidden=true;return;}
  const a=assist(),i=targetIndex(a),r=p.rows[i];a.outlierTarget??='new';if(isBox(p))$('boxField').value=a.boxField;
  $('outlierTargetLabel').hidden=!boxPointList(a.boxField);
  $('boxPointLabel').textContent=a.boxField==='samples'?'样本目标':'异常值目标';
  options($('outlierTarget'),[['new','＋ 连续新增'],...(boxPointList(a.boxField)?r?.[a.boxField]||[]:[]).map((v,j)=>[String(j),`${j+1}: ${v??'待填写'}`])],a.outlierTarget);
  if($('outlierTarget').value!==String(a.outlierTarget))a.outlierTarget='new';
}
function nextCategory(){let n=p.rows.length+1;while(p.rows.some(r=>r.category===`Category ${n}`))n++;return `Category ${n}`;}
function measureBox(pt){
  const a=assist();if(!a.category)throw Error('请先填写类别并选择当前类别');
  p.evidence??=[];
  let i=targetIndex(a);if(i<0){i=p.rows.length;p.rows.push({...emptyBox(categoryName(p,a.category)),_categoryKey:a.category,_seriesKey:a.series,series:seriesName(p,a.series)});p.evidence[i]={};}
  if(p.rows[i]._boxAbsent)throw Error('当前箱体已标空，请先取消标空');
  const r=p.rows[i],e=p.evidence[i]??={},f=a.boxField,v=boxValueAt(pt,p);
  let key;
  if(boxPointList(f)){
    key=storePointList(r,f,v);
  }else{r[f]=v;clearMeasuredField(r,f);key=f+'Pixel';}
  e[key]=pt;e.role=$('role').value;e.source='pixel_measurement';e.modifiedAt=new Date().toISOString();selected=i;selectedHandle=key;
  if(BOX_FIELDS.includes(f)){
    const at=BOX_FIELDS.indexOf(f);if(at<4)a.boxField=BOX_FIELDS[at+1];else {a.boxField='lower';if(!groupedBox(p)||a.sequence!=='manual')nextTarget();}
  }
}
function boxPointCells(r,i,field){
  const label=field==='samples'?'样本':'异常值',prefix=boxPointPrefix(field);
  return (r[field]||[]).map((v,j)=>`<div class="series-row"><input type="text" inputmode="decimal" data-i="${i}" data-key="${field}" data-outlier="${j}" aria-label="第${i+1}行 ${label}${j+1}" value="${esc(v)}"><button class="small" data-delete-${prefix}="${j}" data-index="${i}" title="删除${label}">×</button></div>`).join('')+`<button class="small" data-add-${prefix}="${i}">＋ ${label}</button>`;
}
$('tableBody').addEventListener('change',event=>{
  const index=event.target.dataset.boxEmpty;
  if(!groupedBox(p)||index===undefined)return;
  const i=Number(index),absent=event.target.checked;
  change(()=>{
    const row=p.rows[i],a=assist();
    if(absent)row._boxAbsent=true;
    else delete row._boxAbsent;
    if(absent&&targetIndex(a)!==i)return;
    a.category=categoryIdentity(row);a.series=identity(row);
    a.boxField='lower';
    if(absent&&a.sequence!=='manual')nextTarget();
    selectBoxTarget(a);
    selectedHandle=boxHandle(a.boxField);
  });
});
function editStatCell(input,scale){
  const {i,key,outlier}=input.dataset,raw=input.value;
  const edited=change(()=>{
    const r=p.rows[i];
    recordTablePercent(r,boxPointList(key)?key+':'+outlier:key,scale);p.evidence??=[];const e=p.evidence[i]??={};
    if(key==='category'){
      renameObject(p,'category',r._categoryKey,raw);
    }else if(boxPointList(key)){
      r[key][+outlier]=raw===''?null:Number(raw);delete e[`${boxPointPrefix(key)}${outlier}Pixel`];
    }else if(key==='mean'&&!raw.trim()){
      delete r.mean;delete e.meanPixel;
    }else{r[key]=raw===''||isMultiRingPie(p)&&raw.trim()===''?null:Number(raw);delete e[key+'Pixel'];if(isPie(p)&&key==='value'){delete e.pieAngle;delete r._pieFraction;}}
    e.role='transcribed';e.source='manual_edit';
  },{form:true});
  if(!edited&&isMultiRingPie(p))table();
}
$('valueMode').onchange=()=>change(()=>{p.valueMode=$('valueMode').value;delete p.pieFractionImport;},{form:true});
$('confirmPieFractions').onclick=()=>change(()=>confirmPieFractions(p),{form:true});
for(const id of ['valueTitle','donut','valueFormat'])$(id).onchange=()=>change(()=>p[id]=id==='donut'?$(id).checked:$(id).value,{form:true});
$('histogramField').onchange=()=>{
  const handle=$('histogramField').value,run=activeHistogramRun();
  if(run)run.handle=handle;
  else assist().histogramHandle=handle;
  selectedHandle=handle;
  syncAssist();draw();scheduleDraftSave();
};
$('boxField').onchange=()=>{
  const a=assist();
  a.boxField=$('boxField').value;
  a.outlierTarget='new';
  selected=targetIndex(a);selectedHandle=boxHandle(a.boxField);hover=null;refresh();
};
$('outlierTarget').onchange=()=>{assist().outlierTarget=$('outlierTarget').value;selected=targetIndex(assist());selectedHandle=boxHandle(assist().boxField);hover=null;refresh();};
$('tableBody').addEventListener('click',event=>{
  const b=event.target.closest('button');if(!b||!isStat(p)&&!supportsBarSamples(p))return;
  const i=+(b.dataset.index??b.dataset.addOutlier??b.dataset.addSample);
  if(isMultiRingPie(p)){
    if(b.dataset.pieAbsent!==undefined){
      change(()=>{
        const row=p.rows[+b.dataset.pieAbsent];
        if(row._pieAbsent)delete row._pieAbsent;
        else row._pieAbsent=true;
      });
    }else if(b.dataset.move!==undefined){
      const indices=tableRowIndices(p),j=indices[indices.indexOf(i)+Number(b.dataset.move)];
      if(j!==undefined)change(()=>{reorderPieRows([i,j],[j,i]);selected=j;});
    }
    return;
  }
  if(b.dataset.move!==undefined){const j=i+Number(b.dataset.move);if(j<0||j>=p.rows.length)return;change(()=>{[p.rows[i],p.rows[j]]=[p.rows[j],p.rows[i]];p.evidence??=[];[p.evidence[i],p.evidence[j]]=[p.evidence[j],p.evidence[i]];selected=j;p.categoryObjects=[...p.rows.map(r=>p.categoryObjects.find(c=>c.key===r._categoryKey)),...p.categoryObjects.filter(c=>!p.rows.some(r=>r._categoryKey===c.key))];p.categories=p.categoryObjects.map(c=>c.name);},{form:true});}
  const add=b.dataset.addOutlier??b.dataset.addSample,remove=b.dataset.deleteOutlier??b.dataset.deleteSample;
  if(add===undefined&&remove===undefined)return;
  const field=b.dataset.addSample!==undefined||b.dataset.deleteSample!==undefined?'samples':'outliers';
  change(()=>{
    const r=p.rows[i],values=r[field]??=[],prefix=boxPointPrefix(field);
    if(add!==undefined)values.push(null);
    else{
      const n=Number(remove);
      values.splice(n,1);
      for(const [map,name,suffix] of [[p.evidence?.[i],prefix,'Pixel'],[r._exactFractions,prefix+':',''],[r._percentData,field+':','']]){
        if(!map)continue;
        for(let j=n;j<=values.length;j++){
          const key=name+j+suffix,next=name+(j+1)+suffix;
          if(Object.hasOwn(map,next))map[key]=map[next];
          else delete map[key];
        }
      }
    }
    selected=i;
    if(field==='samples')return selectSampleRow(i);
    if(groupedBox(p))assist().series=identity(r);
    assist().category=r._categoryKey;assist().boxField=field;assist().outlierTarget='new';selectedHandle=boxHandle(field);
  },{form:true});
});

function drawPieCenterGuides(draft,mark){
  const points=draft.centerPoints;
  if(!points?.length)return;
  const color='#6750a4';
  ctx.save();
  ctx.strokeStyle=color;
  ctx.lineWidth=1.5/zoom;
  ctx.setLineDash([6/zoom,4/zoom]);
  if(draft.centerMode==='lines'){
    const extent=Math.hypot(image.width,image.height);
    for(let i=0;i+1<points.length;i+=2){
      const a=points[i],b=points[i+1],length=Math.hypot(b.x-a.x,b.y-a.y);
      const x=(b.x-a.x)/length*extent,y=(b.y-a.y)/length*extent;
      ctx.beginPath();ctx.moveTo(a.x-x,a.y-y);ctx.lineTo(a.x+x,a.y+y);ctx.stroke();
    }
  }else if(draft.center){
    const {x,y}=draft.center,radius=Math.hypot(points[0].x-x,points[0].y-y);
    ctx.beginPath();ctx.arc(x,y,radius,0,2*Math.PI);ctx.stroke();
  }
  ctx.setLineDash([]);
  points.forEach((point,index)=>mark(point,color,'校准 '+(index+1)));
  ctx.restore();
}

function drawPieAngles(mark){
  const draft=currentPieMeasurement();
  if(!draft)return;
  drawPieCenterGuides(draft,mark);
  if(!draft.center)return;
  const {center,boundaries}=draft;
  const ray=point=>{ctx.beginPath();ctx.moveTo(center.x,center.y);ctx.lineTo(point.x,point.y);ctx.stroke();};
  ctx.save();
  ctx.strokeStyle='#008b7e';ctx.lineWidth=2/zoom;
  boundaries.forEach(ray);
  if(hover){
    ctx.setLineDash([5/zoom,4/zoom]);
    ray(hover);ctx.setLineDash([]);
  }
  mark(center,'#f05c35','圆心',true);
  boundaries.forEach((point,i)=>mark(point,'#008b7e',String(i+1)));
  ctx.restore();
}
function pointPixel(r,e){if(e?.pixel)return e.pixel;return null;}
function traceSmoothCanvasPath(ctx,points,vertical=false){
  const n=points.length;
  if(n<2)return;
  ctx.moveTo(points[0].x,points[0].y);
  if(n===2){ctx.lineTo(points[1].x,points[1].y);return;}
  const u=vertical?'y':'x',v=vertical?'x':'y';
  let inc=true,dec=true;
  for(let i=0;i<n-1;i++){
    const du=points[i+1][u]-points[i][u];
    if(du<=1e-6)inc=false;
    if(du>=-1e-6)dec=false;
  }
  if(inc||dec){
    const s=Array(n-1),t=Array(n).fill(0);
    for(let i=0;i<n-1;i++)s[i]=(points[i+1][v]-points[i][v])/(points[i+1][u]-points[i][u]);
    for(let i=1;i<n-1;i++){
      if(s[i-1]*s[i]>0){
        const d0=Math.abs(points[i][u]-points[i-1][u]),d1=Math.abs(points[i+1][u]-points[i][u]);
        const w1=2*d1+d0,w2=d1+2*d0;
        t[i]=(w1+w2)/(w1/s[i-1]+w2/s[i]);
      }
    }
    const clampSlope=(val,sec)=>val*sec<=0?0:(Math.abs(val)>3*Math.abs(sec)?3*sec:val);
    t[0]=clampSlope((3*s[0]-t[1])/2,s[0]);
    t[n-1]=clampSlope((3*s[n-2]-t[n-2])/2,s[n-2]);
    for(let i=0;i<n-1;i++){
      const p0=points[i],p1=points[i+1],du=(p1[u]-p0[u])/3;
      const c1={[u]:p0[u]+du,[v]:p0[v]+du*t[i]};
      const c2={[u]:p1[u]-du,[v]:p1[v]-du*t[i+1]};
      ctx.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,p1.x,p1.y);
    }
    return;
  }
  for(let i=0;i<n-1;i++){
    const p0=points[Math.max(0,i-1)],p1=points[i],p2=points[i+1],p3=points[Math.min(n-1,i+2)];
    ctx.bezierCurveTo(p1.x+(p2.x-p0.x)/6,p1.y+(p2.y-p0.y)/6,p2.x-(p3.x-p1.x)/6,p2.y-(p3.y-p1.y)/6,p2.x,p2.y);
  }
}
function isolateLineSeries(){
  return isLine(p)&&!p.layerPeer&&p.series.length>1;
}
function visibleLineSeries(key){
  return !isolateLineSeries()||key===(p.assist?.series??p.series[0].key);
}
function visibleLinePoint(index){
  return !p.rows[index]?._forestAbsent&&visibleLineSeries(p.rows[index]?._seriesKey);
}
function draw(){projectionInfo=null;if(!image){canvas.width=0;canvas.height=0;return;}const dpr=window.devicePixelRatio||1;canvas.width=Math.round(image.width*zoom*dpr);canvas.height=Math.round(image.height*zoom*dpr);canvas.style.width=image.width*zoom+'px';canvas.style.height=image.height*zoom+'px';ctx.setTransform(zoom*dpr,0,0,zoom*dpr,0,0);ctx.drawImage(image,0,0);$('zoomText').textContent=Math.round(zoom*100)+'%';if(hideAnnotations)return;if(isHeatmap(p)||isRadar(p))drawMagnifier(hover,!!hover&&assist().magnify);if(!$('overlay').checked){drawGuides();return;}
const labelsVisible=showAnnotationLabels();
const mark=(pt,color,text,ring=false)=>{if(!pt||!Number.isFinite(pt.x)||!Number.isFinite(pt.y))return;ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1.5/zoom;ctx.beginPath();ctx.arc(pt.x,pt.y,(ring?7:4)/zoom,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.moveTo(pt.x-8/zoom,pt.y);ctx.lineTo(pt.x+8/zoom,pt.y);ctx.moveTo(pt.x,pt.y-8/zoom);ctx.lineTo(pt.x,pt.y+8/zoom);ctx.stroke();if(!labelsVisible||text==='')return;ctx.font=`${11/zoom}px monospace`;ctx.fillText(text,pt.x+9/zoom,pt.y-7/zoom);};
if(isMosaic(p)){drawMosaic(mark);drawGuides();return;}
if(isHeatmap(p)){drawHeatmap(mark);return;}
if(tool==='pie-angle'&&isPie(p)){drawPieAngles(mark);return;}
if(isViolin(p)){drawViolin(mark);return;}
if(isRadar(p)){drawRadarGuides(mark);return;}
if(isBubble(p))drawBubbleGuides(mark);
if(barColorActive(p))drawBubbleColorGuides(mark);
if(isForest(p))p.forest.references.forEach((r,i)=>mark(r.pixel,'#64748b','R'+(i+1)));
if(isHistogramStack(p))drawHistogramRun(mark);
if(extendedStack(p))drawStackEntry(mark);
else if(isPercentStack(p))drawPercentStackHeights(mark);
if($('connect').checked&&(p.kind.startsWith('line')||isComposite(p)))for(const s of p.series.filter(s=>visibleLineSeries(s.key)&&(!isComposite(p)||s.role==='line'))){const smooth=isSmoothLine(p)||isAreaLine(p)&&areaLineSmooth(s)||isScatterLine(p)&&curveMode(s)==='monotone',vertical=smooth&&(smoothTimeAxis(p)==='y'||nominalType(p.yType)),hasPath=p.rows.some(r=>finite(r.path_order));const pts=p.rows.map((r,i)=>({r,e:p.evidence?.[i]})).filter(v=>identity(v.r)===s.key&&v.e?.pixel).sort((a,b)=>discreteSmooth(p)||smoothTimeAxis(p)?smoothRowPosition(p,a.r)-smoothRowPosition(p,b.r):hasPath?(a.r.path_order??0)-(b.r.path_order??0):smooth?(vertical?a.e.pixel.y-b.e.pixel.y:a.e.pixel.x-b.e.pixel.x):0);ctx.beginPath();if(smooth)traceSmoothCanvasPath(ctx,pts.map(v=>v.e.pixel),vertical);else pts.forEach((v,i)=>{const q=v.e.pixel;ctx[i?'lineTo':'moveTo'](q.x,q.y)});ctx.strokeStyle=s.color||'#06a77d';ctx.lineWidth=1.5/zoom;ctx.stroke();}
const stackNumbers=categoryScatter(p)?scatterDisplayNumbers:stackGrid(p)?stackDisplayNumbers:null;
if(fixedAreaMode()&&currentAreaSeries()?.fixedBaselinePixel)
  mark(currentAreaSeries().fixedBaselinePixel,currentAreaSeries().color,'B',false);
if(!extendedStack(p))p.rows.forEach((r,i)=>{if(!visibleLinePoint(i)||isWaterfall(p)&&r.missing||isBubble(p)&&r._bubbleAbsent)return;const e=p.evidence?.[i];if(isBox(p)){for(const k of handleKeys(i))mark(e[k],i===selected&&k===selectedHandle?'#007bea':'#e85b35',`${i+1}${boxPointList(boxHandleField(k))?(k.startsWith('sample')?'S':'o')+(+k.match(/\d+/)[0]+1):statPointLabels[boxHandleField(k)]}`,i===selected&&k===selectedHandle);return;}const color=p.series.find(s=>s.key===identity(r))?.color||'#e85b35';if(isHistogram(p)){
  for(const k of handleKeys(i))mark(e?.[k],color,`${i+1}${histogramPointLabels[k]}`,i===selected&&k===selectedHandle);
  return;
}mark(pointPixel(r,e),color,isArea(p)?`${i+1}${isAreaStack(p)?'U':'Y'}`:String(stackNumbers?.[i]??i+1),i===selected&&(!isArea(p)||selectedHandle==='pixel'));if(isArea(p)&&e?.baselinePixel)mark(e.baselinePixel,color,`${i+1}${isAreaStack(p)?'L':'B'}`,i===selected&&selectedHandle==='baselinePixel');
if(r.samples&&supportsBarSamples(p))r.samples.forEach((_,j)=>{
  const key='sample'+j+'Pixel';mark(e?.[key],color,'S'+(j+1),i===selected&&selectedHandle===key);
});
if(hasScatterErrors(p))for(const k of scatterFields.x)if(e?.[k+'Pixel'])mark(e[k+'Pixel'],color,k==='x_upper'?'X+':'X−',i===selected&&selectedHandle===k+'Pixel');
if(e?.startPixel){mark(e.startPixel,color,'s');if(e.pixel){ctx.beginPath();ctx.moveTo(e.startPixel.x,e.startPixel.y);ctx.lineTo(e.pixel.x,e.pixel.y);ctx.stroke();}}for(const k of ['lower','upper'])if(e?.[k+'Pixel'])mark(e[k+'Pixel'],color,k==='lower'?'−':'+');});
drawGuides();if(tool==='point'&&isStack(p)&&!extendedStack(p)){
  if(pendingStart)mark(pendingStart,'#ffae00','起点');
  const end=pendingStackEnd(assist());
  if(end)mark(end,'#ffae00','终点');
}for(const a of isComposite(p)||isLine(p)||isForest(p)||extendedStack(p)||hasSeriesAxes(p)?requiredAxes(p):isNominalArea(p)?['y']:['x','y'])drawCalibrationPoints(a,mark); }
function setTool(t){
  if(t==='point'&&tool!=='point'&&isBox(p)&&boxPointList(assist().boxField)){
    assist().outlierTarget='new';
    selectedHandle=boxHandle(assist().boxField);
  }
  previousBarPoint=null;
  if(t==='point'&&hasLineErrors(p)&&p.errorFlow==='fill'){
    focusPendingBound();
    table();
  }
  activeShortcutScope='canvas';
  if(!['heatmap-corners','heatmap-boundary','heatmap-color'].includes(t))heatmapCapture=null;
  if(t!=='percent-stack-height')percentStackHeightCapture=null;
  if(isHeatmap(p)){
    if(t==='point')t=heatmapState(p)?'heatmap-state':'heatmap-measure';
    if(heatmapState(p)&&['heatmap-color','heatmap-measure'].includes(t)||!heatmapState(p)&&t==='heatmap-state')t='select';
    if(t==='select')$('heatmapMeasurementStatus').textContent='';
    const required=requiredAxes(p);
    if(!required.includes(calTarget[0]))calTarget=(required[0]??'x')+'1';
    if(t==='calibrate'&&!required.length)t='select';
  }
  if(t==='anchor-run'&&(!categorical()||freeSmoothPhase(p)))t='select';
  if(t.startsWith('violin-')&&!isViolin(p))t='select';
  if(isMosaic(p)&&!['select','point'].includes(t))t='select';
  if(extendedStack(p)&&p.stackEntry.calibration==='ratio'&&t==='calibrate')t='select';
  if(t==='forest-reference'&&!isForest(p)||isForest(p)&&!['select','point','calibrate','forest-reference'].includes(t))t='select';
  if(t==='series-retake'&&(!canRetakePoint(p)||!p.rows[selected])||
    t==='curve-insert'&&!activeSmooth(p)||t.startsWith('bubble-')&&!isBubble(p)&&!(t==='bubble-color'&&barColorActive(p))||
    t==='bubble-color'&&!bubbleColorCapture||t==='bubble-category'&&!p.bubble?.categoryCapture||
    isBubble(p)&&t==='calibrate'&&!requiredAxes(p).length)t='select';
  if(t.startsWith('radar-')&&!isRadar(p)||isRadar(p)&&!['select','point'].includes(t)&&!t.startsWith('radar-'))t='select';
  if(t==='pie-angle'){
    if(!isPie(p))t='select';
    else if(!isMultiRingPie(p)&&p.valueMode!=='percent'){
      toast('角度测量适用于百分比模式，请先选择百分比');
      return;
    }else if(!image||isMultiRingPie(p)&&!activePieRing(p)){
      toast(!image?'请先添加饼图原图':'请先设置环名称');
      return;
    }
  }
  if((isWaterfall(p)||isBox(p)||isNominalArea(p)||isPercentStack(p))&&!requiredAxes(p).includes(calTarget[0]))calTarget=valueAxis(p)+'1';if(isPie(p)&&t!=='select'&&t!=='pie-angle'||t.startsWith('area-')&&!isArea(p))t='select';tool=t;if(hasScatterErrors(p))focusScatterError();hover=null;document.querySelectorAll('[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));$('calibrationPanel').open=t==='calibrate'||$('calibrationPanel').open;const hints={'series-retake':'点击原图重取选中记录，按该系列所属的 Y 轴换算。','area-fixed':'在原图点击一次基线，随后逐点测量数据值。','area-upper':'选中数据行后，在同一 X 处点击新的数据值。','area-baseline':'选中数据行后，在同一 X 处点击新的基线。',select:'点击已有标记或选择表格字段后拖动、Ctrl＋方向键微调。重合点优先编辑已选字段；Shift 拖动限制方向。',point:isHistogram(p)?(activeHistogramRun()?'按当前测量项点击原图，也可在表格直接输入。':'添加或选中记录，选择测量项后点击原图。'):isArea(p)?(isAreaStack(p)?'选择当前层，在同一 X 依次点该层的累计上界和实际下界。':fixedAreaMode()?'每次点击记录数据值并采用当前系列固定基线。':'在同一 X 依次取数据值和基线。基线也可在表格中输入。'):isStack(p)?(horizontal()?'横向堆叠：从左到右依次点击起点、各交界点、终点。':'纵向堆叠：从下到上依次点击起点、各交界点、终点。')+'同一堆叠自动复用交界点；系列按此方向排列。':isLine(p)?'点击原图取点，按住 Ctrl 或 Alt 点击可在已有标记附近强制落点。':'点击原图取点，近已有标记可直接拖动；Alt 点击强制新增。类别和系列自动推进，进度格可随时跳转。',calibrate:hasSeriesAxes(p)?'选择共享 X、左 Y（Y1 / Y2）或右 Y（R1 / R2）的刻度，点击原图后填写真实值。':'选择下方 X1 / X2 / Y1 / Y2，点击原图刻度，再填写真实数值。',lower:'先选中记录，然后点击误差区间下限。',upper:'先选中记录，然后点击误差区间上限。'};$('hint').textContent=isPie(p)?(t==='pie-angle'?'先点击圆心，再沿顺时针点击每条分界线。':'可在表格人工录入原始数值，或使用角度测量。'):isBox(p)&&t==='point'?'点击只测量当前项，五数统计量自动推进；近邻和重合点均可连续标注。选择任意项可重测，mean 可单独重测，samples 和 outliers 可连续新增；编辑请切换「选择 / 拖动」。':hints[t]|| (t==='lock-x'?'先填写已知 X 数值，再点击原图对应 X 刻度；然后沿竖直线寻找 Y。':'点击当前类别在原图中的刻度或柱中心位置，之后只测数值。');if(isForest(p))$('hint').textContent={point:'按中心估计值 → 数值下限 → 数值上限取点。菱形取中心和区间顶点。',
    calibrate:'点击 '+valueAxis(p).toUpperCase()+' 轴两个已知刻度并填写原图数值。',
    'forest-reference':'点击原图参考线上的任意位置。'}[t]??hints.select;
  if(isHeatmap(p)){
    const hints={select:'有网格时可点击原图选格，也可在矩阵中选格。',
      'heatmap-corners':'点击网格的第一个角。','heatmap-boundary':'点击所选的共享边界。',
      'heatmap-color':'点击色带内部的校准位置。','heatmap-measure':'点击原图中要测量的格子。',
      'heatmap-state':'点击数据表或已定位的原图格子标注所选状态。'};
    if(hints[t])$('hint').textContent=hints[t];
  }axisForm();syncAssist();syncPercentStackHeightPanel();draw();}
function resumeTool(){
  bubbleColorCapture=null;
  if(image&&isBubble(p)&&p.bubble.categoryCapture){setTool('bubble-category');return;}
  if(activeHistogramRun()){
    selectHistogramRunTarget();
    setTool(image?'point':'select');
    table();syncHistogramWorkflow();
    return;
  }
  setTool(image&&(isMultiRingPie(p)?pieRingDraft():isPie(p)&&p.pieMeasurement&&p.valueMode==='percent')?'pie-angle':'select');
}
function coords(event){const rect=canvas.getBoundingClientRect();return{x:(event.clientX-rect.left)*image.width/rect.width,y:(event.clientY-rect.top)*image.height/rect.height};}
function measurementAxes(project,key){
  if(isComposite(project)||hasSeriesAxes(project)&&isBar(project))return [measurementAxis(project,key)];
  const axes=requiredAxes(project);
  if(!hasSeriesAxes(project))return axes;
  const y=measurementAxis(project,key);
  return axes.filter(axis=>axis==='x'||axis===y);
}
function calibrated(skipX=false,key=null){
  const target=key??(isComposite(p)||hasSeriesAxes(p)?assist().series:null);
  for(const axis of measurementAxes(p,target)){
    if(axis==='x'&&skipX)continue;
    requireAxisCalibration(axis);
  }
}
function measureAt(pt,i=null){
  if(isViolin(p)){
    const a=assist(),t=i===null||!p.rows[i]?a:violinTarget(p.rows[i]);
    const point=tool==='point'?violinPending(p.violin,t)??pt:pt;
    return {[valueAxis(p)]:boxValueAt(point,p),[otherAxis(valueAxis(p))]:scatterName(categoryName(p,t.category))};
  }
  if(extendedStack(p)&&p.stackEntry.calibration==='ratio')throw Error('当前使用无轴比例校准');
  if(isForest(p)){
    calibrated();
    const row=p.rows[forestTarget()?.index??selected];
    return {[valueAxis(p)]:forestPointValue(p,pt),[otherAxis(valueAxis(p))]:row?scatterName(categoryName(p,row._categoryKey)):''};
  }
  const key=i===null?assist().series:identity(p.rows[i]);
  const time=smoothTimeAxis(p);
  if(time&&categoryScatter(p)){
    calibrated(false,key);
    const cat=lineCategoryAxis(p);
    return {...measuredSmoothTime(p,time,pt[time]),[cat]:i===null?categoryName(p,assist().category):p.rows[i][cat]};
  }
  if(time&&isArea(p)){
    const a=assist(),fixed=a.lockX&&a.fixedTime;
    calibrated(i!==null||!!fixed);
    const x=i!==null?{x:p.rows[i].x}:fixed?{x:fixed}:measuredSmoothTime(p,'x',pt.x);
    return {...x,y:measureProjectAxis(p,measurementAxis(p,key),pt.y)};
  }
  if(time){
    calibrated(false,key);
    const numeric=otherAxis(time),axis=numericChannelAxis(p,numeric,key);
    return {...measuredSmoothTime(p,time,pt[time]),[numeric]:measureProjectAxis(p,axis,pt[numeric])};
  }
  if(i===null?freeSmoothPhase(p):freeSmoothRow(p,p.rows[i]))return smoothPointData(pt,key);
  if(isHistogram(p))return Object.fromEntries(['x','y'].map(axis=>[axis,measureProjectAxis(p,numericChannelAxis(p,axis,key),pt[axis])]));
  if(isPercentStack(p)){
    const category=i===null?assist().category:categoryIdentity(p.rows[i]),axis=valueAxis(p);
    return {category:categoryName(p,category),value:measuredAxisValue(pt[axis],requirePercentStackCalibration(p),true)};
  }
  if(isComposite(p)){calibrated(false,key);return {category:i===null?categoryName(p,assist().category):p.rows[i].category,value:measureProjectAxis(p,measurementAxis(p,key),pt.y)};}
  if(isNominalArea(p)){
    calibrated();
    return {category:i===null?categoryName(p,assist().category):p.rows[i].category,y:measureProjectAxis(p,measurementAxis(p,key),pt.y)};
  }
  if(isArea(p)){
    const a=assist(),fixed=a.lockX&&finite(a.fixedXValue);
    calibrated(i!==null||fixed);
    const x=i!==null?p.rows[i].x:fixed?a.fixedXValue:measureProjectAxis(p,'x',pt.x);
    return {x,y:measureProjectAxis(p,measurementAxis(p,key),pt.y)};
  }
  const discrete=lineCategoryAxis(p);
  if(discrete){
    calibrated(false,key);
    const numeric=otherAxis(discrete),axis=numericChannelAxis(p,numeric,key);
    return {[discrete]:i===null?categoryName(p,assist().category):p.rows[i][discrete],
      [numeric]:measureProjectAxis(p,axis,pt[numeric])};
  }
  const a=assist(),e=i===null?null:p.evidence?.[i],fixed=i===null?(!categorical()&&a.lockX?{value:a.fixedXValue}:null):e?.fixedX;calibrated(!!fixed&&Number.isFinite(fixed.value),key);if(isBox(p))return{category:i===null?categoryName(p,a.category):p.rows[i].category,value:boxValueAt(pt,p)};if(bar())return{category:i===null?categoryName(p,a.category):p.rows[i].category,value:measureProjectAxis(p,measurementAxis(p,key),pt[valueAxis(p)])};return{x:p.xType==='ordinal'?(i===null?categoryName(p,a.category):p.rows[i].x):fixed&&Number.isFinite(fixed.value)?fixed.value:measureProjectAxis(p,'x',pt.x),y:measureProjectAxis(p,numericChannelAxis(p,'y',key),pt.y)};}
function requirePercentStackCalibration(project){
  const calibration=project.axes[valueAxis(project)];
  if(!calibration.calibrated)throw Error('请先按原图校准数值轴的两个刻度');
  axisTransform(calibration);
  return calibration;
}
function drawPercentStackHeights(mark){
  const first=firstPercentStackHeightCategory(p),color='#008b7e';
  for(const [i,{key}] of p.categoryObjects.entries()){
    if(percentStackHeightSource(p,key,first)!==key)continue;
    const record=p.percentStackCategoryHeights[key];
    if(!record.startPixel||!record.endPixel)continue;
    const {startPixel,endPixel}=record;
    ctx.beginPath();
    ctx.strokeStyle=color;ctx.lineWidth=1.5/zoom;
    ctx.moveTo(startPixel.x,startPixel.y);ctx.lineTo(endPixel.x,endPixel.y);ctx.stroke();
    mark(startPixel,color,`C${i+1}S`);
    mark(endPixel,color,`C${i+1}E`);
  }
  if(percentStackHeightCapture?.start)mark(percentStackHeightCapture.start,color,'S',true);
}
function measurePercentStackHeight(raw){
  requirePercentStackCalibration(p);
  const capture=percentStackHeightCapture,point=bounded(raw),axis=valueAxis(p);
  if(!capture.start){
    change(()=>{capture.start=point;});
    return;
  }
  const endPixel={...capture.start,[axis]:point[axis]};
  if(percentStackHeightFromPoints(p,capture.start,endPixel)===null)throw Error('请选取与起点不同的整柱终点');
  change(()=>{
    p.percentStackCategoryHeights[capture.category]={selected:true,startPixel:capture.start,endPixel};
    setTool('select');
  });
}
function updatePercentStackValue(project,row,evidence,handle){
  const {start,end,difference}=percentStackMeasurement(project,row,evidence);
  const axis=valueAxis(project),calibration=percentStackCalibration(project,categoryIdentity(row));
  const ratio=usesPercentStackRatio(project,categoryIdentity(row));
  const percent=!ratio||percentLabels(project,axis)||usesPercentBarLength(project,categoryIdentity(row));
  if(evidence?.startPixel&&(!handle||handle==='startPixel'))
    row.start=finite(start)?measuredAxisValue(evidence.startPixel[axis],calibration,percent):null;
  if(evidence?.pixel&&(!handle||handle==='pixel'))
    row.end=finite(end)?measuredAxisValue(evidence.pixel[axis],calibration,percent):null;
  row.difference=finite(row.start)&&finite(row.end)?Math.abs(decimalDifference(row.end,row.start)):null;
  if(!ratio&&!evidence?.valueOverride)
    row.value=difference===null?null:quantizeMeasurement(difference,{percent:true});
}
function recalculatePercentStack(categories,includeAllRows=false){
  for(const [i,row] of p.rows.entries()){
    const evidence=p.evidence?.[i];
    if((!categories||categories.has(categoryIdentity(row)))&&
        (includeAllRows||evidence?.pixel||evidence?.startPixel))
      updatePercentStackValue(p,row,evidence);
  }
}
function useNumericPercentStack(category){
  if(!usesPercentBarLength(p,category))return;
  delete p.percentStackBarCategories[category];
  recalculatePercentStack(new Set([category]));
}
function measurePercentStackEndpoint(raw){
  const a=assist();
  if(!a.category||!a.series)throw Error('请先选择类别和系列');
  requirePercentStackCalibration(p);
  const pt=constrainAdd(raw),field=percentStackEndpoint(a),handle=field==='start'?'startPixel':'pixel';
  pixelCalibration(pt[valueAxis(p)],p.axes[valueAxis(p)]);
  const existing=targetIndex(a),previous=p.rows[existing];
  const complete=finite(previous?.start)&&finite(previous?.end);
  change(()=>{
    useNumericPercentStack(a.category);
    const inherited=field==='end'&&!finite(previous?.start)?inheritedPercentStart(a):null;
    let index=existing;
    if(!previous){
      index=p.rows.length;
      p.rows.push({category:categoryName(p,a.category),series:seriesName(p,a.series),
        _categoryKey:a.category,_seriesKey:a.series,value:null});
    }
    p.evidence??=[];
    const row=p.rows[index],evidence=p.evidence[index]??={role:'observation',source:'pixel_measurement'};
    if(previous&&evidence.valueOverride===undefined&&finite(row.value)&&!finite(row.start)&&!finite(row.end)&&
        !(usesPercentStackRatio(p,a.category)&&validPercent(row.height)))
      evidence.valueOverride=true;
    if(inherited){
      row.start=inherited.value;
      if(inherited.pixel)evidence.startPixel={...inherited.pixel};
    }
    if(a.lockCategory){
      if(horizontal())evidence.fixedY={pixel:pt.y};else evidence.fixedX={pixel:pt.x};
    }
    editHandle(index,handle,pt);
    selected=index;selectedHandle=handle;
    clearStackSkip(a);
    delete a.percentStackEndpoint;
    if(!complete&&finite(row.start)&&finite(row.end))nextTarget();
  });
}
function updatePercentStackCalibration(axis){
  const calibration=p.axes[axis];
  try{axisTransform(calibration);calibration.calibrated=true;}
  catch{calibration.calibrated=false;}
  if(extendedStack(p))recalculateStackEntry(p);else recalculatePercentStack();
}
function updateStackAmount(row){
  row.value=stackAmount(p,decimalDifference(row.end,row.start));
}
function measureStackEndpoint(raw){
  const a=assist();
  if(!a.category||!a.series)throw Error('请先选择类别和系列');
  const existing=targetIndex(a),choice=a.percentStackEndpoint?.target===percentTargetKey(a);
  const savedEnd=pendingStackEnd(a),field=percentStackEndpoint(a);
  if(existing>=0&&!choice&&!savedEnd&&a.sequence!=='manual'&&finite(p.rows[existing].value)){
    selected=existing;selectedHandle='pixel';hover=null;refresh();
    throw Error('当前目标已经标注；可拖动修改，或选择下一个待标目标');
  }
  const pt=constrainAdd(raw),value=measureAt(pt).value,axis=valueAxis(p);
  const previous=(choice||savedEnd||stackGrid(p))?p.rows[existing]:null;
  const start=field==='start'?pt:previousStackBoundary(a);
  const end=field==='end'?pt:savedEnd;
  const handle=field==='start'?'startPixel':'pixel';
  change(()=>{
    clearStackSkip(a);
    delete a.percentStackEndpoint;
    if(previous&&finite(previous[field==='start'?'end':'start'])){
      p.evidence??=[];
      p.evidence[existing]??={role:'observation',source:'pixel_measurement'};
      editHandle(existing,handle,pt);
      selected=existing;selectedHandle=handle;
      if(savedEnd)delete a.stackPendingEnd;
      return;
    }
    if(!start||!end){
      if(field==='start'){
        pendingStart=pt;
        if(previous)a.percentStackEndpoint={target:percentTargetKey(a),field:'end'};
      }else a.stackPendingEnd={target:percentTargetKey(a),pixel:pt};
      return;
    }
    const row=previous??{category:categoryName(p,a.category),series:seriesName(p,a.series),
      _categoryKey:a.category,_seriesKey:a.series};
    clearMeasuredField(row,'value');
    row.start=field==='start'?value:measureProjectAxis(p,axis,start[axis]);
    row.end=field==='end'?value:measureProjectAxis(p,axis,end[axis]);
    updateStackAmount(row);
    const evidence={pixel:end,startPixel:start,role:$('role').value,source:'pixel_measurement',createdAt:new Date().toISOString()};
    if(a.lockCategory)evidence[horizontal()?'fixedY':'fixedX']={pixel:end[horizontal()?'y':'x']};
    p.evidence??=[];
    selected=previous?existing:p.rows.length;
    if(!previous)p.rows.push(row);
    p.evidence[selected]={...p.evidence[selected],...evidence};
    selectedHandle=handle;
    pendingStart=null;
    if(savedEnd)delete a.stackPendingEnd;
    if(a.sequence!=='manual'){
      const category=a.category,rank=p.series.findIndex(s=>s.key===a.series);
      if(nextTarget()&&a.category===category&&p.series.findIndex(s=>s.key===a.series)>rank)
        pendingStart={...end};
    }
  });
}
function retakeSeriesPoint(raw){
  const index=selected,row=p.rows[index];
  if(!row)return;
  change(()=>{
    const evidence=(p.evidence??=[])[index]??={};
    let pt=bounded(raw);
    if(evidence.pixel)pt=constrainDrag(pt,index,'pixel');
    else if(!categoryScatter(p)&&lineCategoryAxis(p)==='x'&&!freeSmoothRow(p,row)){
      const category=p.categoryObjects.find(item=>item.key===row._categoryKey);
      const x=category?.curvePixel??assist().categoryPixels[JSON.stringify([row._categoryKey])];
      if(!finite(x))throw Error('请先在原图定位该记录的 X 轴类别');
      pt.x=x;
    }
    evidence.pixel??=pt;
    delete evidence.timePixel;
    editHandle(index,'pixel',pt);
    for(const field of ['x','y'])clearMeasuredField(row,field);
    evidence.role='observation';evidence.source='pixel_measurement';
    setTool('select');
  });
}
function applyPixel(i,pt){const r=p.rows[i],e=p.evidence[i],data=measureAt(pt,i);if(bar()){r.value=data.value;if(isStack(p)){r.end=data.value;updateStackAmount(r);}}else{const discrete=lineCategoryAxis(p);if(discrete!=='x'&&p.xType!=='ordinal')r.x=data.x;if(discrete!=='y')r.y=data.y;}e.pixel=pt;delete e.manualY;delete e.manualX;if(barColorActive(p))captureBarColor(r,e,pt);if(bar())for(const key of ['lowerPixel','upperPixel'])if(e[key])e[key][horizontal()?'y':'x']=pt[horizontal()?'y':'x'];e.modifiedAt=new Date().toISOString();}
function recalculate(axis){
  if(!p.axes[axis]?.calibrated||isBubble(p))return;
  if(isViolin(p)){if(axis===valueAxis(p))recalculateViolin();return;}
  if(isForest(p)){recalculateForest();return;}
  if(extendedStack(p)){recalculateStackEntry(p);return;}
  if(axis===smoothTimeAxis(p)){
    for(const part of isScatterLine(p)||isAreaLine(p)?pairedLayers(p):[p]){
      for(const [index,row] of part.rows.entries()){
        const e=part.evidence?.[index];
        if(!e)continue;
        if(hasScatterErrors(part)&&e[axis==='x'?'manualX':'manualY']){manualScatterCenter(index,axis);continue;}
        if(e.manualX&&!hasScatterErrors(part)){moveLineBarX(part,index);continue;}
        if(isArea(part)&&!finite(row._smoothTime)){
          if(present(row.x)&&!e.fixedX?.located){
            const x=valueToPixel(timeCoordinate(row,'x'),part.axes.x);
            for(const point of [e.pixel,e.baselinePixel])if(point)point.x=x;
            if(e.fixedX)e.fixedX.pixel=x;
          }
          continue;
        }
        const pixel=e.pixel?.[axis]??e.timePixel??(isArea(part)||seriesLineError(part,identity(row))?e.xPixel:null);
        if(finite(pixel))Object.assign(row,measuredSmoothTime(part,axis,pixel));
      }
      refreshSmoothTime(part);
      if(hasScatterErrors(part))part.rows.forEach((_,i)=>recalculateScatterBounds(part,i,axis));
    }
    return;
  }
  if(isArea(p)){recalculateArea(axis);return;}
  if(isBox(p)){
    for(let i=0;i<p.rows.length;i++)
      for(const handle of handleKeys(i))editHandle(i,handle,p.evidence[i][handle]);
    return;
  }
  recalculateRows(p,axis);
}
function recalculateRows(p,axis){
  if(isWaterfall(p)){
    if(axis===valueAxis(p))recalibrateWaterfall(p);
    return;
  }
  for(const [i,row] of p.rows.entries()){
    const evidence=p.evidence?.[i];
    if(!evidence)continue;
    if(hasScatterErrors(p)){
      const ch=axis==='r'?'y':axis;
      if(numericChannelAxis(p,ch,identity(row))!==axis||ch===lineCategoryAxis(p))continue;
      if(evidence[ch==='x'?'manualX':'manualY'])projectScatterCenter(p,i,ch);
      else if(evidence.pixel&&!(ch==='x'&&finite(evidence.fixedX?.value)))
        row[ch]=measureProjectAxis(p,axis,evidence.pixel[ch]);
      recalculateScatterBounds(p,i,axis);continue;
    }
    if(row.samples&&supportsBarSamples(p)&&!hasSeriesAxes(p)&&axis===valueAxis(p))recalculateBarSamples(p,i,axis);
    if(axis==='x'&&evidence.manualX){moveLineBarX(p,i);continue;}
    if(axis==='x'&&seriesLineError(p,identity(row))&&!lineCategoryAxis(p)&&finite(evidence.xPixel)&&!evidence.fixedX)
      row.x=measureProjectAxis(p,'x',evidence.xPixel);
    if(hasSeriesAxes(p)&&axis!=='x'){
      if(measurementAxis(p,identity(row))===axis)remeasureSeriesY(i,axis,p);
      continue;
    }
    if(axis==='y'&&seriesLineError(p,identity(row))){
      for(const field of ['upper','lower']){
        const point=evidence[field+'Pixel'];
        if(point)row[field]=measureProjectAxis(p,'y',point.y);
      }
    }
    if(isBar(p)){
      if(measurementAxis(p,identity(row))!==axis)continue;
      const coordinate=valueAxis(p);
      if(isStack(p)){
        if(evidence.startPixel)row.start=measureProjectAxis(p,axis,evidence.startPixel[coordinate]);
        if(evidence.pixel)row.end=measureProjectAxis(p,axis,evidence.pixel[coordinate]);
        if(evidence.startPixel||evidence.pixel)updateStackAmount(row);
      }else if(evidence.pixel)row.value=measureProjectAxis(p,axis,evidence.pixel[coordinate]);
      for(const field of ['lower','upper']){
        const handle=evidence[field+'Pixel'];
        if(handle)row[field]=measureProjectAxis(p,axis,handle[coordinate]);
      }
    }else if(evidence.pixel&&axis!==lineCategoryAxis(p)&&
        !(axis==='x'&&(p.xType==='ordinal'||finite(evidence.fixedX?.value)))){
      if(!evidence[axis==='y'?'manualY':'manualX'])row[axis]=measureProjectAxis(p,axis,evidence.pixel[axis]);
    }
  }
}
canvas.addEventListener('pointerdown',e=>{if(!image)return;canvas.focus({preventScroll:true});const raw=coords(e);if(e.button===0&&typeof handleEyedropperClick==='function'&&handleEyedropperClick(raw))return;try{
if(isViolin(p)&&(tool==='point'||tool.startsWith('violin-'))){if(e.button===0)violinPointer(raw);return;}
if(isMosaic(p)){mosaicPointer(e,raw);return;}
if(isHeatmap(p)&&tool!=='calibrate'){if(e.button===0)handleHeatmapPointer(raw);return;}
if(tool==='pie-angle'){if(e.button===0)recordPieAngle(raw);return;}
if(isForest(p)&&['point','forest-reference'].includes(tool)){if(e.button===0)recordForestClick(raw);return;}
if(isBubble(p)&&tool==='bubble-size'){if(e.button===0)recordBubbleCalibration(raw);return;}
if(isBubble(p)&&tool==='bubble-category'){if(e.button===0)recordBubbleCategory(raw);return;}
if((isBubble(p)||barColorActive(p))&&tool==='bubble-color'){if(e.button===0)recordBubbleColorClick(raw);return;}
if(isBubble(p)&&tool==='point'){if(e.button===0)recordBubblePoint(raw);return;}
if(isRadar(p)&&tool!=='select'){if(e.button===0)recordRadarPoint(raw);return;}
if(tool==='percent-stack-height'){if(e.button===0)measurePercentStackHeight(raw);return;}
if(extendedStack(p)&&tool==='point'){if(e.button===0)recordStackEntryPoint(raw);return;}
if(tool==='lock-x'){
  const a=assist();
  if(!finite(a.fixedXValue)||isArea(p)&&finite(a.fixedXPixel)){
    if(!p.axes.x.calibrated)throw Error('请先在固定 X 输入框填写标签的真实数值');
  }
  calibrateChange(()=>{
    if(!finite(a.fixedXValue)||isArea(p)&&finite(a.fixedXPixel)){
      if(isArea(p)&&smoothTimeAxis(p)){
        delete a.fixedTime;
        a.fixedXValue=measuredSmoothTime(p,'x',raw.x)._smoothTime;
      }else a.fixedXValue=measureProjectAxis(p,'x',raw.x);
    }
    a.fixedXPixel=raw.x;a.lockX=true;setTool('point');});hover=raw;draw();
  toast('X 已固定，沿竖直参考线寻找 Y');return;
}
if(tool==='anchor'||tool==='anchor-run'){
  if(e.button!==0)return;
  const a=assist(),anchor=anchorKey(),axis=categoryPixelAxis(),running=tool==='anchor-run';
  const index=p.categoryObjects.findIndex(c=>c.key===a.category);
  if(index<0)throw Error('请先填写并选择当前类别');
  const category=p.categoryObjects[index],next=running&&p.categoryObjects[index+1];
  if(calibrateChange(()=>{
    a.categoryPixels[anchor]=raw[axis];a.lockCategory=true;
    const smooth=discreteSmooth(p),newAnchor=!finite(category.curvePixel);
    if(smooth){
      category.curvePixel=raw[axis];
      refreshSmoothPositions(p);
    }
    if(next){a.category=next.key;return;}
    if(running){
      const pending=targetPairs().find(t=>t.series===a.series&&!targetComplete(t));
      a.category=pending?.category??p.categoryObjects[0].key;
    }else if(smooth&&newAnchor&&p.categoryObjects.every(item=>finite(item.curvePixel))){
      const first=targetPairs().find(target=>!smoothFixedDone(p,target));
      if(first){a.category=first.category;a.series=first.series;}
    }
    setTool('point');
  },{form:isSmoothLine(p)})){
    hover=raw;draw();
    if(!next)toast(running?'连续定位完成，已切回取点':'当前位置已固定，可直接测数值');
  }
  return;
}
if(tool==='calibrate'&&calTarget.includes(':')){
  const [a,index,field]=calTarget.split(':');
  if(calibrateChange(()=>{
    const segment=p.axes[a].segments[index];
    segment[field]=a==='x'?raw.x:raw.y;
    segment[field.startsWith('p')?'point'+field[1]:field+'Point']=raw;
    refreshAxisCalibration(a);
  },{form:true}))toast('区间 '+(+index+1)+(field.startsWith('p')?' 已取刻度，请填写真实数值':' 已取边界'));
  return;
}
if(tool==='calibrate'){const a=calTarget[0],n=calTarget[1];calibrateChange(()=>{p.axes[a]['p'+n]=a==='x'?raw.x:raw.y;p.axes[a]['point'+n]=raw;if(a===smoothTimeAxis(p))updateSmoothTimeCalibration(a);else refreshAxisCalibration(a);},{form:true});toast(`已取 ${calTarget.toUpperCase()}，请填写真实刻度值`);return;}
if(isHistogram(p)&&tool==='point'){if(e.button===0)measureHistogram(raw);return;}
if(isWaterfall(p)&&tool==='point'){if(e.button===0)measureWaterfall(raw);return;}
if(isPercentStack(p)&&tool==='point'){if(e.button===0)measurePercentStackEndpoint(raw);return;}
if(isArea(p)&&tool==='area-fixed'&&fixedAreaMode()){
  requireAxisCalibration(measurementAxis(p));
  if(change(()=>{
    const series=currentAreaSeries();
    series.baselineMode='fixed';series.fixedBaselinePixel=bounded(raw);delete series.fixedBaseline;
    areaBaselineValue();
  }))setTool('point');
  return;
}
if(isArea(p)&&areaTool()){measureArea(raw);return;}
if(tool==='point'&&straightComplete()){toast('直线只需两个端点，可拖动端点修改');return;}
if(samplingBars()&&tool==='point'){if(e.button===0)measureBarSample(raw);return;}
if(hasScatterErrors(p)&&(tool==='point'||tool.startsWith('band-'))&&e.button===0&&measureScatterError(raw))return;
if(tool==='point'&&hasBarSamples(p)&&!hasErrors(p)){
  const a=assist(),i=targetIndex(a);
  if(i>=0&&p.rows[i].samples&&p.rows[i].value===null){
    const pt=constrainAdd(raw),data=measureAt(pt);
    change(()=>{
      Object.assign(p.rows[i],data);
      const ev=p.evidence[i]??={};ev.pixel=pt;
      if(barColorActive(p))captureBarColor(p.rows[i],ev,pt);
      selected=i;selectedHandle='pixel';if(a.sequence!=='manual')nextTarget();
    });
    return;
  }
}
if(hasLineErrors(p)&&(tool==='point'||tool.startsWith('band-'))&&e.button===0&&measureBand(raw))return;
if(activeSmooth(p)&&['point','curve-insert'].includes(tool)){if(e.button===0)recordSmoothPoint(raw,tool==='curve-insert');return;}
if(tool==='series-retake'){if(e.button===0&&canRetakePoint(p))retakeSeriesPoint(raw);return;}
if(tool==='point'&&hasErrors(p)&&!isStack(p)){measureError(raw);return;}
if(tool==='point'&&isStack(p)&&assist().percentStackEndpoint?.target===percentTargetKey(assist())){
  if(e.button===0)measureStackEndpoint(raw);
  return;
}
const forceLinePoint=tool==='point'&&isLine(p)&&e.button===0&&e.ctrlKey;
if(!forceLinePoint&&(tool==='select'||tool==='point'&&!hasScatterErrors(p)&&!categoryScatter(p)&&!isBox(p)&&!(isStack(p)&&targetIndex(assist())<0))&&(!e.altKey||isArea(p))){let best=null,d=10/zoom;const chosen=!extendedStack(p)&&visibleLinePoint(selected)&&p.evidence?.[selected]?.[selectedHandle];if(tool==='select'&&chosen&&Math.hypot(raw.x-chosen.x,raw.y-chosen.y)<d)best={i:selected,kind:selectedHandle};if(!best)p.evidence?.forEach((v,i)=>{if(!visibleLinePoint(i))return;for(const kind of handleKeys(i)){if(!v?.[kind])continue;const dist=Math.hypot(raw.x-v[kind].x,raw.y-v[kind].y);if(dist<d){best={i,kind};d=dist;}}});if(best){const before=checkpoint();selected=best.i;selectedHandle=best.kind;if(isBox(p)){if(groupedBox(p))assist().series=identity(p.rows[selected]);assist().category=p.rows[selected]._categoryKey;assist().boxField=boxHandleField(best.kind);assist().outlierTarget=boxPointList(assist().boxField)?best.kind.match(/\d+/)[0]:'new';}drag={...best,before,edited:false};dragOrigin={...p.evidence[selected][selectedHandle]};try{canvas.setPointerCapture(e.pointerId);}catch{}table();syncAssist();draw();return;}if(tool==='select'){selected=-1;selectedHandle='pixel';table();syncAssist();draw();return;}}
if(tool==='lower'||tool==='upper'){if(isComposite(p)&&selected>=0&&compositeRole(p,identity(p.rows[selected]))!=='bar')throw Error('误差区间仅适用于柱系列');calibrated(false,selected>=0?identity(p.rows[selected]):null);if(selected<0)throw Error('请先选中一条数据记录');if(!bar())throw Error('当前规范只在柱图中导出误差区间');change(()=>{const axis=horizontal()?'x':'y';p.rows[selected][tool]=measureProjectAxis(p,measurementAxis(p,identity(p.rows[selected])),raw[axis]);clearMeasuredField(p.rows[selected],tool);p.evidence[selected]??={role:'transcribed'};p.evidence[selected][tool+'Pixel']=raw;selectedHandle=tool+'Pixel';});return;}
if(tool==='point'&&isBox(p)){const pt=constrainAdd(raw);calibrated();change(()=>measureBox(pt));return;}
if(tool==='point'&&isStack(p)){if(e.button===0)measureStackEndpoint(raw);return;}
if(tool==='point'){const a=assist();if(categoryScatter(p)&&scatterAbsent(p,a))throw Error('当前目标已标空，请先取消标空');if(categorical()&&!(categoryScatter(p)&&smoothTimeAxis(p))&&a.sequence!=='manual'&&targetIndex(a)>=0){selected=targetIndex(a);selectedHandle='pixel';hover=null;refresh();throw Error('当前目标已经标注；可拖动修改，或选择下一个待标目标');}const pt=constrainAdd(raw),data=measureAt(pt);if(categorical()&&!a.category)throw Error('请先填写类别并选择当前类别');change(()=>{const row={...data,series:seriesName(p,a.series),_seriesKey:a.series,...(categorical()?{_categoryKey:a.category}:{})};if(isLine(p)){appendLinePathRank(p,row);const axis=lineCategoryAxis(p);if(axis)a.categoryPixels[anchorKey()]??=pt[axis];}const ev={pixel:pt,role:$('role').value,source:'pixel_measurement',createdAt:new Date().toISOString()};if(a.lockX&&!categorical())ev.fixedX={value:a.fixedXValue,pixel:pt.x};else if(a.lockCategory&&categorical()){if(categoryPixelAxis()==='y')ev.fixedY={pixel:pt.y};else ev.fixedX={pixel:pt.x};}if(barColorActive(p))captureBarColor(row,ev,pt);p.rows.push(row);p.evidence??=[];p.evidence.push(ev);if(smoothTimeAxis(p))refreshSmoothTime(p);selected=p.rows.length-1;selectedHandle='pixel';if(categoryScatter(p)&&(!hasScatterErrors(p)||!scatterErrorTask())||categorical()&&a.sequence!=='manual')nextTarget();});}}
catch(err){toast(err.message);}});
canvas.addEventListener('pointermove',e=>{if(!image)return;const pt=coords(e);hover=pt;
if(isMosaic(p)){
  $('cursorInfo').textContent=`原图 px: ${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}`;
  if(drag?.mosaic)try{
    if(editMosaicPoint(drag.mosaic,bounded(pt))){drag.edited=true;dirty();table();}
  }catch(error){toast(error.message);}
  draw();
  return;
}
let val='';if(isRadar(p)){try{val=' · 径向值 '+quantizeMeasurement(pixelToValue(radarDistance(pt,p.radar.center),radarCalibration(p)),{percent:percentLabels(p,'y'),computed:true});}catch{}}else if(!isHeatmap(p))try{const area=isArea(p)&&areaTool(),i=area?areaTargetIndex():hasSeriesAxes(p)&&(drag||tool==='series-retake'||tool==='select')?selected:-1;const v=measureAt(area?areaPoint(pt):tool==='point'&&!isHistogram(p)?constrainAdd(pt):pt,i>=0?i:null);val=isHistogram(p)?` · X ${v.x} / Y ${v.y}`:isBox(p)?` · ${v.category} / ${assist().boxField}: ${v.value}`:bar()?` · ${v.category}: ${v.value}`:` · X ${v.x??v.category} / Y ${v.y}`;}catch{}$('cursorInfo').textContent=`原图 px: ${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}${val}`;if(drag!==null){try{const next=constrainDrag(pt,drag.i,drag.kind,e.shiftKey),old=p.evidence[drag.i][drag.kind];if(next.x!==old.x||next.y!==old.y){const before=isPercentStack(p)?clone(p):null;editHandle(drag.i,drag.kind,next);if(before)syncPercentStackRatios(p,before);drag.edited=true;dirty();table();}}catch(err){toast(err.message);}}draw();});
function endDrag(){if(drag!==null){if(drag.edited)finishHistory(drag.before,'data');drag=null;dragOrigin=null;refresh();}}
canvas.addEventListener('pointerup',finishColorBox);canvas.addEventListener('pointerup',endDrag);canvas.addEventListener('pointercancel',endDrag);canvas.addEventListener('lostpointercapture',endDrag);
canvas.addEventListener('pointerleave',()=>{if(drag===null){hover=null;$('magnifier').hidden=true;draw();}});

$('tableBody').addEventListener('click',e=>{
if(categoryScatter(p)){
  const tr=e.target.closest('tr');
  if(tr){selectScatterSlot(tr);if(scatterBound(e.target.dataset.key))selectedHandle=e.target.dataset.key+'Pixel';}
  return;
}
if(groupedBox(p)&&e.target.closest('label')?.querySelector('[data-box-empty]'))return;
if(stackGrid(p))return clickStackCell(e);if((supportsBarSamples(p)||isStat(p)||isForest(p)||isMosaic(p)||isBubble(p))&&e.target.closest('button'))return;const row=e.target.closest('[data-row]');if(row){selected=+row.dataset.row;
if(isViolin(p))$('deleteRow').disabled=false;
if(isMosaic(p)){assist().category=p.rows[selected]._categoryKey;$('deleteRow').disabled=false;}
if(isolateLineSeries()||hasLineErrors(p)||hasScatterErrors(p)||samplingBars()||isWaterfall(p)||isViolin(p)||isRadar(p)||isNominalArea(p)||isStack(p)||isBubble(p)){
  const a=assist(),category=categoryIdentity(p.rows[selected]),series=identity(p.rows[selected]);
  if(isStack(p)&&(category!==a.category||series!==a.series)){
    delete a.percentStackEndpoint;
    if(!isPercentStack(p))pendingStart=null;
  }
  if(!isLine(p)||category)a.category=category;
  a.series=series;
}
if(isHistogramStack(p)&&!activeHistogramRun()){
  const a=assist(),evidence=p.evidence?.[selected];
  a.series=identity(p.rows[selected]);
  delete a.histogramBin;
  a.histogramHandle=evidence?.valueStartPixel&&!evidence.valueEndPixel?'valueEndPixel':'valueStartPixel';
}
if(isBox(p)){
  const a=assist(),k=e.target.dataset.key;
  if(groupedBox(p))a.series=identity(p.rows[selected]);
  a.category=p.rows[selected]._categoryKey;
  if(BOX_FIELDS.includes(k)||k==='mean'||boxPointList(k))a.boxField=k;
  a.outlierTarget=boxPointList(k)?e.target.dataset.outlier:'new';
  selectedHandle=boxHandle(a.boxField);
}else{const key=e.target.dataset.key;selectedHandle=isHistogram(p)?(key?histogramHandles(p,key).at(-1):assist().histogramHandle):key==='start'?'startPixel':['lower','upper','x_upper','x_lower','baseline'].includes(key)?key+'Pixel':'pixel';}if(supportsBarSamples(p)&&e.target.dataset.key==='samples')selectSampleRow(selected,e.target.dataset.outlier);syncAssist();document.querySelectorAll('#tableBody tr').forEach((r,i)=>r.classList.toggle('selected',(p.boxGrid?Number(r.dataset.row):i)===selected));draw();}});
function editPercentStackCell(index,field,input){
  const raw=input.value;
  change(()=>{
    const row=p.rows[index],target={category:categoryIdentity(row),series:identity(row)};
    const complete=validPercent(row.value);
    p.evidence??=[];
    const evidence=p.evidence[index]??={};
    row[field]=raw===''?null:Number(raw);
    if(field==='value'){
      evidence.valueOverride=finite(row.value);
      if(evidence.valueOverride){
        evidence.role='transcribed';evidence.source='manual_edit';
      }
    }else{
      delete evidence[field==='start'?'startPixel':'pixel'];
    }
    updatePercentStackValue(p,row,evidence,'manual');
    if(!evidence.valueOverride){
      evidence.role='observation';
      evidence.source=evidence.pixel&&evidence.startPixel?'pixel_measurement':'endpoint_calculation';
    }
    if(field==='value'&&validPercent(row.value)){
      clearStackSkip(target);
      const current=assist();
      if(!complete&&targetIndex(current)===index)nextTarget();
    }
  });
}
$('tableBody').addEventListener('change',e=>{if(isWaterfall(p))return editWaterfallCell(e.target);if(hasScatterErrors(p)&&scatterEditorKey(e.target.dataset.key))return editScatterCell(e.target);
if(categoryScatter(p)&&e.target.dataset.key)return editScatterValue(e.target);if(isViolin(p))return editViolinCell(e.target);if(stackGrid(p))return editStackCell(e.target);const {i,key,object}=e.target.dataset;if(i===undefined)return;
if(key==='_barSide')return setBarSides([+i],e.target.value);
if(isMosaic(p)){
  if(key&&!change(()=>editMosaicValue(p.rows[i],key,e.target,'secondary')))table();
  return;
}
if(isForest(p)){editForestCell(+i,key,e.target);return;}
if(extendedStack(p)&&['value','absolute_value'].includes(key)){editStackEntryCell(+i,key,e.target);return;}
if(barColorActive(p)&&key==='color')return editBarColor(+i,e.target);
if(isBubble(p)&&key){if(!e.target.readOnly)editBubbleCell(+i,key,e.target);return;}
if(isSmoothLine(p)&&key==='_curvePosition'){editSmoothPositionCell(+i,e.target);return;}
if(discreteSmooth(p)&&object){editSmoothTarget(+i,object,e.target.value);return;}
if(key&&key===smoothTimeAxis(p)){
  const raw=e.target.value.trim();
  if(!change(()=>{
    const row=p.rows[i];
    row[key]=raw?parseSmoothTime(raw).label:null;
    delete row._smoothTime;
    if(isArea(p)){
      const e=(p.evidence??=[])[i]??={};
      delete e.fixedX;delete e.xPixel;
      if(raw&&p.axes.x.calibrated){
        const x=valueToPixel(timeCoordinate(row,'x'),p.axes.x);
        for(const point of [e.pixel,e.baselinePixel])if(point)point.x=x;
      }
    }else if(hasScatterErrors(p))manualScatterCenter(+i,key);
    else if(hasSeriesAxes(p)||hasLineBars(p)&&seriesLineError(p,identity(row)))moveLineBarX(p,+i);
    else (p.evidence??=[])[i]={role:'transcribed',source:'manual_edit'};
    refreshSmoothTime(p);
  }))table();
  return;
}
let scale;
if(key&&!['category','series','path_order','stack_order'].includes(key)&&!(key===categoryField(p)&&categorical())){
  const display=printedPercent(e.target.value);
  if(display!==null){
    scale=fieldScale(p,p.rows[i],key);
    e.target.value=String(display);
  }else if(e.target.value.trim()!==''&&!finite(Number(e.target.value))){toast('请输入有限数值或带 % 的原图标签');table();return;}
}
if(isHistogramStack(p)){
  if(e.target.hasAttribute('data-row-bin')){assignHistogramBin(e.target);return;}
  if(object==='series'&&hasHistogramSegment(p.rows[i]._histogramBin,e.target.value,p.rows[i])){
    e.target.value=identity(p.rows[i]);toast('该分箱和系列已有记录');return;
  }
}
if(isLine(p)&&(bandFields.includes(key)||key==='x'&&hasLineBars(p)&&!lineCategoryAxis(p))&&seriesLineError(p,identity(p.rows[i])))return editBandCell(+i,key,e.target.value,scale);
if(discreteSmooth(p)&&key===otherAxis(discreteSmooth(p))){editSmoothValue(+i,key,e.target.value,scale);return;}
if(isRadar(p)&&(object||key==='value')){editRadarCell(+i,key,object,e.target,scale);return;}
if(isPercentStack(p)&&['value','start','end'].includes(key)){editPercentStackCell(+i,key,e.target);return;}
if(isHistogram(p)&&key){editHistogramCell(+i,key,e.target.value,scale);return;}if((isStat(p)||supportsBarSamples(p)&&key==='samples')&&key){editStatCell(e.target,scale);return;}if(isArea(p)&&key){editAreaCell(+i,key,e.target.value,scale);return;}if(groupedBox(p)&&object){
  const row=p.rows[i],target={category:categoryIdentity(row),series:identity(row),[object]:e.target.value};
  const existing=targetIndex(target);
  if(existing>=0&&existing!==+i){toast('该类别和系列已有箱体');table();return;}
  change(()=>{
    row._seriesKey=target.series;row.series=seriesName(p,target.series);
    row._categoryKey=target.category;row.category=categoryName(p,target.category);
    Object.assign(assist(),target);selected=+i;
  });return;
}
const applied=change(()=>{if(key)recordTablePercent(p.rows[i],key,scale);if(object){
const row=p.rows[i],ref=object==='series'?'_seriesKey':'_categoryKey',field=object==='series'?'series':categoryField(p);
const previousAxis=hasSeriesAxes(p)&&object==='series'?measurementAxis(p,identity(row)):null;
const restoreDirectPercent=isPercentStack(p)&&object==='category'&&usesPercentStackRatio(p,categoryIdentity(row))&&!usesPercentStackRatio(p,e.target.value);
if(isNominalArea(p)||isPercentStack(p)||extendedStack(p)){

  const target={category:object==='category'?e.target.value:row._categoryKey,series:object==='series'?e.target.value:row._seriesKey};
  if(row[ref]===e.target.value)return;
  if(targetIndex(target)>=0){e.target.value=row[ref];throw Error(isStack(p)?'该类别和系列已有柱段记录':'该类别和系列已有面积边界记录');}
  if(object==='category'&&p.evidence?.[i]){
    delete p.evidence[i].pixel;
    delete p.evidence[i].baselinePixel;
    if(isPercentStack(p))delete p.evidence[i].startPixel;
  }
  clearStackSkip(target);
}
if(isComposite(p)&&object==='series'){const role=compositeRole(p,e.target.value);if(role==='line'&&['lower','upper'].some(k=>present(p.rows[i][k]))||role==='bar'&&present(p.rows[i].path_order))throw Error('请先清除与目标系列角色不兼容的字段');if(!hasSeriesAxes(p)&&p.evidence?.[i]){delete p.evidence[i].pixel;delete p.evidence[i].lowerPixel;delete p.evidence[i].upperPixel;}}
if(categoryScatter(p)&&scatterAbsent(p,{category:categoryIdentity(row),series:identity(row),[object]:e.target.value}))throw Error('不能将散点移入已标空的目标');
if(isLine(p)&&lineCategoryAxis(p)&&object==='category'&&row[ref]!==e.target.value&&p.evidence?.[i]){
  const evidence=p.evidence[i];
  delete evidence.pixel;delete evidence.fixedX;delete evidence.fixedY;
  evidence.role='transcribed';evidence.source='manual_edit';
}
row[ref]=e.target.value;row[field]=object==='series'?seriesName(p,e.target.value):categoryName(p,e.target.value);
if(object==='series'&&hasScatterErrors(p))syncScatterRow(+i);
if(object==='series'&&hasLineErrors(p))syncBandRow(+i);
if(hasSeriesAxes(p)&&object==='series'&&previousAxis!==measurementAxis(p,identity(row)))
  remeasureSeriesY(+i,measurementAxis(p,identity(row)));
if(restoreDirectPercent&&!extendedStack(p))updatePercentStackValue(p,row,p.evidence?.[i]);
if(smoothTimeAxis(p))refreshSmoothTime(p);
return;}const raw=e.target.value;const numeric=!(key==='category'||key==='series'||key===categoryField(p)&&categorical());if(raw===''&&['lower','upper','start','end','stack_order','path_order'].includes(key))delete p.rows[i][key];else p.rows[i][key]=numeric?(raw===''?null:Number(raw)):raw;if(isStack(p)){const r=p.rows[i];if(['start','end'].includes(key)&&Number.isFinite(r.start)&&Number.isFinite(r.end))r.value=decimalDifference(r.end,r.start);else if(key==='value'&&Number.isFinite(r.start)&&Number.isFinite(r.value))r.end=r.start+r.value;}p.evidence??=[];p.evidence[i]??={};p.evidence[i].role='transcribed';p.evidence[i].source='manual_edit';
const time=smoothTimeAxis(p);
if(hasScatterErrors(p)&&['x','y'].includes(key))return manualScatterCenter(+i,key);
if(isScatterPoint(p)&&time&&p.evidence[i].pixel)p.evidence[i].timePixel=p.evidence[i].pixel[time];
if(hasSeriesAxes(p)&&key==='x'&&!lineCategoryAxis(p)){moveLineBarX(p,+i);return;}
if(hasSeriesAxes(p)&&isBar(p)&&['value','lower','upper'].includes(key)){
  delete p.evidence[i][key==='value'?'pixel':key+'Pixel'];return;
}
delete p.evidence[i].pixel;if(seriesLineError(p,identity(p.rows[i]))){delete p.evidence[i].xPixel;delete p.evidence[i].fixedX;}delete p.evidence[i].startPixel;delete p.evidence[i].lowerPixel;delete p.evidence[i].upperPixel;});
if(!applied&&(hasSeriesAxes(p)||categoryScatter(p)))table();});
for(const key of ['title','xTitle','yTitle','notes','heatmapTitle'])$(key).addEventListener('change',()=>change(()=>p[key]=$(key).value,{form:true}));
$('scatterOrientation').onchange=()=>{
  change(()=>{const cat=$('scatterOrientation').value;switchLineMode(p,smoothTimeAxis(p)?otherAxis(cat)+'-temporal':cat);selected=-1;},{form:true});
  setTool('select');
};
$('xType').onchange=()=>{
  const next=$('xType').value;
  if(isAreaLine(p)){
    change(()=>{switchAreaLineX(p,next);selected=-1;},{form:true});
    setTool('select');return;
  }
  if(isLine(p)||isScatterPoint(p)){selectLineMode('x',next);return;}
  change(()=>{switchAreaMode(p,next);selected=-1;},{form:true});
  setTool('select');
};
function selectLineMode(axis,type){
  if(hasSeriesAxes(p)&&axis==='y'&&type!=='quantitative'){syncForm();return;}
  const current=lineMode(p);
  const next=type==='nominal'?axis:type==='temporal'?axis+'-temporal':
    categoryScatter(p)?lineCategoryAxis(p):
    current===axis||current===axis+'-temporal'?'quantitative':current;
  if(next===current)return;
  change(()=>{switchLineMode(p,next);selected=-1;},{form:true});
  setTool('select');
  toast(next==='quantitative'?'已切换到双连续轴，原模式记录已保留':`已切换到 ${axis.toUpperCase()} 轴${type==='temporal'?'时间':'类别'}模式，原模式记录已保留`);
}
$('yType').onchange=()=>selectLineMode('y',$('yType').value);
$('legend').onchange=()=>change(()=>p.legend=$('legend').checked,{form:true});$('reviewed').onchange=()=>{p.reviewed=$('reviewed').checked;p.reviewedAt=p.reviewed?new Date().toISOString():null;refresh();};
$('kind').onchange=()=>{const kind=$('kind').value;
if(!p.layerPeer&&isArea(p)&&areaVariant(kind)===areaVariant(p.kind)){
  change(()=>{p.kind=kind;},{form:true});
  return;
}
if(['heatmap_dd','heatmap_binary','heatmap_state'].includes(kind)&&
    ['heatmap_dd','heatmap_binary','heatmap_state'].includes(p.kind)){
  const next={kind};
  if(p.rows.some(row=>Object.hasOwn(row,'value')&&(heatmapState(next)?!heatmapStateValue(next,row.value):
      row.value!==null&&!finite(row.value)))){
    toast('现有格值与目标子类不兼容，请先编辑格值');syncTypes();return;
  }
  change(()=>{
    if(heatmapState(next)&&!heatmapState(p)){
      if(p.percentLabels)delete p.percentLabels.color;
      if(p.percentGuides)delete p.percentGuides.color;
      for(const row of p.rows)clearMeasuredField(row,'value');
      p.evidence=p.evidence?.map(item=>item?.source==='heatmap_color'?null:item);
      p.heatmap.colorPoints=[];
    }
    p.kind=kind;
    if(heatmapState(p))p.heatmap.states=heatmapStates(p);
    setTool('select');
  },{form:true});
  return;
}
if(hasRows(p)&&!confirm('切换类型会清空当前数据记录。建议先保存工程。继续？')){syncTypes();return;}change(()=>{const old=p;p=fresh(kind,isArea(old)&&(old.xType!=='temporal'||kind.startsWith('area_'))?old.xType:undefined);for(const k of ['title','xTitle','yTitle','notes'])p[k]=old[k];selected=-1;},{form:true,resetHistory:true});setTool('select');};
$('family').onchange=()=>{const kind=Object.keys(labels).find(k=>familyOf(k)===$('family').value);options($('kind'),Object.entries(labels).filter(([k])=>familyOf(k)===familyOf(kind)),kind);$('kind').onchange();};
function applyBulkNames(kind,inputId){
  const text=$(inputId).value,names=objectNames(p,text),label=kind==='series'?'系列':'类别位置';
  if(!names.length){toast('请至少输入一个名称');return;}
  if(kind==='series'&&splitViolin(p)&&names.length!==2){toast('请按侧别填写两个系列，未命名请保留空行');return;}
  if(kind==='series'&&p.kind.endsWith('_1')&&names.length>1){toast('单系列类型只允许一个系列，请先选择多系列图表');return;}
  if(kind==='series'&&ordinaryStack(p)){
    if(editStackSeriesNames(names))toast('已按名称匹配 '+names.length+' 个系列');
    return;
  }
  const pie=kind==='category'&&isPie(p);
  if(pie&&new Set(names).size!==names.length){toast('饼图类别名称不能重复');return;}
  const list=kind==='series'?p.series:p.categoryObjects,ref=kind==='series'?'_seriesKey':'_categoryKey';
  const keys=pie&&!isMultiRingPie(p)?p.rows.map(row=>row[ref]):list.map(o=>o.key);
  const removed=new Set(keys.slice(names.length)),rows=p.rows.filter(r=>removed.has(r[ref])&&!(isBox(p)&&boxPending(r))).length+
    (kind==='category'&&isAreaLine(p)?p.layerPeer.rows.filter(r=>removed.has(r[ref])).length:0);
  if(removed.size&&(!isBox(p)||rows)&&!confirm('将删除末尾 '+removed.size+' 个'+label+'及其 '+rows+' 条记录。继续？'))return;
  let applied=false;change(()=>{if(pie&&isMultiRingPie(p)){
    applyObjectNames(p,kind,text);
    fillPieRingRows(p);
    const retained=new Set(p.categoryObjects.map(category=>category.key));
    for(const draft of Object.values(p.pieRingDrafts))draft.targets=draft.targets.map(key=>retained.has(key)?key:'');
  }else if(pie)applyPieCategoryNames(p,text);else applyObjectNames(p,kind,text);selected=-1;pendingStart=null;applied=true;},{form:true});
  if(applied)toast('已按行应用 '+names.length+' 个'+label+'名称');
}
$('applySeriesNames').onclick=()=>applyBulkNames('series','seriesNames');
$('applyCategoryNames').onclick=()=>applyBulkNames('category','categories');
$('resizeBarPositions').onclick=()=>{
  if(!hasBarPositions(p))return;
  const count=$('barPositionCount').valueAsNumber,current=p.categoryObjects.length;
  if(!Number.isSafeInteger(count)||count<1){toast('类别位置数量必须为正整数');return;}
  if(count===current)return;
  const removed=new Set(p.categoryObjects.slice(count).map(c=>c.key));
  const rows=p.rows.filter(r=>removed.has(categoryIdentity(r))).length;
  if(removed.size&&(!isBox(p)||rows)&&!confirm('将删除末尾 '+removed.size+' 个类别位置及其 '+rows+' 条记录。继续？'))return;
  const savedNames=p.categoryObjects.map(c=>c.name).join('\n'),draft=$('categories').value;
  const applied=change(()=>{
    const names=Array.from({length:count},(_,i)=>p.categoryObjects[i]?.name??UNNAMED_CATEGORY);
    setObjectNames(p,'category',names);
    if(removed.size){selected=-1;pendingStart=null;}
  },{form:true});
  if(applied&&draft!==savedNames)$('categories').value=draft;
};
function fillBarPositions(repeat){
  if(!hasBarPositions(p))return;
  const first=$('barPositionFirst').valueAsNumber,names=parseObjectNames($('categories').value);
  const repeats=repeat?$('barPositionRepeats').valueAsNumber:1;
  const interval=repeat?repeats:$('barPositionInterval').valueAsNumber;
  change(()=>{
    const labels=barPositionNames(p.categoryObjects.length,names,first,interval,repeats);
    setObjectNames(p,'category',labels);
  },{form:true});
}
$('fillBarPositionInterval').onclick=()=>fillBarPositions(false);
$('fillBarPositionRepeats').onclick=()=>fillBarPositions(true);
$('seriesList').onchange=e=>{const {series,prop}=e.target.dataset;if(series===undefined)return;
if(ordinaryStack(p)&&prop==='name'){
  const names=p.series.map(s=>s.name);
  names[+series]=e.target.value.trim();
  const matches=p.series.map((s,i)=>s.name===names[i]?s:undefined);
  if(!editStackSeriesNames(names,matches))syncForm();
  return;
}
if(!change(()=>{const obj=p.series[series];if(prop==='name')renameObject(p,'series',obj.key,e.target.value);else if(prop==='role'){if(!['bar','line'].includes(e.target.value))throw Error('请选择柱或线');if(p.rows.some(r=>identity(r)===obj.key))throw Error('该系列已有记录，请先移除记录再更改角色');obj.role=e.target.value;obj.yAxis=obj.role==='line'?'right':p.barAxis??'left';}else if(prop==='yAxis')changeSeriesAxis(obj.key,e.target.value);else obj[prop]=e.target.value;},{form:true}))syncForm();};
$('seriesList').onclick=e=>{const d=e.target.dataset;if(d.eyedropSeries!==undefined){if(typeof startSeriesEyedropper==='function')startSeriesEyedropper(+d.eyedropSeries);return;}if(d.moveSeries!==undefined){change(()=>{moveSeries(p,+d.moveSeries,Number(d.delta));if(isPercentStack(p))pendingStart=null;},{form:true});return;}if(d.removeSeries===undefined)return;
if(ordinaryStack(p)){
  const kept=p.series.filter((_,i)=>i!==+d.removeSeries);
  editStackSeriesNames(kept.map(s=>s.name),kept);
  return;
}
const obj=p.series[d.removeSeries];if(p.rows.some(r=>identity(r)===obj.key)&&!confirm('删除该系列及其全部记录？'))return;change(()=>{removeObject(p,'series',obj.key);selected=-1;},{form:true});};
$('addSeries').onclick=()=>{if(p.kind.endsWith('_1')){toast('单系列类型只允许一个系列，请先选择多系列图表');return;}change(()=>{
  let n=p.series.length+1;
  if(isArea(p)||isHistogram(p)||isForest(p))while(p.series.some(s=>s.name==='Series '+n))n++;
  addObject(p,'series','Series '+n);
},{form:true});};
$('axisFields').onclick=e=>{
  if(!e.target.dataset.tick)return;
  calTarget=e.target.dataset.tick;
  setTool('calibrate');
  if(image)canvas.focus({preventScroll:true});
};
function editLogBase(axis,input){
  const index=input.dataset.segment,target=index===undefined?axis:axis.segments[index];
  const raw=input.value.trim().toLowerCase();
  if(!calibrateChange(()=>{
    const base=checkedLogBase(raw==='e'?Math.E:raw===''?10:Number(raw));
    if(index===undefined&&base===10)delete target.base;
    else target.base=base;
  },{form:true}))input.value=target.base??axis.base??10;
}
function updateSmoothTimeCalibration(axis){
  const cal=p.axes[axis],labels=cal.timeLabels??[];
  cal.calibrated=false;
  if(!labels[0]||!labels[1])return;
  smoothTimeProfile(cal);
  [cal.v1,cal.v2]=labels.map(label=>parseSmoothTime(label).time);
  cal.calibrated=!!(cal.point1&&cal.point2)&&cal.p1!==cal.p2&&cal.v1!==cal.v2;
  if(cal.calibrated)recalculate(axis);
}
$('axisFields').onchange=e=>{const {axis,field,percentScale}=e.target.dataset;if(percentScale){calibrateChange(()=>{p.percentLabels??={};p.percentLabels[percentScale]=e.target.checked;if(p.layerPeer)updateHistogramCalibration(percentScale);else if(extendedStack(p))recalculateStackEntry(p);else if(hasSeriesAxes(p))recalculate(percentScale);},{form:true});return;}if(!axis)return;
if(field==='base')return editLogBase(p.axes[axis],e.target);
if(axis===smoothTimeAxis(p)){
  if(!calibrateChange(()=>{
    const cal=p.axes[axis],raw=e.target.value.trim(),index=Number(field[1])-1;
    if(field[0]==='v'){
      (cal.timeLabels??=[null,null])[index]=raw?parseSmoothTime(raw).label:null;
    }else{
      const pixel=raw===''?null:Number(raw),point='point'+field[1];
      cal[field]=pixel;
      if(!finite(pixel))delete cal[point];
      else cal[point]=axis==='x'?{x:pixel,y:0}:{x:0,y:pixel};
    }
    updateSmoothTimeCalibration(axis);
  },{form:true}))axisForm();
  return;
}
let scale;
if(['v1','v2'].includes(field)){
  const display=printedPercent(e.target.value);
  if(display!==null){scale=axis;e.target.value=String(display);}
  else if(e.target.value!==''&&!finite(Number(e.target.value))){toast('刻度需要有限数值');axisForm();return;}
}
if(field==='type'||field==='segmented'||p.axes[axis].segments){
  const raw=e.target.value.trim(),index=e.target.dataset.segment;
  const form=field==='segmented'||field==='count'||field==='type'||!!scale;
  if(!calibrateChange(()=>{
    const cal=p.axes[axis];
    if(field==='segmented'){
      p.axes[axis]=switchCalibration(cal,e.target.checked);
      calTarget=calibrationTargets(axis)[0];
    }
    else if(field==='count'){
      const count=Number(raw);
      if(!Number.isInteger(count)||count<2||count>100)throw Error('区间数量请输入 2 到 100 的整数');
      cal.segments=Array.from({length:count},(_,i)=>cal.segments[i]??{});
    }else if(field==='type')cal.type=e.target.checked?'log':'linear';
    else{
      if(e.target.validity.badInput)throw Error('请输入有效像素坐标');
      recordPercentScale(scale,Number(raw));
      const segment=cal.segments[index];
      segment[field]=raw===''?null:Number(raw);
      if(field[0]==='p')delete segment['point'+field[1]];
      else if(field==='start'||field==='end')delete segment[field+'Point'];
    }
    refreshAxisCalibration(axis);
  },{form}))axisForm();
  else if(!form)syncCalibrationStatus();
  else if(field==='segmented'&&tool==='calibrate')setTool(tool);
  return;
}
if(p.layerPeer||isHistogram(p)||isHeatmap(p)||isPercentStack(p)){
  const raw=e.target.value;
  calibrateChange(()=>{
    recordPercentScale(scale,Number(raw));
    const calibration=p.axes[axis];
    calibration[field]=raw===''?null:Number(raw);
    if(field==='p1'||field==='p2'){
      const key='point'+field.slice(1),pixel=calibration[field];
      if(pixel===null)delete calibration[key];
      else calibration[key]=axis==='x'?{x:pixel,y:p.axes.y.p1??0}:{x:p.axes.x.p1??0,y:pixel};
    }
    if(isHeatmap(p))updateHeatmapCalibration(axis);
    else if(isPercentStack(p))updatePercentStackCalibration(axis);
    else updateHistogramCalibration(axis);
  },{form:isHeatmap(p)||isPercentStack(p)});
  syncCalibrationStatus();
  return;
}try{if(!calibrateChange(()=>{recordPercentScale(scale,Number(e.target.value));if(e.target.value==='')throw Error('刻度值不能为空');p.axes[axis][field]=Number(e.target.value);if(field==='p1'||field==='p2'){const n=field.slice(1);p.axes[axis]['point'+n]=axis==='x'?{x:p.axes[axis][field],y:p.axes.y.p1}:{x:p.axes.x.p1,y:p.axes[axis][field]};}refreshAxisCalibration(axis);},{form:true}))axisForm();}catch(err){toast(err.message);syncForm();}};
document.querySelectorAll('[data-tool]').forEach(button=>button.onclick=()=>{
  setTool(button.dataset.tool);
  if(image)canvas.focus({preventScroll:true});
});
function straightComplete(){
  if(!isScatterLine(p)||!isLine(p))return false;
  const key=assist().series;
  return curveMode(p.series.find(s=>s.key===key))==='straight'&&p.rows.filter(r=>identity(r)===key).length>=2;
}
$('addRow').onclick=()=>{if(isWaterfall(p))return;if(isViolin(p))return change(()=>addViolinRow({},{}));if(stackGrid(p))return;if(categoryScatter(p)){
  const a=assist();
  if(!a.category)return toast('请先填写并选择当前类别');
  if(scatterAbsent(p,a))return toast('当前目标已标空，请先取消标空');
  selected=-1;renderScatterGrid(false,true);focusScatterInput();return;
}if(straightComplete()){toast('直线只需两个端点');return;}if(isMultiRingPie(p))return;if(isMosaic(p)){resizeMosaicRows(mosaicRows(p,assist().category).length+1);return;}if(extendedStack(p)){addStackEntryRow();return;}if(isForest(p)){addForestRow();return;}if(isBubble(p)){change(()=>{selected=appendBubble();selectedHandle='pixel';});return;}if(activeSmooth(p)){addManualSmoothRow();return;}if(isRadar(p)){addRadarRow();return;}if(isHistogram(p)){addHistogramRow();return;}if(isArea(p)){
  const nominal=isNominalArea(p);
  if(nominal&&(targetIndex(assist())>=0||!assist().category)){
    toast(assist().category?'该类别和系列已有记录，请选择其他目标':'请先填写类别并选择当前类别');
    return;
  }
  change(()=>addAreaRow({...(nominal?{}:{x:null}),y:null,baseline:null},{role:'transcribed',source:'manual_entry'}));
  document.querySelector(`[data-i="${selected}"][data-key="${nominal?'y':'x'}"]`)?.focus();
  return;
}if(groupedBox(p)){
  const a=assist();
  if(!a.category||!a.series)return toast('请先选择类别和系列');
  const target=targetIndex(a)<0?a:targetPairs().find(t=>targetIndex(t)<0);
  if(!target)return toast('所有组合已有记录，请编辑现有箱体');
  change(()=>{
    Object.assign(a,target);
    selected=p.rows.length;
    p.rows.push({...emptyBox(categoryName(p,a.category)),_categoryKey:a.category,_seriesKey:a.series,series:seriesName(p,a.series)});
    (p.evidence??=[])[selected]={role:'transcribed',source:'manual_entry'};
    a.boxField='lower';selectedHandle='lowerPixel';
  });
  return;
}if(isStat(p)){change(()=>{const a=assist(),c=isBox(p)&&a.category&&targetIndex(a)<0?p.categoryObjects.find(c=>c.key===a.category):addObject(p,'category',nextCategory());p.rows.push({...isPie(p)?{category:c.name,value:null}:emptyBox(c.name),_categoryKey:c.key,_seriesKey:a.series,series:seriesName(p,a.series)});p.evidence??=[];p.evidence.push({role:'transcribed',source:'manual_entry'});selected=p.rows.length-1;a.category=c.key;selectedHandle=isBox(p)?boxHandle('lower'):'pixel';},{form:true});return;}if(lineCategoryAxis(p)&&!assist().category){toast('请先填写并选择当前类别');return;}if(categorical()&&(assist().sequence!=='manual'||isPercentStack(p))&&targetIndex(assist())>=0){toast(isPercentStack(p)?'当前目标已有记录，可直接编辑该行':'当前目标已标注，请选择其他目标或切换手动模式');return;}change(()=>{const row=bar()?{category:categoryName(p,assist().category)||(hasBarPositions(p)?UNNAMED_CATEGORY:'A'),value:0,series:seriesName(p,assist().series),_categoryKey:assist().category,_seriesKey:assist().series}:{x:categorical()&&categoryField(p)==='x'?categoryName(p,assist().category):0,y:lineCategoryAxis(p)==='y'?categoryName(p,assist().category):0,series:seriesName(p,assist().series),_seriesKey:assist().series,...(categorical()?{_categoryKey:assist().category}:{})};if(isPercentStack(p)){row.value=null;clearStackSkip(assist());pendingStart=null;}else if(isStack(p)){row.start=0;row.end=0;clearStackSkip(assist());}if(smoothTimeAxis(p))row[smoothTimeAxis(p)]=null;if(isLine(p))appendLinePathRank(p,row);p.rows.push(row);p.evidence??=[];p.evidence.push({role:$('role').value,source:'manual_entry'});selected=p.rows.length-1;selectedHandle='pixel';if(categorical()&&assist().sequence!=='manual'&&!isPercentStack(p)&&(!hasLineBars(p)||linePointDone(p,row)))nextTarget();});const field=document.querySelector('[data-i="'+selected+'"][data-key="'+(smoothTimeAxis(p)??(bar()?'value':lineCategoryAxis(p)==='y'?'x':'y'))+'"]');field?.focus();field?.select();};
$('deleteRow').onclick=()=>{if(isMultiRingPie(p))return;if(isMosaic(p)){deleteMosaicRow();return;}if(selected<0)return;change(()=>{const row=p.rows[selected];
if(isBox(p)&&p.boxGrid){
  p.rows[selected]={...emptyBox(row.category),_categoryKey:row._categoryKey,_seriesKey:row._seriesKey,series:row.series};
  p.evidence[selected]={};assist().boxField='lower';selectedHandle='lowerPixel';return;
}
p.rows.splice(selected,1);p.evidence?.splice(selected,1);if(isRadar(p))recalculateRadar(p,categoryIdentity(row));if(isPercentStack(p))pendingStart=null;if(smoothTimeAxis(p))refreshSmoothTime(p);selected=-1;},{form:isPie(p)});};
for(const button of document.querySelectorAll('button[data-history-scope][data-history-action]')){
  button.onclick=()=>{
    const scope=button.dataset.historyScope;
    navigateHistory(scope,button.dataset.historyAction==='redo');
    activeShortcutScope=scope;
  };
}
const canvasWrap=$('canvasWrap');
const arrowOffsets={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]};
const calibrationTools=new Set(['violin-first','violin-last','violin-adjust','violin-group','violin-series','calibrate','anchor','anchor-run','lock-x','radar-center','radar-anchor','radar-tick1',
  'radar-tick2','heatmap-corners','heatmap-boundary','heatmap-color']);
function canvasHistoryScope(){
  if(tool==='bubble-size')return 'size';
  if(tool==='bubble-color')return bubbleColorCapture?.target==='sample'?'data':'color';
  if(tool==='bubble-category')return 'calibration';
  return calibrationTools.has(tool)||tool==='pie-angle'&&!currentPieMeasurement()?.center?'calibration':'data';
}
function shortcutScope(target){
  if(!target.closest?.('.workspace,#barColorSetup'))return null;
  if(target.closest('#bubbleColorCalibration,[data-history-scope="color"]'))return 'color';
  if(target.closest('#bubbleReferences,#bubbleBounds,[data-history-scope="size"]'))return 'size';
  if(target.closest('#axisFields,#calibrationPanel,#violinCalibration,#smoothAnchorList,[data-history-scope="calibration"],'+
    '#radarControls button:not(#radarRetake):not(#radarStackControls button),#radarControls input,#radarCenterMode,#radarScaleType,'+
    '#heatmapCorners,#heatmapBoundary,#heatmapClearGrid,#heatmapColorPoint,#heatmapColorPoints,#pickX,#pickCategory,#pickCategories'))
    return 'calibration';
  if(target.closest('[data-history-scope="data"]'))return 'data';
  if(target.closest('#canvasWrap,.canvas-toolbar'))return 'canvas';
  return 'data';
}
for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{
  activeShortcutScope=shortcutScope(e.target);
},true);

function stopViewDrag(){
  const pointer=viewDrag?.pointer;
  viewDrag=null;
  if(pointer!==undefined&&canvasWrap.hasPointerCapture(pointer))canvasWrap.releasePointerCapture(pointer);
  canvasWrap.classList.remove('panning');
}
function resetTemporaryView(){
  spaceHeld=false;
  canvasWrap.classList.remove('pan-ready');
  stopViewDrag();
  if(hideAnnotations)setAnnotationsHidden(false);
}
function setAnnotationsHidden(hidden){
  hideAnnotations=hidden;
  $('cursorInfo').hidden=hidden;
  if(hidden)$('magnifier').hidden=true;
  draw();
}
canvasWrap.addEventListener('pointerdown',e=>{
  if(!spaceHeld||!image||e.button!==0||drag)return;
  e.preventDefault();
  e.stopImmediatePropagation();
  canvas.focus({preventScroll:true});
  viewDrag={pointer:e.pointerId,x:e.clientX,y:e.clientY,left:canvasWrap.scrollLeft,top:canvasWrap.scrollTop};
  canvasWrap.classList.add('panning');
  try{canvasWrap.setPointerCapture(e.pointerId);}catch{}
},true);
canvasWrap.addEventListener('pointermove',e=>{
  if(viewDrag?.pointer!==e.pointerId)return;
  e.preventDefault();
  e.stopImmediatePropagation();
  canvasWrap.scrollLeft=viewDrag.left+viewDrag.x-e.clientX;
  canvasWrap.scrollTop=viewDrag.top+viewDrag.y-e.clientY;
},true);
for(const event of ['pointerup','pointercancel','lostpointercapture'])canvasWrap.addEventListener(event,e=>{
  if(viewDrag?.pointer!==e.pointerId)return;
  e.stopImmediatePropagation();
  stopViewDrag();
},true);
canvasWrap.addEventListener('wheel',e=>{
  if(!image||!e.shiftKey||e.ctrlKey||e.metaKey||e.altKey||!e.deltaY)return;
  e.preventDefault();
  const rect=canvas.getBoundingClientRect(),old=zoom;
  setZoom(zoom*(e.deltaY<0?1.3:1/1.3));
  if(zoom!==old){
    canvasWrap.scrollLeft+=(e.clientX-rect.left)*(zoom/old-1);
    canvasWrap.scrollTop+=(e.clientY-rect.top)*(zoom/old-1);
  }
},{passive:false});

function cycleMeasurementControl(id,step){
  const select=$(id);
  if(select.disabled||select.closest('[hidden]')||select.options.length<2)return false;
  const next=(select.selectedIndex+step+select.options.length)%select.options.length;
  select.selectedIndex=next;
  select.onchange();
  return true;
}
function cycleMeasurementItem(step){
  if(isForest(p)&&tool==='point')return cycleMeasurementControl('forestMeasureField',step);
  if(tool==='calibrate'){
    const ticks=requiredAxes(p).flatMap(calibrationTargets);
    if(ticks.length<2)return false;
    calTarget=ticks[(ticks.indexOf(calTarget)+step+ticks.length)%ticks.length];
    setTool('calibrate');
    return true;
  }
  if(isHistogram(p))return cycleMeasurementControl('histogramField',step);
  if(isBox(p))return cycleMeasurementControl('boxField',step);
  if(isStack(p)){
    const button=$('percentStackEndpoints').querySelector('[data-percent-endpoint="'+(percentStackEndpoint(assist())==='start'?'end':'start')+'"]');
    if(button.disabled)return false;
    button.click();
    return true;
  }
  if(isArea(p)&&selected>=0){
    setTool(tool==='area-upper'?'area-baseline':tool==='area-baseline'?'area-upper':step>0?'area-upper':'area-baseline');
    return true;
  }
  if(hasErrors(p)&&!isStack(p)&&selected>=0&&(!isComposite(p)||compositeRole(p,identity(p.rows[selected]))==='bar')){
    const modes=['select','lower','upper'],i=modes.indexOf(tool);
    const next=modes[((i<0?0:i)+step+modes.length)%modes.length];
    selectedHandle=next==='select'?'pixel':next+'Pixel';
    setTool(next);
    return true;
  }
  return false;
}
function selectAdjacentRecord(step){
  if(isHeatmap(p)){
    const index=selected<0?(step>0?0:p.heatmap.x.length*p.heatmap.y.length-1):selected+step;
    if(heatmapCell(index))selectHeatmapCell(index);
    return true;
  }
  if(stackGrid(p)||categoryScatter(p)){
    const rows=[...$('tableBody').rows],current=rows.findIndex(r=>r.classList.contains('selected'));
    rows[current<0?(step>0?0:rows.length-1):current+step]?.cells[0].click();
    return true;
  }
  const indices=tableRowIndices(p);
  if(!indices.length)return false;
  const position=indices.indexOf(selected);
  const index=indices[position<0?(step>0?0:indices.length-1):position+step];
  $('tableBody').querySelector('[data-row="'+index+'"] td')?.click();
  return true;
}
function nudgeSelectedPoint(key,step){
  if(isMosaic(p))return nudgeMosaicPoint(key,step);
  const point=p.evidence?.[selected]?.[selectedHandle];
  if(p.rows[selected]?._boxAbsent||!image||!point||!visibleLinePoint(selected)||isHeatmap(p)||extendedStack(p)||((isBox(p)||isArea(p)||isHistogram(p))&&tool!=='select'))return false;
  const [dy,dx]=arrowOffsets[key],next={x:point.x+dx*step,y:point.y+dy*step};
  change(()=>editHandle(selected,selectedHandle,constrainDrag(next,selected,selectedHandle)));
  return true;
}
function cancelMeasurement(){
  if(tool==='anchor-run'){setTool('point');return true;}
  if(drag){
    const {before,edited}=drag;
    drag=null;dragOrigin=null;
    if(edited){p=before.project;restoreInteraction(before.interaction,'data');refresh(true);}
    return true;
  }
  if(isMosaic(p)&&p.mosaic.calibrationTarget){change(()=>{delete p.mosaic.calibrationTarget;});return true;}
  if(extendedStack(p)&&p.stackEntry.draft){change(()=>{p.stackEntry.draft=null;});return true;}
  if(cancelBubbleCapture())return true;
  if(tool==='pie-angle'){
    if(isMultiRingPie(p)){cancelPieAngles();return true;}
    const draft=p.pieMeasurement;
    if(draft?.boundaries.length){
      change(()=>{draft.boundaries=[];draft.targets=[];setTool('select');});
      return true;
    }
    if(!draft?.center&&draft?.centerPoints?.length){
      calibrateChange(()=>{draft.centerPoints=[];setTool('select');});
      return true;
    }
  }
  if(tool==='radar-center'&&p.radar.centerPoints.length){
    calibrateChange(()=>{p.radar.centerPoints=[];setTool('select');});
    return true;
  }
  if(heatmapCapture&&(heatmapCapture.first||tool==='heatmap-boundary')){
    calibrateChange(()=>setTool('select'));
    return true;
  }
  const run=activeHistogramRun();
  const stackEnd=isStack(p)&&pendingStackEnd(assist());
  if(canvasHistoryScope()==='data'&&(pendingStart||stackEnd||percentStackHeightCapture||run?.pending?.[run.step])){
    change(()=>{
      pendingStart=null;
      if(isStack(p))delete assist().percentStackEndpoint;
      if(stackEnd)delete assist().stackPendingEnd;
      if(run?.pending?.[run.step])delete run.pending[run.step];
      setTool('select');
    });
    return true;
  }
  if(focusMode){exitFocus();return true;}
  if(tool!=='select'){setTool('select');return true;}
  return false;
}
function confirmMeasurement(){
  const button=tool==='pie-angle'?$('applyPieAngle'):isHeatmap(p)?$('heatmapAcceptEstimate'):null;
  if(!button||button.disabled||button.closest('[hidden]'))return false;
  button.click();
  return true;
}
const nativeShortcutTarget=target=>target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||nativeShortcutTarget(e.target)||
      document.querySelector('dialog[open]'))return;
  const scope=shortcutScope(e.target)??(e.target===document||e.target===document.body?activeShortcutScope:null);
  if(!scope)return;
  const key=e.key.toLowerCase(),arrow=Object.hasOwn(arrowOffsets,e.key);
  const inCanvas=e.target===canvas||e.target===canvasWrap||e.target===document||e.target===document.body;
  const inRecords=!!e.target.closest?.('.table-section,.measure-bar,.assist-panel,#violinTrace');
  let handled=false;
  if((e.ctrlKey||e.metaKey)&&!e.altKey&&key==='z'){
    const current=scope==='canvas'?canvasHistoryScope():scope;
    if(current==='data'&&!e.shiftKey&&(inCanvas||inRecords)&&(p.kind.startsWith('scatter')||p.kind.startsWith('line'))&&selected>=0&&p.rows[selected]){
      $('deleteRow').click();
      handled=true;
    }else{
      navigateHistory(current,e.shiftKey);
      handled=true;
    }
  }else if(arrow&&inCanvas&&(e.ctrlKey||e.altKey||e.shiftKey)&&!e.metaKey){
    handled=nudgeSelectedPoint(e.key,e.altKey?0.1:e.shiftKey?10:1);
  }else if(!e.altKey&&!e.ctrlKey&&!e.metaKey){
    if((inCanvas||inRecords)&&lineBarShortcut(e))handled=true;
    else if(arrow&&(inCanvas||inRecords)){
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        const step=e.key==='ArrowLeft'?-1:1;
        handled=isViolin(p)&&tool==='point'?cycleMeasurementControl('activeCategory',step):selectAdjacentRecord(step);
      }
      else handled=cycleMeasurementControl('activeSeries',e.key==='ArrowUp'?-1:1);
    }else if(key==='tab'&&inCanvas)handled=cycleMeasurementItem(e.shiftKey?-1:1);
    else if(key==='escape')handled=cancelMeasurement();
    else if(key==='delete'&&(inCanvas||inRecords)){
      if(checkedRecords.size){
        deleteTableRecords();handled=true;
      }else if(isHeatmap(p)&&heatmapCell(selected)){
        $('heatmapClearCell').click();handled=true;
      }else if(p.rows[selected]){
        $('deleteRow').click();handled=true;
      }
    }
    else if(key==='enter'&&inCanvas)handled=confirmMeasurement();
    else if(key==='f'&&image){fit();handled=true;}
    else if(key==='1'&&image){setZoom(1);handled=true;}
    else if((key==='v'||key==='p')&&image){
      const next=key==='v'?'select':isPie(p)?'pie-angle':'point';
      setTool(next);
      canvas.focus({preventScroll:true});
      handled=true;
    }else if(e.code==='Space'&&image&&inCanvas&&!drag){
      spaceHeld=true;
      canvasWrap.classList.add('pan-ready');
      handled=true;
    }else if(key==='h'&&image){if(!hideAnnotations)setAnnotationsHidden(true);handled=true;}
  }
  if(handled)e.preventDefault();
});
document.addEventListener('keyup',e=>{
  if(e.code==='Space'&&spaceHeld){spaceHeld=false;canvasWrap.classList.remove('pan-ready');stopViewDrag();}
  if(e.key.toLowerCase()==='h'&&hideAnnotations)setAnnotationsHidden(false);
});
window.addEventListener('blur',resetTemporaryView);
$('shortcutHelp').onclick=()=>$('shortcutDialog').showModal();
function setZoom(z){zoom=Math.max(.08,Math.min(8,z));draw();}function fit(){if(image)setZoom(Math.min(($('canvasWrap').clientWidth-20)/image.width,($('canvasWrap').clientHeight-20)/image.height,1));}
$('zoomActual').onclick=()=>setZoom(1);$('zoomIn').onclick=()=>setZoom(zoom*1.3);$('zoomOut').onclick=()=>setZoom(zoom/1.3);$('fit').onclick=fit;$('overlay').onchange=$('annotationLabels').onchange=draw;$('connect').onchange=draw;
function readFile(file){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});}
async function loadImage(data){const version=++imageLoadVersion;return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{if(version!==imageLoadVersion){resolve();return;}image=img;imageData=data;$('empty').style.display='none';fit();resolve();};img.onerror=()=>reject(Error('无法读取图像'));img.src=data;});}
function visibleQueue(){return queue.filter(q=>(q.projectId??null)===currentProjectId);}
function projectName(){return projects.find(q=>q.id===currentProjectId)?.name||'无项目';}
const queueStates={
  empty:['○','未标注'],
  started:['◐','标注中'],
  reviewed:['✓','已核对']
};
// Each selected family is a union of its checked subtypes. An empty set
// means the entire family, including images added after the selection.
const queueTypeFilter=new Map();
const queueFamilies=new Map([...$('family').options].map(o=>[o.value,o.textContent]));
const queueKindFamily=new Map(Object.keys(labels).map(kind=>[kind,familyOf(kind)]));
const typeList=$('queueTypeList');
typeList.innerHTML=[...queueFamilies].map(([family,name])=>{
  const children=[...queueKindFamily].filter(([,parent])=>parent===family).map(([kind])=>
    `<label class="check"><input type="checkbox" data-kind="${kind}" aria-controls="queue">${esc(labels[kind])}<small data-count="${kind}"></small></label>`
  ).join('');
  return `<div class="queue-family">
    <label class="check"><input type="checkbox" data-family="${family}" aria-controls="queue">${esc(name)}<small data-count="family-${family}"></small></label>
    <button type="button" aria-label="${esc(name)}子类" aria-controls="kinds-${family}" aria-expanded="false">子类 ▾</button>
  </div><div id="kinds-${family}" class="queue-kinds" hidden>${children}</div>`;
}).join('');
function expandQueueFamily(family,open){
  const group=$('kinds-'+family),button=group.previousElementSibling.querySelector('button');
  group.hidden=!open;
  button.setAttribute('aria-expanded',String(open));
  button.textContent=open?'子类 ▴':'子类 ▾';
}
typeList.onclick=e=>{
  const button=e.target.closest('button');
  if(button)expandQueueFamily(button.parentElement.querySelector('input').dataset.family,button.getAttribute('aria-expanded')!=='true');
};
typeList.onchange=({target})=>{
  const {kind}=target.dataset,family=kind?queueKindFamily.get(kind):target.dataset.family;
  if(kind){
    const selected=queueTypeFilter.get(family)??new Set();
    if(target.checked)selected.add(kind);
    else selected.delete(kind);
    queueTypeFilter.set(family,selected);
    typeList.querySelector(`[data-family="${family}"]`).checked=true;
  }else{
    if(target.checked)queueTypeFilter.set(family,new Set());
    else{
      queueTypeFilter.delete(family);
      for(const input of $('kinds-'+family).querySelectorAll('input'))input.checked=false;
    }
    expandQueueFamily(family,target.checked);
  }
  applyQueueFilters();
};
function resetQueueFilters(){
  queueTypeFilter.clear();
  for(const input of typeList.querySelectorAll('input:checked'))input.checked=false;
  for(const family of queueFamilies.keys())expandQueueFamily(family,false);
  $('queueTypes').open=false;
  $('queueSearch').value='';
  $('queueStatus').value='all';
}
// Only filter the sidebar. Batch export and AI import still use the whole project.
function renderQueueList(){
  const items=visibleQueue(),query=$('queueSearch').value.trim().toLowerCase(),filter=$('queueStatus').value;
  const buttons=[],counts=new Map();
  let reviewed=0,activeShown=false;
  for(const q of items){
    const active=q.id===activeId,project=active?p:q.project;
    if(project.reviewed)reviewed++;
    const kind=chartSubtype(project),family=queueKindFamily.get(kind);
    counts.set(kind,(counts.get(kind)??0)+1);
    const familyKey='family-'+family;
    counts.set(familyKey,(counts.get(familyKey)??0)+1);
    if(queueTypeFilter.size){
      const selected=queueTypeFilter.get(family);
      if(!selected||selected.size&&!selected.has(kind))continue;
    }
    if(query&&!String(q.name??'').toLowerCase().includes(query))continue;
    const state=project.reviewed?'reviewed':hasRows(project)?'started':'empty';
    if(filter!=='all'&&filter!==state&&!(filter==='unreviewed'&&!project.reviewed))continue;
    const [icon,label]=queueStates[state];
    if(active)activeShown=true;
    buttons.push(`<button class="${active?'active':''}" data-queue="${esc(q.id)}" title="${esc(q.name)} · ${label}" aria-label="${esc(q.name)}，${label}">${icon} ${esc(q.name)}</button>`);
  }
  $('queue').innerHTML=buttons.join('');
  $('queueFilters').hidden=!items.length;
  const current=items.findIndex(q=>q.id===activeId)+1;
  const progress=current?`当前 ${current}/${items.length} · `:'';
  $('queueSummary').textContent=`${projectName()} · ${progress}${items.length} 张图 / ${reviewed} 张已核对`;
  for(const badge of typeList.querySelectorAll('[data-count]')){
    const count=String(counts.get(badge.dataset.count)??0);
    if(badge.textContent!==count)badge.textContent=count;
  }
  const filtering=!!query||filter!=='all'||queueTypeFilter.size>0;
  $('queueReset').disabled=!filtering;
  $('queueMatches').hidden=!filtering;
  $('queueMatches').textContent=(buttons.length?`匹配 ${buttons.length} / ${items.length} 张`:'没有匹配的图片')+
    (activeId&&!activeShown?' · 当前图不在结果中':'');
}
function queueUI(){
  renderQueueList();
  const choices=[['','无项目'],...projects.map(q=>[q.id,q.name])];
  options($('projectSelect'),choices,currentProjectId||'');
  options($('moveProject'),choices,currentProjectId||'');
  $('moveProjectLabel').hidden=!activeId;
  $('renameProject').disabled=$('deleteProject').disabled=!currentProjectId;
  $('removeImage').disabled=!activeId;
}
function applyQueueFilters(){
  renderQueueList();
  $('queue').scrollTop=0;
}
$('queueSearch').oninput=applyQueueFilters;
$('queueStatus').onchange=applyQueueFilters;
$('queueReset').onclick=()=>{
  resetQueueFilters();
  applyQueueFilters();
  $('queue').querySelector('.active')?.scrollIntoView({block:'nearest'});
};
$('queueSearch').onkeydown=e=>{
  if(e.isComposing||e.key!=='Enter')return;
  const first=$('queue').querySelector('[data-queue]');
  if(first){e.preventDefault();first.focus();selectQueueImage(first);}
};
function stash(){let q=queue.find(q=>q.id===activeId);if(!q&&(imageData||hasRows(p))){activeId=crypto.randomUUID();q={id:activeId,projectId:currentProjectId,name:fileName||'未命名图表',image:imageData,project:clone(storedProject(p))};queue.push(q);}if(q){q.project=clone(storedProject(p));q.image=imageData;}}
function resetCurrent(){imageLoadVersion++;activationVersion++;p=fresh(chartKind(p)+(hasErrors(p)&&!isStack(p)&&!isComposite(p)?'_error':''),p.xType,p.yType);image=null;imageData=null;fileName='';activeId=null;selected=-1;hover=null;pendingStart=null;drag=null;clearAnnotationHistory();resetTemporaryView();$('empty').style.display='flex';$('fileName').textContent='从一张图开始';$('magnifier').hidden=true;$('cursorInfo').textContent='原始像素坐标';setTool('select');refresh(true);queueUI();}
function decodeImage(data){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('无法读取图像'));img.src=data;});}
// Decode before replacing live state; failed or superseded selections must not damage annotations.
async function activate(id){const version=++activationVersion;stash();const q=queue.find(q=>q.id===id);if(!q)throw Error('图像不存在');const nextImage=q.image?await decodeImage(q.image):null;if(version!==activationVersion||!queue.includes(q))return;stash();imageLoadVersion++;if(currentProjectId!==(q.projectId??null))resetQueueFilters();activeId=id;currentProjectId=q.projectId??null;p=restoreHistogramBins(ensureIdentities(editorProject(clone(q.project))));fileName=q.name;image=nextImage;imageData=q.image||null;hover=null;pendingStart=null;drag=null;$('fileName').textContent=fileName;clearAnnotationHistory();resetTemporaryView();selected=-1;$('empty').style.display=image?'none':'flex';if(image)fit();refresh(true);queueUI();resumeTool();}
async function selectProject(id){stash();const destination=id||null,first=queue.find(q=>(q.projectId??null)===destination);if(first)await activate(first.id);else{resetQueueFilters();currentProjectId=destination;resetCurrent();}}
async function importImages(files){stash();const supported=[...files].filter(f=>/^image\/(png|jpeg|webp)$/.test(f.type)||/\.(png|jpe?g|webp)$/i.test(f.name)),ordered=supported.sort((a,b)=>(a.webkitRelativePath||a.relativePath||a.name).localeCompare(b.webkitRelativePath||b.relativePath||b.name,'zh-CN',{numeric:true}));let first=null,failed=0;const destination=currentProjectId,kind=chartKind(p)+(hasErrors(p)&&!isStack(p)&&!isComposite(p)?'_error':''),xType=p.xType,yType=p.yType;for(const f of ordered){try{const data=await readFile(f);await new Promise((resolve,reject)=>{const im=new Image();im.onload=resolve;im.onerror=reject;im.src=data;});const id=crypto.randomUUID();queue.push({id,projectId:destination,name:f.webkitRelativePath||f.relativePath||f.name,image:data,project:storedProject(freshForImage(kind,xType,yType))});first??=id;}catch{failed++;}}if(first&&destination===currentProjectId)await activate(first);queueUI();toast('已导入 '+(ordered.length-failed)+' 张图'+(failed?'；'+failed+' 张无法读取':'')+'；跳过 '+(files.length-supported.length)+' 个非支持文件');}
for(const id of ['imageInput','folderInput'])$(id).onchange=async e=>{try{await importImages([...e.target.files]);}catch(err){toast(err.message);}finally{e.target.value='';}};
$('projectSelect').onchange=()=>selectProject($('projectSelect').value).catch(e=>toast(e.message));
$('newProject').onclick=async()=>{const name=prompt('新标注项目名称');if(!name?.trim())return;const id=crypto.randomUUID();projects.push({id,name:name.trim()});await selectProject(id);};
$('renameProject').onclick=()=>{const q=projects.find(q=>q.id===currentProjectId);if(!q)return;const name=prompt('项目新名称',q.name);if(name?.trim()){q.name=name.trim();queueUI();refresh();}};
$('deleteProject').onclick=async()=>{const q=projects.find(q=>q.id===currentProjectId);if(!q||!confirm('删除项目“'+q.name+'”？其中的图像和标注将移到“无项目”，不会删除。'))return;stash();queue.filter(q=>q.projectId===currentProjectId).forEach(q=>q.projectId=null);projects=projects.filter(q=>q.id!==currentProjectId);await selectProject(null);};
$('moveProject').onchange=async()=>{stash();const q=queue.find(q=>q.id===activeId);if(q){q.projectId=$('moveProject').value||null;await selectProject(q.projectId);}};
$('removeImage').onclick=async()=>{if(!activeId||!confirm('移除当前图像和标注？请确认已保存工程备份。'))return;queue=queue.filter(q=>q.id!==activeId);activeId=null;imageData=null;p.rows=[];const next=visibleQueue()[0];if(next)await activate(next.id);else resetCurrent();};
async function selectQueueImage(button){
  const id=button.dataset.queue;
  try{
    await activate(id);
    if(activeId===id&&($('queue').contains(document.activeElement)||document.activeElement===document.body)){
      const current=$('queue').querySelector('[data-queue].active');
      current?.focus({preventScroll:true});
      current?.scrollIntoView({block:'nearest'});
    }
  }catch(err){toast(err.message);}
}
$('queue').onclick=e=>{
  const button=e.target.closest('[data-queue]');
  if(button)return selectQueueImage(button);
};
$('queue').onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['ArrowUp','ArrowDown'].includes(e.key))return;
  const button=e.target.closest('[data-queue]');
  if(!button)return;
  e.preventDefault();
  const next=e.key==='ArrowDown'?button.nextElementSibling:button.previousElementSibling;
  if(next){next.focus();selectQueueImage(next);}
};
function downloadBlob(name,blob){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function tableFiles(spec,stem){
  return globalThis.VegaLiteTableExport.exportTables(bandGT(spec)||lineBarGT(spec)?bandTableSpec(spec):waterfallGT(spec)?waterfallTableSpec(spec):forestGT(spec)?forestTableSpec(spec):spec).flatMap(t=>[
    {name:stem+'/'+t.id+'.md',text:t.markdown},{name:stem+'/'+t.id+'.csv',text:t.csv}
  ]);
}
function download(name,object){downloadBlob(name,new Blob([JSON.stringify(object,null,2)],{type:'application/json'}));}
function bundle(){stash();return{format:'chart-studio-project',version:2,savedAt:new Date().toISOString(),projects:clone(projects),currentProjectId,activeId,queue:clone(queue),current:{project:clone(storedProject(p)),image:imageData,name:fileName}};}
$('saveProject').onclick=()=>{download('chart-studio-workspace.project.json',bundle());toast('工作区已备份：包含全部项目、原图、标注和校准记录');};
function exportSchema(spec){
  if(!$('withSchema').checked)return spec;
  const schema='https://vega.github.io/schema/vega-lite/v6.json';
  return forestGT(spec)||mosaicGT(spec)?{$schema:schema,...spec}:{...spec,$schema:schema};
}
$('exportGT').onclick=async()=>{await render();const errors=validate(p).filter(i=>i.severity==='error');if(errors.length||!renderOk||!lastSpec){toast('请先修正质量检查错误并确认渲染成功');return;}if(!p.reviewed){toast('请先核对原图和数值来源，并勾选右侧确认');return;}const spec=exportSchema(lastSpec);const fname=safeExportName(fileName||chartKind(p)).split('/').at(-1);download(typeof trainingMode!=='undefined'&&trainingMode?fname.replace(/\.gt\.json$/,'.precision.gt.json'):fname,spec);toast(typeof trainingMode!=='undefined'&&trainingMode?'已导出训练集 Precision GT（含视觉信息）':'已导出精简 GT；像素与来源请另存工程');};
$('exportTables').onclick=async()=>{
  await render();
  if(!p.reviewed||!renderOk||!lastSpec){toast('请完成数据核对和渲染后导出');return;}
  try{const stem=safeExportName(fileName||chartKind(p)).split('/').at(-1).replace(/\.gt\.json$/,'');
    downloadBlob(stem+'.tables.zip',new Blob([zipBytes(tableFiles(lastSpec,stem))],{type:'application/zip'}));
  }catch(error){toast(error.message);}
};
$('batchExport').onclick=async()=>{stash();const items=visibleQueue();if(!items.length){toast('当前项目还没有图像');return;}const report=[],entries=[],names=new Set();for(const q of items){let reason='',spec,tables;try{if(!q.project.reviewed)throw Error('尚未核对');spec=typeof activeSpecForExport==='function'?activeSpecForExport(q.project):makeSpec(q.project);window.vega.parse(radarGT(spec)?radarPreview(spec,q.project):(smoothGT(spec)?compileStudioVega(renderSpec(spec,q.project),window.vegaLite):window.vegaLite.compile(forestGT(spec)||mosaicGT(spec)||multiRingPieGT(spec)||extendedStack(q.project)||hasSeriesAxes(q.project)?renderSpec(spec,q.project):spec).spec));tables=tableFiles(spec,'tables');}catch(e){reason=e.message;}let name=safeExportName(q.name);for(let n=2;names.has(name);n++)name=safeExportName(q.name).replace(/\.gt\.json$/,'-'+n+'.gt.json');if(!reason){names.add(name);spec=exportSchema(spec);entries.push({name:'gt/'+name,text:JSON.stringify(spec,null,2)},...tables.map(t=>({...t,name:'tables/'+name.slice(0,-8)+'/'+t.name.slice(7)})));}report.push({image:q.name,id:q.id,status:reason?'skipped':'exported',file:reason?null:'gt/'+name,reason:reason||null});}entries.push({name:'export-report.json',text:JSON.stringify({project:projectName(),exported:names.size,skipped:report.filter(q=>q.status==='skipped').length,images:report},null,2)});downloadBlob(projectName().replace(/[<>:"/\\|?*]/g,'_')+'.gt.zip',new Blob([zipBytes(entries)],{type:'application/zip'}));toast('批量导出 '+names.size+' 张；跳过 '+report.filter(q=>q.status==='skipped').length+' 张（原因见 ZIP 内清单）');queueUI();};
$('copyGT').onclick=async()=>{if(!lastSpec){toast('暂无有效 GT');return;}try{await navigator.clipboard.writeText(JSON.stringify(lastSpec,null,2));toast('JSON 已复制');}catch{toast('无法访问剪贴板，请使用导出 GT');}};
$('openProject').onclick=()=>$('projectInput').click();$('importSpec').onclick=()=>$('specInput').click();
async function restore(data){if(data.format!=='chart-studio-project'||![1,2].includes(data.version)||!data.current?.project||!Array.isArray(data.queue))throw Error('不是受支持的 Chart Studio 工程');const all=[data.current.project,...data.queue.map(q=>q.project)];for(const item of all){if(isBubble(item)&&item?.bubble&&Array.isArray(item.rows))normalizeBubbleProject(item);if(item?.kind==='radar_stack')migrateRadarProject(item);if(item.kind==='area_line')checkAreaLineProject(item);if(item.kind==='scatter_line')checkScatterLineProject(item);if(item.kind==='histogram_line')checkHistogramLineProject(item);if(!labels[item.kind]||!Array.isArray(item.rows)||!item.axes?.x||!item.axes?.y||!Array.isArray(item.series))throw Error('工程结构不完整');if(isStack(item))migrateAxislessStack(item);if(isHeatmap(item))checkHeatmapProject(item);if(isRadar(item))checkRadarProject(item);if(isBubble(item))checkBubbleProject(item);if(isForest(item))checkForestProject(item);if(isMosaic(item)){migrateMosaicCalibration(item);checkMosaicProject(item);}}const nextProjects=data.version===2?data.projects||[]:[];if(!Array.isArray(nextProjects)||nextProjects.some(q=>!q.id||typeof q.name!=='string')||new Set(nextProjects.map(q=>q.id)).size!==nextProjects.length)throw Error('项目列表无效');if(new Set(data.queue.map(q=>q.id)).size!==data.queue.length||data.queue.some(q=>typeof q.id!=='string'))throw Error('图像列表 ID 无效');const projectIds=new Set(nextProjects.map(q=>q.id));const active=data.queue.find(q=>q.id===data.activeId);if(data.activeId&&!active)throw Error('当前图像 ID 不存在');if(data.version===2&&active&&(active.projectId??null)!==(data.currentProjectId||null))throw Error('当前图像与所选项目不一致');if(data.version===2&&(data.currentProjectId&&!projectIds.has(data.currentProjectId)||data.queue.some(q=>q.projectId&&!projectIds.has(q.projectId))))throw Error('图像所属项目不存在');if(data.current.image)await new Promise((resolve,reject)=>{const im=new Image();im.onload=resolve;im.onerror=()=>reject(Error('工程原图无法读取'));im.src=data.current.image;});activationVersion++;resetQueueFilters();queue=clone(data.queue);for(const q of queue){preserveLegacyHeatmapIntervals(q.project);restoreHistogramBins(ensureIdentities(editorProject(q.project)));}projects=clone(nextProjects);currentProjectId=data.version===2?data.currentProjectId||null:null;activeId=data.activeId;p=restoreHistogramBins(ensureIdentities(editorProject(clone(data.current.project))));preserveLegacyHeatmapIntervals(p);p.errorBars=hasErrors(p);imageData=data.current.image;fileName=data.current.name||'';image=null;hover=null;pendingStart=null;drag=null;clearAnnotationHistory();resetTemporaryView();selected=-1;if(imageData)await loadImage(imageData);else{$('empty').style.display='flex';$('magnifier').hidden=true;draw();}$('fileName').textContent=fileName||'未命名工程';queueUI();refresh(true);resumeTool();}
$('projectInput').onchange=async e=>{try{await restore(JSON.parse(await e.target.files[0].text()));toast('工程已恢复');}catch(err){toast('打开失败：'+err.message);}e.target.value='';};
$('specInput').onchange=async e=>{try{const next=editorProject(importSpec(JSON.parse(await e.target.files[0].text()),chartKind(p)));next.errorBars=hasErrors(next);change(()=>{keepOtherAreaMode(p,next);keepOtherLineModes(p,next);p={...next,evidence:isMosaic(next)?[]:next.rows.map(row=>({role:'transcribed',source:'imported_gt',...(extendedStack(next)&&finite(row.absolute_value)?{absoluteOverride:true}:{}),...(isPercentStack(next)||extendedStack(next)?{valueOverride:true}:{})})),reviewed:false};for(const a of Object.values(p.axes))a.calibrated=false;selected=-1;},{form:true,resetHistory:true});setTool('select');toast('GT 已导入；像素证据需重新标注');}catch(err){toast('导入失败：'+err.message);}e.target.value='';};
function db(){return new Promise((resolve,reject)=>{const r=indexedDB.open('chart-studio',1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function saveDraft(){try{const database=await db();const tx=database.transaction('drafts','readwrite');tx.objectStore('drafts').put(bundle(),'workspace');tx.oncomplete=()=>{$('saveState').textContent='已保存到当前浏览器 · '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});database.close();};tx.onerror=()=>{$('saveState').textContent='草稿保存失败，请导出工程';database.close();};}catch{$('saveState').textContent='本地存储不可用，请导出工程';}}
async function restoreDraft(){try{const database=await db();const req=database.transaction('drafts').objectStore('drafts').get('workspace');req.onsuccess=async()=>{database.close();if(req.result)try{await restore(req.result);toast('已恢复本浏览器上次草稿');}catch(err){toast('旧草稿无法恢复：'+err.message);}};}catch{}}
$('help').onclick=()=>$('helpDialog').showModal();
$('demo').onclick=async()=>{stash();activeId=null;imageData=null;p=fresh('scatter_1');p.title='Calibration sample';p.xTitle='Time (s)';p.yTitle='Response';p.rows=[];p.axes.x={p1:80,p2:560,v1:0,v2:10,type:'linear',calibrated:true,point1:{x:80,y:400},point2:{x:560,y:400}};p.axes.y={p1:400,p2:50,v1:0,v2:100,type:'linear',calibrated:true,point1:{x:80,y:400},point2:{x:80,y:50}};
const c=document.createElement('canvas');c.width=640;c.height=460;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,640,460);g.fillStyle='#243344';g.font='18px sans-serif';g.fillText(p.title,225,25);g.strokeStyle='#415565';g.lineWidth=1;g.beginPath();g.moveTo(80,50);g.lineTo(80,400);g.lineTo(560,400);g.stroke();g.font='12px sans-serif';for(let n=0;n<=10;n+=2){const x=80+48*n;g.fillText(String(n),x-4,422);}for(let n=0;n<=100;n+=20){g.fillText(String(n),44,404-n*3.5);}g.fillText('Time (s)',280,448);g.save();g.translate(20,250);g.rotate(-Math.PI/2);g.fillText('Response',0,0);g.restore();g.fillStyle='#008b7e';for(const [x,y]of[[1,16],[2,30],[3,25],[4,48],[5,52],[6,65],[7,61],[8,80],[9,88]]){g.beginPath();g.arc(80+x*48,400-y*3.5,4,0,Math.PI*2);g.fill();}fileName='calibration-sample.png';const id=crypto.randomUUID();queue.push({id,projectId:currentProjectId,name:fileName,image:c.toDataURL(),project:clone(p)});await activate(id);setTool('point');toast('示例已校准：点击绿色散点，检查表格和重绘');};
async function enterFocus(){if(focusMode)return;focusZoom=zoom;focusMode=true;document.body.classList.add('focus-mode');$('focusToggle').textContent='退出全屏 · Esc';try{if(document.querySelector('.workspace').requestFullscreen)await document.querySelector('.workspace').requestFullscreen();}catch{/* CSS focus view works if native fullscreen is unavailable. */}requestAnimationFrame(fit);}
function exitFocus(){if(!focusMode)return;focusMode=false;document.body.classList.remove('focus-mode');$('focusToggle').textContent='全屏标注 ⛶';if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});requestAnimationFrame(()=>setZoom(focusZoom));}
$('focusReview').onclick=()=>{exitFocus();requestAnimationFrame(()=>document.querySelector('.review').scrollIntoView({behavior:'smooth'}));};$('focusToggle').onclick=()=>focusMode?exitFocus():enterFocus();document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&focusMode)exitFocus();});window.addEventListener('resize',()=>{if(focusMode)fit();});
$('enableBarColor').onchange=toggleBarColor;
bindRecordSelection();bindViolinTools();bindRadarTools();bindSmoothTools();bindBubbleTools();bindForestTools();bindStackEntryTools();bindMosaicTools();if(typeof bindPrecisionVisualTools==='function')bindPrecisionVisualTools();if(typeof bindAiPreannotationTools==='function')bindAiPreannotationTools();
bindWaterfallTools();
bindPointAnnotations();
bindLineErrorControls();
window.addEventListener('error',e=>toast(e.message));syncForm();table();render();restoreDraft();
// Read-only diagnostic snapshot for reproducible browser checks.
window.chartStudio={snapshot:()=>clone({projects,currentProjectId,queue,focusMode,project:storedProject(p),selected,tool,selectedHandle,pendingStart,heatmapCapture,percentStackHeightCapture,projectionInfo,renderOk,lastSpec,imageSize:image?{width:image.width,height:image.height}:null}),get bundle(){return bundle();}};
