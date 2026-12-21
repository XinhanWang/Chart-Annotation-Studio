// Training Mode (Precision Visual) module for Chart-Annotation-Studio.
// Adds visual appearance metadata (colors, strokeDash, shape, opacity, grid,
// legend orient/title, axis domain/labelAngle, data labels, reference lines,
// background, font family) and exports Vega-Lite Precision JSON when enabled.
// When trainingMode is false (default), Compact GT behavior is 100% unchanged.

const PRECISION_STROKE_DASH = {
  solid: [],
  dashed: [6, 4],
  dotted: [2, 3],
  dashdot: [6, 3, 2, 3],
};

const PRECISION_GRID_DASH = {
  solid: [],
  dashed: [4, 4],
  dotted: [2, 3],
};

let trainingMode = false;
let eyedropperSeriesIndex = -1;
let eyedropperPrevTool = 'select';

function defaultVisual() {
  return {
    background: '#ffffff',
    fontFamily: '',
    grid: 'auto',
    gridStyle: 'solid',
    legendOrient: '',
    legendTitle: '',
    xDomain: '',
    yDomain: '',
    xLabelAngle: '',
    yLabelAngle: '',
    dataLabels: false,
    referenceLines: [],
  };
}

function ensureVisual(proj) {
  if (!proj) return defaultVisual();
  if (!proj.visual || typeof proj.visual !== 'object') proj.visual = defaultVisual();
  const def = defaultVisual();
  for (const k of Object.keys(def)) {
    if (proj.visual[k] === undefined) proj.visual[k] = def[k];
  }
  if (!Array.isArray(proj.visual.referenceLines)) proj.visual.referenceLines = [];
  return proj.visual;
}

function normalizeHexColor(c) {
  if (typeof c !== 'string') return null;
  const s = c.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  }
  return null;
}

// Convert inline $...$ LaTeX strings into readable Unicode for Vega SVG preview only
// (exported GT JSON keeps the exact original LaTeX strings untouched).
const LATEX_GREEK_MAP = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ',
  tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  times: '×', cdot: '·', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥',
  neq: '≠', approx: '≈', sim: '~', infty: '∞', circ: '°', degree: '°',
  to: '→', rightarrow: '→', leftarrow: '←', percent: '%',
};
const SUP_MAP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','+':'⁺','-':'⁻','=':'⁼','(':'⁽',')':'⁾','n':'ⁿ','i':'ⁱ' };
const SUB_MAP = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉','+':'₊','-':'₋','=':'₌','(':'₍',')':'₎' };

function latexToPreviewText(str) {
  if (typeof str !== 'string' || !str.includes('$')) return str;
  return str.replace(/\$([^$]+)\$/g, (_, expr) => {
    let s = expr;
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^}]*)\}/g, '$1');
    s = s.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)');
    s = s.replace(/\\sqrt\{([^}]*)\}/g, '√($1)');
    s = s.replace(/\\([a-zA-Z]+)/g, (m, cmd) => LATEX_GREEK_MAP[cmd] ?? cmd);
    s = s.replace(/\^\{([^}]*)\}/g, (__, g) => [...g].map(c => SUP_MAP[c] ?? c).join(''));
    s = s.replace(/\^([0-9a-zA-Z+\-])/g, (__, c) => SUP_MAP[c] ?? ('^' + c));
    s = s.replace(/_\{([^}]*)\}/g, (__, g) => [...g].map(c => SUB_MAP[c] ?? c).join(''));
    s = s.replace(/_([0-9a-zA-Z+\-])/g, (__, c) => SUB_MAP[c] ?? ('_' + c));
    return s.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
  });
}

function sanitizeSpecLatexForPreview(obj) {
  if (typeof obj === 'string') return latexToPreviewText(obj);
  if (Array.isArray(obj)) return obj.map(sanitizeSpecLatexForPreview);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'expr' || k === 'format') out[k] = v;
      else out[k] = sanitizeSpecLatexForPreview(v);
    }
    return out;
  }
  return obj;
}

