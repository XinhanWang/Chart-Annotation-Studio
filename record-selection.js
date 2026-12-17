// Selection belongs to the rendered table, never to the saved project.
// Keep row references so a reorder cannot transfer a check to another record.
let checkedRecords=new Set(),recordBoxes=[],lastRecordCheck=null;

function updateRecordButtons(){
  const count=checkedRecords.size,total=recordBoxes.length,all=$('selectAllRecords');
  all.disabled=!total;
  all.checked=total>0&&count===total;
  all.indeterminate=count>0&&count<total;
  $('recordSelectionCount').textContent=`已选 ${count} / ${total} ${isHeatmap(p)?'格':'条'}`;
  $('deleteCheckedRecords').disabled=!count;
  $('deleteAllRecords').disabled=!total;
}

function syncRecordSelection(){
  const body=$('tableBody'),keep=new Set();
  recordBoxes=[];
  function attach(cell,row,label){
    let box=cell.querySelector('input.record-check');
    if(!row){
      box?.remove();
      cell.classList.remove('record-checked','record-cell');
      return;
    }
    if(!box){
      box=document.createElement('input');
      box.type='checkbox';
      box.className='record-check';
      cell.prepend(box);
    }
    box.setAttribute('aria-label','选择'+label);
    box.dataset.recordCheck=recordBoxes.length;
    box.checked=checkedRecords.has(row);
    if(box.checked)keep.add(row);
    cell.classList.add('record-cell');
    cell.classList.toggle('record-checked',box.checked);
    recordBoxes.push({box,row});
  }
  if(isHeatmap(p)){
    const records=heatmapRecords(p);
    for(const input of body.querySelectorAll('[data-heatmap-cell]')){
      const cell=heatmapCell(+input.dataset.heatmapCell);
      if(cell)attach(input.parentElement,records.get(heatmapCellKey(cell.x,cell.y))?.row,
        `第 ${cell.row+1} 行第 ${cell.column+1} 列`);
    }
  }else{
    for(const tr of body.rows){
      const row=p.rows[tr.dataset.row];
      // An unfilled fixed slot is not an observation.
      const blank=isMultiRingPie(p)&&row&&!row._pieAbsent&&!finite(row.value);
      attach(tr.cells[0],blank?null:row,`第 ${tr.sectionRowIndex+1} 行`);
    }
  }
  checkedRecords=keep;
  if(!keep.has(lastRecordCheck))lastRecordCheck=null;
  updateRecordButtons();
}

function checkRecord({box,row},checked){
  box.checked=checked;
  box.parentElement.classList.toggle('record-checked',checked);
  if(checked)checkedRecords.add(row);
  else checkedRecords.delete(row);
}

function deleteTableRecords(all=false){
  const remove=all?new Set(recordBoxes.map(item=>item.row)):new Set(checkedRecords);
  if(!remove.size)return;
  const scope=isMultiRingPie(p)?`当前环「${activePieRing(p).name}」`:p.layerPeer?'当前图层':'当前表格';
  const count=remove.size+(isHeatmap(p)?' 个单元格':' 条记录');
  const stopRun=!!activeHistogramRun();
  const note=stopRun?'\n删除会结束当前分箱测量流程。':'';
  if(!confirm(`确定删除${scope}中${all?'全部':'勾选的'} ${count}？${note}\n可用「撤销取点」恢复。`))return;
  const ok=change(()=>{
    if(isMultiRingPie(p)){
      // Every ring must retain exactly one slot per shared category.
      p.rows.forEach((row,i)=>{
        if(!remove.has(row))return;
        row.value=null;
        delete row._pieAbsent;
        delete row._pieFraction;
        clearMeasuredField(row,'value');
        (p.evidence??=[])[i]={role:'transcribed',source:'manual_entry'};
      });
    }else{
      const categories=new Set([...remove].map(categoryIdentity));
      const keep=p.rows.flatMap((row,i)=>remove.has(row)?[]:[i]);
      p.rows=keep.map(i=>p.rows[i]);
      if(p.evidence)p.evidence=keep.map(i=>p.evidence[i]);
      if(isRadar(p))recalculateRadar(p);
      if(isMosaic(p)){
        for(const category of categories)keepMosaicSecondaryCapture(category);
        recalculateMosaic(p);
      }
      if(isHistogram(p)){
        delete p.histogramRun;
        syncHistogramBoundaries(p);
      }
      if(isStack(p)){
        pendingStart=null;
        delete assist().percentStackEndpoint;
        delete assist().stackPendingEnd;
        if(extendedStack(p)){
          const retained=new Set(p.rows.map(categoryIdentity));
          for(const key of categories)if(!retained.has(key))delete p.stackEntry.geometry[key];
          if(categories.has(p.stackEntry.draft?.category))p.stackEntry.draft=null;
        }
      }
      if(smoothTimeAxis(p))refreshSmoothTime(p);
    }
    selected=-1;
    selectedHandle='pixel';
    hover=null;
  },{form:true});
  if(!ok)return;
  const stopSample=isBubble(p)&&bubbleColorCapture?.target==='sample';
  if(stopSample)bubbleColorCapture=null;
  if(stopRun||stopSample)setTool('select');
  toast(`已删除 ${count}，可撤销`);
}

function bindRecordSelection(){
  $('selectAllRecords').onchange=e=>{
    for(const item of recordBoxes)checkRecord(item,e.target.checked);
    lastRecordCheck=null;
    updateRecordButtons();
  };
  // Existing grid change handlers are for measurement inputs only.
  $('tableBody').addEventListener('change',e=>{
    if(e.target.matches('.record-check'))e.stopImmediatePropagation();
  },true);
  $('dataTable').closest('.table-section').addEventListener('keydown',e=>{
    if(e.key==='Delete'&&e.target.matches('.record-check,#selectAllRecords')&&checkedRecords.size){
      e.preventDefault();
      deleteTableRecords();
    }
  });
  $('tableBody').addEventListener('click',e=>{
    const index=e.target.dataset.recordCheck;
    if(index===undefined)return;
    e.stopImmediatePropagation();
    const item=recordBoxes[index],checked=e.target.checked;
    const start=e.shiftKey?recordBoxes.findIndex(entry=>entry.row===lastRecordCheck):-1;
    if(start<0)checkRecord(item,checked);
    else for(let i=Math.min(start,+index);i<=Math.max(start,+index);i++)checkRecord(recordBoxes[i],checked);
    lastRecordCheck=item.row;
    updateRecordButtons();
  },true);
  $('deleteCheckedRecords').onclick=()=>deleteTableRecords();
  $('deleteAllRecords').onclick=()=>deleteTableRecords(true);
}
