import {runInPage} from './browser-runner.mjs';

async function waterfalls(){
  const get=id=>document.getElementById(id),state=()=>chartStudio.snapshot(),project=()=>state().project;
  const check=(ok,label)=>{if(!ok)throw Error(label+' · '+get('issues').textContent+' · '+get('toast').textContent);};
  const equal=(actual,expected,label)=>check(JSON.stringify(actual)===JSON.stringify(expected),label+' '+JSON.stringify(actual));
  const edit=(input,value)=>{
    input.value=value;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const cell=(index,field)=>get('tableBody').rows[index].querySelector(`[data-wf="${field}"]`);
  const fill=text=>{get('waterfallValues').value=text;get('applyWaterfall').click();};
  const upload=async(id,object)=>{
    const transfer=new DataTransfer(),input=get(id);
    transfer.items.add(new File([JSON.stringify(object)],'waterfall.json',{type:'application/json'}));
    input.files=transfer.files;
    await input.onchange({target:input});
  };
  const render=async()=>{
    await new Promise(resolve=>setTimeout(resolve,310));
    check(state().renderOk&&get('preview').querySelector('svg'),get('renderState').textContent);
    return state().lastSpec;
  };
  const start=kind=>{
    if(get('family').value!=='bar')edit(get('family'),'bar');
    edit(get('kind'),kind);
    equal(project().kind,kind,'subtype');
  };
  const point=(left,top)=>{
    const canvas=get('canvas'),rect=canvas.getBoundingClientRect(),size=state().imageSize;
    for(const type of ['pointerdown','pointerup'])canvas.dispatchEvent(new PointerEvent(type,{
      bubbles:true,pointerId:1,clientX:rect.left+left*rect.width/size.width,clientY:rect.top+top*rect.height/size.height
    }));
  };
  window.confirm=()=>true;
  const files=[];
  URL.createObjectURL=blob=>{files.push(blob);return 'blob:stub';};
  HTMLAnchorElement.prototype.click=()=>{};
  for(const direction of ['v','h']){
    const axis=direction==='v'?'y':'x',cat=axis==='x'?'y':'x';
    start(`bar${direction}_waterfall_1`);
    get('categories').value='开始\n重复\n小计\n\n重复';get('applyCategoryNames').click();
    edit(cell(2,'role'),'total');edit(cell(4,'role'),'change');
    fill('1.2345\n-2.5\n-1.27\n0\n2');
    const spec=await render();
    equal(spec.encoding[cat],{field:'category_id',type:'nominal',sort:null},'position axis');
    equal([spec.encoding[axis].field,spec.encoding[axis+'2'].field],['end','start'],'range axis');
    equal(spec.data.values.map(row=>[row.category_id,row.value,row.start,row.end,row.role]),[
      ['C1',1.2345,0,1.2345,'total'],['C2',-2.5,1.2345,-1.27,'change'],['C3',-1.27,0,-1.27,'total'],
      ['C4',0,-1.27,-1.27,'change'],['C5',2,-1.27,0.73,'change']],'manual path');
    equal(spec.data.values[3].category,'null','unnamed');
    check(get('issues').textContent.includes('舍入'),'subtotal warning');
    await upload('specInput',spec);equal(await render(),spec,'ordinary roundtrip');
    start(`bar${direction}_waterfall_stack`);
    get('waterfallCount').value=3;get('resizeWaterfall').click();
    get('seriesNames').value='A\nA\nB';get('applySeriesNames').click();
    get('categories').value='初始\n增\n减\n总';get('applyCategoryNames').click();
    cell(2,'missing').click();cell(7,'split').click();
    fill('100 40 0 -10 -8 -2 50 30 40');
    const arrow=key=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    cell(1,'value').focus();
    arrow('ArrowDown');
    check(document.activeElement===cell(3,'value')&&state().selected===3,'skip missing segment');
    arrow('ArrowUp');
    check(document.activeElement===cell(1,'value')&&document.activeElement.selectionEnd===2,'select previous value');
    arrow('ArrowUp');arrow('ArrowUp');
    check(document.activeElement===cell(0,'value'),'stop at first row');
    const stacked=await render(),rows=stacked.data.values;
    check(!stacked.layer&&!stacked.transform&&!stacked.usermeta.chartType&&!stacked.encoding[axis].stack,'native only');
    equal(stacked.encoding.color.field,'series_id','duplicate series');
    equal(stacked.encoding.color.legend.values,['S1','S2','S3'],'no synthetic legend entry');
    equal(rows.length,9,'missing excluded');
    check(!rows.some(row=>row.category_id)&&!rows[0].series&&!rows[0].stack_order,'position and standalone total');
    equal(rows.slice(1).map(row=>[row.value,row.start,row.end,row.stack_order]),[
      [40,100,140,1],[0,140,140,2],[-10,140,130,1],[-8,130,122,2],[-2,122,120,3],
      [50,0,50,1],[30,50,80,2],[40,80,120,3]],'directed segments');
    const view=new vega.View(vega.parse(vegaLite.compile(stacked).spec),{renderer:'none'});
    const svg=await view.toSVG();view.finalize();
    equal((svg.match(/aria-roledescription="bar"/g)??[]).length,9,'native bars');
    check(!svg.includes('>undefined<'),'native legend');
    await upload('specInput',stacked);equal(await render(),stacked,'stacked roundtrip');
    get('tableBody').rows[4].querySelector('[data-wf-move="1"]').click();
    equal((await render()).data.values.slice(3,6).map(row=>row.value),[-8,-10,-2],'segment reorder');
    get('undo').click();equal(await render(),stacked,'undo reorder');
    get('reviewed').click();await get('exportTables').onclick();
    const zip=await files.at(-1).text();
    check(zip.includes('.csv')&&zip.includes('.md')&&zip.includes('role')&&!zip.includes('start')&&!zip.includes('end'),'table projection '+zip.slice(0,170));
    await get('exportGT').onclick();equal(JSON.parse(await files.at(-1).text()).data,stacked.data,'single export');
    await get('batchExport').onclick();check((await files.at(-1).text()).includes('"stack_order"'),'batch export');
    edit(cell(4,'value'),'10');await new Promise(resolve=>setTimeout(resolve,250));
    check(!state().renderOk&&get('issues').textContent.includes('正负混合'),'mixed signs rejected');
    const column=name=>project().rows.filter(row=>row.category===name);
    const first=name=>project().rows.findIndex(row=>row.category===name);
    const action=(name,op)=>get('tableBody').rows[first(name)].querySelector(`[data-wf-action="${op}"]`).click();
    const amounts=name=>column(name).map(row=>row.missing?null:row.value);
    start(`bar${direction}_waterfall_1`);
    start(`bar${direction}_waterfall_stack`);
    get('seriesNames').value='High End\nMid Range\nLow End\nServices';get('applySeriesNames').click();
    get('categories').value='Widget\nGridget\nGroms\nBonuses\nTotal products\nServices\nGrand total';
    get('applyCategoryNames').click();
    const subtotal='Total products',last='Grand total';
    edit(cell(first(subtotal),'role'),'total');
    for(const name of ['Widget',subtotal,last])cell(first(name),'split').click();
    for(const name of ['Widget','Gridget','Groms','Bonuses'])cell(first(name)+3,'missing').click();
    for(const offset of [0,1,2])cell(first('Services')+offset,'missing').click();
    fill('1000 300 100 500 200 80 300 300 800 -600 -200 -400');
    action('Bonuses','reverse');
    equal(column('Bonuses').filter(row=>!row.missing).map(row=>[row.series,row.value,row.start,row.end,row.stack_order]),[
      ['Low End',-400,3580,3180,1],['Mid Range',-200,3180,2980,2],['High End',-600,2980,2380,3]],'reverse only one column');
    action(subtotal,'auto');
    equal(amounts(subtotal),[1200,600,580,null],'per-series subtotal');
    edit(cell(first('Services')+3,'value'),'500');
    action(last,'auto');
    equal(amounts(last),[1200,600,580,500],'new series starts at zero, no double counting');
    edit(cell(first('Bonuses'),'originalTotal'),'-1190');
    edit(cell(first(last),'originalTotal'),'2880');
    edit(cell(first(subtotal),'originalTotal'),'2380.001');
    const calculated=await render();
    check(get('issues').textContent.includes('差值 -10'),'signed sum warning');
    check(!get('issues').textContent.includes('C5：'),'subtotal rounding tolerance');
    equal(calculated.data.values.at(-1).end,2880,'grand total');
    check(!JSON.stringify(calculated).match(/autoTotal|originalTotal|measuredStart/),'project metadata excluded');
    equal(calculated.data.values.find(row=>row.category===subtotal&&row.series==='Mid Range'),
      {category:subtotal,value:600,start:1200,end:1800,role:'total',series:'Mid Range',stack_order:2},'unchanged schema');
    edit(cell(first(subtotal)+1,'value'),'610');
    action(subtotal,'auto');
    edit(cell(first('Widget'),'value'),'1050');
    equal(amounts(last),[1250,610,580,500],'upstream edit and manual subtotal reset');
    get('undo').click();equal(amounts(last),[1200,610,580,500],'undo dependent edit');
    get('redo').click();await upload('projectInput',chartStudio.bundle);
    edit(cell(first('Gridget')+1,'value'),'250');
    equal(amounts(last),[1250,610,580,500],'manual override after restore');
    edit(cell(first('Services')+3,'value'),'0');
    equal(amounts(last),[1250,610,580,0],'zero is present');
    cell(first('Widget'),'split').click();
    edit(cell(0,'value'),'1450');
    equal(amounts(subtotal),[null,610,null,null],'unknown baselines not inferred');
    check(column(subtotal).every(row=>!row.missing),'unknown distinct from absent');
  }
  await get('demo').onclick();
  start('barv_waterfall_stack');
  const bundle=structuredClone(chartStudio.bundle),current=bundle.current.project;
  Object.assign(current.axes.y,{p1:400,p2:100,v1:800,v2:1700,calibrated:true});
  await upload('projectInput',bundle);
  document.querySelector('[data-tool="point"]').click();
  point(120,200);point(240,220);point(240,230);point(360,230);
  equal((await render()).data.values.map(row=>[row.value,row.start,row.end]),[[1400,0,1400],[-60,1400,1340],[-30,1340,1310],[1310,0,1310]],'nonzero scale and auto advance');
  document.querySelector('[data-wf-action="reverse"]').click();
  equal((await render()).data.values.slice(1,3).map(row=>[row.series,row.value,row.start,row.end]),
    [['Series 2',-30,1400,1370],['Series 1',-60,1370,1310]],'measured reorder preserves series values');
  get('undo').click();
  edit(cell(1,'value'),'-40');edit(cell(0,'value'),'1419');
  equal((await render()).data.values[2].value,-69,'manual value and measured end');
  get('undo').click();equal((await render()).data.values[2].value,-50,'undo');
  get('redo').click();equal((await render()).data.values[2].value,-69,'redo');
  await upload('projectInput',chartStudio.bundle);
  equal((await render()).data.values[2].value,-69,'restore');
  const precise=structuredClone(chartStudio.bundle);
  Object.assign(precise.current.project.axes.y,{p1:400,p2:100,v1:10,v2:11,calibrated:true});
  await upload('projectInput',precise);
  document.querySelector('[data-tool="point"]').click();
  for(const [index,top] of [399,398,397,397].entries()){
    get('tableBody').rows[index].cells[1].click();point(120,top);
  }
  const preciseRows=(await render()).data.values;
  equal(preciseRows.map(row=>row.end),[10,10.01,10.01,10.01],'rounded cumulative endpoints');
  equal(preciseRows[1].value,0.003333,'raw endpoints before difference');
  cell(0,'split').click();cell(4,'split').click();
  fill('6 4 0 0');
  document.querySelectorAll('[data-wf-action="auto"]').item(1).click();
  get('tableBody').rows[5].cells[1].click();point(360,250);
  equal(project().rows[5].measuredEnd,10.5,'auto segment replaced by measurement');
  edit(cell(0,'value'),'7');
  document.querySelectorAll('[data-wf-action="auto"]').item(1).click();
  equal((await render()).data.values.slice(-2).map(row=>row.value),[7,3.5],'measured endpoint wins over auto');
  start('barh_waterfall_1');fill('25% -30% -5%');
  const labels=await render();
  check(!labels.encoding.x.axis,'percentage labels alone do not set the guide');
  equal(labels.data.values[1].end,-0.05,'fraction path');
  document.querySelector('[data-percent-scale="x"]').click();
  const percent=await render();
  equal(percent.data.values.map(row=>row.value),[0.25,-0.3,-0.05],'percent values');
  check(/^\.\d+~p$/.test(percent.encoding.x.axis.format),'percent guide');
  await upload('specInput',percent);equal(await render(),percent,'percent roundtrip');
  return 'PASS waterfall subtypes, native SVG, identity, mixed input, calibration, history, import, tables and exports';
}

console.log(await runInPage(`(${waterfalls.toString()})()`,process.argv[2]));