function parseDomainText(str) {
  if (Array.isArray(str) && str.length === 2) {
    const a = Number(str[0]), b = Number(str[1]);
    return Number.isFinite(a) && Number.isFinite(b) && a !== b ? [a, b] : null;
  }
  if (typeof str !== 'string' || !str.trim()) return null;
  const parts = str.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  const a = Number(parts[0]), b = Number(parts[1]);
  return Number.isFinite(a) && Number.isFinite(b) && a !== b ? [a, b] : null;
}

function formatDomainText(dom) {
  if (Array.isArray(dom) && dom.length === 2 && Number.isFinite(Number(dom[0])) && Number.isFinite(Number(dom[1]))) {
    return `${dom[0]}, ${dom[1]}`;
  }
  return typeof dom === 'string' ? dom : '';
}

function parseReferenceLinesText(text) {
  if (Array.isArray(text)) return text;
  if (typeof text !== 'string' || !text.trim()) return [];
  const out = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^([xy])\s*=\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\s+(solid|dashed|dotted))?(?:\s+(#[0-9a-fA-F]{3,6}))?$/i);
    if (!m) continue;
    const val = Number(m[2]);
    if (!Number.isFinite(val)) continue;
    out.push({
      axis: m[1].toLowerCase(),
      value: val,
      style: (m[3] || 'dashed').toLowerCase(),
      color: normalizeHexColor(m[4]) || '#888888',
    });
  }
  return out;
}

function formatReferenceLinesText(lines) {
  if (!Array.isArray(lines) || !lines.length) return '';
  return lines
    .filter(rl => rl && (rl.axis === 'x' || rl.axis === 'y') && Number.isFinite(Number(rl.value)))
    .map(rl => `${rl.axis}=${rl.value} ${rl.style || 'dashed'} ${normalizeHexColor(rl.color) || '#888888'}`)
    .join('\n');
}

function rgbToHex(r, g, b) {
  const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}

function sampleImageColorAt(imgEl, x, y) {
  if (!imgEl || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const w = imgEl.naturalWidth || imgEl.width;
  const h = imgEl.naturalHeight || imgEl.height;
  if (!w || !h) return null;
  const cx = Math.max(0, Math.min(w - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(h - 1, Math.round(y)));
  try {
    const cv = document.createElement('canvas');
    const r = 1;
    const x0 = Math.max(0, cx - r), y0 = Math.max(0, cy - r);
    const sw = Math.min(w, cx + r + 1) - x0;
    const sh = Math.min(h, cy + r + 1) - y0;
    cv.width = sw;
    cv.height = sh;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgEl, x0, y0, sw, sh, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;
    const pixels = [];
    const nonWhite = [];
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 16) continue;
      const px = [data[i], data[i + 1], data[i + 2]];
      pixels.push(px);
      if (!(px[0] > 245 && px[1] > 245 && px[2] > 245)) nonWhite.push(px);
    }
    const pool = nonWhite.length ? nonWhite : pixels;
    if (!pool.length) return null;
    const med = idx => {
      const arr = pool.map(p => p[idx]).sort((a, b) => a - b);
      return arr[Math.floor(arr.length / 2)];
    };
    return rgbToHex(med(0), med(1), med(2));
  } catch {
    return null;
  }
}

