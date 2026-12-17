const violinLabels={lower:'下须',q1:'下四分位数',median:'中位数',q3:'上四分位数',upper:'上须',mean:'均值'};
function syncViolinForm(){
  $('violinGroup').hidden=!groupedViolin(p);
  if(violinGroupDraft?.owner!==p.violin)violinGroupDraft=null;
  $('violinCalibration').hidden=$('violinControls').hidden=!isViolin(p);
  if(!isViolin(p)){
    violinFormSource=null;
    if(tool.startsWith('violin-'))setTool('select');
    return;
  }
  $('addSeries').hidden=true;
  $('seriesList').querySelectorAll('button').forEach(b=>b.hidden=true);
  $('violinOrientation').value=horizontal()?'h':'v';
  $('violinLegendTitle').value=p.violin.legendTitle??'';
  $('tableNote').textContent='每行对应一个轮廓采样点。宽度以类别间距为单位，左 / 上为负，右 / 下为正。统计量在上方单独编辑。';
}
function violinMode(a){
  return splitViolin(p)?(a.series===p.series[0].key?'left':'right'):p.violin.mode;
}
// The two references are edited together. Until Apply, measurements keep using
// the saved frame, even when the active category changes.
const violinRefs=['First','Last'];
let violinFormSource,violinFormSignature;
function violinCategoryLabel(c){
  return c?`C${p.categoryObjects.indexOf(c)+1} ${scatterName(c.name)||'未命名'}`:'未选择';
}
function violinDraftAnchors(){
  return violinRefs.map(id=>({key:$('violin'+id+'Category').value,pixel:$('violin'+id+'Pixel').valueAsNumber}));
}
function violinReferenceLabel(i){
  if(p.categoryObjects.length===1)return i?'区间终点':'区间起点';
  const c=p.categoryObjects.find(c=>c.key===$('violin'+violinRefs[i]+'Category').value);
  return violinCategoryLabel(c)+' 的中心';
}
function updateViolinCalculation(){
  const refs=violinDraftAnchors(),[a,b]=refs,single=p.categoryObjects.length===1;
  const {d,intervals}=violinFrame(p,a.key,refs);
  const changed=refs.some((r,i)=>r.key!==p.violin.anchors[i]?.key||r.pixel!==p.violin.anchors[i]?.pixel);
  $('violinApplyCalibration').disabled=!d||!changed;
  $('violinCalculation').textContent=!p.categoryObjects.length?'请先填写类别':
    !single&&a.key===b.key?'请选择两个不同的参考类别':
    !finite(a.pixel)||!finite(b.pixel)?'请取点或手填两个像素位置':
    !d?'两个像素位置不能相同':
    (changed?'待应用 · ':'已应用 · ')+(single?`区间宽度 ${d.toFixed(2)} px`:
      `${Math.abs(b.pixel-a.pixel).toFixed(2)} px ÷ ${intervals} 格 = ${d.toFixed(2)} px / 格`);
}
function syncViolinCalibration(a){
  const v=p.violin,cats=p.categoryObjects,single=cats.length===1;
  const signature=JSON.stringify([v.horizontal,v.anchors,cats.map(c=>[c.key,c.name])]);
  const {center,d}=violinFrame(p,a.category);
  if(v!==violinFormSource||signature!==violinFormSignature){
    const axis=horizontal()?'Y':'X';
    const choices=cats.map(c=>[c.key,violinCategoryLabel(c)]);
    $('violinGuide').textContent=(single?'取该类别完整区间的两端，默认以中点为中心。':
      '选择两个参考类别，分别点取中心。可跨类别，切换测量对象不会更换参考类别。')+
      `读取原图 ${axis} 坐标。应用后重新计算已测轮廓宽度。`;
    violinRefs.forEach((id,i)=>{
      const el=$('violin'+id+'Category'),anchor=v.anchors[i];
      const valid=cats.some(c=>c.key===anchor?.key)&&(v.anchors.length<2||!v.anchors[0]||!v.anchors[1]||
        single===(v.anchors[0].key===v.anchors[1].key));
      options(el,choices,valid?anchor.key:cats.at(i?-1:0)?.key);
      el.disabled=single;
      $('violin'+id+'Label').textContent=single?(i?'区间终点':'区间起点'):`参考类别 ${i+1}`;
      $('violin'+id).textContent=single?(i?'取终点':'取起点'):`取中心 ${i+1}`;
      $('violin'+id).disabled=!cats.length;
      $('violin'+id+'Pixel').value=valid?anchor.pixel:'';
    });
    if(v!==violinFormSource)$('violinCalibration').open=!d;
    violinFormSource=v;violinFormSignature=signature;
  }
  const name=key=>violinCategoryLabel(cats.find(c=>c.key===key));
  const refNames=single?name(a.category)+' 完整区间':v.anchors.map(r=>r?name(r.key):'').join(' ↔ ');
  $('violinSpacing').textContent=d?`${refNames} · 间距 ${d.toFixed(2)} px`:'尚未校准';
  $('violinCorrectionLabel').textContent=name(a.category)+' 中心 px';
  $('violinCenter').value=v.centers[a.category]??'';
  $('violinCenter').placeholder=finite(center)?center.toFixed(2):'自动';
  $('violinCenter').disabled=$('violinAdjust').disabled=!d;
  $('violinReset').disabled=!finite(v.centers[a.category]);
  updateViolinCalculation();
}
function bindViolinCalibration(){
  for(const id of violinRefs){
    const input=$('violin'+id+'Pixel');
    $('violin'+id+'Category').onchange=()=>{
      input.value='';
      setTool('select');
    };
    input.oninput=input.onchange=()=>{updateViolinCalculation();draw();};
    $('violin'+id).onclick=()=>setTool('violin-'+id.toLowerCase());
  }
  $('violinApplyCalibration').onclick=()=>{
    const refs=violinDraftAnchors();
    if(!violinFrame(p,refs[0].key,refs).d)return;
    if(adjustViolinFrame(()=>{
      p.violin.anchors=refs;
      for(const ref of refs)delete p.violin.centers[ref.key];
    })){
      $('violinCalibration').open=false;
      setTool('point');
      canvas.focus({preventScroll:true});
    }
  };
  $('violinCancelCalibration').onclick=()=>{
    violinFormSignature=null;
    setTool('select');
  };
  $('violinAdjust').onclick=()=>setTool('violin-adjust');
  $('violinCalibration').ontoggle=()=>{
    if(!isViolin(p))return;
    if(!$('violinCalibration').open&&['violin-first','violin-last','violin-adjust'].includes(tool))setTool('select');
    else draw();
  };
}
let violinGroupDraft;
function violinSeriesLabel(s){
  return 'S'+(p.series.indexOf(s)+1)+' '+(scatterName(s.name)||'未命名');
}
function syncViolinGroup(a){
  const v=p.violin,select=$('violinGroupCategory'),cats=p.categoryObjects;
  const ready=!!violinFrame(p,a.category).d;
  const active=p.series.find(s=>s.key===a.series);
  const category=cats.find(c=>c.key===a.category);
  const draft=tool==='violin-group'&&violinGroupDraft?.owner===v?violinGroupDraft:null;
  const ref=v.groupFrame?.category;
  const source=ref??'';
  const selectedRef=select.dataset.source===source?select.value:source;
  options(select,cats.map(c=>[c.key,violinCategoryLabel(c)]),draft?.category??selectedRef);
  select.dataset.source=source;
  const next=draft&&p.series[Object.keys(draft.pixels).length];
  const progress=$('violinGroupProgress');
  progress.textContent=!ready?'请先应用类别间距校准':next?violinCategoryLabel(cats.find(c=>c.key===draft.category))+' · 请点取 '+violinSeriesLabel(next)+' 的中心':
    ref?'已应用 '+violinCategoryLabel(cats.find(c=>c.key===ref))+' 的组内偏移':'选系列齐全的类别，按列表顺序取中心，完成后自动应用到各类别';
  if(next)$('hint').textContent=progress.textContent;
  $('violinGroupStart').disabled=!ready;
  $('violinGroupStart').classList.toggle('active',!!draft);
  const input=$('violinSeriesCenter'),pos=violinSeriesCenter(p,a);
  $('violinSeriesLabel').textContent=violinCategoryLabel(category)+' · '+(active?violinSeriesLabel(active):'')+' 中心 px';
  input.value=v.seriesCenters?.[violinKey(a)]??'';
  input.placeholder=finite(pos)?pos.toFixed(2):'待标定';
  input.disabled=$('violinSeriesAdjust').disabled=!ready;
  $('violinSeriesReset').disabled=input.value==='';
  if(tool==='violin-series')$('hint').textContent='仅修正 '+$('violinSeriesLabel').textContent;
}
function correctViolinSeries(pixel){
  const key=violinKey(assist());
  return adjustViolinFrame(()=>{
    const centers=p.violin.seriesCenters??={};
    if(finite(pixel))centers[key]=pixel;
    else delete centers[key];
  });
}
function syncViolinAssist(a){
  const v=p.violin,s=violinStats(p,a);
  syncViolinCalibration(a);
  for(const id of ['categoryLock','sequenceLabel','unlockPoint'])$(id).hidden=true;
  $('violinMode').value=violinMode(a);
  $('violinMode').disabled=splitViolin(p);
  $('violinEnabled').checked=!!v.enabled;
  $('violinSummaryControls').hidden=!v.enabled;
  $('violinOffset').parentElement.hidden=!splitViolin(p)&&!(groupedViolin(p)&&!finite(violinSeriesCenter(p,a)));
  $('violinOffset').value=s?.center??'';
  const fields=s?.fields??[];
  $('violinFields').innerHTML=violinFields().map(f=>`<div><label class="check"><input type="checkbox" data-stat="${f}" ${fields.includes(f)?'checked':''}>${violinLabels[f]}</label>
    <input style="width:8em" aria-label="${violinLabels[f]}" inputmode="decimal" data-stat-value="${f}" value="${esc(s?.values[f]??'')}" ${fields.includes(f)?'':'disabled'}></div>`).join('');
  options($('violinField'),fields.map(f=>[f,violinLabels[f]]),fields.includes(a.violinField)?a.violinField:fields[0]);
  $('violinMeasure').disabled=!fields.length;
  const pending=violinPending(v,a);
  const hint=tool==='violin-stat'?`${violinCategoryLabel(p.categoryObjects.find(c=>c.key===a.category))} · 点击${violinLabels[$('violinField').value]??'已勾选的统计量'}`:
    tool==='violin-first'||tool==='violin-last'?'点击原图标定'+violinReferenceLabel(tool==='violin-first'?0:1):
    tool==='violin-adjust'?'点击原图修正'+$('violinCorrectionLabel').textContent:tool==='point'?
      (violinMode(a)==='both'?(pending?'点击另一侧，数值位置已锁定':'点击第一侧边界'):'连续点击轮廓边界'):'';
  if(hint)$('hint').textContent=hint+(tool==='point'?' · ← / → 切换类别':'');
  if(groupedViolin(p))syncViolinGroup(a);
  for(const [id,t] of Object.entries({First:'first',Last:'last',Adjust:'adjust',Measure:'stat',Trace:'trace'}))
    $('violin'+id).classList.toggle('active',tool===(t==='trace'?'point':'violin-'+t));
}
function violinTable(){
  const cols=['value','width_left','width_right'];
  $('tableHead').innerHTML='<tr><th>#</th><th>类别</th><th>系列</th><th>数值</th><th>左 / 上</th><th>右 / 下</th></tr>';
  const label=(list,key)=>{const i=list.findIndex(o=>o.key===key);return `${i+1} ${esc(scatterName(list[i].name))}`;};
  $('tableBody').innerHTML=p.rows.map((r,i)=>`<tr data-row="${i}" class="${i===selected?'selected':''}"><td>${i+1}</td>
    <td>${label(p.categoryObjects,categoryIdentity(r))}</td><td>${label(p.series,identity(r))}</td>
    ${cols.map(k=>`<td><input inputmode="decimal" data-i="${i}" data-key="${k}" value="${esc(r[k]??'')}"></td>`).join('')}</tr>`).join('');
  $('deleteRow').disabled=!p.rows[selected];
  $('countBadge').textContent=p.rows.length+' 个轮廓点';
  syncHistoryControls();
}
function violinNumber(raw,numericAxis){
  if(!raw.trim())return undefined;
  const percent=printedPercent(raw);
  if(percent!==null&&numericAxis){recordPercentScale(valueAxis(p),percent);return percent;}
  const n=Number(raw.replaceAll('−','-'));
  if(!finite(n))throw Error('请输入有效数值');
  return n;
}
function editViolinCell(input){
  const {i,key}=input.dataset;
  if(i===undefined)return;
  if(!change(()=>{
    const ev=p.evidence[i]??={};
    p.rows[i][key]=violinNumber(input.value,key==='value');
    (ev.manual??={})[key]=true;
  }))table();
}
function addViolinRow(data,ev){
  const a=assist();
  if(!a.category||!a.series)throw Error('请先选择类别和系列');
  selected=p.rows.length;selectedHandle='pixel';
  p.rows.push({_categoryKey:a.category,_seriesKey:a.series,...data});
  p.evidence[selected]=ev;
}
function updateViolinWidths(i){
  const ev=p.evidence[i],row=p.rows[i];
  if(!ev?.pixel||ev.manual?.width_left&&ev.manual?.width_right)return;
  const widths=violinWidths(p,categoryIdentity(row),ev,identity(row));
  for(const k of Object.keys(widths))if(!ev.manual?.[k])row[k]=widths[k];
}
function recalculateViolinWidths(){
  if(violinFrame(p,p.categoryObjects[0]?.key).d)p.rows.forEach((r,i)=>updateViolinWidths(i));
}
function adjustViolinFrame(fn){
  return calibrateChange(()=>{
    fn();
    recalculateViolinWidths();
  });
}
function recalculateViolin(){
  p.rows.forEach((r,i)=>{
    const ev=p.evidence?.[i];
    if(ev?.pixel&&!ev.manual?.value)r.value=boxValueAt(ev.pixel,p);
  });
  for(const s of Object.values(p.violin.stats))
    for(const [field,pt] of Object.entries(s.pixels))s.values[field]=boxValueAt(pt,p);
}
function editViolinHandle(i,kind,pt){
  calibrated();
  const ev=p.evidence[i],v=valueAxis(p);
  const next={...ev,[kind]:{...pt}};
  const other=kind==='pixel'?'second':'pixel';
  if(ev.second)next[other]={...ev[other],[v]:pt[v]};
  const value=boxValueAt(pt,p),widths=violinWidths(p,categoryIdentity(p.rows[i]),next,identity(p.rows[i]));
  delete next.manual;
  p.evidence[i]=next;
  Object.assign(p.rows[i],{value,...widths});
}
function violinPending(v,t){
  const key=violinKey(t);
  return v.pendingByTarget?.[key]??(v.pending?.key===key?v.pending.pixel:null);
}
function advanceViolinStat(a,field){
  const cats=p.categoryObjects,start=cats.findIndex(c=>c.key===a.category);
  for(let offset=0;offset<cats.length;offset++){
    const category=cats[(start+offset)%cats.length].key;
    const stats=violinStats(p,{category,series:a.series});
    if(!stats?.fields.length)continue;
    const {fields,values}=stats;
    const from=offset===0?fields.indexOf(field)+1:0;
    const next=fields.slice(from).concat(fields.slice(0,from)).find(k=>!finite(values[k]));
    if(!next)continue;
    if(offset)selected=-1;
    a.category=category;
    a.violinField=next;
    return true;
  }
  return false;
}
function violinPointer(pt){
  const a=assist(),v=p.violin,w=otherAxis(valueAxis(p)),key=violinKey(a);
  if(!a.category)throw Error('请先选择类别');
  if(tool==='violin-first'||tool==='violin-last'){
    const id=tool==='violin-first'?'First':'Last';
    $('violin'+id+'Pixel').value=pt[w];
    setTool('select');
    return;
  }
  if(tool==='violin-group'){
    const draft=violinGroupDraft;
    if(draft?.owner!==v||!groupedViolin(p))return setTool('select');
    const series=p.series[Object.keys(draft.pixels).length];
    if(!series)return setTool('select');
    draft.pixels[series.key]=pt[w];
    if(Object.keys(draft.pixels).length===p.series.length){
      adjustViolinFrame(()=>v.groupFrame={category:draft.category,pixels:draft.pixels});
      setTool('point');
    }else{syncViolinGroup(a);draw();}
    return;
  }
  if(tool==='violin-series'){
    if(correctViolinSeries(pt[w]))setTool('point');
    return;
  }
  if(tool==='violin-adjust'){
    if(adjustViolinFrame(()=>v.centers[a.category]=pt[w]))setTool('point');
    return;
  }
  calibrated();
  if(tool==='violin-stat'){
    const f=$('violinField').value;
    if(!v.enabled||!f)throw Error('请先勾选统计字段');
    let next;
    if(change(()=>{
      const s=violinStats(p,a);
      s.values[f]=boxValueAt(pt,p);s.pixels[f]=pt;
      next=advanceViolinStat(a,f);
    })&&!next){
      setTool('select');
      toast('当前系列已勾选的统计量全部标注完成');
    }
    return;
  }
  const mode=violinMode(a);
  change(()=>{
    if(!violinFrame(p,a.category).d)throw Error('请先标定类别间距');
    const ev={pixel:pt,mode,source:'pixel_measurement'};
    if(mode==='both'){
      const first=violinPending(v,a);
      if(!first){
        boxValueAt(pt,p);
        (v.pendingByTarget??={})[key]=pt;return;
      }
      ev.pixel=first;
      ev.second={...ev.pixel,[w]:pt[w]};
    }
    if(v.pending?.key===key)delete v.pending;
    if(v.pendingByTarget)delete v.pendingByTarget[key];
    addViolinRow({value:boxValueAt(ev.pixel,p),...violinWidths(p,a.category,ev,a.series)},ev);
  });
}
function drawViolin(mark){
  const a=assist(),v=valueAxis(p),w=otherAxis(v);
  drawCalibrationPoints(v,mark);
  ctx.save();
  ctx.setLineDash([4/zoom,4/zoom]);ctx.lineWidth=1/zoom;
  const guide=(axis,pos,strong)=>{
    ctx.strokeStyle=strong?'#e8590c':'#64748b';
    ctx.beginPath();
    if(axis==='x'){ctx.moveTo(pos,0);ctx.lineTo(pos,image.height);}
    else{ctx.moveTo(0,pos);ctx.lineTo(image.width,pos);}
    ctx.stroke();
  };
  for(const c of p.categoryObjects){
    const {center}=violinFrame(p,c.key);
    if(finite(center))guide(w,center,c.key===a.category);
  }
  if(groupedViolin(p)){
    const pos=violinSeriesCenter(p,a);
    if(finite(pos))guide(w,pos,true);
    if(tool==='violin-group'&&violinGroupDraft?.owner===p.violin)
      for(const x of Object.values(violinGroupDraft.pixels))guide(w,x,true);
  }
  if($('violinCalibration').open){
    const refs=violinDraftAnchors();
    ctx.setLineDash([]);
    ctx.font=`${12/zoom}px sans-serif`;
    refs.forEach(({key,pixel},i)=>{
      if(!finite(pixel))return;
      const index=p.categoryObjects.findIndex(c=>c.key===key);
      guide(w,pixel,true);
      if(!showAnnotationLabels())return;
      const label=p.categoryObjects.length===1?(i?'终点':'起点'):`C${index+1}`;
      ctx.fillStyle='#9f4110';
      ctx.fillText(label,w==='x'?Math.max(0,Math.min(pixel+4/zoom,image.width-ctx.measureText(label).width)):6/zoom,
        w==='x'?(17+i*16)/zoom:Math.max(14/zoom,pixel-4/zoom));
    });
  }
  const pending=violinPending(p.violin,a);
  if(pending)guide(v,pending[v],true);
  ctx.restore();
  if(pending)mark(pending,'#e8590c','1');
  for(const [i,r] of p.rows.entries()){
    const ev=p.evidence?.[i];
    if(!ev?.pixel)continue;
    const color=i===selected?'#e8590c':p.series.find(s=>s.key===identity(r))?.color;
    mark(ev.pixel,color,String(i+1));
    if(ev.second)mark(ev.second,color,'');
    else if(ev.mode==='symmetric'){
      const center=violinSeriesCenter(p,violinTarget(r));
      if(!finite(center))continue;
      mark({...ev.pixel,[w]:2*center-ev.pixel[w]},color,'',true);
    }
  }
  const s=violinStats(p,a);
  if(p.violin.enabled&&s)for(const f of s.fields)if(s.pixels[f])mark(s.pixels[f],'#008b7e',statPointLabels[f]);
  drawGuides();
}
function bindViolinTools(){
  const current=()=>violinStats(p,assist(),true);
  $('violinOrientation').onchange=e=>change(()=>{
    const v=p.violin,axis=valueAxis(p);
    v.horizontal=e.target.value==='h';
    if(valueAxis(p)===axis)return;
    // Transpose existing evidence along with its calibration.
    [p.xTitle,p.yTitle]=[p.yTitle,p.xTitle];
    for(const map of [p.axes,p.percentLabels,p.percentGuides])if(map)[map.x,map.y]=[map.y,map.x];
    const transpose=pt=>{if(pt)[pt.x,pt.y]=[pt.y,pt.x];};
    for(const ax of Object.values(p.axes)){transpose(ax.point1);transpose(ax.point2);}
    for(const ev of p.evidence){transpose(ev?.pixel);transpose(ev?.second);}
    for(const s of Object.values(v.stats))Object.values(s.pixels).forEach(transpose);
    delete v.pending;delete v.pendingByTarget;
  },{form:true});
  $('violinLegendTitle').onchange=e=>change(()=>p.violin.legendTitle=e.target.value);
  $('violinMode').onchange=e=>{change(()=>{p.violin.mode=e.target.value;delete p.violin.pending;delete p.violin.pendingByTarget;});setTool('point');};
  bindViolinCalibration();
  $('violinGroupCategory').onchange=()=>setTool('select');
  $('violinGroupStart').onclick=()=>{
    violinGroupDraft={owner:p.violin,category:$('violinGroupCategory').value,pixels:{}};
    setTool('violin-group');
  };
  $('violinSeriesCenter').onchange=e=>correctViolinSeries(e.target.valueAsNumber);
  $('violinSeriesAdjust').onclick=()=>setTool('violin-series');
  $('violinSeriesReset').onclick=()=>correctViolinSeries();
  $('violinTrace').onclick=()=>{
    if(!violinFrame(p,assist().category).d){
      $('violinCalibration').open=true;
      toast('请先在类别中心校准中取点并应用校准');return;
    }
    setTool('point');
    canvas.focus({preventScroll:true});
  };
  $('violinMeasure').onclick=()=>{
    advanceViolinStat(assist());
    setTool('violin-stat');
  };
  $('violinCenter').onchange=e=>adjustViolinFrame(()=>{
    if(e.target.value==='')delete p.violin.centers[assist().category];
    else p.violin.centers[assist().category]=e.target.valueAsNumber;
  });
  $('violinReset').onclick=()=>adjustViolinFrame(()=>delete p.violin.centers[assist().category]);
  $('violinEnabled').onchange=e=>{
    change(()=>p.violin.enabled=e.target.checked);
    if(!p.violin.enabled&&tool==='violin-stat')setTool('select');
  };
  $('violinOffset').onchange=e=>change(()=>current().center=violinNumber(e.target.value,false));
  $('violinField').onchange=e=>{assist().violinField=e.target.value;setTool('violin-stat');};
  $('violinFields').onchange=e=>{
    const input=e.target,{stat,statValue}=input.dataset;
    if(!change(()=>{
      const s=current();
      if(stat)s.fields=violinFields().filter(k=>k===stat?input.checked:s.fields.includes(k));
      else if(statValue){
        s.values[statValue]=violinNumber(input.value,true);
        delete s.pixels[statValue];
      }
    }))syncAssist();
  };
  $('violinFive').onclick=()=>change(()=>{current().fields=[...BOX_FIELDS];assist().violinField='lower';});
  $('violinClear').onclick=()=>change(()=>current().fields=[]);
  $('violinApply').onclick=()=>change(()=>{
    const fields=current().fields;
    for(const t of targetPairs())violinStats(p,t,true).fields=[...fields];
  });
}
