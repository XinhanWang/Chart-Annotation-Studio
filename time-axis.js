// Shared UTC coordinate system. Keep the existing smooth-curve project keys and API.

const smoothTimeAxis=p=>isLine(p)||isScatterPoint(p)||isArea(p)?
  ['x','y'].find(axis=>p[axis+'Type']==='temporal'):undefined;
const timeCoordinate=(row,axis)=>row._smoothTime??parseSmoothTime(row[axis]).time;

const DAY_MS=86400000;
const TIME_UNITS=[365*DAY_MS,30*DAY_MS,DAY_MS,60000,1000,1];
const TIME_FORMATS={
  calendar:['%Y','%Y-%m','%Y-%m-%d','%Y-%m-%d %H:%M','%Y-%m-%d %H:%M:%S','%Y-%m-%d %H:%M:%S.%L'],
  partial:[null,'%m','%m-%d','%m-%d %H:%M','%m-%d %H:%M:%S','%m-%d %H:%M:%S.%L'],
  clock:[null,null,null,'%H:%M','%H:%M:%S','%H:%M:%S.%L']
};
const TIME_MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
const CHINESE_MONTHS=['一','二','三','四','五','六','七','八','九','十','十一','十二'];
const timePad=(value,length=2)=>String(value).padStart(length,'0');