function applyPrecisionVisual(compactSpec, proj) {
  if (!compactSpec || typeof compactSpec !== 'object') return compactSpec;
  const spec = JSON.parse(JSON.stringify(compactSpec));
  const v = ensureVisual(proj);
  const series = Array.isArray(proj?.series) ? proj.series : [];

  // 1. Background
  const bg = normalizeHexColor(v.background);
  if (bg && bg !== '#ffffff') spec.background = bg;

  // 2. Config (font, grid, labelAngle)
  const cfg = spec.config ? { ...spec.config } : {};
  if (v.fontFamily) cfg.font = v.fontFamily;
  const axisX = cfg.axisX ? { ...cfg.axisX } : {};
  const axisY = cfg.axisY ? { ...cfg.axisY } : {};
  if (v.grid && v.grid !== 'auto') {
    axisX.grid = v.grid === 'x' || v.grid === 'both';
    axisY.grid = v.grid === 'y' || v.grid === 'both';
    const gd = PRECISION_GRID_DASH[v.gridStyle];
    if (gd && gd.length && v.grid !== 'none') {
      if (axisX.grid) axisX.gridDash = gd;
      if (axisY.grid) axisY.gridDash = gd;
    }
  }
  const xAng = v.xLabelAngle !== '' && v.xLabelAngle !== null && v.xLabelAngle !== undefined ? Number(v.xLabelAngle) : null;
  const yAng = v.yLabelAngle !== '' && v.yLabelAngle !== null && v.yLabelAngle !== undefined ? Number(v.yLabelAngle) : null;
  if (Number.isFinite(xAng)) axisX.labelAngle = xAng;
  if (Number.isFinite(yAng)) axisY.labelAngle = yAng;
  if (Object.keys(axisX).length) cfg.axisX = axisX;
  if (Object.keys(axisY).length) cfg.axisY = axisY;
  if (Object.keys(cfg).length) spec.config = cfg;

  // 3. Helper to apply series color/strokeDash/shape/opacity & legend to an encoding/mark pair
  const applySeriesVisuals = (target, allowMarkColor) => {
    if (!target || typeof target !== 'object') return;
    const enc = target.encoding;
    if (enc && enc.color && enc.color.field) {
      const f = enc.color.field;
      if ((f === 'series' || f === 'series_id') && series.length) {
        const domain = series.map((s, i) => (f === 'series_id' ? 'S' + (i + 1) : s.name));
        const range = series.map(s => normalizeHexColor(s.color) || '#1f77b4');
        enc.color.scale = { ...(enc.color.scale || {}), domain, range };
      }
      if (v.legendOrient === 'none' || !proj.legend) {
        enc.color.legend = null;
      } else {
        const leg = enc.color.legend && typeof enc.color.legend === 'object' ? { ...enc.color.legend } : {};
        if (v.legendOrient) leg.orient = v.legendOrient;
        if (v.legendTitle) leg.title = v.legendTitle;
        if (Object.keys(leg).length) enc.color.legend = leg;
      }
      // Multi-series strokeDash
      if ((f === 'series' || f === 'series_id') && series.some(s => s.strokeDash && s.strokeDash !== 'solid')) {
        const mType = typeof target.mark === 'string' ? target.mark : target.mark?.type;
        if (mType === 'line' || mType === 'area' || !mType) {
          const domain = series.map((s, i) => (f === 'series_id' ? 'S' + (i + 1) : s.name));
          const range = series.map(s => PRECISION_STROKE_DASH[s.strokeDash || 'solid'] || []);
          enc.strokeDash = { field: f, type: 'nominal', scale: { domain, range }, legend: null };
        }
      }
      // Multi-series shape
      if ((f === 'series' || f === 'series_id') && series.some(s => s.shape && s.shape !== 'none' && s.shape !== 'circle')) {
        const mType = typeof target.mark === 'string' ? target.mark : target.mark?.type;
        if (mType === 'point' || mType === 'circle' || mType === 'square') {
          const domain = series.map((s, i) => (f === 'series_id' ? 'S' + (i + 1) : s.name));
          const range = series.map(s => (s.shape && s.shape !== 'none' ? s.shape : 'circle'));
          enc.shape = { field: f, type: 'nominal', scale: { domain, range }, legend: null };
        }
      }
    } else if (allowMarkColor && target.mark && series.length === 1) {
      const s0 = series[0];
      const col = normalizeHexColor(s0.color);
      const mObj = typeof target.mark === 'string' ? { type: target.mark } : { ...target.mark };
      if (col && mObj.type !== 'errorbar') mObj.color = col;
      if (s0.strokeDash && s0.strokeDash !== 'solid' && (mObj.type === 'line' || mObj.type === 'area')) {
        mObj.strokeDash = PRECISION_STROKE_DASH[s0.strokeDash];
      }
      if (s0.shape && s0.shape !== 'none' && mObj.type === 'point') {
        mObj.shape = s0.shape;
      }
      if (Number.isFinite(Number(s0.opacity)) && Number(s0.opacity) > 0 && Number(s0.opacity) < 1) {
        mObj.opacity = Math.round(Number(s0.opacity) * 10) / 10;
      }
      target.mark = mObj;
    }
    // Uniform opacity for multi-series
    if (target.mark && series.length > 1) {
      const ops = series.map(s => (Number.isFinite(Number(s.opacity)) ? Number(s.opacity) : 1));
      const minOp = Math.min(...ops);
      if (minOp > 0 && minOp < 1) {
        const mObj = typeof target.mark === 'string' ? { type: target.mark } : { ...target.mark };
        if (mObj.type !== 'errorbar') mObj.opacity = Math.round(minOp * 10) / 10;
        target.mark = mObj;
      }
    }
  };

  applySeriesVisuals(spec, !Array.isArray(spec.layer));
  if (Array.isArray(spec.layer)) {
    for (const lyr of spec.layer) applySeriesVisuals(lyr, true);
  }

  // 4. Axis scale domains (quantitative only)
  const applyDomain = (enc, axisKey, domStr) => {
    const dom = parseDomainText(domStr);
    if (!dom || !enc || !enc[axisKey]) return;
    if (enc[axisKey].type && enc[axisKey].type !== 'quantitative') return;
    enc[axisKey].scale = { ...(enc[axisKey].scale || {}), domain: dom };
  };
  applyDomain(spec.encoding, 'x', v.xDomain);
  applyDomain(spec.encoding, 'y', v.yDomain);
  if (Array.isArray(spec.layer)) {
    for (const lyr of spec.layer) {
      applyDomain(lyr.encoding, 'x', v.xDomain);
      applyDomain(lyr.encoding, 'y', v.yDomain);
    }
  }

  // 5. Reference lines (Cartesian specs only)
  const isRadialOrSpecial = Boolean(spec.usermeta?.chartType === 'radar' || spec.usermeta?.chartType === 'polar_bar' || spec.mark === 'arc' || spec.mark?.type === 'arc');
  if (!isRadialOrSpecial && Array.isArray(v.referenceLines) && v.referenceLines.length) {
    const ruleLayers = v.referenceLines
      .filter(rl => rl && (rl.axis === 'x' || rl.axis === 'y') && Number.isFinite(Number(rl.value)))
      .map(rl => {
        const dash = PRECISION_STROKE_DASH[rl.style || 'dashed'] || [6, 4];
        const mark = { type: 'rule', color: normalizeHexColor(rl.color) || '#888888' };
        if (dash.length) mark.strokeDash = dash;
        return {
          data: { values: [{}] },
          mark,
          encoding: { [rl.axis]: { datum: Number(rl.value) } },
        };
      });
    if (ruleLayers.length) {
      if (Array.isArray(spec.layer)) {
        spec.layer.push(...ruleLayers);
      } else if (spec.mark && spec.encoding) {
        const baseLayer = { mark: spec.mark, encoding: spec.encoding };
        delete spec.mark;
        delete spec.encoding;
        spec.layer = [baseLayer, ...ruleLayers];
      }
    }
  }

  // 6. Metadata marker (preserves usermeta.table_export!)
  spec.usermeta = {
    ...(spec.usermeta || {}),
    precision_mode: true,
    ...(v.dataLabels ? { data_labels: true } : {}),
  };

  return spec;
}

