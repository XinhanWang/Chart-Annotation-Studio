// Both import paths reconstruct scientific data, without claiming pixel evidence.
const parseGTJSON=text=>JSON.parse(text.replace(/^\uFEFF/,''));
function projectFromGT(spec,previous){
  const next=editorProject(importSpec(spec,chartKind(previous)));
  next.errorBars=hasErrors(next);
  keepOtherAreaMode(previous,next);
  keepOtherLineModes(previous,next);
  next.evidence=isMosaic(next)?[]:next.rows.map(row=>({
    role:'transcribed',source:'imported_gt',
    ...(extendedStack(next)&&finite(row.absolute_value)?{absoluteOverride:true}:{}),
    ...(isPercentStack(next)||extendedStack(next)?{valueOverride:true}:{})
  }));
  next.reviewed=false;
  for(const axis of Object.values(next.axes))axis.calibrated=false;
  return next;
}

// Read JSON members only. Studio exports stored ZIPs. Browser-native inflation
// also allows a normal re-compressed folder without loading any external library.
async function gtZipFiles(file){
  const tail=new DataView(await file.slice(Math.max(0,file.size-65557)).arrayBuffer());
  let end=tail.byteLength-22;
  while(end>=0&&(tail.getUint32(end,true)!==0x06054b50||end+22+tail.getUint16(end+20,true)!==tail.byteLength))end--;
  if(end<0)throw Error('ZIP 目录缺失');
  const count=tail.getUint16(end+10,true),size=tail.getUint32(end+12,true),start=tail.getUint32(end+16,true);
  if(tail.getUint32(end+4,true)||size>32*1024*1024||start+size>file.size)throw Error('不支持分卷、ZIP64 或过大的 ZIP 目录');
  const dir=new DataView(await file.slice(start,start+size).arrayBuffer());
  const decoder=new TextDecoder('utf-8',{fatal:true}),files=[];
  let offset=0,total=0;
  for(let i=0;i<count;i++){
    if(dir.getUint32(offset,true)!==0x02014b50)throw Error('ZIP 目录无效');
    const u16=n=>dir.getUint16(offset+n,true),u32=n=>dir.getUint32(offset+n,true);
    const flags=u16(8),method=u16(10),crc=u32(16),compressed=u32(20),length=u32(24),at=u32(42);
    const name=decoder.decode(new Uint8Array(dir.buffer,offset+46,u16(28)));
    offset+=46+u16(28)+u16(30)+u16(32);
    if(!isGTFile(name))continue;
    total+=length;
    if(total>256*1024*1024)throw Error('ZIP 中 JSON 总大小超过 256 MB，请分批导入');
    files.push({name,async text(){
      if(flags&1||![0,8].includes(method))throw Error('不支持加密或此压缩方式');
      const header=new DataView(await file.slice(at,at+30).arrayBuffer());
      const pos=at+30+header.getUint16(26,true)+header.getUint16(28,true);
      if(header.getUint32(0,true)!==0x04034b50||pos+compressed>start)throw Error('ZIP 条目无效');
      const blob=file.slice(pos,pos+compressed);
      let bytes;
      if(method===0){
        if(compressed!==length)throw Error('ZIP 文件长度错误');
        bytes=new Uint8Array(await blob.arrayBuffer());
      }else{
        const stream=blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const reader=stream.getReader();
        bytes=new Uint8Array(length);
        let n=0;
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          if(n+value.length>length){await reader.cancel();throw Error('ZIP 解压长度错误');}
          bytes.set(value,n);n+=value.length;
        }
        if(n!==length)throw Error('ZIP 文件不完整');
      }
      if(crc32(bytes)!==crc)throw Error('ZIP 校验失败');
      return decoder.decode(bytes);
    }});
  }
  return files;
}
const isGTFile=name=>/\.json$/i.test(name)&&!/(^|\/)(__MACOSX\/|\._)/i.test(name);
const gtPath=name=>aiNormalizeImageName(name).replace(/^(\.\/)+/,'');
const gtStem=name=>gtPath(name).replace(/(?:\.gt)?\.json$/i,'');
function gtLookup(items){
  const paths=new Map(),ids=new Map();
  function add(path,item){
    if(!paths.has(path))paths.set(path,new Set());
    paths.get(path).add(item);
  }
  for(const item of items){
    ids.set(item.id,item);
    const path=gtPath(item.name);
    for(const key of [path,path.replace(/\.[^/.]+$/,''),gtStem(safeExportName(item.name))]){
      const parts=key.split('/');
      for(let i=0;i<parts.length;i++)add(parts.slice(i).join('/'),item);
    }
  }
  return (name,record)=>{
    // An export manifest disambiguates names like chart.gt.json and chart-2.gt.json.
    if(record&&ids.has(record.id)&&gtPath(ids.get(record.id).name)===gtPath(record.image))return ids.get(record.id);
    const parts=(record?gtPath(record.image):gtStem(name)).split('/');
    for(let i=0;i<parts.length;i++){
      const matches=paths.get(parts.slice(i).join('/'));
      if(!matches)continue;
      if(matches.size!==1)throw Error('同名图片，请提供包含相对路径的文件夹或原始导出 ZIP');
      return matches.values().next().value;
    }
    throw Error('当前项目未匹配到图片');
  };
}

