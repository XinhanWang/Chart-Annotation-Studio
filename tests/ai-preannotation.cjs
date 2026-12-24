// Offline unit tests for AI pre-annotation import, printed-label priority,
// recalibration preservation, unsupported handling, and Compact Vega-Lite GT invariance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const app = scripts.find(s => s.includes('function importAiPreannotation(') && s.includes('function makeSpec(p)'));
assert(app, 'built offline index.html must contain ai-preannotation and studio app script');

const ctx = vm.createContext({
  console, setTimeout, clearTimeout, performance, structuredClone, TextEncoder,
  crypto: require('node:crypto').webcrypto
});
for (const s of scripts.filter(s => s.includes('.vega={}') || s.includes('.vegaLite={}'))) {
  vm.runInContext(s, ctx);
}
const pureApp = app.slice(0, app.indexOf("let p=defaultProject('scatter_1')"));
const freshStart = app.indexOf('function fresh(');
const freshEnd = app.indexOf('\nfunction ', freshStart + 1);
const freshFn = app.slice(freshStart, freshEnd);
vm.runInContext(
  pureApp + '\n' + freshFn + '\nglobalThis.testing={AI_PREANNOTATION_PROMPT,parseAiPreannotationText,normalizeAiBatchPayload,importAiPreannotation,matchAiItemToQueue,makeSpec,validate,measureProjectAxis};',
  ctx
);

const {
  AI_PREANNOTATION_PROMPT,
  parseAiPreannotationText,
  normalizeAiBatchPayload,
  importAiPreannotation,
  matchAiItemToQueue,
  makeSpec,
  validate,
  measureProjectAxis
} = ctx.testing;

const errorsOf = proj => JSON.parse(JSON.stringify(validate(proj).filter(i => i.severity === 'error')));

// 1. Prompt embedded in offline HTML
assert(typeof AI_PREANNOTATION_PROMPT === 'string' && AI_PREANNOTATION_PROMPT.length > 1000, 'prompt should be embedded');
assert(AI_PREANNOTATION_PROMPT.includes('norm1000'), 'prompt should specify norm1000');
assert(AI_PREANNOTATION_PROMPT.includes('100'), 'prompt should specify max 100 points per smooth curve');
assert(AI_PREANNOTATION_PROMPT.includes('supported'), 'prompt should specify unsupported handling');

// 2. JSON parsing & batch normalization
const fenced = '```json\n{"format":"chart-studio-preannotation","version":1,"supported":false,"unsupported_reason":"3D chart"}\n```';
const parsedFenced = parseAiPreannotationText(fenced);
assert.equal(parsedFenced.supported, false);
assert.equal(normalizeAiBatchPayload({ items: [parsedFenced] }).length, 1);
assert.equal(normalizeAiBatchPayload(parsedFenced).length, 1);

// 3. Unsupported chart handling
const unsup = importAiPreannotation(parsedFenced, { imageWidth: 800, imageHeight: 600 });
assert.equal(unsup.supported, false);
assert.equal(unsup.reason, '3D chart');
assert.equal(unsup.meta.supported, false);

// 4. Printed-label priority + pixel error bars + recalibration preservation
const mixedBar = importAiPreannotation({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'barv_1_error',
  title: 'Yield',
  y_title: 'Rate (%)',
  axes: { y: { type: 'linear', percent: true, p1: [100, 900], v1: 0, p2: [100, 100], v2: 100 } },
  categories: ['Ctrl', 'Treat'],
  series: [{ name: 'Yield' }],
  data: [
    { category: 'Ctrl', series: 'Yield', value: '36%', lower_px: [300, 660], upper_px: [300, 560] },
    { category: 'Treat', series: 'Yield', px: [700, 300], lower_px: [700, 380], upper_px: [700, 220] }
  ]
}, { imageWidth: 1000, imageHeight: 1000 });

