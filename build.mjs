import {readFile,writeFile} from 'node:fs/promises';
const read=f=>readFile(new URL(f,import.meta.url),'utf8');
let html=await read('studio.template.html');
// Checkout settings can change line endings in the two embedded inputs.
const awaitPlaceholder=(await read('vendor.bundle.html')).replaceAll('\r\n','\n');
html=html.replace('<!-- STUDIO_LIBRARIES -->',()=>awaitPlaceholder);
const exporter=(await read('vendor/vega-lite-table-export.js')).replaceAll('\r\n','\n');
const {createHash}=await import('node:crypto');
const pin=JSON.parse(await read('vendor/vega-lite-table-export.lock.json'));
if(createHash('sha256').update(exporter).digest('hex')!==pin.sha256)throw Error('Table exporter checksum differs from the pinned build');
html=html.replace('<script src="./vendor/vega-lite-table-export.js"></script>',()=>'<script>'+exporter.replace(/<\/script/gi,'<\\/script')+'</script>');
const promptText=(await read('prompts/chart-preannotation-prompt.md')).replaceAll('\r\n','\n');
const trainingPromptAddendum=(await read('prompts/chart-preannotation-training-prompt.md')).replaceAll('\r\n','\n');
const trainingPromptText=promptText+'\n\n---\n\n'+trainingPromptAddendum;
const promptB64=Buffer.from(promptText,'utf8').toString('base64');
const trainingPromptB64=Buffer.from(trainingPromptText,'utf8').toString('base64');
const preannotateScript=(await read('tools/preannotate/preannotate.py')).replaceAll('\r\n','\n').replace('__EMBEDDED_PROMPT_B64__',()=>promptB64).replace('__EMBEDDED_TRAINING_PROMPT_B64__',()=>trainingPromptB64);
const preannotateValidator=(await read('tools/preannotate/validate_studio.cjs')).replaceAll('\r\n','\n');
const app=(await Promise.all(['violin.js','violin-tools.js','radar.js','radar-tools.js','time-axis.js','smooth.js','color-calibration.js','bubble-layout.js','bubble.js','bar-color.js','forest.js','forest-tools.js','stack-entry.js','mosaic.js','mosaic-tools.js','precision-visual.js','ai-preannotation.js','record-selection.js','waterfall.js','error-band.js','dual-y.js','area-line.js','point-annotations.js','batch-gt.js','studio.js'].map(read))).join('\n').replaceAll('\r\n','\n')
  .replace('__AI_PREANNOTATION_PROMPT__',()=>JSON.stringify(promptText))
  .replace('__AI_PREANNOTATION_TRAINING_PROMPT__',()=>JSON.stringify(trainingPromptText))
  .replace('__AI_PREANNOTATION_SCRIPT_B64__',()=>JSON.stringify(Buffer.from(preannotateScript,'utf8').toString('base64')))
  .replace('__AI_PREANNOTATION_VALIDATOR_B64__',()=>JSON.stringify(Buffer.from(preannotateValidator,'utf8').toString('base64')));
html=html.replace('<script type="module" src="./studio.js"></script>',()=>'<script type="module">'+app.replace(/<\/script/gi,'<\\/script')+'</script>');
await writeFile(new URL('index.html',import.meta.url),html);
console.log(`Built offline index.html (${Buffer.byteLength(html)} bytes)`);
