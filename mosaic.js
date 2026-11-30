const MOSAIC_LEVELS={
  primary:{field:'category_value',absolute:'category_absolute_value',share:'category_share',label:'一级类别'},
  secondary:{field:'value',absolute:'absolute_value',share:'share',label:'组内矩形'}
};
const MOSAIC_MODES=['absolute','percent','auto','autoAbsolute','dualPercent','dualAbsolute'];
const mosaicPercent=mode=>['percent','auto','dualPercent'].includes(mode);
const mosaicDual=mode=>mode==='dualPercent'||mode==='dualAbsolute';
const mosaicAutomatic=mode=>mode!=='absolute'&&mode!=='percent';
const mosaicAutoAbsolute=mode=>mosaicAutomatic(mode)&&!mosaicPercent(mode);
const mosaicCompanion=(p,level)=>mosaicDual(p.mosaic.modes[level])?
  MOSAIC_LEVELS[level][mosaicPercent(p.mosaic.modes[level])?'absolute':'share']:null;
const newMosaicSpan=()=>({points:[null,null],spanValue:null});
const newMosaicCalibration=()=>({primary:newMosaicSpan(),secondary:{}});
function migrateMosaicCalibration(p){
  if(!p.mosaic)return;
  const m=p.mosaic;
  if(m.calibration===undefined){
    m.calibration=newMosaicCalibration();
    if(m.modes?.primary&&mosaicPercent(m.modes.primary)&&p.categoryObjects?.some(group=>finite(group.category_absolute_value)))
      m.modes.primary='dualPercent';
    if(m.modes?.secondary&&mosaicPercent(m.modes.secondary)&&p.rows.some(row=>finite(row.absolute_value)))
      m.modes.secondary='dualPercent';
    else if(m.modes?.secondary==='absolute'&&p.rows.some(row=>finite(row.total_share)))m.modes.secondary='dualAbsolute';
    return;
  }
  if(!Array.isArray(m.calibration?.primary?.values)&&!Array.isArray(m.calibration?.secondary?.values))return;
  function migrate(record){
    const [a,b]=record?.values??[];
    const difference=finite(a)&&finite(b)?Math.abs(decimalDifference(a,b)):null;
    return {points:record?.points??[null,null],spanValue:finite(difference)&&difference>0?difference:null};
  }
  const primary=migrate(m.calibration.primary),secondary=migrate(m.calibration.secondary);
  m.calibration={primary,secondary:Object.fromEntries((p.categoryObjects??[]).map(({key})=>[key,copy(secondary)]))};
  if(m.calibrationTarget?.level==='secondary')delete m.calibrationTarget;
}
function mosaicCalibrationRecord(p,level,category){
  const calibration=p.mosaic.calibration;
  return level==='primary'?calibration.primary:calibration.secondary[category];
}
function mosaicCalibration(p,level,category){
  const record=mosaicCalibrationRecord(p,level,category),axis=mosaicAxis(p,level);
  const [start,end]=record?.points??[];
  if(!start||!end||!finite(record.spanValue)||record.spanValue<=0)return null;
  const distance=Math.abs(decimalDifference(end[axis],start[axis]));
  const unitsPerPixel=record.spanValue/distance;
  return finite(unitsPerPixel)&&unitsPerPixel>0?{unitsPerPixel}:null;
}
const mosaicAxis=(p,level)=>(p.kind==='mosaic_h')===(level==='primary')?'y':'x';
function mosaicProject(kind,axes){
  return {kind,title:'',xTitle:'',yTitle:'',xType:'quantitative',axes,legend:true,series:[],
    categories:[],categoryObjects:[],rows:[],mosaic:{
      modes:{primary:'absolute',secondary:'absolute'},gaps:{primary:0,secondary:0},
      bounds:[],primary:null,secondary:{},showExtras:false,calibration:newMosaicCalibration()
    }};
}
const mosaicRows=(p,key)=>p.rows.filter(row=>row._categoryKey===key);
const mosaicPresentRows=(p,key)=>mosaicRows(p,key).filter(row=>!row.missing);
function mosaicDataGroups(p,{includeMissing=false}={}){
  const rows=new Map();
  for(const row of p.rows){
    if(row.missing&&!includeMissing)continue;
    if(!rows.has(row._categoryKey))rows.set(row._categoryKey,[]);
    rows.get(row._categoryKey).push(row);
  }
  return p.categoryObjects.map(group=>({group,rows:rows.get(group.key)??[]}));
}
function checkMosaicProject(p){
  const fail=()=>{throw Error('马赛克图工程结构不完整');};
  const m=p.mosaic;
  if(!m||!Array.isArray(p.categoryObjects)||!m.modes||!m.gaps||!Array.isArray(m.bounds)||
    !m.secondary||typeof m.secondary!=='object'||Array.isArray(m.secondary))fail();
  if(m.seriesNames!==undefined&&(!Array.isArray(m.seriesNames)||m.seriesNames.some(name=>typeof name!=='string'||!name.trim())))fail();
  const keys=new Set(),rowKeys=new Set();
  for(const group of p.categoryObjects){
    if(!group||typeof group.key!=='string'||keys.has(group.key)||typeof group.name!=='string')fail();
    keys.add(group.key);
  }
  for(const row of p.rows){
    if(!row||!keys.has(row._categoryKey)||typeof row._mosaicKey!=='string'||rowKeys.has(row._mosaicKey)||
      typeof row.series!=='string'||row.missing!==undefined&&typeof row.missing!=='boolean')fail();
    rowKeys.add(row._mosaicKey);
  }
  const point=pt=>pt&&finite(pt.x)&&finite(pt.y);
  if(m.bounds.length>2||!m.bounds.every(point))fail();
  for(const entry of [m.primary,...Object.values(m.secondary)]){
    if(entry===null)continue;
    if(!entry||!Array.isArray(entry.keys)||!Array.isArray(entry.points)||!entry.points.every(point)||
      entry.keys.some(key=>typeof key!=='string')||entry.points.length>=entry.keys.length)fail();
  }
  for(const level of Object.keys(MOSAIC_LEVELS))
    if(!MOSAIC_MODES.includes(m.modes[level])||!finite(m.gaps[level])||m.gaps[level]<0)fail();
  const validRecord=cal=>Array.isArray(cal?.points)&&cal.points.length===2&&cal.points.every(pt=>pt===null||point(pt))&&
    (cal.spanValue===null||finite(cal.spanValue)&&cal.spanValue>0);
  if(!validRecord(m.calibration?.primary)||!m.calibration.secondary||Array.isArray(m.calibration.secondary)||
    typeof m.calibration.secondary!=='object'||
    Object.entries(m.calibration.secondary).some(([key,cal])=>!keys.has(key)||!validRecord(cal)))fail();
  const target=m.calibrationTarget;
  if(target&&(!Object.hasOwn(MOSAIC_LEVELS,target.level)||![0,1].includes(target.index)||
    target.level==='secondary'&&!keys.has(target.category)))fail();
}
function validateMosaic(p,issue){
  try{checkMosaicProject(p);checkMosaicBoundaries(p);}
  catch(error){issue('error',error.message);return;}
  const fail=message=>issue('error',message);
  const valid=n=>finite(n)&&n>=0;
  const names=new Set(),groups=mosaicDataGroups(p);
  let primaryTotal=0;
  function checkValue(entry,level,label){
    const {field,share}=MOSAIC_LEVELS[level],companion=mosaicCompanion(p,level);
    if(!valid(entry[field]))fail(label+'需要有限的非负数值');
    if(companion&&Object.hasOwn(entry,companion)&&(!valid(entry[companion])||companion===share&&entry[companion]>1))
      fail(label+'的附加数值超出有效范围');
  }
  function checkTotal(values,level,label,required=true){
    if(!values.every(valid))return;
    const sum=values.reduce((a,b)=>a+b,0);
    if(!finite(sum)||required&&sum<=0)fail(label+'的合计需要大于零且在有效范围内');
    else if(sum>0&&mosaicPercent(p.mosaic.modes[level])&&Math.abs(sum-100)>1e-8)
      issue('warning',label+'的百分比合计偏离 100%。预览会按比例调整，GT 保留录入值。');
  }
  for(const [i,{group,rows}] of groups.entries()){
    const label='第 '+(i+1)+' 组';
    if(!group.name.trim()||names.has(group.name))fail(label+'需要唯一的一级类别名称');
    names.add(group.name);
    checkValue(group,'primary',label);
    if(valid(group.category_value))primaryTotal+=group.category_value;
    if(!rows.length)fail(label+'至少需要一个组内矩形');
    for(const [j,row] of rows.entries()){
      const cell=label+'第 '+(j+1)+' 个矩形';
      if(!row.series.trim())fail(cell+'需要二级类别名称');
      checkValue(row,'secondary',cell);
      if(Object.hasOwn(row,'total_share')&&(!valid(row.total_share)||row.total_share>1))
        fail(cell+'的整体占比必须在 0 到 100% 之间');
      if(Object.hasOwn(row,'value_label')&&(typeof row.value_label!=='string'||!row.value_label.trim()))
        fail(cell+'的原始标签必须是非空文字');
    }
    checkTotal(rows.map(row=>row.value),'secondary',label,group.category_value!==0);
  }
  if(!finite(primaryTotal))fail('一级类别的合计超出有效范围');
  else checkTotal(groups.map(({group})=>group.category_value),'primary','一级类别');
}
function makeMosaicSpec(p,observation){
  const axis=level=>{
    const ch=mosaicAxis(p,level),title=p[ch+'Title'];
    return [ch,{field:MOSAIC_LEVELS[level].field,type:'quantitative',
      ...(present(title)?{title:copy(title)}:{})}];
  };
  const primary=mosaicCompanion(p,'primary'),secondary=mosaicCompanion(p,'secondary');
  const keepTotalShare=mosaicPercent(p.mosaic.modes.secondary)||mosaicDual(p.mosaic.modes.secondary);
  const values=mosaicDataGroups(p).flatMap(({group,rows})=>rows.map(row=>observation({
    category:group.name,category_value:group.category_value,
    ...(primary&&finite(group[primary])&&!row[mosaicOmitField(primary)]?{[primary]:group[primary]}:{}),
    series:row.series,value:row.value,
    ...(secondary&&finite(row[secondary])?{[secondary]:row[secondary]}:{}),
    ...(keepTotalShare&&finite(row.total_share)?{total_share:row.total_share}:{}),
    ...(present(row.value_label)?{value_label:row.value_label}:{})
  },row)));
  return {
    ...(present(p.title)?{title:copy(p.title)}:{}),data:{values},mark:{type:'rect'},
    encoding:orderEncoding(Object.fromEntries([axis('primary'),axis('secondary'),['color',{field:'series',type:'nominal',sort:null}]])),
    usermeta:{chartType:'mosaic'}
  };
}
const mosaicOmitField=field=>field==='category_share'?'_omitMosaicCategoryShare':'_omitMosaicCategoryAbsolute';
function checkMosaicSpec(spec){
  const enc=spec.encoding,rows=spec.data?.values;
  const fail=message=>{throw Error('马赛克图 · '+message);};
  const fields=new Set(['category','category_value','category_absolute_value','category_share','series','value','absolute_value','share','total_share','value_label']);
  const axes=[enc?.x,enc?.y],positions=axes.map(def=>def?.field);
  if(markType(spec.mark)!=='rect'||typeof spec.mark==='object'&&Object.keys(spec.mark).length!==1||
    ['transform','layer','concat','vconcat','hconcat','facet','repeat'].some(key=>key in spec)||
    !axes.every(def=>def?.type==='quantitative')||!positions.includes('category_value')||!positions.includes('value')||
    enc.color?.field!=='series'||enc.color.type!=='nominal'||enc.color.sort!=null||
    Object.keys(enc.color).some(k=>!['type','field','sort'].includes(k))||
    Object.keys(enc).some(k=>!['x','y','color'].includes(k)))fail('需要两级数值通道及按二级类别映射的颜色');
  for(const def of axes){
    if(Object.keys(def).some(k=>!['field','type','axis','title'].includes(k))||
      def.axis!==undefined&&(!def.axis||Object.keys(def.axis).some(k=>!['format','formatType'].includes(k))||!isPercentFormat(def.axis)))
      fail('数值通道仅接受字段、标题及现有百分比格式');
  }
  if(!Array.isArray(rows)||!rows.length||rows.some(row=>!row||Array.isArray(row)||
    typeof row.category!=='string'||typeof row.series!=='string'||Object.keys(row).some(k=>!fields.has(k))))
    fail('需要包含两级类别及数值的非空观测表');
  for(const {field,absolute,share} of Object.values(MOSAIC_LEVELS)){
    const percentage=isPercentFormat(axes.find(def=>def.field===field).axis);
    if(rows.some(row=>Object.hasOwn(row,percentage?share:absolute)))
      fail('附加数值字段须与主值采用不同的数值口径');
  }
  const values=new Map();
  for(const row of rows){
    if(values.has(row.category)&&values.get(row.category)!==row.category_value)
      fail('同一一级类别须共享一致的一级数值');
    values.set(row.category,row.category_value);
  }
}
function importMosaicSpec(spec,flags){
  const p=defaultProject(spec.encoding.x.field==='value'?'mosaic_h':'mosaic_v');
  p.title=spec.title??'';
  for(const axis of ['x','y'])p[axis+'Title']=spec.encoding[axis].title??'';
  for(const [level,{absolute,share}] of Object.entries(MOSAIC_LEVELS)){
    const percentage=flags[mosaicAxis(p,level)],extra=percentage?absolute:share;
    const dual=spec.data.values.some(row=>Object.hasOwn(row,extra)||
      !percentage&&level==='secondary'&&Object.hasOwn(row,'total_share'));
    p.mosaic.modes[level]=percentage?(dual?'dualPercent':'percent'):(dual?'dualAbsolute':'absolute');
  }
  const categories=new Map();
  for(const input of spec.data.values){
    const {category,category_value,category_absolute_value,category_share,series,value,...extras}=input;
    let group=categories.get(category);
    if(!group){
      group={key:newKey('category'),name:category,category_value,manual:true};
      categories.set(category,group);p.categoryObjects.push(group);
    }
    if(p.categoryObjects.at(-1)!==group||group.category_value!==category_value)
      throw Error('同一一级类别的记录须相邻，且共享一致的一级数值');
    const row={_categoryKey:group.key,_mosaicKey:newKey('rectangle'),series,value,manual:true,...extras};
    for(const field of ['category_absolute_value','category_share']){
      if(!Object.hasOwn(input,field))row[mosaicOmitField(field)]=true;
      else{
        if(Object.hasOwn(group,field)&&group[field]!==input[field])
          throw Error('同一一级类别的附加数值必须一致');
        group[field]=input[field];
      }
    }
    p.rows.push(row);
  }
  p.categories=p.categoryObjects.map(group=>group.name);
  p.mosaic.showExtras=p.rows.some(row=>Object.hasOwn(row,'total_share')||Object.hasOwn(row,'value_label'));
  const errors=validate(p).filter(issue=>issue.severity==='error');
  if(errors.length)throw Error(errors.map(issue=>issue.message).join('\n'));
  return p;
}
function mosaicPreview(gt){
  const horizontal=gt.encoding.x.field==='value';
  const rows=gt.data.values,groups=new Map();
  for(const row of rows){
    if(!groups.has(row.category))groups.set(row.category,[]);
    groups.get(row.category).push(row);
  }
  const total=[...groups.values()].reduce((sum,group)=>sum+group[0].category_value,0);
  let primary=0;
  const rectangles=[],groupNames=new Map();
  for(const group of groups.values()){
    const length=group[0].category_value/total;
    if(length>0)groupNames.set(primary+length/2,group[0].category);
    const innerTotal=group.reduce((sum,row)=>sum+row.value,0);
    let secondary=0;
    for(const row of group){
      const next=innerTotal>0?secondary+row.value/innerTotal:secondary;
      rectangles.push({...row,_x:horizontal?secondary:primary,_x2:horizontal?next:primary+length,
        _y:horizontal?primary:secondary,_y2:horizontal?primary+length:next});
      secondary=next;
    }
    primary+=length;
  }
  const position=(field,reverse=false)=>({field,type:'quantitative',axis:null,
    scale:{domain:[0,1],nice:false,...(reverse?{reverse:true}:{})}});
  const guide=(field,axis,title)=>{
    const format=gt.encoding[axis].axis?.format;
    return {field,type:'quantitative',title,...(format?{format}:{})};
  };
  const extras=[
    ['category_absolute_value','一级绝对值','quantitative'],
    ['category_share','一级占比','quantitative'],
    ['absolute_value','二级绝对值','quantitative'],
    ['share','组内占比','quantitative'],
    ['total_share','整体占比','quantitative'],
    ['value_label','原始标签','nominal']
  ].filter(([field])=>rows.some(row=>Object.hasOwn(row,field)));
  const labelEncoding={
    x:position('_x'),x2:{field:'_x2'},y:position('_y',true),y2:{field:'_y2'}
  };
  const groupsAxis=labelEncoding[horizontal?'y':'x'];
  groupsAxis.title=null;
  groupsAxis.axis={values:[...groupNames.keys()],grid:false,ticks:false,domain:false,
    labelAngle:0,labelPadding:6,labelLimit:110,
    labelExpr:JSON.stringify(Object.fromEntries(groupNames))+'[datum.value]'};
  return {...(present(gt.title)?{title:gt.title}:{}),width:265,height:205,
    data:{values:rectangles},mark:{type:'rect',stroke:'white',strokeWidth:1},
    encoding:{...labelEncoding,color:{...gt.encoding.color,title:null},
      tooltip:[{field:'category',type:'nominal',title:'一级类别'},
        guide('category_value',horizontal?'y':'x','一级数值'),
        {field:'series',type:'nominal',title:'二级类别'},
        guide('value',horizontal?'x':'y','二级数值'),
        ...extras.map(([field,title,type])=>({field,title,type,...(['category_share','share','total_share'].includes(field)?{format:DEFAULT_PERCENT_FORMAT}:{})}))]},
    config:{view:{stroke:null}}};
}