function parseSmoothTime(input){
  const invalid=()=>Error('无效时间，请填写有效的年、月、日期或时刻');
  if(typeof input!=='string'||!input.trim())throw invalid();
  let text=input.trim().normalize('NFKC').toLowerCase();
  text=text.replace(/([一二三四五六七八九十]+)月/g,(_,name)=>(CHINESE_MONTHS.indexOf(name)+1)+'月')
    .replace(/年\s*/g,'-').replace(/月\s*(?=\d)/g,'-').replace(/月/g,'')
    .replace(/[日号]\s*/g,' ').replace(/时\s*(?=\d)/g,':').replace(/时/g,':00')
    .replace(/分\s*(?=\d)/g,':').replace(/[分秒]/g,'').trim().replace(/-$/,'');
  const monthWord=text.match(/[a-z]{3,9}/)?.[0];
  if(monthWord&&monthWord!=='am'&&monthWord!=='pm'){
    const month=TIME_MONTHS.findIndex(name=>monthWord===name||monthWord===name.slice(0,3)||monthWord==='sept'&&name==='september')+1;
    if(!month)throw invalid();
    const numbers=text.replace(monthWord,'').match(/\d+/g)??[];
    if(numbers.length>2||/[^\d\s,./-]/.test(text.replace(monthWord,'')))throw invalid();
    const year=numbers.find(value=>value.length===4),day=numbers.find(value=>value!==year);
    if(numbers.length===2&&(!year||!day))throw invalid();
    text=[year,timePad(month),day].filter(value=>value!==undefined).join('-');
  }
  const clock=text.match(/(?:^|[t\s])(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?\s*(am|pm|z)?$/);
  const dateText=(clock?text.slice(0,clock.index):text).trim();
  const calendar=dateText.match(/^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?$/);
  const partial=dateText.match(/^(\d{1,2})(?:[-/.](\d{1,2}))?$/);
  if(dateText&&!calendar&&!partial||!dateText&&!clock||clock&&dateText&&!(calendar?.[3]||partial?.[2]))throw invalid();
  const family=calendar?'calendar':partial?'partial':'clock';
  const year=calendar?Number(calendar[1]):2000;
  const month=Number(calendar?.[2]??partial?.[1]??1),day=Number(calendar?.[3]??partial?.[2]??1);
  let hour=Number(clock?.[1]??0);
  if(clock?.[5]==='am'||clock?.[5]==='pm'){
    if(hour<1||hour>12)throw invalid();
    hour=hour%12+(clock[5]==='pm'?12:0);
  }
  const minute=Number(clock?.[2]??0),second=Number(clock?.[3]??0),ms=Number((clock?.[4]??'').padEnd(3,'0'));
  const date=new Date(0);
  date.setUTCFullYear(year,month-1,day);date.setUTCHours(hour,minute,second,ms);
  if(year<1||month<1||month>12||day<1||day!==date.getUTCDate()||hour>23||minute>59||second>59)
    throw invalid();
  const precision=clock?(clock[4]?5:clock[3]?4:3):calendar?.[3]||partial?.[2]?2:calendar?.[2]||partial?1:0;
  const time=date.getTime();
  return {family,precision,time,label:formatSmoothTime(time,family,precision)};
}

function formatSmoothTime(time,family,precision){
  const date=new Date(time),year=date.getUTCFullYear();
  if(!Number.isFinite(year)||year<1||year>9999||family!=='calendar'&&year!==2000||
      family==='clock'&&(date.getUTCMonth()!==0||date.getUTCDate()!==1))
    throw Error('采样时间超出该时间格式可表示的范围，请核对刻度或补充已知日期');
  const parts=[timePad(year,4),timePad(date.getUTCMonth()+1),timePad(date.getUTCDate())];
  const clock=[timePad(date.getUTCHours()),timePad(date.getUTCMinutes()),
    timePad(date.getUTCSeconds())].slice(0,precision===3?2:3).join(':')+
    (precision===5?'.'+timePad(date.getUTCMilliseconds(),3):'');
  if(family==='clock')return clock;
  const prefix=parts.slice(family==='partial'?1:0,Math.min(precision+1,3)).join('-');
  return precision<3?prefix:prefix+'T'+clock+(family==='calendar'?'Z':'');
}

function smoothTimeProfile(cal){
  const [first,last]=(cal.timeLabels??[]).map(label=>label&&parseSmoothTime(label));
  if(!first||!last)throw Error('请填写两个时间刻度');
  if(first.family!==last.family)throw Error('两个刻度需使用相同的时间范围：含年日期、不含年日期或时刻');
  const span=Math.abs(first.time-last.time);
  const base=TIME_UNITS.findIndex(unit=>unit<=span/25);
  const anchor=Math.max(first.precision,last.precision);
  return {family:first.family,precision:Math.max(anchor,Math.min(2,base<0?5:base),
    anchor>=3?(base<0?5:base):0)};
}

// A shared X axis needs one precision decision, even when the layers are
// sampled independently. Keep the base layer first regardless of editor focus.
function smoothTimeProjection(p,curve){
  const axis=smoothTimeAxis(p),samples=[],series=new Map();
  // Independent points and area boundaries can coincide. Only refine precision
  // when different UTC positions collapse to the same display value.
  const strict=isSmoothLine(p);
  let family,profile;
  if(!strict&&p.axes[axis]?.calibrated&&p.axes[axis].timeLabels)
    family=smoothTimeProfile(p.axes[axis]).family;
  for(const row of curve?[...p.rows,...curve.rows]:p.rows){
    if(!present(row[axis]))continue;
    const parsed=parseSmoothTime(row[axis]);
    if(family&&family!==parsed.family)throw Error('同一个时间轴须统一使用含年日期、不含年日期或时刻');
    family=parsed.family;
    const measured=finite(row._smoothTime);
    if(measured){
      profile??=smoothTimeProfile(p.axes[axis]);
      if(profile.family!==family)throw Error('时间轴刻度与采样时间的格式范围不一致');
    }
    const entry={row,parsed,measured,time:measured?row._smoothTime:parsed.time};
    samples.push(entry);
    const key=strict?identity(row):axis;
    if(!series.has(key))series.set(key,[]);
    series.get(key).push(entry);
  }
  for(const path of series.values())path.sort((a,b)=>a.time-b.time);
  for(let precision=profile?.precision??5;precision<=5;precision++){
    for(const entry of samples){
      entry.label=entry.measured?formatSmoothTime(entry.time,family,precision):entry.parsed.label;
      entry.savedTime=entry.measured?parseSmoothTime(entry.label).time:entry.time;
    }
    if([...series.values()].every(path=>path.every((entry,i)=>{
      if(!i)return true;
      const previous=path[i-1];
      if(!strict&&entry.time===previous.time)return entry.savedTime===previous.savedTime;
      return entry.savedTime>previous.savedTime;
    })))
      return new Map(samples.map(entry=>[entry.row,entry]));
  }
  throw Error('同一系列的时间采样位置重合，请调整或删除重合的观测');
}

function refreshSmoothTime(p,curve){
  const axis=smoothTimeAxis(p);
  for(const [row,entry] of smoothTimeProjection(p,curve))row[axis]=entry.label;
}

// Only export copies lose their pixel-derived timestamps. This prevents
// downstream single-layer builders from coarsening the shared labels again.
function finalizeLayerTimes(base,curve){
  if(base.xType!=='temporal')return;
  refreshSmoothTime(base,curve);
  for(const layer of [base,curve])for(const row of layer.rows)delete row._smoothTime;
}

function syncEditorTimes(project){
  if(!smoothTimeAxis(project))return;
  try{
    if(isScatterLine(project)||isAreaLine(project))refreshSmoothTime(...pairedLayers(project));
    else refreshSmoothTime(project);
  }catch{
    // Projection is atomic. Keep incomplete inputs editable while validate()
    // reports incompatible dates or missing calibration in the issues panel.
  }
}

function measuredSmoothTime(project,axis,pixel){
  const cal=project.axes[axis],profile=smoothTimeProfile(cal);
  const time=Math.round(pixelToValue(pixel,cal));
  return {[axis]:formatSmoothTime(time,profile.family,profile.precision),_smoothTime:time};
}

function styleSmoothTimePreview(spec,axis){
  const def=spec.encoding[axis],rows=allTableRows(spec),times=rows.map(row=>parseSmoothTime(row[axis]));
  const precision=Math.max(...times.map(time=>time.precision)),family=times[0].family;
  rows.forEach((row,i)=>{row[axis]=times[i].time;});
  def.scale={...def.scale,type:'utc',nice:false};
  def.axis={...def.axis,format:TIME_FORMATS[family][precision]};
}


function validateTimeAxis(p,issue){
  const axis=smoothTimeAxis(p);
  if(!axis||isSmoothLine(p))return;
  if(p.xType==='temporal'&&p.yType==='temporal'||isArea(p)&&axis==='y')
    return issue('error','仅支持一条时间轴，面积图仅支持时间 X 轴');
  try{
    const times=smoothTimeProjection(p);
    if(times.size!==p.rows.length)issue('error','请填写每条记录的时间');
    return times;
  }catch(error){issue('error',error.message);}
}