// Reuse the AI batch envelope, but send only the Compact GT to importSpec.
// Standalone Vega-Lite files still use their file name or ZIP manifest.
function gtBatchItems(payload){
  if(!payload||typeof payload!=='object')throw Error('GT JSON 应为对象或数组');
  if(payload.data||payload.mark||payload.layer)return null;
  if(Array.isArray(payload)||payload.items||Array.isArray(payload.results))
    return normalizeAiBatchPayload(payload);
  if(payload.gt||payload.spec)return [payload];
  const keys=Object.keys(payload);
  if(keys.length&&keys.every(key=>/\.(png|jpe?g|webp)$/i.test(key)))
    return normalizeAiBatchPayload({items:payload});
  return null;
}

async function planGTImport(files,items){
  const plan=[],lookup=gtLookup(items),byTarget=new Map();
  function add(name,spec,record){
    const result={name};
    plan.push(result);
    try{
      const target=lookup(name,record);
      result.target=target;
      if(byTarget.has(target)){
        const reason='多个 GT 指向同一张图，已全部跳过';
        byTarget.get(target).error=reason;
        throw Error(reason);
      }
      byTarget.set(target,result);
      const old=editorProject(target.project);
      result.existing=old.reviewed||hasRows(old)||old.aiPreannotation||
        Object.values(old.axes).some(axis=>axis.calibrated)||
        Object.values(old.areaLineModes??{}).some(mode=>hasRows(mode));
      const next=projectFromGT(spec,clone(old));
      makeSpec(next); // Exercise the same model validation and export path before replacement.
      result.next=storedProject(next);
    }catch(err){result.error=err.message;}
  }
  async function collect(entries,prefix){
    const manifest=new Map();
    for(const entry of entries.filter(e=>aiBaseName(e.name)==='export-report.json')){
      const report=parseGTJSON(await entry.text());
      const root=gtPath(entry.name).slice(0,-'export-report.json'.length);
      for(const row of report.images??[]){
        if(row.file&&row.image)manifest.set(root+gtPath(row.file),row);
      }
    }
    for(const entry of entries){
      if(aiBaseName(entry.name)==='export-report.json')continue;
      const name=prefix+entry.name;
      try{
        const payload=parseGTJSON(await entry.text()),batch=gtBatchItems(payload);
        if(!batch){
          add(name,payload,manifest.get(gtPath(entry.name)));
          continue;
        }
        if(!batch.length)throw Error('汇总 JSON 没有记录');
        for(const [index,item] of batch.entries()){
          const source=name+' #'+(index+1);
          const {image,image_name,file,filename,gt,spec,...inline}=item??{};
          const path=image||image_name||file||filename;
          if(typeof path!=='string'||!path.trim()){
            plan.push({name:source,error:'缺少图片名称 image'});
            continue;
          }
          add(source+' '+path,gt??spec??inline,{image:path});
        }
      }catch(err){plan.push({name,error:err.message});}
    }
  }
  const json=[];
  for(const file of files){
    if(/\.zip$/i.test(file.name)){
      try{await collect(await gtZipFiles(file),file.name+'/');}
      catch(err){plan.push({name:file.name,error:err.message});}
    }else if(isGTFile(file.name)){
      json.push({name:file.webkitRelativePath||file.name,text:()=>file.text()});
    }
  }
  await collect(json,'');
  return plan;
}

