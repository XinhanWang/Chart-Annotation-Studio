#!/usr/bin/env node
// Offline Chart-Annotation-Studio pre-annotation validator.
// Loads the built offline index.html in a VM sandbox and executes the exact
// importAiPreannotation + validate + makeSpec pipeline used by the web UI.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function resolveStudioHtml(explicitPath) {
  const candidates = [
    explicitPath,
    path.resolve(__dirname, '../../index.html'),
    path.resolve(process.cwd(), 'index.html'),
    path.resolve(__dirname, 'index.html')
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not locate Chart-Annotation-Studio index.html (pass --studio-html <path>)');
}

function createDocumentShim() {
  return {
    createElement(tag) {
      if (String(tag).toLowerCase() !== 'canvas') return {};
      const canvas = {
        width: 0,
        height: 0,
        _rgba: null,
        getContext() {
          return {
            canvas,
            drawImage(img) {
              if (img && img._rgba) canvas._rgba = img._rgba;
            },
            getImageData(x, y, w, h) {
              const out = new Uint8ClampedArray(w * h * 4);
              const src = canvas._rgba;
              if (!src) return { data: out };
              const W = canvas.width;
              const H = canvas.height;
              for (let dy = 0; dy < h; dy++) {
                const sy = Math.floor(y) + dy;
                if (sy < 0 || sy >= H) continue;
                for (let dx = 0; dx < w; dx++) {
                  const sx = Math.floor(x) + dx;
                  if (sx < 0 || sx >= W) continue;
                  const si = (sy * W + sx) * 4;
                  const di = (dy * w + dx) * 4;
                  out[di] = src[si];
                  out[di + 1] = src[si + 1];
                  out[di + 2] = src[si + 2];
                  out[di + 3] = src[si + 3];
                }
              }
              return { data: out };
            }
          };
        }
      };
      return canvas;
    }
  };
}

function loadStudio(studioHtmlPath) {
  const html = fs.readFileSync(studioHtmlPath, 'utf8');
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const app = scripts.find(s => s.includes('function importAiPreannotation(') && s.includes('function makeSpec(p)'));
  if (!app) throw new Error('Could not find studio app script in ' + studioHtmlPath);

  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, performance, structuredClone, TextEncoder,
    document: createDocumentShim(),
    crypto: require('node:crypto').webcrypto
  });
  const vegaSig = '.vega=' + '{}';
  const vlSig = '.vegaLite=' + '{}';
  for (const s of scripts.filter(s => (s.includes(vegaSig) || s.includes(vlSig)) && !s.includes('function importAiPreannotation('))) {
    vm.runInContext(s, ctx);
  }
  const pureApp = app.slice(0, app.indexOf("let p=defaultProject('scatter_1')"));
  const extractFn = name => {
    const start = app.indexOf(`function ${name}(`);
    if (start < 0) return '';
    const end = app.indexOf('\nfunction ', start + 1);
    return end > start ? app.slice(start, end) : '';
  };
  const helpers = [
    "let p = defaultProject('scatter_1');",
    extractFn('fresh'),
    extractFn('emptyBox'),
    extractFn('updateStackAmount'),
    'function setValidationProjectKind(kind){ try { if (kind && typeof defaultProject === "function") p = defaultProject(kind); } catch {} }'
  ].join('\n');
  vm.runInContext(
    pureApp + '\n' + helpers + '\nglobalThis.testing={parseAiPreannotationText,importAiPreannotation,validate,makeSpec,setValidationProjectKind};',
    ctx
  );
  return ctx.testing;
}

function validateOne(testing, jsonPath, width, height, rgbaPath) {
  const text = fs.readFileSync(jsonPath, 'utf8');
  let parsed;
  try {
    parsed = testing.parseAiPreannotationText(text);
  } catch (err) {
    return { ok: false, stage: 'parse', error: err.message };
  }
  try {
    if (parsed && parsed.kind) testing.setValidationProjectKind(parsed.kind);
    let imageElement;
    if (rgbaPath && fs.existsSync(rgbaPath)) {
      const buf = fs.readFileSync(rgbaPath);
      if (buf.length === width * height * 4) {
        imageElement = { width, height, _rgba: buf };
      }
    }
    const res = testing.importAiPreannotation(parsed, { imageWidth: width, imageHeight: height, imageElement });
    if (!res.supported) {
      return {
        ok: true,
        supported: false,
        reason: res.reason || '',
        warnings: res.warnings || [],
        errors: []
      };
    }
    const issues = testing.validate(res.project) || [];
    const errors = issues.filter(i => i.severity === 'error').map(i => i.message || String(i));
    const warnings = [
      ...(res.warnings || []),
      ...issues.filter(i => i.severity !== 'error').map(i => i.message || String(i))
    ];
    let specOk = false;
    let specError = '';
    try {
      const spec = testing.makeSpec(res.project);
      specOk = !!spec;
    } catch (e) {
      specError = e.message;
    }
    return {
      ok: errors.length === 0 && specOk,
      supported: true,
      kind: res.project.kind,
      rows: res.meta.rowCount,
      series: (res.project.series?.length ?? 0) + (res.project.layerPeer?.series?.length ?? 0),
      categories: Array.isArray(res.project.categories) ? res.project.categories.length : 0,
      warnings,
      errors: specError ? [...errors, 'makeSpec: ' + specError] : errors
    };
  } catch (err) {
    return { ok: false, stage: 'import', error: err.message };
  }
}

const rawArgs = process.argv.slice(2);
let studioHtml = '';
let rgbaFile = '';
const positional = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === '--studio-html' && rawArgs[i + 1]) {
    studioHtml = rawArgs[++i];
  } else if (rawArgs[i] === '--rgba-file' && rawArgs[i + 1]) {
    rgbaFile = rawArgs[++i];
  } else {
    positional.push(rawArgs[i]);
  }
}

if (positional.length < 3) {
  console.error('Usage: node validate_studio.cjs [--studio-html path/to/index.html] [--rgba-file path/to/pixels.rgba] <jsonPath> <width> <height>');
  process.exit(2);
}

const testing = loadStudio(resolveStudioHtml(studioHtml));
const out = validateOne(testing, positional[0], Number(positional[1]), Number(positional[2]), rgbaFile);
process.stdout.write(JSON.stringify(out));