function activeSpecForExport(proj) {
  const base = makeSpec(proj);
  return trainingMode ? applyPrecisionVisual(base, proj) : base;
}

function syncVisualForm() {
  const sec = $('visualStyleSection');
  if (!sec) return;
  sec.hidden = !trainingMode;
  const v = ensureVisual(p);
  if ($('visBackground')) $('visBackground').value = normalizeHexColor(v.background) || '#ffffff';
  if ($('visFontFamily')) $('visFontFamily').value = v.fontFamily || '';
  if ($('visGrid')) $('visGrid').value = v.grid || 'auto';
  if ($('visGridStyle')) $('visGridStyle').value = v.gridStyle || 'solid';
  if ($('visLegendOrient')) $('visLegendOrient').value = v.legendOrient || '';
  if ($('visLegendTitle')) $('visLegendTitle').value = v.legendTitle || '';
  if ($('visXDomain')) $('visXDomain').value = formatDomainText(v.xDomain);
  if ($('visYDomain')) $('visYDomain').value = formatDomainText(v.yDomain);
  if ($('visXLabelAngle')) $('visXLabelAngle').value = v.xLabelAngle === '' || v.xLabelAngle === null || v.xLabelAngle === undefined ? '' : String(v.xLabelAngle);
  if ($('visYLabelAngle')) $('visYLabelAngle').value = v.yLabelAngle === '' || v.yLabelAngle === null || v.yLabelAngle === undefined ? '' : String(v.yLabelAngle);
  if ($('visDataLabels')) $('visDataLabels').checked = Boolean(v.dataLabels);
  if ($('visReferenceLines')) $('visReferenceLines').value = formatReferenceLinesText(v.referenceLines);
  // Update export button & review note labels
  if ($('exportGT')) $('exportGT').textContent = trainingMode ? '导出训练集 Precision GT ↗' : '导出 GT ↗';
  if ($('gtPreviewSummary')) $('gtPreviewSummary').textContent = trainingMode ? '查看训练集 Precision GT JSON' : '查看精简 GT JSON';
  if ($('exportModeNote')) {
    $('exportModeNote').innerHTML = trainingMode
      ? '训练集 Precision GT：包含科学语义 + 视觉外观（颜色/线型/点形/网格/图例/轴域/参考线）<br>工程：包含原图、像素、校准、来源和核对记录'
      : 'GT：只保留科学语义<br>工程：包含原图、像素、校准、来源和核对记录';
  }
}