function bindBatchGT(){
  const dialog=$('batchGTDialog'),summary=$('batchGTSummary'),report=$('batchGTReport');
  const overwrite=$('batchGTOverwrite'),apply=$('applyBatchGT');
  const pickers=[$('pickBatchGT'),$('pickGTFolder')];
  let plan=[],generation=0;
  function showPlan(done=false){
    const ready=plan.filter(row=>!row.error&&(!row.existing||overwrite.checked));
    const failed=plan.filter(row=>row.error).length,kept=plan.length-ready.length-failed;
    summary.textContent=plan.length?
      (done?'已导入 ':'可导入 ')+ready.length+' 张 · 保留已有标注 '+kept+' 张 · 未匹配、冲突或失败 '+failed+' 项':
      '未找到 GT JSON 文件';
    report.hidden=!plan.length;
    report.textContent=plan.map(row=>{
      const label=row.error?'跳过':row.existing&&!overwrite.checked?'保留':done?'已导入':row.existing?'将覆盖':'新增';
      return label+' · '+row.name+(row.target?' → '+row.target.name:'')+(row.error?' · '+row.error:'');
    }).join('\n');
    apply.disabled=done||!ready.length;
    return ready;
  }
  $('importBatchGT').onclick=()=>{
    stash();
    const items=visibleQueue();
    if(!items.length)return toast('请先在当前项目添加原图');
    summary.textContent='当前项目 · '+projectName()+'（'+items.length+' 张）';
    report.hidden=true;apply.disabled=true;overwrite.checked=false;overwrite.disabled=true;
    dialog.showModal();
  };
  dialog.onclose=()=>{generation++;plan=[];report.textContent='';};
  $('closeBatchGT').onclick=()=>dialog.close();
  overwrite.onchange=()=>showPlan();
  for(const [index,id] of ['batchGTInput','gtFolderInput'].entries()){
    pickers[index].onclick=()=>$(id).click();
    $(id).onchange=async event=>{
      const files=Array.from(event.target.files);
      event.target.value='';
      if(!files.length)return;
      const request=++generation;
      plan=[];report.hidden=true;overwrite.checked=false;overwrite.disabled=apply.disabled=true;
      summary.textContent='正在读取并检查 GT…';
      try{
        const results=await planGTImport(files,visibleQueue());
        if(generation!==request)return;
        plan=results;
        overwrite.disabled=!plan.some(row=>row.existing&&!row.error);
        showPlan();
      }catch(err){if(generation===request)summary.textContent='读取失败 · '+err.message;}
    };
  }
  apply.onclick=()=>{
    const ready=showPlan();
    if(!ready.length)return;
    const targets=new Set(visibleQueue());
    if(ready.some(row=>!targets.has(row.target)))return toast('项目已改变，请重新选择文件');
    const active=ready.find(row=>row.target.id===activeId);
    const current=active&&restoreHistogramBins(ensureIdentities(editorProject(clone(active.next))));
    for(const row of ready)row.target.project=row.next;
    if(current){
      p=current;
      selected=-1;selectedHandle='pixel';hover=null;pendingStart=null;
      clearAnnotationHistory();discardPendingDataCapture();
      setTool('select');refresh(true);
    }else {queueUI();scheduleDraftSave();}
    overwrite.disabled=true;
    showPlan(true);
    plan=[];
  };
}