assert.equal(mixedBar.supported, true);
assert.equal(mixedBar.project.reviewed, false, 'must require human review');
assert.equal(mixedBar.project.reviewedAt, null);
assert.equal(mixedBar.project.rows[0].value, 36, 'printed numeric label preserved');
assert.equal(mixedBar.project.evidence[0].source, 'ai_printed_label');
assert.equal(mixedBar.project.rows[0].lower, 30, 'lower error bar computed from pixel');
assert.equal(mixedBar.project.rows[0].upper, 42.5, 'upper error bar computed from pixel');
assert.equal(mixedBar.project.rows[1].value, 75, 'unlabeled bar computed from pixel');
assert.deepEqual(errorsOf(mixedBar.project), []);

// Verify printed-label row has NO ev.pixel (so platform recalibration will never overwrite row.value = 36),
// while lowerPixel/upperPixel ARE present so recalibration updates error bars cleanly.
assert.equal(mixedBar.project.evidence[0].pixel, undefined, 'printed-label bar must omit ev.pixel to protect against recalibration overwrite');
assert(mixedBar.project.evidence[0].lowerPixel && mixedBar.project.evidence[0].upperPixel, 'pixel error bars must retain lowerPixel/upperPixel handles');
assert(mixedBar.project.evidence[1].pixel, 'unlabeled bar must retain ev.pixel handle for interactive drag & recalibration');
mixedBar.project.axes.y.v2 = 200;
assert.equal(measureProjectAxis(mixedBar.project, 'y', mixedBar.project.evidence[0].lowerPixel.y), 60, 'recalibration updates pixel-measured error bar');
assert.equal(measureProjectAxis(mixedBar.project, 'y', mixedBar.project.evidence[1].pixel.y), 150, 'recalibration updates pixel-measured bar');

// Compact Vega-Lite GT invariance: no AI metadata leaks into GT spec
const barSpec = makeSpec(mixedBar.project);
assert.equal(barSpec.aiPreannotation, undefined);
assert(!JSON.stringify(barSpec).includes('aiPreannotation'), 'GT must not contain aiPreannotation');

// 5. Temporal line auto-upgrade + smooth curve
const temporalLine = importAiPreannotation({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'line_n',
  x_type: 'temporal',
  y_type: 'quantitative',
  axes: {
    x: { type: 'linear', p1: [100, 900], v1: '2023-01', p2: [900, 900], v2: '2023-05' },
    y: { type: 'linear', p1: [100, 900], v1: 0, p2: [100, 100], v2: 100 }
  },
  series: [{ name: 'A' }, { name: 'B' }],
  data: [
    { series: 'A', px: [100, 500], role: 'curve_sample' },
    { series: 'A', px: [500, 300], role: 'curve_sample' },
    { series: 'B', px: [100, 700], role: 'curve_sample' },
    { series: 'B', px: [900, 200], role: 'curve_sample' }
  ]
}, { imageWidth: 1000, imageHeight: 1000 });

assert.equal(temporalLine.project.kind, 'line_smooth_n', 'temporal line_n auto-upgrades to line_smooth_n');
assert.equal(temporalLine.project.xType, 'temporal');
assert.deepEqual(errorsOf(temporalLine.project), []);
assert(makeSpec(temporalLine.project).encoding.x.type === 'temporal');

// 6. Axis type synonym ('categorical' -> 'nominal')
const catLine = importAiPreannotation({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'line_1',
  x_type: 'categorical',
  y_type: 'quantitative',
  categories: ['Q1', 'Q2', 'Q3'],
  series: [{ name: 'Sales' }],
  data: [
    { x: 'Q1', y: 10 },
    { x: 'Q2', y: 25 },
    { x: 'Q3', y: 18 }
  ]
}, { imageWidth: 800, imageHeight: 500 });
assert.equal(catLine.project.xType, 'nominal');
assert.deepEqual(errorsOf(catLine.project), []);
makeSpec(catLine.project);

