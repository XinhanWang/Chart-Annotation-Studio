// End-to-end Playwright browser test for AI pre-annotation UI, interactive editing,
// recalibration preservation of printed labels, unsupported chart handling, and human review gate.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  const fallbackPw = 'C:\\Users\\u2021\\Desktop\\资料\\科研\\项目\\科学文档解析\\图表解析计划\\.work\\studio-audit-20261123\\node_modules\\playwright';
  ({ chromium } = require(fallbackPw));
}

const STUDIO_URL = pathToFileURL(path.resolve(import.meta.dirname, '../index.html')).href;

const browser = await chromium.launch({ headless: true, channel: 'msedge' });
const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const page = await context.newPage();

const pageErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));

await page.goto(STUDIO_URL);
await page.waitForSelector('#aiPreannotateBtn');

// 1. Load a synthetic 600x400 PNG image into the workspace
const pngDataUrl = await page.evaluate(() => {
  const c = document.createElement('canvas');
  c.width = 600; c.height = 400;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 600, 400);
  ctx.strokeStyle = '#222222';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(60, 40); ctx.lineTo(60, 360); ctx.lineTo(540, 360);
  ctx.stroke();
  return c.toDataURL('image/png');
});
const pngBuf = Buffer.from(pngDataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
await page.setInputFiles('#imageInput', { name: 'synthetic-bar.png', mimeType: 'image/png', buffer: pngBuf });
await page.waitForFunction(() => document.getElementById('fileName')?.textContent === 'synthetic-bar.png');

// 2. Open AI dialog & check prompt preview
await page.click('#aiPreannotateBtn');
await page.waitForSelector('#aiDialog[open]');
const promptVal = await page.inputValue('#aiPromptPreview');
assert(promptVal.includes('chart-studio-preannotation'), 'prompt preview must be loaded');
assert(promptVal.includes('norm1000'), 'prompt preview must include norm1000');

// 3. Paste a mixed printed-label + pixel-measured bar chart with error bars
await page.click('#aiDialog details summary');
const sampleJson = JSON.stringify({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  model: 'qwen4-max',
  kind: 'barv_1_error',
  title: 'Synthetic Test',
  y_title: 'Score (%)',
  axes: { y: { type: 'linear', percent: true, p1: [100, 900], v1: 0, p2: [100, 100], v2: 100 } },
  categories: ['Ctrl', 'Treat'],
  series: [{ name: 'Score' }],
  data: [
    { category: 'Ctrl', series: 'Score', value: '36%', lower_px: [350, 660], upper_px: [350, 560] },
    { category: 'Treat', series: 'Score', px: [700, 300], lower_px: [700, 380], upper_px: [700, 220] }
  ]
});
await page.fill('#aiPasteInput', sampleJson);
await page.click('#aiApplyPasteBtn');
await page.waitForTimeout(500);

const afterImport = await page.evaluate(() => ({
  snap: window.chartStudio.snapshot(),
  banner: document.getElementById('aiPreannotationBanner')?.textContent || '',
  exportDisabled: document.getElementById('exportGT')?.disabled
}));

assert.equal(afterImport.snap.project.kind, 'barv_1');
assert.equal(afterImport.snap.project.errorBars, true);
assert.equal(afterImport.snap.project.rows.length, 2);
assert.equal(afterImport.snap.project.rows[0].value, 36, 'printed label must be preserved');
assert.equal(afterImport.snap.project.rows[1].value, 75, 'pixel bar must be calculated');
assert.equal(afterImport.snap.project.reviewed, false, 'AI pre-annotation must start unreviewed');
assert(afterImport.banner.includes('待人工核验'), 'pending verification banner must be visible');
assert.equal(afterImport.snap.renderOk, true, 'Vega-Lite preview must render cleanly');

// 4. Recalibrate Y-axis v2 from 100 -> 200 in live UI:
// printed value (36) MUST remain 36, while pixel-measured Treat bar updates 75 -> 150!
const calOpen = await page.evaluate(() => document.getElementById('calibrationPanel')?.open);
if (!calOpen) await page.click('#calibrationPanel summary');
const yv2Input = page.locator('#axisFields [data-axis="y"][data-prop="v2"], #axisFields input').nth(3);
await yv2Input.fill('200');
await yv2Input.dispatchEvent('change');
await page.waitForTimeout(400);

const afterRecal = await page.evaluate(() => window.chartStudio.snapshot().project.rows);
assert.equal(afterRecal[0].value, 36, 'live UI recalibration must NOT overwrite printed numeric label');
assert.equal(afterRecal[0].lower, 60, 'live UI recalibration must update pixel error bar');
assert.equal(afterRecal[1].value, 150, 'live UI recalibration must update pixel bar');

// 5. Interactive drag of pixel bar handle on canvas updates table value!
await page.locator('#canvas').scrollIntoViewIfNeeded();
await page.waitForTimeout(150);
const canvasBox = await page.locator('#canvas').boundingBox();
const treatPx = await page.evaluate(() => window.chartStudio.snapshot().project.evidence[1].pixel);
const imgSize = await page.evaluate(() => window.chartStudio.snapshot().imageSize);
const toClient = (pt) => ({
  x: canvasBox.x + (pt.x / imgSize.width) * canvasBox.width,
  y: canvasBox.y + (pt.y / imgSize.height) * canvasBox.height
});
const startC = toClient(treatPx);
await page.mouse.move(startC.x, startC.y);
await page.mouse.down();
await page.mouse.move(startC.x, startC.y + 40, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(300);

const afterDrag = await page.evaluate(() => window.chartStudio.snapshot().project.rows[1].value);
assert(afterDrag < 150, `dragging bar point down should decrease value (got ${afterDrag})`);

// 6. Human verification gate: check #reviewed -> banner turns verified, GT spec has no AI metadata
await page.check('#reviewed');
await page.waitForTimeout(300);
const afterReview = await page.evaluate(() => ({
  reviewed: window.chartStudio.snapshot().project.reviewed,
  banner: document.getElementById('aiPreannotationBanner')?.textContent || '',
  lastSpec: window.chartStudio.snapshot().lastSpec
}));
assert.equal(afterReview.reviewed, true);
assert(afterReview.banner.includes('已人工核验'), 'verified banner must appear after human review');
assert(!JSON.stringify(afterReview.lastSpec).includes('aiPreannotation'), 'exported GT must not contain AI metadata');

// 7. Unsupported chart handling
await page.click('#aiPreannotateBtn');
await page.waitForSelector('#aiDialog[open]');
const detailsOpen = await page.evaluate(() => document.querySelector('#aiDialog details')?.open);
if (!detailsOpen) await page.click('#aiDialog details summary');
await page.fill('#aiPasteInput', JSON.stringify({
  format: 'chart-studio-preannotation',
  version: 1,
  supported: false,
  unsupported_reason: '3D 曲面图暂不支持'
}));
await page.click('#aiApplyPasteBtn');
await page.waitForTimeout(300);
const afterUnsup = await page.evaluate(() => ({
  reviewed: window.chartStudio.snapshot().project.reviewed,
  banner: document.getElementById('aiPreannotationBanner')?.textContent || ''
}));
assert.equal(afterUnsup.reviewed, false, 'unsupported chart must reset reviewed to false');
assert(afterUnsup.banner.includes('不支持此图表'), 'unsupported banner must be shown');

// 8. Smooth curve canvas rendering + Ctrl+Z deletes selected point on line_smooth_1 (and second Ctrl+Z undoes)
const aiIntroText = await page.textContent('#aiDialog > p.muted');
assert(aiIntroText.includes('智能体'), 'AI dialog hint should recommend Agentic AI tools');

await page.click('#aiPreannotateBtn');
await page.waitForSelector('#aiDialog[open]');
const detailsOpen2 = await page.evaluate(() => document.querySelector('#aiDialog details')?.open);
if (!detailsOpen2) await page.click('#aiDialog details summary');
await page.fill('#aiPasteInput', JSON.stringify({
  format: 'chart-studio-preannotation',
  version: 1,
  coord_space: 'norm1000',
  supported: true,
  kind: 'line_smooth_1',
  axes: {
    x: { type: 'linear', p1: [100, 900], v1: 0, p2: [900, 900], v2: 10 },
    y: { type: 'linear', p1: [100, 900], v1: 0, p2: [100, 100], v2: 100 }
  },
  series: [{ name: 'Curve' }],
  data: [
    { series: 'Curve', px: [200, 800], role: 'curve_sample' },
    { series: 'Curve', px: [500, 200], role: 'curve_sample' },
    { series: 'Curve', px: [800, 800], role: 'curve_sample' }
  ]
}));
await page.click('#aiApplyPasteBtn');
await page.waitForTimeout(400);

// Click row 1 in table to select point #2, then press Ctrl+Z -> deletes selected point!
await page.click('#tableBody tr:nth-child(2)');
await page.locator('#canvas').focus();
await page.keyboard.press('Control+z');
await page.waitForTimeout(250);
const afterCtrlZDelete = await page.evaluate(() => ({
  rows: window.chartStudio.snapshot().project.rows.length,
  selected: window.chartStudio.snapshot().selected
}));
assert.equal(afterCtrlZDelete.rows, 2, 'Ctrl+Z with selected point on smooth curve must delete that point');
assert.equal(afterCtrlZDelete.selected, -1, 'selection should clear after deletion');

// Pressing Ctrl+Z again (with nothing selected) undoes the deletion
await page.keyboard.press('Control+z');
await page.waitForTimeout(250);
const afterCtrlZUndo = await page.evaluate(() => window.chartStudio.snapshot().project.rows.length);
assert.equal(afterCtrlZUndo, 3, 'second Ctrl+Z with no selection must undo the deletion');

assert.deepEqual(pageErrors, [], 'zero uncaught page errors');
await browser.close();
console.log('AI pre-annotation browser E2E tests passed (8/8 checks).');