function startSeriesEyedropper(seriesIndex) {
  if (!image) { toast('请先加载原图再使用吸管取色'); return; }
  eyedropperSeriesIndex = seriesIndex;
  eyedropperPrevTool = tool;
  if ($('canvas')) $('canvas').style.cursor = 'crosshair';
  toast(`吸管取色已开启：请在原图上点击「${p.series[seriesIndex]?.name || ('Series ' + (seriesIndex + 1))}」的颜色区域`);
}

function handleEyedropperClick(pt) {
  if (eyedropperSeriesIndex < 0) return false;
  const idx = eyedropperSeriesIndex;
  eyedropperSeriesIndex = -1;
  if ($('canvas')) $('canvas').style.cursor = '';
  const hex = sampleImageColorAt(image, pt.x, pt.y);
  if (hex && p.series[idx]) {
    change(() => {
      p.series[idx].color = hex;
    }, { form: true });
    toast(`已吸取颜色 ${hex} → ${p.series[idx].name}`);
  } else {
    toast('未能从该位置读取颜色');
  }
  return true;
}

function bindPrecisionVisualTools() {
  const toggle = $('trainingModeToggle');
  if (toggle) {
    toggle.checked = trainingMode;
    toggle.onchange = () => {
      trainingMode = toggle.checked;
      document.body.classList.toggle('training-mode', trainingMode);
      syncVisualForm();
      if (typeof syncSeriesList === 'function') syncSeriesList();
      else syncForm();
      render();
      toast(trainingMode ? '已切换到「训练集模式 (Precision)」：可编辑视觉属性并导出 Precision GT' : '已切换到「精简模式 (Compact GT)」');
    };
  }
  const bindField = (id, fn, evt = 'change') => {
    const el = $(id);
    if (!el) return;
    el.addEventListener(evt, () => {
      change(() => {
        const v = ensureVisual(p);
        fn(v, el);
      });
    });
  };
  bindField('visBackground', (v, el) => { v.background = normalizeHexColor(el.value) || '#ffffff'; }, 'input');
  bindField('visFontFamily', (v, el) => { v.fontFamily = el.value; });
  bindField('visGrid', (v, el) => { v.grid = el.value; });
  bindField('visGridStyle', (v, el) => { v.gridStyle = el.value; });
  bindField('visLegendOrient', (v, el) => { v.legendOrient = el.value; });
  bindField('visLegendTitle', (v, el) => { v.legendTitle = el.value.trim(); }, 'input');
  bindField('visXDomain', (v, el) => { v.xDomain = el.value.trim(); });
  bindField('visYDomain', (v, el) => { v.yDomain = el.value.trim(); });
  bindField('visXLabelAngle', (v, el) => { v.xLabelAngle = el.value; });
  bindField('visYLabelAngle', (v, el) => { v.yLabelAngle = el.value; });
  bindField('visDataLabels', (v, el) => { v.dataLabels = el.checked; });
  bindField('visReferenceLines', (v, el) => { v.referenceLines = parseReferenceLinesText(el.value); });
}