// 7. Pie chart (unlabeled angle measurement)
const pieAngle = importAiPreannotation({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'pie',
  pie: {
    value_mode: 'percent',
    donut: true,
    center_px: [500, 500],
    boundaries_px: [[500, 200], [800, 500], [500, 800], [200, 500]]
  },
  data: [{ category: 'N' }, { category: 'E' }, { category: 'S' }, { category: 'W' }]
}, { imageWidth: 500, imageHeight: 500 });
assert.deepEqual(errorsOf(pieAngle.project), []);
assert.equal(pieAngle.project.rows.length, 4);
assert(Math.abs(pieAngle.project.rows[0].value - 25) < 0.1, '90-degree slice should measure 25%');
makeSpec(pieAngle.project);

// 8. Mosaic with inequality printed label ("<1") fallback + warning
const mosaic = importAiPreannotation({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'mosaic_v',
  mosaic: { primary_mode: 'absolute', secondary_mode: 'absolute' },
  data: [
    { category: 'EU', category_value: 46, series: 'Ind', value: 12 },
    { category: 'EU', category_value: 46, series: 'Bld', value: 18 },
    { category: 'EU', category_value: 46, series: 'Trn', value: 16 },
    { category: 'EU', category_value: 46, series: 'Oth', value: '<1' }
  ]
}, { imageWidth: 800, imageHeight: 600 });
assert.deepEqual(errorsOf(mosaic.project), []);
assert.equal(mosaic.project.rows[3].value_label, '<1');
assert(mosaic.project.rows[3].value >= 0);
assert(mosaic.warnings.length >= 1, 'inequality fallback should emit human-review warning');
makeSpec(mosaic.project);

// 9. Forest plot (pixel-measured)
const forest = importAiPreannotation({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'forest_grouped',
  axes: { x: { type: 'linear', p1: [200, 900], v1: 0, p2: [800, 900], v2: 3 } },
  forest: { references: [{ value: 1, px: [400, 500] }], domain: [0, 3] },
  data: [
    { category: 'Study 1', group: 'Sub A', role: 'study', px: [500, 300], lower_px: [350, 300], upper_px: [650, 300] },
    { category: 'Pooled', group: 'Sub A', role: 'pooled', px: [480, 600], lower_px: [380, 600], upper_px: [580, 600] }
  ]
}, { imageWidth: 1000, imageHeight: 600 });
assert.deepEqual(errorsOf(forest.project), []);
assert.equal(forest.project.rows[0].value, 1.5);
makeSpec(forest.project);
const verticalForestInput = importAiPreannotation({
  format: 'chart-studio-preannotation', version: 1, coord_space: 'norm1000', supported: true,
  kind: 'forest_v_grouped',
  axes: { y: { type: 'linear', p1: [100, 900], v1: 0, p2: [100, 100], v2: 8 } },
  forest: { references: [{ px: [500, 800] }] },
  data: [{ category:'A', group:'G', px:[500,500], lower_px:[450,700], upper_px:[550,300] }]
}, { imageWidth: 1000, imageHeight: 1000 }).project;
assert.deepEqual(errorsOf(verticalForestInput), []);
assert.equal(verticalForestInput.forest.references[0].value,1);
assert.equal(verticalForestInput.evidence[0].upperPixel.x,500);
assert.equal(makeSpec(verticalForestInput).data.values[0].lower,2);

// 10. Queue filename matching (exact, basename, stem)
const fakeQueue = [{ id: '1', name: 'folder/Chart_01.png' }, { id: '2', name: 'page-abc(box_1).png' }];
assert.equal(matchAiItemToQueue({ image: 'Chart_01.png' }, fakeQueue)?.id, '1');
assert.equal(matchAiItemToQueue({}, fakeQueue, 'page-abc(box_1).json')?.id, '2');

console.log('AI pre-annotation unit tests passed (10/10 checks).');
