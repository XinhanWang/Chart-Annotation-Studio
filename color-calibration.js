// Shared continuous-color calibration. All coordinates are in original image pixels.
const originalImagePixels=new WeakMap();
function imagePixelReader(image){
  let context=originalImagePixels.get(image);
  if(!context){
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(image,0,0);
    originalImagePixels.set(image,context);
  }
  return (x,y)=>{
    x=Math.floor(x);y=Math.floor(y);
    if(x<0||y<0||x>=context.canvas.width||y>=context.canvas.height)return null;
    const [r,g,b,a]=context.getImageData(x,y,1,1).data;
    return a>=224?[r,g,b]:null;
  };
}
const newColorCalibration=()=>({bounds:[],anchors:[{},{}],ramp:[]});
const colorHex=rgb=>rgb?'#'+rgb.map(value=>value.toString(16).padStart(2,'0')).join(''):'';
function rgbToLab(rgb){
  const [r,g,b]=rgb.map(value=>{
    const x=value/255;
    return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  });
  const f=v=>v>216/24389?Math.cbrt(v):(24389/27*v+16)/116;
  const x=f((.4124564*r+.3575761*g+.1804375*b)/.95047);
  const y=f(.2126729*r+.7151522*g+.072175*b);
  const z=f((.0193339*r+.119192*g+.9503041*b)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)];
}
const deltaE76=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

function sampleColorRegion(read,points){
  const uniquePoints=new Map(points.map(point=>{
    const pixel={x:Math.floor(point.x),y:Math.floor(point.y)};
    return [pixel.x+','+pixel.y,pixel];
  }));
  const samples=[];
  for(const pixel of uniquePoints.values()){
    const rgb=read(pixel.x,pixel.y);
    if(rgb)samples.push({pixel,rgb,lab:rgbToLab(rgb)});
  }
  if(!samples.length)return null;
  let cluster=[];
  for(const sample of samples){
    const nearby=samples.filter(other=>deltaE76(sample.lab,other.lab)<=9);
    if(nearby.length>cluster.length)cluster=nearby;
  }
  const rgb=[0,1,2].map(i=>cluster.map(sample=>sample.rgb[i]).sort((a,b)=>a-b)[Math.floor(cluster.length/2)]);
  const lab=rgbToLab(rgb);
  const representative=cluster.reduce((best,sample)=>deltaE76(sample.lab,lab)<deltaE76(best.lab,lab)?sample:best);
  return {rgb,lab,pixel:representative.pixel,agreement:cluster.length/uniquePoints.size,samples:uniquePoints.size};
}

function colorStripGeometry(bounds){
  if(bounds.length!==2)throw Error('请先框选完整色条');
  const [a,b]=bounds;
  const x=[Math.min(a.x,b.x),Math.max(a.x,b.x)],y=[Math.min(a.y,b.y),Math.max(a.y,b.y)];
  const width=x[1]-x[0],height=y[1]-y[0];
  if(Math.min(width,height)<1||Math.max(width,height)<4||width===height)
    throw Error('请选择有清晰长边的水平或垂直色条');
  const axis=width>height?'x':'y',cross=axis==='x'?'y':'x';
  return {x,y,axis,cross};
}
function buildColorRamp(read,bounds,anchors,type='linear'){
  const strip=colorStripGeometry(bounds),{axis,cross}=strip;
  const references=anchors.filter(anchor=>anchor.point&&finite(anchor.value))
    .sort((a,b)=>a.point[axis]-b.point[axis]);
  if(references.length<2)throw Error('请在色条内定位至少两个参考点并填写数值');
  if(references.some(({point})=>['x','y'].some(a=>!finite(point[a])||point[a]<strip[a][0]||point[a]>=strip[a][1])))
    throw Error('参考位置必须位于色条内');
  if(type==='log'&&references.some(({value})=>value<=0))
    throw Error('对数色标的参考数值必须大于零');
  const direction=Math.sign(references.at(-1).value-references[0].value);
  const segments=references.slice(1).map((last,i)=>{
    const first=references[i],p1=first.point[axis],p2=last.point[axis];
    if(p2-p1<1)throw Error('色条参考位置至少相隔一个原图像素');
    if(!direction||Math.sign(last.value-first.value)!==direction)
      throw Error('参考数值须沿色条严格递增或递减');
    return {p1,p2,v1:first.value,v2:last.value,type};
  });
  const [start,end]=strip[axis],length=end-start,[low,high]=strip[cross];
  const steps=Math.min(768,Math.max(2,Math.ceil(length)));
  const ramp=[];
  let segment=0;
  for(let i=0;i<steps;i++){
    const t=(i+.5)/steps,position=start+t*length;
    const sample=sampleColorRegion(read,[.22,.36,.5,.64,.78].map(f=>({
      [axis]:position,[cross]:low+f*(high-low)
    })));
    if(!sample)continue;
    // Keep the endpoint segment for samples outside the reference span.
    while(segment<segments.length-1&&position>segments[segment].p2)segment++;
    const value=pixelToValue(position,segments[segment]);
    if(!finite(value)||type==='log'&&value<=0)throw Error('色条端点外推得到无效数值，请核对色条参考点');
    ramp.push({t,value,...sample});
  }
  if(ramp.length<steps*.75||!ramp.some(item=>deltaE76(item.lab,ramp[0].lab)>=8))
    throw Error('色条可用采样不足或颜色变化太小，请重新框选');
  return ramp;
}

function matchColorRamp(ramp,sample,percent=false){
  if(!sample.lab)return {warning:'取样区域无有效像素，请重新取色或手填'};
  if(!ramp.length)return {warning:'连续色标尚未校准，请校准或手填'};
  const distances=ramp.map(item=>deltaE76(item.lab,sample.lab));
  const best=distances.indexOf(Math.min(...distances)),match=ramp[best],distance=distances[best];
  const ambiguous=ramp.some((item,i)=>Math.abs(item.t-match.t)>.06&&distances[i]<=distance+2.5);
  const warning=distance>16?'采样颜色与色条色差较大':sample.agreement<.65||match.agreement<.65?
    '取样颜色不稳定':ambiguous?'相近颜色对应多个色条位置':'';
  // A doubtful estimate remains visible as evidence and requires a manual value to export.
  const estimate=quantizeMeasurement(match.value,{percent,computed:true});
  return {match,distance,estimate,warning,...(!warning?{value:estimate}:{})};
}

function continuousColorSettings(project){
  return isBubble(project)?project.bubble.color:project.barColor;
}
function continuousColorEncoding(settings){
  const {title,type}=settings,def={field:'color',type:'quantitative'};
  if(Array.isArray(title)?title.some(part=>part.trim()):typeof title==='string'&&title.trim())def.title=copy(title);
  if(type==='log')def.scale={type:'log'};
  return def;
}
function readColorSample(project,sample){
  if(!sample||sample.problem)return {warning:sample?.problem??'请取色或手填颜色数值'};
  try{return matchColorRamp(continuousColorSettings(project).calibration.ramp,sample,percentLabels(project,'color'));}
  catch(error){return {warning:error.message};}
}