function mosaicCaptureEntries(p,level,category){
  return level==='primary'?p.categoryObjects:mosaicPresentRows(p,category);
}
const mosaicEntryKeys=(entries,level)=>entries.map(entry=>level==='primary'?entry.key:entry._mosaicKey);
const mosaicBoundarySet=(p,level,category)=>level==='primary'?p.mosaic.primary:p.mosaic.secondary[category];
function mosaicValidBoundarySet(p,level,category,entries=mosaicCaptureEntries(p,level,category)){
  const recorded=mosaicBoundarySet(p,level,category),keys=mosaicEntryKeys(entries,level);
  return recorded?.keys.length===keys.length&&recorded.keys.every((key,i)=>key===keys[i])?recorded:null;
}
function mosaicExtent(p,level){
  if(p.mosaic.bounds.length!==2)return null;
  const axis=mosaicAxis(p,level);
  return p.mosaic.bounds.map(pt=>pt[axis]);
}
function mosaicLengths(extent,coordinates,gap){
  const ordered=[extent[0],...coordinates,extent[1]];
  const lengths=ordered.slice(1).map((boundary,i)=>decimalDifference(boundary,ordered[i])-
    gap*((i>0?0.5:0)+(i<ordered.length-2?0.5:0)));
  if(lengths.some(n=>!finite(n)||n<=0))throw Error('边界须依屏幕顺序排列，扣除间隔后每段须有正长度');
  return lengths;
}
function checkMosaicBoundaries(p){
  if(p.mosaic.bounds.length!==2)return;
  const {primary,gaps}=p.mosaic;
  const [start,end]=p.mosaic.bounds;
  if(start.x>=end.x||start.y>=end.y)throw Error('请依次选取整体左上角与右下角');
  function check(level,entry){
    if(!entry?.points.length)return;
    const coordinates=entry.points.map(pt=>pt[mosaicAxis(p,level)]);
    const extent=mosaicExtent(p,level);
    mosaicLengths(extent,coordinates,entry.points.length===entry.keys.length-1?gaps[level]:0);
  }
  check('primary',primary);
  for(const entry of Object.values(p.mosaic.secondary))check('secondary',entry);
}
function recalculateMosaic(p){
  checkMosaicBoundaries(p);
  const updates=[];
  function apply(level,entries,category){
    const mode=p.mosaic.modes[level];
    if(!mosaicAutomatic(mode)||!entries.length||entries.every(item=>item.manual))return;
    const percentage=mosaicPercent(mode),cal=percentage?null:mosaicCalibration(p,level,category);
    const {field}=MOSAIC_LEVELS[level],extent=mosaicExtent(p,level);
    const entry=mosaicValidBoundarySet(p,level,category,entries);
    let estimates;
    if(percentage&&entries.length===1)estimates=[100];
    else if((percentage||cal)&&extent&&(entries.length===1||entry?.points.length===entries.length-1)){
      const coordinates=(entry?.points??[]).map(pt=>pt[mosaicAxis(p,level)]);
      const widths=mosaicLengths(extent,coordinates,p.mosaic.gaps[level]);
      if(percentage){
        const total=widths.reduce((a,b)=>a+b,0);
        const amounts=stackEntryRelativeAmounts(widths,null,entries.some(item=>item.manual));
        estimates=amounts.map(({percent},i)=>percent||shiftDecimal(quantizeMeasurement(widths[i]/total,{computed:true}),2));
      }else estimates=widths.map(width=>quantizeMeasurement(width*cal.unitsPerPixel,{computed:true}));
    }
    entries.forEach((item,i)=>{
      if(!item.manual)updates.push({item,field,value:estimates?.[i]??null});
    });
  }
  apply('primary',p.categoryObjects);
  for(const {group,rows} of mosaicDataGroups(p))apply('secondary',rows,group.key);
  for(const {item,field,value} of updates)item[field]=value;
}
