// Incremental AI pre-annotation importer and prompt distribution module.
// Reuses existing calibration, measurement, overlay, table, and validation primitives
// without altering any existing manual annotation behavior.
const AI_PREANNOTATION_PROMPT = __AI_PREANNOTATION_PROMPT__;
const AI_PREANNOTATION_TRAINING_PROMPT = __AI_PREANNOTATION_TRAINING_PROMPT__;
const AI_PREANNOTATION_SCRIPT_B64 = __AI_PREANNOTATION_SCRIPT_B64__;
const AI_PREANNOTATION_VALIDATOR_B64 = __AI_PREANNOTATION_VALIDATOR_B64__;

function decodeUtf8Base64(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function sanitizeLatexJsonEscapes(s) {
  let out = '';
  let inStr = false;
  let inMath = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (!inStr) {
      out += ch;
      if (ch === '"') { inStr = true; inMath = false; }
      continue;
    }
    if (ch === '"') {
      out += ch;
      inStr = false;
      inMath = false;
      continue;
    }
    if (ch === '$') {
      inMath = !inMath;
      out += ch;
      continue;
    }
    if (ch === '\\' && i + 1 < s.length) {
      const nxt = s[i + 1];
      if (nxt === '"' || nxt === '\\' || nxt === '/') {
        out += '\\' + nxt;
        i++;
        continue;
      }
      if (nxt === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) {
        out += s.slice(i, i + 6);
        i += 5;
        continue;
      }
      if (nxt === '$') {
        out += '\\\\$';
        i++;
        continue;
      }
      if (nxt === 'b' || nxt === 'f' || nxt === 'n' || nxt === 'r' || nxt === 't') {
        const after = s[i + 2] || '';
        if (inMath && (nxt === 'b' || nxt === 'f' || /[a-zA-Z]/.test(after))) {
          out += '\\\\';
          continue;
        }
        out += '\\' + nxt;
        i++;
        continue;
      }
      out += '\\\\';
      continue;
    }
    out += ch;
  }
  return out;
}

function parseAiPreannotationText(text) {
  if (typeof text !== 'string' || !text.trim()) throw Error('预标注 JSON 内容为空');
  let cleaned = text.trim();
  const fence = cleaned.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i);
  if (fence) cleaned = fence[1].trim();
  else {
    const first = cleaned.search(/[\[{]/);
    const lastObj = cleaned.lastIndexOf('}');
    const lastArr = cleaned.lastIndexOf(']');
    const last = Math.max(lastObj, lastArr);
    if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1);
  }
  cleaned = sanitizeLatexJsonEscapes(cleaned);
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    throw Error('预标注 JSON 解析失败：' + err.message);
  }
}

function normalizeAiBatchPayload(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.items)) return parsed.items;
    if (parsed.items && typeof parsed.items === 'object') {
      return Object.entries(parsed.items).map(([k, v]) => (v && typeof v === 'object' ? { image: v.image || k, ...v } : v));
    }
    if (Array.isArray(parsed.results)) return parsed.results;
    return [parsed];
  }
  throw Error('预标注 JSON 必须是对象或数组');
}

function aiParseNumber(raw) {
  if (raw === undefined || raw === null || raw === '') return { hasValue: false };
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? { hasValue: true, value: raw, isPercent: false } : { hasValue: false };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { hasValue: false };
    const pct = printedPercent(trimmed);
    if (pct !== null) return { hasValue: true, value: pct, isPercent: true };
    const normalized = trimmed.replaceAll(',', '').replaceAll('−', '-').replaceAll('–', '-');
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) {
      const value = Number(normalized);
      if (Number.isFinite(value)) return { hasValue: true, value, isPercent: false };
    }
  }
  return { hasValue: false };
}

function aiPointFactory(raw, imageWidth, imageHeight) {
  const space = raw.coord_space || raw.coordSpace || 'norm1000';
  const refSize = Array.isArray(raw.image_size) && raw.image_size.length === 2 &&
    finite(raw.image_size[0]) && finite(raw.image_size[1]) && raw.image_size[0] > 0 && raw.image_size[1] > 0
    ? raw.image_size : null;
  const W = finite(imageWidth) && imageWidth > 0 ? imageWidth : (refSize ? refSize[0] : 1000);
  const H = finite(imageHeight) && imageHeight > 0 ? imageHeight : (refSize ? refSize[1] : 1000);
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  const toPoint = pt => {
    if (!pt) return null;
    let x, y;
    if (Array.isArray(pt) && pt.length >= 2) { x = Number(pt[0]); y = Number(pt[1]); }
    else if (typeof pt === 'object' && pt !== null) { x = Number(pt.x); y = Number(pt.y); }
    else return null;
    if (!finite(x) || !finite(y)) return null;
    if (space === 'norm1000') {
      x = x * W / 1000;
      y = y * H / 1000;
    } else if (space === 'norm1') {
      x = x * W;
      y = y * H;
    } else if (refSize && (refSize[0] !== W || refSize[1] !== H)) {
      x = x * W / refSize[0];
      y = y * H / refSize[1];
    }
    return { x: clamp(x, W), y: clamp(y, H) };
  };
  const toScalar = (val, axis) => {
    const n = Number(val);
    if (!finite(n)) return null;
    const dim = axis === 'x' ? W : H;
    if (space === 'norm1000') return clamp(n * dim / 1000, dim);
    if (space === 'norm1') return clamp(n * dim, dim);
    if (refSize) {
      const refDim = axis === 'x' ? refSize[0] : refSize[1];
      if (refDim !== dim) return clamp(n * dim / refDim, dim);
    }
    return clamp(n, dim);
  };
  return { space, W, H, toPoint, toScalar };
}

function aiMarkPercentCell(proj, row, field, channel) {
  if (!channel) return;
  if (channel === 'theta') {
    proj.valueMode = 'percent';
    return;
  }
  if (!isPercentStack(proj)) {
    (row._percentData ??= {})[field] = channel;
  }
}

function aiApplyAxes(proj, raw, geom, warnings) {
  const axesIn = raw.axes || {};
  const required = requiredAxes(proj);
  const temporalAxis = smoothTimeAxis(proj);
  for (const axis of ['x', 'y', 'r']) {
    const spec = axesIn[axis];
    if (!spec || !proj.axes[axis]) continue;
    const cal = proj.axes[axis];
    if (spec.type === 'log' || spec.type === 'linear') cal.type = spec.type;
    if (cal.type==='log'&&spec.base!==undefined) cal.base=checkedLogBase(spec.base);
    if (spec.percent === true) {
      (proj.percentLabels ??= {})[axis] = true;
    }
    const pt1 = geom.toPoint(spec.p1 ?? spec.point1);
    const pt2 = geom.toPoint(spec.p2 ?? spec.point2);
    if (axis === temporalAxis) {
      try {
        const t1 = present(spec.v1) ? parseSmoothTime(String(spec.v1)) : null;
        const t2 = present(spec.v2) ? parseSmoothTime(String(spec.v2)) : null;
        if (pt1 && pt2 && t1 && t2) {
          cal.point1 = pt1; cal.point2 = pt2;
          cal.p1 = axis === 'x' ? pt1.x : pt1.y;
          cal.p2 = axis === 'x' ? pt2.x : pt2.y;
          cal.timeLabels = [t1.label, t2.label];
          cal.v1 = t1.time; cal.v2 = t2.time;
          cal.calibrated = cal.p1 !== cal.p2 && cal.v1 !== cal.v2;
        }
      } catch (err) {
        warnings.push(`${axis.toUpperCase()} 时间轴校准无效：${err.message}`);
      }
      continue;
    }
    const v1Parsed = aiParseNumber(spec.v1);
    const v2Parsed = aiParseNumber(spec.v2);
    if (v1Parsed.isPercent || v2Parsed.isPercent) {
      (proj.percentLabels ??= {})[axis] = true;
    }
    if (pt1 && pt2 && v1Parsed.hasValue && v2Parsed.hasValue) {
      const coord = axis === 'x' ? 'x' : 'y';
      cal.point1 = pt1;
      cal.point2 = pt2;
      cal.p1 = pt1[coord];
      cal.p2 = pt2[coord];
      cal.v1 = v1Parsed.value;
      cal.v2 = v2Parsed.value;
      try {
        axisTransform(cal);
        cal.calibrated = true;
      } catch (err) {
        cal.calibrated = false;
        if (required.includes(axis)) warnings.push(`${axis.toUpperCase()} 轴校准参数异常：${err.message}`);
      }
    } else if (required.includes(axis) && (spec.p1 || spec.p2 || present(spec.v1) || present(spec.v2))) {
      warnings.push(`${axis.toUpperCase()} 轴校准点不完整，需人工补全`);
    }
  }
}

function aiBuildSeriesAndCategories(proj, raw) {
  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  const multi = splitViolin(proj) || proj.kind.endsWith('_n') || isStack(proj) || isRadarStack(proj) || hasLayerOrder(proj);
  // Build series list
  let seriesDefs = [];
  if (Array.isArray(raw.series) && raw.series.length) {
    seriesDefs = raw.series.map((s, idx) => typeof s === 'string'
      ? { name: s }
      : { name: String(s?.name ?? `Series ${idx + 1}`), role: s?.role, yAxis: s?.y_axis ?? s?.yAxis });
  } else {
    const inferred = unique(dataArr.map(d => d?.series).filter(present).map(String));
    seriesDefs = inferred.length ? inferred.map(name => ({ name })) : [{ name: 'Series 1' }];
  }
  if (proj.kind.endsWith('_1') && seriesDefs.length > 1) {
    seriesDefs = [seriesDefs[0]];
  }
  proj.series = seriesDefs.map((s, i) => {
    const obj = {
      key: newKey('series'),
      name: isViolin(proj) ? barCategoryLabel(s.name) : s.name || `Series ${i + 1}`,
      color: SERIES_COLORS[i % SERIES_COLORS.length]
    };
    if (isComposite(proj)) obj.role = s.role === 'line' ? 'line' : 'bar';
    if (hasLayerOrder(proj)) obj.stackOrder = i;
    if (supportsSeriesAxes(proj)) obj.yAxis = s.yAxis ?? seriesSide(proj,obj);
    if (isLine(proj)&&!proj._axisPart) {
      const type=raw.series?.[i]?.error_type??raw.error_type;
      if(type==='band')obj.errorBand=true;
      if(type==='bar')obj.errorBar=true;
    }
    return obj;
  });

  // Build categories list
  const field = categoryField(proj);
  const needsCategories = isViolin(proj) || isBar(proj) || isBox(proj) || isPie(proj) || isRadar(proj) || isForest(proj) ||
    isNominalArea(proj) || !!lineCategoryAxis(proj) || proj.xType === 'ordinal';
  if (needsCategories) {
    let catNames = [];
    if (Array.isArray(raw.categories) && raw.categories.length) {
      const allStringNull = raw.categories.filter(c => c === 'null').length > 1;
      catNames = raw.categories.map(c => {
        const v = allStringNull && c === 'null' ? null : c;
        return hasBarPositions(proj) ? barCategoryLabel(v) : String(v ?? '');
      });
    } else {
      const seen = [];
      for (const d of dataArr) {
        const val = d?.category ?? (lineCategoryAxis(proj) ? d?.[lineCategoryAxis(proj)] : undefined) ?? (proj.xType === 'ordinal' ? d?.x : undefined);
        if (present(val) && !seen.includes(String(val))) seen.push(String(val));
      }
      catNames = seen;
    }
    proj.categoryObjects = catNames.map(name => ({
      key: newKey('category'),
      name: hasBarPositions(proj) ? barCategoryLabel(name) : String(name)
    }));
    proj.categories = proj.categoryObjects.map(c => c.name);
  }
  if (!multi && raw.legend === undefined) proj.legend = false;
  else if (typeof raw.legend === 'boolean') proj.legend = raw.legend;
}

function aiResolveSeries(proj, item) {
  if (Number.isInteger(item?.series_index) && proj.series[item.series_index]) {
    return proj.series[item.series_index];
  }
  if (present(item?.series)) {
    const found = proj.series.find(s => s.name === String(item.series));
    if (found) return found;
    if (!proj.kind.endsWith('_1')) {
      const created = newObject(proj, 'series', String(item.series));
      if (isComposite(proj)) created.role = 'bar';
      proj.series.push(created);
      return created;
    }
  }
  return proj.series[0];
}

function aiResolveCategory(proj, item, fallbackField) {
  if (Number.isInteger(item?.category_index) && proj.categoryObjects[item.category_index]) {
    return proj.categoryObjects[item.category_index];
  }
  const rawName = item?.category ?? (fallbackField ? item?.[fallbackField] : undefined);
  const name = hasBarPositions(proj) ? barCategoryLabel(rawName) : (present(rawName) ? String(rawName) : null);
  if (name !== null) {
    const found = proj.categoryObjects.find(c => c.name === name);
    if (found) return found;
    const created = { key: newKey('category'), name };
    proj.categoryObjects.push(created);
    proj.categories = proj.categoryObjects.map(c => c.name);
    return created;
  }
  return proj.categoryObjects[0] ?? null;
}

function aiNormalizeAxisDataType(raw) {
  if (typeof raw !== 'string') return undefined;
  const t = raw.trim().toLowerCase();
  if (['nominal', 'categorical', 'category', 'discrete', 'string', 'text'].includes(t)) return 'nominal';
  if (['ordinal', 'ordered'].includes(t)) return 'ordinal';
  if (['temporal', 'time', 'date', 'datetime'].includes(t)) return 'temporal';
  if (['quantitative', 'numeric', 'number', 'continuous', 'linear', 'log'].includes(t)) return 'quantitative';
  return undefined;
}

function aiLooksLikeSmoothTime(val) {
  if (typeof val !== 'string' || !val.trim()) return false;
  if (aiParseNumber(val).hasValue) return false;
  try {
    parseSmoothTime(val);
    return true;
  } catch {
    return false;
  }
}

function importAiPreannotation(raw, { imageWidth, imageHeight, imageElement, axisPart } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error('预标注内容必须是一个 JSON 对象');
  }
  const warnings = [];
  const metaBase = {
    importedAt: new Date().toISOString(),
    model: typeof raw.model === 'string' ? raw.model : '',
    coordSpace: raw.coord_space || raw.coordSpace || 'norm1000'
  };

  if (raw.supported === false) {
    const reason = String(raw.unsupported_reason || raw.reason || '模型判定该图表暂不被当前平台支持');
    return {
      supported: false,
      reason,
      warnings,
      meta: { ...metaBase, supported: false, reason, warnings }
    };
  }

  let rawKind = String(raw.kind || '').trim();
  if (!rawKind) throw Error('预标注 JSON 缺少 kind（图表类型）');
  if(rawKind==='histogram_line'||rawKind==='scatter_line'){
    const scatter=rawKind==='scatter_line',first=scatter?raw.points:raw.bars;
    if(!(scatter?pointKinds:histogramLineKinds).includes(first?.kind)||!curveKinds.includes(raw.lines?.kind))throw Error('请指定两层类型并共用连续 X 轴');
    const parts=[first,raw.lines].map(({kind,data,series,legend},index)=>
      importAiPreannotation({...raw,kind,data,series,legend,x_type:scatter?raw.x_type??'quantitative':'quantitative',y_type:'quantitative'},
        {imageWidth,imageHeight,imageElement,axisPart:index?'curve':'base'}));
    const [base,lines]=parts.map(part=>part.project);
    delete base._axisPart;delete lines._axisPart;
    if(scatter){
      base.seriesMapping=first.mapping??'color';
      lines.seriesMapping=raw.lines.mapping??'color';
      if(!['color','shape','both'].includes(base.seriesMapping)||!['color','strokeDash','both'].includes(lines.seriesMapping))
        throw Error('散点或曲线系列映射无效');
      lines.series.forEach((series,i)=>{
        series.curveType=raw.lines.series?.[i]?.curve_type??raw.lines.curve_type??defaultScatterCurve;
      });
      lines.kind=lines.kind.endsWith('_1')?'line_1':'line_n';
    }
    const project=pairedProject(base,lines,raw.shared_color===true);
    const warnings=[...new Set(parts.flatMap(part=>part.warnings))];
    project.aiPreannotation={...metaBase,supported:true,warnings,rowCount:base.rows.length+lines.rows.length};
    return {supported:true,project,warnings,meta:project.aiPreannotation};
  }
  const wantsError = rawKind.endsWith('_error') || raw.error_bars === true ||
    (Array.isArray(raw.data) && raw.data.some(d => d && (d.lower_px || d.upper_px || present(d.lower) || present(d.upper))));
  const baseKind = rawKind.replace(/_error$/, '');
  if (!KINDS.includes(baseKind) && !LEGACY_BUBBLE_KINDS.includes(baseKind)) {
    throw Error(`不支持的图表类型 kind="${rawKind}"`);
  }
  let initKind = (wantsError && ['barh_1', 'barh_n', 'barv_1', 'barv_n'].includes(baseKind))
    ? baseKind + '_error' : baseKind;

  let xType = aiNormalizeAxisDataType(raw.x_type ?? raw.xType);
  let yType = aiNormalizeAxisDataType(raw.y_type ?? raw.yType);
  if (baseKind === 'line_1' || baseKind === 'line_n') {
    const xIsTime = xType === 'temporal' || (!xType && (aiLooksLikeSmoothTime(raw.axes?.x?.v1) || aiLooksLikeSmoothTime(raw.axes?.x?.v2)));
    const yIsTime = yType === 'temporal' || (!yType && (aiLooksLikeSmoothTime(raw.axes?.y?.v1) || aiLooksLikeSmoothTime(raw.axes?.y?.v2)));
    if (xIsTime || yIsTime) {
      initKind = baseKind === 'line_1' ? 'line_smooth_1' : 'line_smooth_n';
      if (xIsTime) xType = 'temporal';
      if (yIsTime) yType = 'temporal';
    }
  }

  if (baseKind === 'scatter_1' || baseKind === 'scatter_n') {
    const xNom = xType === 'nominal' || xType === 'ordinal';
    const yNom = yType === 'nominal' || yType === 'ordinal';
    if (xNom !== yNom) {
      initKind = baseKind === 'scatter_1' ? 'scatter_category_1' : 'scatter_category_n';
      if (xNom) { xType = 'nominal'; yType = 'quantitative'; }
      else { yType = 'nominal'; xType = 'quantitative'; }
    }
  }
  if (initKind === 'scatter_category_1' || initKind === 'scatter_category_n') {
    if (yType === 'nominal' || yType === 'ordinal') { yType = 'nominal'; xType = 'quantitative'; }
    else { xType = 'nominal'; yType = 'quantitative'; }
  }

  const proj = fresh(initKind, xType, yType);
  if(axisPart)proj._axisPart=axisPart;
  proj.title = typeof raw.title === 'string' ? raw.title : '';
  proj.xTitle = typeof (raw.x_title ?? raw.xTitle) === 'string' ? (raw.x_title ?? raw.xTitle) : '';
  proj.yTitle = typeof (raw.y_title ?? raw.yTitle) === 'string' ? (raw.y_title ?? raw.yTitle) : '';
  proj.notes = typeof raw.notes === 'string' ? raw.notes : '';
  if (typeof raw.legend === 'boolean') proj.legend = raw.legend;

  if ((isComposite(proj) || supportsSeriesAxes(proj)) && (raw.dual_y === true || raw.dualYAxis === true || raw.axes?.r)) {
    proj.dualYAxis = true;
    if(isComposite(proj)||isHistogram(proj))proj.barAxis=raw.bar_axis??raw.bars?.y_axis??'left';
    proj.axes.r ??= newRightAxis();
    proj.rightYTitle = typeof (raw.right_y_title ?? raw.rightYTitle) === 'string' ? (raw.right_y_title ?? raw.rightYTitle) : '';
  }
  if (isComposite(proj) && wantsError) proj.errorBars = true;

  const geom = aiPointFactory(raw, imageWidth, imageHeight);

  // Special chart families handled cleanly with native structures
  if (isViolin(proj)) {
    aiImportViolin(proj, raw, geom, warnings);
  } else if (isHeatmap(proj)) {
    aiImportHeatmap(proj, raw, geom, warnings, imageElement);
  } else if (isMultiRingPie(proj)) {
    aiImportMultiRingPie(proj, raw, geom, warnings);
  } else if (isPie(proj)) {
    aiImportPie(proj, raw, geom, warnings);
  } else if (isBox(proj)) {
    aiImportBoxplot(proj, raw, geom, warnings);
  } else if (isRadar(proj)) {
    aiImportRadar(proj, raw, geom, warnings);
  } else if (isForest(proj)) {
    aiImportForest(proj, raw, geom, warnings);
  } else if (isMosaic(proj)) {
    aiImportMosaic(proj, raw, geom, warnings);
  } else if (isHistogram(proj)) {
    aiImportHistogram(proj, raw, geom, warnings);
  } else if (isBubble(proj)) {
    aiImportBubble(proj, raw, geom, warnings, imageElement);
  } else if (isArea(proj)) {
    aiImportArea(proj, raw, geom, warnings);
  } else if (isAxislessStack(proj)) {
    aiImportAxislessStack(proj, raw, geom, warnings);
  } else if (isPercentStack(proj)) {
    aiImportPercentStack(proj, raw, geom, warnings);
  } else if (isStack(proj)) {
    aiImportStandardStack(proj, raw, geom, warnings);
  } else if (isWaterfall(proj)) {
    aiImportWaterfall(proj, raw, geom, warnings);
  } else if (isBar(proj)) {
    aiImportBarOrComposite(proj, raw, geom, warnings);
  } else {
    aiImportLineOrScatter(proj, raw, geom, warnings);
  }

  // Always enforce human verification before GT export
  proj.reviewed = false;
  proj.reviewedAt = null;
  // Apply optional Training Mode (Precision) visual metadata if present.
  if (typeof ensureVisual === 'function' && (raw.visual || raw.mode === 'training' || (Array.isArray(raw.series) && raw.series.some(s => s && (s.color || s.color_px || s.stroke_dash || s.shape || s.opacity !== undefined))))) {
    const vis = ensureVisual(proj);
    const rv = raw.visual && typeof raw.visual === 'object' ? raw.visual : {};
    if (typeof normalizeHexColor === 'function' && normalizeHexColor(rv.background)) vis.background = normalizeHexColor(rv.background);
    if (typeof rv.font_family === 'string' && ['sans-serif', 'serif', 'monospace'].includes(rv.font_family)) vis.fontFamily = rv.font_family;
    if (typeof rv.grid === 'string' && ['none', 'x', 'y', 'both'].includes(rv.grid)) vis.grid = rv.grid;
    if (typeof rv.grid_style === 'string' && ['solid', 'dashed', 'dotted'].includes(rv.grid_style)) vis.gridStyle = rv.grid_style;
    if (typeof rv.legend_orient === 'string') vis.legendOrient = rv.legend_orient;
    if (typeof rv.legend_title === 'string') vis.legendTitle = rv.legend_title;
    if (Array.isArray(rv.x_domain) && rv.x_domain.length === 2) vis.xDomain = formatDomainText(rv.x_domain);
    if (Array.isArray(rv.y_domain) && rv.y_domain.length === 2) vis.yDomain = formatDomainText(rv.y_domain);
    if (rv.x_label_angle !== undefined && rv.x_label_angle !== null && finite(Number(rv.x_label_angle))) vis.xLabelAngle = String(Number(rv.x_label_angle));
    if (rv.y_label_angle !== undefined && rv.y_label_angle !== null && finite(Number(rv.y_label_angle))) vis.yLabelAngle = String(Number(rv.y_label_angle));
    if (typeof rv.data_labels === 'boolean') vis.dataLabels = rv.data_labels;
    if (Array.isArray(rv.reference_lines)) {
      vis.referenceLines = rv.reference_lines
        .filter(rl => rl && (rl.axis === 'x' || rl.axis === 'y') && finite(Number(rl.value)))
        .map(rl => ({
          axis: rl.axis,
          value: Number(rl.value),
          style: ['solid', 'dashed', 'dotted'].includes(rl.style) ? rl.style : 'dashed',
          color: (typeof normalizeHexColor === 'function' && normalizeHexColor(rl.color)) || '#888888',
        }));
    }
    if (Array.isArray(raw.series) && Array.isArray(proj.series)) {
      raw.series.forEach((rs, idx) => {
        if (!rs || typeof rs !== 'object') return;
        const target = proj.series[idx] || proj.series.find(ps => ps.name === rs.name);
        if (!target) return;
        let sampled = null;
        if (rs.color_px && imageElement && typeof sampleImageColorAt === 'function') {
          const pt = geom.toPoint(rs.color_px);
          if (pt) sampled = sampleImageColorAt(imageElement, pt.x, pt.y);
        }
        const fallbackHex = typeof normalizeHexColor === 'function' ? normalizeHexColor(rs.color) : null;
        if (sampled) target.color = sampled;
        else if (fallbackHex) target.color = fallbackHex;
        if (typeof rs.stroke_dash === 'string' && ['solid', 'dashed', 'dotted', 'dashdot'].includes(rs.stroke_dash)) target.strokeDash = rs.stroke_dash;
        if (typeof rs.shape === 'string' && ['none', 'circle', 'square', 'triangle-up', 'triangle-down', 'diamond', 'cross'].includes(rs.shape)) target.shape = rs.shape;
        if (rs.opacity !== undefined && rs.opacity !== null && finite(Number(rs.opacity))) {
          const op = Number(rs.opacity);
          if (op > 0 && op <= 1) target.opacity = Math.round(op * 10) / 10;
        }
      });
    }
  }

  proj.aiPreannotation = {
    ...metaBase,
    supported: true,
    warnings,
    rowCount: proj.rows.length
  };
  ensureIdentities(proj);

  return {
    supported: true,
    project: proj,
    warnings,
    meta: proj.aiPreannotation
  };
}

function aiImportWaterfall(proj, raw, geom, warnings) {
  const axis = valueAxis(proj);
  aiApplyAxes(proj, raw, geom, warnings);
  const data = Array.isArray(raw.data) ? raw.data : [];
  const rawCats = Array.isArray(raw.categories) && raw.categories.length
    ? raw.categories.map(c => (c === null || c === undefined ? '' : String(c).trim()))
    : [...new Set(data.map(d => (d?.category ?? d?.x ?? d?.y ?? '')).map(v => String(v).trim()))];
  if (rawCats.length) {
    proj.categories = rawCats;
    proj.categoryObjects = rawCats.map((name, i) => ({ key: 'c_' + (i + 1), name: barCategoryLabel(name) }));
  }
  if (stackedWaterfall(proj)) {
    const rawSeries = Array.isArray(raw.series) && raw.series.length
      ? raw.series.map(s => (typeof s === 'string' ? s : s?.name || '')).filter(Boolean)
      : [...new Set(data.map(d => d?.series).filter(Boolean).map(String))];
    if (rawSeries.length) {
      proj.series = rawSeries.map((name, i) => ({ key: 's_' + (i + 1), name, color: defaultColor(i) }));
    }
  }
  // Set per-category role from data
  proj.categoryObjects.forEach((cat, i) => {
    const hit = data.find(d => d && (d.category_index === i || String(d.category ?? d.x ?? d.y ?? '').trim() === cat.name));
    if (hit && (hit.role === 'total' || hit.role === 'change')) cat.role = hit.role;
    else cat.role = (i === 0 || i === proj.categoryObjects.length - 1) ? 'total' : 'change';
  });
  syncWaterfall(proj);
  const ax = proj.axes[axis];
  const measureAxis = pt => {
    if (!pt || !ax?.calibrated) return null;
    const coord = axis === 'x' ? pt.x : pt.y;
    return precisionRound(proj, axis, pixelToValue(ax, coord));
  };
  const used = new Set();
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const catName = String(item.category ?? item.x ?? item.y ?? '').trim();
    const sName = item.series ? String(item.series).trim() : '';
    const idx = proj.rows.findIndex((r, ri) => !used.has(ri) &&
      (Number.isInteger(item.category_index) ? proj.categoryObjects[item.category_index]?.key === r._categoryKey : r.category === barCategoryLabel(catName)) &&
      (!stackedWaterfall(proj) || !sName || r.series === sName));
    if (idx < 0) continue;
    used.add(idx);
    const row = proj.rows[idx];
    const proof = proj.evidence[idx] ?? (proj.evidence[idx] = {});
    const valParsed = aiParseNumber(item.value);
    if (valParsed.hasValue) {
      row.value = valParsed.value;
      if (valParsed.isPercent) row._percentData = { value: true };
      proof.source = 'label';
      proof.role = 'transcribed';
    } else {
      const endPt = geom.toPoint(item.end_px ?? item.px);
      const startPt = geom.toPoint(item.start_px);
      const endVal = measureAxis(endPt);
      const startVal = measureAxis(startPt);
      if (finite(endVal)) {
        row.measuredEnd = endVal;
        proof.pixel = endPt;
        proof.source = 'ai_preannotation';
      }
      if (finite(startVal)) {
        row.measuredStart = startVal;
        proof.startPixel = startPt;
      }
    }
  }
  syncWaterfall(proj);
}

function aiImportBarOrComposite(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const coord = valueAxis(proj);
  const dataArr = Array.isArray(raw.data) ? raw.data : [];

  for (const [idx, item] of dataArr.entries()) {
    if (!item || typeof item !== 'object') continue;
    const cat = aiResolveCategory(proj, item);
    const ser = aiResolveSeries(proj, item);
    if (!cat || !ser) continue;
    const mAxis = measurementAxis(proj, ser.key);
    const axisCal = proj.axes[mAxis];
    const row = {
      category: cat.name,
      series: ser.name,
      _categoryKey: cat.key,
      _seriesKey: ser.key,
      value: null
    };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };

    // Priority 1: Printed numeric label
    const valPrinted = aiParseNumber(item.value);
    if (valPrinted.hasValue) {
      row.value = valPrinted.value;
      if (valPrinted.isPercent) aiMarkPercentCell(proj, row, 'value', mAxis);
      ev.role = 'transcribed';
      ev.source = 'ai_printed_label';
    } else {
      const pt = geom.toPoint(item.px);
      if (pt) {
        ev.pixel = pt;
        if (axisCal?.calibrated) {
          row.value = measureProjectAxis(proj, mAxis, pt[coord]);
        } else {
          warnings.push(`第 ${idx + 1} 条记录缺少 ${mAxis.toUpperCase()} 轴校准，无法自动换算数值`);
        }
      }
    }

    // Error bars (per-field printed label vs pixel evidence)
    const isLineRole = isComposite(proj) && ser.role === 'line';
    if (!isLineRole && (proj.errorBars || item.lower_px || item.upper_px || present(item.lower) || present(item.upper))) {
      for (const field of ['lower', 'upper']) {
        const parsed = aiParseNumber(item[field]);
        if (parsed.hasValue) {
          row[field] = parsed.value;
          if (parsed.isPercent) aiMarkPercentCell(proj, row, field, mAxis);
        } else {
          const ept = geom.toPoint(item[field + '_px']);
          if (ept) {
            ev[field + 'Pixel'] = ept;
            if (axisCal?.calibrated) {
              row[field] = measureProjectAxis(proj, mAxis, ept[coord]);
            }
          }
        }
      }
      if (finite(row.lower) && finite(row.upper) && row.lower > row.upper) {
        [row.lower, row.upper] = [row.upper, row.lower];
        [ev.lowerPixel, ev.upperPixel] = [ev.upperPixel, ev.lowerPixel];
      }
    }
    if (isLineRole && finite(item.path_order)) row.path_order = item.path_order;

    proj.rows.push(row);
    proj.evidence.push(ev);
  }
}

function aiImportStandardStack(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const coord = valueAxis(proj);
  const axisCal = proj.axes[coord];
  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  const runningTotals = new Map();

  for (const [idx, item] of dataArr.entries()) {
    if (!item || typeof item !== 'object') continue;
    const cat = aiResolveCategory(proj, item);
    const ser = aiResolveSeries(proj, item);
    if (!cat || !ser) continue;
    const rank = Number.isInteger(item.stack_order) ? item.stack_order : proj.series.findIndex(s => s.key === ser.key);
    const row = {
      category: cat.name,
      series: ser.name,
      _categoryKey: cat.key,
      _seriesKey: ser.key,
      stack_order: rank,
      value: null
    };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };
    const valPrinted = aiParseNumber(item.value);
    const startPrinted = aiParseNumber(item.start);
    const endPrinted = aiParseNumber(item.end);

    if (valPrinted.hasValue) {
      row.value = valPrinted.value;
      if (valPrinted.isPercent) aiMarkPercentCell(proj, row, 'value', coord);
      const prev = runningTotals.get(cat.key) ?? 0;
      row.start = startPrinted.hasValue ? startPrinted.value : prev;
      row.end = endPrinted.hasValue ? endPrinted.value : decimalDifference(row.start, -row.value);
      runningTotals.set(cat.key, row.end);
      ev.role = 'transcribed';
      ev.source = 'ai_printed_label';
    } else {
      const startPt = geom.toPoint(item.start_px);
      const endPt = geom.toPoint(item.end_px ?? item.px);
      if (startPt) ev.startPixel = startPt;
      if (endPt) ev.pixel = endPt;
      if (axisCal?.calibrated && startPt && endPt) {
        row.start = measureProjectAxis(proj, coord, startPt[coord]);
        row.end = measureProjectAxis(proj, coord, endPt[coord]);
        updateStackAmount(row);
      } else if (startPt || endPt) {
        warnings.push(`堆叠第 ${idx + 1} 段缺少完整起止像素或坐标校准`);
      }
    }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
}

function aiImportPercentStack(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const coord = valueAxis(proj);
  const axisCal = proj.axes[coord];
  const dataArr = Array.isArray(raw.data) ? raw.data : [];

  for (const item of dataArr) {
    if (!item || typeof item !== 'object') continue;
    const cat = aiResolveCategory(proj, item);
    const ser = aiResolveSeries(proj, item);
    if (!cat || !ser) continue;
    const row = {
      category: cat.name,
      series: ser.name,
      _categoryKey: cat.key,
      _seriesKey: ser.key,
      value: null
    };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };
    const valPrinted = aiParseNumber(item.value);
    if (valPrinted.hasValue) {
      row.value = valPrinted.value;
      ev.valueOverride = true;
      ev.role = 'transcribed';
      ev.source = 'ai_printed_label';
    } else {
      const startPt = geom.toPoint(item.start_px);
      const endPt = geom.toPoint(item.end_px ?? item.px);
      if (startPt) ev.startPixel = startPt;
      if (endPt) ev.pixel = endPt;
      if (axisCal?.calibrated && startPt && endPt) {
        updatePercentStackValue(proj, row, ev);
      }
    }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
  try { syncPercentStackRatios(proj); } catch {}
}

function aiImportAxislessStack(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  const cfg = raw.stack_entry || raw.stackEntry || {};
  const mode = STACK_ENTRY_MODES.includes(cfg.mode) ? cfg.mode : 'percent';
  proj.stackEntry = newStackEntry(mode, 'ratio');
  if (cfg.single_category && proj.categoryObjects[0]) {
    proj.stackEntry.singleCategory = proj.categoryObjects[0].key;
  }
  if (cfg.totals && typeof cfg.totals === 'object') {
    for (const [catName, totalVal] of Object.entries(cfg.totals)) {
      const cat = proj.categoryObjects.find(c => c.name === catName);
      const parsed = aiParseNumber(totalVal);
      if (cat && parsed.hasValue) proj.stackEntry.totals[cat.key] = parsed.value;
    }
  }
  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  const byCat = new Map();
  for (const item of dataArr) {
    if (!item || typeof item !== 'object') continue;
    const cat = aiResolveCategory(proj, item);
    const ser = aiResolveSeries(proj, item);
    if (!cat || !ser) continue;
    const row = {
      category: cat.name,
      series: ser.name,
      _categoryKey: cat.key,
      _seriesKey: ser.key,
      stack_order: Number.isInteger(item.stack_order) ? item.stack_order : proj.series.findIndex(s => s.key === ser.key),
      value: null
    };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };
    const valPrinted = aiParseNumber(item.value);
    const absPrinted = aiParseNumber(item.absolute_value);
    if (valPrinted.hasValue) {
      row.value = valPrinted.value;
      ev.valueOverride = true;
      ev.role = 'transcribed';
      ev.source = 'ai_printed_label';
    }
    if (absPrinted.hasValue) {
      row.absolute_value = absPrinted.value;
      ev.absoluteOverride = true;
    }
    const startPt = geom.toPoint(item.start_px);
    const endPt = geom.toPoint(item.end_px ?? item.px);
    if (startPt && endPt) {
      if (!byCat.has(cat.key)) byCat.set(cat.key, []);
      byCat.get(cat.key).push({ seriesKey: ser.key, startPt, endPt });
    }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
  for (const [catKey, segs] of byCat.entries()) {
    if (!segs.length) continue;
    const points = [segs[0].startPt, ...segs.map(s => s.endPt)];
    proj.stackEntry.geometry[catKey] = {
      calibration: 'ratio',
      series: segs.map(s => s.seriesKey),
      points
    };
  }
  try { recalculateStackEntry(proj); } catch (err) { warnings.push(err.message); }
}

function aiImportLineOrScatter(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const discreteAxis = lineCategoryAxis(proj);
  const temporalAxis = smoothTimeAxis(proj);
  const isOrdinalX = !discreteAxis && proj.xType === 'ordinal';

  if (Array.isArray(raw.category_pixels) && (discreteAxis || isOrdinalX)) {
    const axis = discreteAxis || 'x';
    proj.assist ??= { categoryPixels: {} };
    proj.assist.categoryPixels ??= {};
    raw.category_pixels.forEach((pxVal, idx) => {
      const cat = proj.categoryObjects[idx];
      const sc = geom.toScalar(pxVal, axis);
      if (cat && finite(sc)) {
        proj.assist.categoryPixels[JSON.stringify([cat.key])] = sc;
        if (discreteSmooth(proj)) cat.curvePixel = sc;
      }
    });
    if (discreteSmooth(proj)) {
      try { refreshSmoothPositions(proj); } catch {}
    }
  }

  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  for (const [idx, item] of dataArr.entries()) {
    if (!item || typeof item !== 'object') continue;
    const ser = aiResolveSeries(proj, item);
    if (!ser) continue;
    const pt = geom.toPoint(item.px);
    const row = { series: ser.name, _seriesKey: ser.key };
    const ev = {
      role: item.role === 'curve_sample' ? 'curve_sample' : 'observation',
      source: 'pixel_measurement',
      createdAt: new Date().toISOString()
    };
    let usedPixel = false;

    for (const ch of ['x', 'y']) {
      if (ch === discreteAxis || (ch === 'x' && isOrdinalX)) {
        const cat = aiResolveCategory(proj, item, ch);
        if (cat) {
          row[ch] = cat.name;
          row._categoryKey = cat.key;
        }
        continue;
      }
      if (ch === temporalAxis) {
        if (present(item[ch])) {
          try {
            const parsedTime = parseSmoothTime(String(item[ch]));
            row[ch] = parsedTime.label;
            row._smoothTime = parsedTime.time;
          } catch {
            row[ch] = String(item[ch]);
          }
        } else if (pt && proj.axes[ch]?.calibrated) {
          Object.assign(row, measuredSmoothTime(proj, ch, pt[ch]));
          usedPixel = true;
        }
        continue;
      }
      const mAxis = numericChannelAxis(proj, ch, ser.key);
      const parsed = aiParseNumber(item[ch]);
      if (parsed.hasValue) {
        row[ch] = parsed.value;
        if (parsed.isPercent) aiMarkPercentCell(proj, row, ch, mAxis);
      } else if (pt && proj.axes[mAxis]?.calibrated) {
        row[ch] = measureProjectAxis(proj, mAxis, pt[ch]);
        usedPixel = true;
      } else if (pt) {
        row[ch] = null;
        usedPixel = true;
      } else {
        row[ch] = null;
      }
    }

    if (usedPixel && pt) {
      ev.pixel = pt;
    } else {
      ev.role = 'transcribed';
      ev.source = 'ai_printed_label';
    }
    if (proj.dualYAxis&&ev.pixel&&aiParseNumber(item.y).hasValue) ev.manualY=true;
    if (proj.dualYAxis&&ev.pixel&&aiParseNumber(item.x).hasValue&&!discreteAxis&&!temporalAxis) ev.manualX=true;
    if (seriesLineError(proj,ser.key)) {
      const axis=measurementAxis(proj,ser.key);
      for (const field of ['lower','upper']) {
        const parsed=aiParseNumber(item[field]),point=geom.toPoint(item[field+'_px']);
        if(parsed.hasValue){
          row[field]=parsed.value;
          if(parsed.isPercent)aiMarkPercentCell(proj,row,field,axis);
        }else if(point){
          ev[field+'Pixel']={...point,x:pt?.x??point.x};
          if(proj.axes[axis]?.calibrated)row[field]=measureProjectAxis(proj,axis,point.y);
        }
      }
      if(ser.errorBar){
        const has=field=>finite(row[field])||ev[field+'Pixel'];
        row._barSide=item.error_side??(has('lower')?has('upper')?'both':'lower':has('upper')?'upper':'none');
      }
    }
    if (isLine(proj) && finite(item.path_order)) row.path_order = item.path_order;
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
  if (temporalAxis) {
    const cal = proj.axes[temporalAxis];
    if (!cal?.calibrated) {
      const parsedTimes = [];
      let allValid = proj.rows.length > 0;
      for (const r of proj.rows) {
        if (present(r[temporalAxis])) {
          try {
            const pt = parseSmoothTime(String(r[temporalAxis]));
            r[temporalAxis] = pt.label;
            r._smoothTime = pt.time;
            parsedTimes.push(pt);
          } catch {
            allValid = false;
            break;
          }
        } else {
          allValid = false;
          break;
        }
      }
      if (allValid && parsedTimes.length >= 2) {
        parsedTimes.sort((a, b) => a.time - b.time);
        const first = parsedTimes[0], last = parsedTimes[parsedTimes.length - 1];
        if (first.time !== last.time) {
          cal.timeLabels = [first.label, last.label];
          cal.v1 = first.time;
          cal.v2 = last.time;
        }
      } else if (!allValid && proj.rows.every(r => present(r[temporalAxis]))) {
        // Printed discrete labels like "'10" cannot be parsed as calendar dates; treat axis as nominal
        proj[temporalAxis + 'Type'] = 'nominal';
        const seen = [];
        for (const r of proj.rows) {
          const name = String(r[temporalAxis]);
          if (!seen.includes(name)) seen.push(name);
        }
        proj.categoryObjects = seen.map(name => ({ key: newKey('category'), name }));
        proj.categories = proj.categoryObjects.map(c => c.name);
        const byName = new Map(proj.categoryObjects.map(c => [c.name, c.key]));
        for (const r of proj.rows) {
          delete r._smoothTime;
          r._categoryKey = byName.get(String(r[temporalAxis]));
        }
      }
    }
    if (smoothTimeAxis(proj)) {
      try { refreshSmoothTime(proj); } catch (err) { warnings.push(err.message); }
    }
  }
}

function aiImportArea(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const nominal = isNominalArea(proj);
  const dataArr = Array.isArray(raw.data) ? raw.data : [];

  for (const item of dataArr) {
    if (!item || typeof item !== 'object') continue;
    const ser = aiResolveSeries(proj, item);
    if (!ser) continue;
    const row = { series: ser.name, _seriesKey: ser.key, y: null, baseline: null };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };
    const upperPt = geom.toPoint(item.upper_px ?? item.px);
    const basePt = geom.toPoint(item.baseline_px);

    if (nominal) {
      const cat = aiResolveCategory(proj, item, 'category');
      if (cat) { row.category = cat.name; row._categoryKey = cat.key; }
    } else {
      const xParsed = aiParseNumber(item.x);
      if (xParsed.hasValue) {
        row.x = xParsed.value;
      } else if (upperPt && proj.axes.x?.calibrated) {
        row.x = measureProjectAxis(proj, 'x', upperPt.x);
        ev.xPixel = upperPt.x;
      }
    }

    const yParsed = aiParseNumber(item.y ?? item.value);
    if (yParsed.hasValue) {
      row.y = yParsed.value;
      if (yParsed.isPercent) aiMarkPercentCell(proj, row, 'y', 'y');
    } else if (upperPt) {
      ev.pixel = upperPt;
      if (proj.axes.y?.calibrated) row.y = measureProjectAxis(proj, 'y', upperPt.y);
    }

    const bParsed = aiParseNumber(item.baseline);
    if (bParsed.hasValue) {
      row.baseline = bParsed.value;
      if (bParsed.isPercent) aiMarkPercentCell(proj, row, 'baseline', 'y');
    } else if (basePt) {
      ev.baselinePixel = upperPt ? { x: upperPt.x, y: basePt.y } : basePt;
      if (proj.axes.y?.calibrated) row.baseline = measureProjectAxis(proj, 'y', basePt.y);
    }

    if (!ev.pixel && !ev.baselinePixel) {
      ev.role = 'transcribed';
      ev.source = 'ai_printed_label';
    }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
}

function aiImportPie(proj, raw, geom, warnings) {
  const pieCfg = raw.pie || {};
  proj.valueMode = pieCfg.value_mode === 'absolute' ? 'absolute' : 'percent';
  proj.valueTitle = typeof pieCfg.value_title === 'string' ? pieCfg.value_title : '';
  proj.donut = !!pieCfg.donut;
  const dataArr = Array.isArray(raw.data) ? raw.data : [];

  proj.categoryObjects = [];
  proj.rows = [];
  proj.evidence = [];

  for (const [idx, item] of dataArr.entries()) {
    const name = String(item?.category ?? `Category ${idx + 1}`);
    const cat = { key: newKey('category'), name };
    proj.categoryObjects.push(cat);
    const parsed = aiParseNumber(item?.value);
    const row = { category: name, _categoryKey: cat.key, value: parsed.hasValue ? parsed.value : null };
    if (parsed.isPercent) proj.valueMode = 'percent';
    proj.rows.push(row);
    proj.evidence.push({ role: 'transcribed', source: parsed.hasValue ? 'ai_printed_label' : 'manual_entry' });
  }
  proj.categories = proj.categoryObjects.map(c => c.name);

  // If unlabeled slices exist and center + boundaries are provided, measure angles natively
  const center = geom.toPoint(pieCfg.center_px);
  const boundaries = Array.isArray(pieCfg.boundaries_px) ? pieCfg.boundaries_px.map(geom.toPoint).filter(Boolean) : [];
  if (center && boundaries.length >= 2 && proj.valueMode === 'percent') {
    const hasMissing = proj.rows.some(r => !finite(r.value));
    if (hasMissing && boundaries.length === proj.rows.length) {
      try {
        const allMissing = proj.rows.every(r => !finite(r.value));
        const sectors = measurePieSectors(center, boundaries, allMissing);
        proj.rows.forEach((row, i) => {
          if (!finite(row.value) && sectors[i]) {
            row.value = sectors[i].value;
            proj.evidence[i] = {
              role: 'observation',
              source: 'pie_angle_measurement',
              pieAngle: { center, from: boundaries[i], to: boundaries[(i + 1) % sectors.length] }
            };
          }
        });
      } catch (err) {
        warnings.push('饼图角度测量失败：' + err.message);
        proj.pieMeasurement = { center, boundaries, targets: [] };
      }
    } else if (hasMissing) {
      proj.pieMeasurement = { center, boundaries, targets: [] };
      warnings.push(`饼图分界线数量 (${boundaries.length}) 与类别数量 (${proj.rows.length}) 不一致，已载入角度草稿供人工匹配`);
    }
  }
}

function aiImportMultiRingPie(proj, raw, geom, warnings) {
  const cfg = raw.pie || {};
  proj.valueMode = cfg.value_mode === 'absolute' ? 'absolute' : 'percent';
  proj.valueTitle = typeof cfg.value_title === 'string' ? cfg.value_title : '';
  proj.pieColorTitle = typeof cfg.color_title === 'string' ? cfg.color_title : '';
  const data = Array.isArray(raw.data) ? raw.data : [];
  const rings = Array.isArray(cfg.rings) ? cfg.rings : unique(data.map(item => item?.series)).map(name => ({ name }));
  const names = rings.map(ring => typeof ring?.name === 'string' ? ring.name.trim() : '');
  if (names.length < 2 || names.some(name => !name) || unique(names).length !== names.length)
    throw Error('多环饼图需要至少两个非空且不重名的环');
  const byRing = new Map(names.map(name => [name, new Map()]));
  for (const item of data) {
    const ring = byRing.get(item?.series);
    if (!ring || typeof item.category !== 'string' || !item.category.trim() || ring.has(item.category))
      throw Error('多环饼图数据行须引用有效环名和类别，每环每类只允许一条记录');
    ring.set(item.category, item);
  }
  aiBuildSeriesAndCategories(proj, { ...raw, series: names, data });
  for (const item of data) aiResolveCategory(proj, item);
  for (const ring of rings) {
    if (ring.absent_categories !== undefined && !Array.isArray(ring.absent_categories))
      throw Error('空缺类别需要使用名称数组');
    for (const category of ring.absent_categories ?? []) {
      if (typeof category !== 'string' || !category.trim()) throw Error('空缺类别需要非空文字名称');
      aiResolveCategory(proj, { category });
    }
  }
  const categories = new Map(proj.categoryObjects.map(category => [category.name, category]));
  if (categories.size !== proj.categoryObjects.length || [...categories.keys()].some(name => !name.trim()))
    throw Error('多环饼图的共享类别须为非空且唯一的名称');
  const center = geom.toPoint(cfg.center_px);
  if (center) proj.pieCenter = { center, centerMode: 'manual', centerPoints: [] };
  proj.series.forEach((series, i) => {
    const ring = rings[i], items = byRing.get(series.name);
    const absent = new Set(ring.absent_categories ?? []);
    if ([...absent].some(name => items.has(name))) throw Error(`环「${series.name}」的同一类别不能既有数据又标记为空`);
    const total = aiParseNumber(ring.total);
    if (proj.valueMode === 'absolute' && total.hasValue && !total.isPercent && total.value > 0)
      proj.pieRingTotals[series.key] = total.value;
    // Only explicitly absent categories get the absent flag. Unspecified categories remain editable.
    const inRing = [...items.keys(), ...[...categories.keys()].filter(name => !items.has(name) && !absent.has(name))];
    const parsedBoundaries = Array.isArray(ring.boundaries_px) ? ring.boundaries_px.map(geom.toPoint) : [];
    const boundaries = parsedBoundaries.filter(Boolean);
    // Keep printed zeroes in the table, but only visible sectors have boundary rays.
    const values = new Map(inRing.map(name => [name, aiParseNumber(items.get(name)?.value)]));
    const visible = inRing.filter(name => values.get(name).value !== 0);
    const complete = items.size === inRing.length;
    const aligned = complete && boundaries.length === visible.length && boundaries.length === parsedBoundaries.length;
    const targets = aligned ? visible.map(name => categories.get(name).key) : [];
    let sectors = [];
    if (visible.some(name => !values.get(name).hasValue)) {
      try {
        if (visible.length === 1 && complete) sectors = [{ degrees: 360, value: 100 }];
        else if (center && aligned && boundaries.length >= 2)
          sectors = measurePieSectors(center, boundaries,
            proj.valueMode === 'percent' && visible.every(name => !values.get(name).hasValue));
      } catch (err) {
        warnings.push(`环「${series.name}」角度测量失败：${err.message}`);
      }
    }
    let incomplete = false;
    const sectorIndices = new Map(visible.map((name, index) => [name, index]));
    for (const name of [...inRing, ...absent]) {
      const category = categories.get(name), parsed = values.get(name);
      const index = sectorIndices.get(name);
      const printed = parsed?.hasValue && !(proj.valueMode === 'absolute' && parsed.isPercent);
      const sector = sectors[index], knownTotal = proj.pieRingTotals[series.key];
      const value = printed ? parsed.value : !sector ? null : proj.valueMode === 'percent' ? sector.value :
        knownTotal === undefined ? null : sector.degrees === 360 ? knownTotal :
          quantizeMeasurement(sector.degrees / 360 * knownTotal, { computed: true });
      const omitted = absent.has(name);
      proj.rows.push({ category: name, _categoryKey: category.key, series: series.name, _seriesKey: series.key,
        value, ...(omitted ? { _pieAbsent: true } : {}) });
      const measured = !printed && value !== null;
      proj.evidence.push(measured ? { role: 'observation', source: 'pie_angle_measurement',
        ...(center && visible.length > 1 ? { pieAngle: { center, from: boundaries[index],
          to: boundaries[(index + 1) % boundaries.length] } } : {}) } :
        { role: 'transcribed', source: printed ? 'ai_printed_label' : 'manual_entry' });
      if (!omitted && value === null) incomplete = true;
    }
    if (incomplete) {
      if (boundaries.length) proj.pieRingDrafts[series.key] = { boundaries, targets };
      warnings.push(`环「${series.name}」有未完成数值，请核对类别空缺、分界线${proj.valueMode === 'absolute' ? '和该环总量' : ''}`);
    }
  });
}

function aiImportViolin(proj, raw, geom, warnings) {
  const v=proj.violin;
  v.horizontal=raw.orientation==='horizontal';
  v.legendTitle=String(raw.legend_title??'');
  aiBuildSeriesAndCategories(proj,raw);
  aiApplyAxes(proj,raw,geom,warnings);
  const axis=valueAxis(proj),w=otherAxis(axis),cats=proj.categoryObjects;
  if(!groupedViolin(proj)&&proj.series.length!==(splitViolin(proj)?2:1))throw Error('请核对小提琴系列数量');
  const centers=raw.category_centers??[],span=raw.category_interval;
  if(cats.length===1&&Array.isArray(span)&&span.length===2&&span.every(finite)){
    v.anchors=span.map(pos=>({key:cats[0].key,pixel:geom.toScalar(pos,w)}));
  }else if(cats.length>1&&Array.isArray(centers)){
    const given=cats.flatMap((c,i)=>finite(centers[i])?[{key:c.key,pixel:geom.toScalar(centers[i],w)}]:[]);
    if(given.length>=2){
      v.anchors=[given[0],given.at(-1)];
      for(const a of given.slice(1,-1))v.centers[a.key]=a.pixel;
    }
  }
  for(const item of raw.data??[]){
    const c=aiResolveCategory(proj,item),s=aiResolveSeries(proj,item);
    if(!c||!s)throw Error('请核对小提琴类别和系列');
    const r={};
    for(const k of ['value','width_left','width_right','center',...violinFields()]){
      const n=aiParseNumber(item[k]);
      if(n.hasValue)r[k]=n.value;
      if(n.isPercent&&(k==='value'||violinFields().includes(k)))(proj.percentLabels??={})[axis]=true;
    }
    const left=geom.toPoint(item.left_px),right=geom.toPoint(item.right_px);
    if(left&&right&&violinFrame(proj,c.key).d){
      const ev={pixel:left,second:{...left,[w]:right[w]},mode:'both',source:'pixel_measurement'};
      Object.assign(r,violinWidths(proj,c.key,ev));
      if(finite(r.value))ev.manual={value:true};
      else if(proj.axes[axis].calibrated)r.value=boxValueAt(left,proj);
      else throw Error('轮廓缺少数值或有效校准');
      appendViolinRecord(proj,c,s,r);
      proj.evidence[proj.rows.length-1]=ev;
    }else appendViolinRecord(proj,c,s,r);
  }
}

function aiImportBoxplot(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const coord = valueAxis(proj);
  const axisCal = proj.axes[coord];
  const dataArr = Array.isArray(raw.data) ? raw.data : [];

  for (const item of dataArr) {
    if (!item || typeof item !== 'object') continue;
    const cat = aiResolveCategory(proj, item);
    if (!cat) continue;
    const ser = proj.series[0];
    const row = { ...emptyBox(cat.name), _categoryKey: cat.key, _seriesKey: ser.key, series: ser.name };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };
    let anyPx = false;

    for (const f of BOX_FIELDS) {
      const parsed = aiParseNumber(item[f]);
      if (parsed.hasValue) {
        row[f] = parsed.value;
        if (parsed.isPercent) aiMarkPercentCell(proj, row, f, coord);
      } else {
        const pt = geom.toPoint(item[f + '_px']);
        if (pt) {
          ev[f + 'Pixel'] = pt;
          anyPx = true;
          if (axisCal?.calibrated) row[f] = boxValueAt(pt, proj);
        }
      }
    }
    if (Array.isArray(item.outliers) && item.outliers.length) {
      item.outliers.forEach((v, j) => {
        const parsed = aiParseNumber(v);
        if (parsed.hasValue) {
          row.outliers.push(parsed.value);
          if (parsed.isPercent) aiMarkPercentCell(proj, row, 'outliers:' + j, coord);
        }
      });
    } else if (Array.isArray(item.outliers_px) && item.outliers_px.length) {
      item.outliers_px.forEach((rawPt, j) => {
        const pt = geom.toPoint(rawPt);
        if (!pt) return;
        ev[`outlier${j}Pixel`] = pt;
        anyPx = true;
        row.outliers.push(axisCal?.calibrated ? boxValueAt(pt, proj) : null);
      });
    }
    if (!anyPx) { ev.role = 'transcribed'; ev.source = 'ai_printed_label'; }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
}

function aiImportHistogram(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const binAxis = isHorizontal(proj) ? 'y' : 'x';
  const valAxis = measurementAxis(proj),coordinate=valueAxis(proj);
  const stacked = isHistogramStack(proj);
  const dataArr = Array.isArray(raw.data) ? raw.data : [];

  for (const item of dataArr) {
    if (!item || typeof item !== 'object') continue;
    const ser = aiResolveSeries(proj, item);
    const row = { series: ser.name, _seriesKey: ser.key, bin_start: null, bin_end: null, value: null };
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };

    for (const f of ['bin_start', 'bin_end']) {
      const parsed = aiParseNumber(item[f]);
      if (parsed.hasValue) row[f] = parsed.value;
      else {
        const pt = geom.toPoint(item[f + '_px']);
        if (pt) {
          ev[f + 'Pixel'] = pt;
          if (proj.axes[binAxis]?.calibrated) row[f] = measureProjectAxis(proj, binAxis, pt[binAxis]);
        }
      }
    }
    const valParsed = aiParseNumber(item.value);
    if (valParsed.hasValue) {
      row.value = valParsed.value;
      if (valParsed.isPercent) aiMarkPercentCell(proj, row, 'value', valAxis);
    } else if (stacked) {
      const sPt = geom.toPoint(item.value_start_px ?? item.start_px);
      const ePt = geom.toPoint(item.value_end_px ?? item.end_px ?? item.value_px);
      if (sPt) ev.valueStartPixel = sPt;
      if (ePt) ev.valueEndPixel = ePt;
      if (sPt && ePt && proj.axes[valAxis]?.calibrated) {
        const sVal = measureProjectAxis(proj, valAxis, sPt[coordinate]);
        const eVal = measureProjectAxis(proj, valAxis, ePt[coordinate]);
        row.value = stackAmount(proj, decimalDifference(eVal, sVal));
      }
    } else {
      const vPt = geom.toPoint(item.value_px ?? item.px);
      if (vPt) {
        ev.valuePixel = vPt;
        if (proj.axes[valAxis]?.calibrated) row.value = measureProjectAxis(proj, valAxis, vPt[coordinate]);
      }
    }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
  if (stacked) restoreHistogramBins(proj);
}

function aiImportHeatmap(proj, raw, geom, warnings, imageElement) {
  proj.heatmapTitle = typeof (raw.heatmap_title ?? raw.heatmapTitle) === 'string' ? (raw.heatmap_title ?? raw.heatmapTitle) : '';
  const hm = raw.heatmap || {};
  const xLabels = Array.isArray(hm.x_labels) ? hm.x_labels : [];
  const yLabels = Array.isArray(hm.y_labels) ? hm.y_labels : [];
  const xIntervals = Array.isArray(hm.x_intervals) ? hm.x_intervals : [];
  const yIntervals = Array.isArray(hm.y_intervals) ? hm.y_intervals : [];

  const nCols = heatmapContinuous(proj, 'x') ? Math.max(xIntervals.length, xLabels.length) : xLabels.length;
  const nRows = heatmapContinuous(proj, 'y') ? Math.max(yIntervals.length, yLabels.length) : yLabels.length;
  checkHeatmapSize(nCols, nRows);
  const state = heatmapState(proj);
  if (proj.kind === 'heatmap_state') {
    proj.heatmap.stateOrdinal = hm.state_ordinal === true;
    proj.heatmap.states = Array.isArray(hm.states) ? unique(hm.states.filter(heatmapLabel)) : [];
  }

  proj.heatmap.x = Array.from({ length: nCols }, (_, i) => heatmapContinuous(proj, 'x')
    ? { key: newKey('hx'), start: xIntervals[i]?.[0] ?? null, end: xIntervals[i]?.[1] ?? null, fromPixels: !xIntervals[i] }
    : { key: newKey('hx'), label: state ? heatmapCategory(xLabels[i]) : String(xLabels[i] ?? `Col ${i + 1}`) });
  proj.heatmap.y = Array.from({ length: nRows }, (_, i) => heatmapContinuous(proj, 'y')
    ? { key: newKey('hy'), start: yIntervals[i]?.[0] ?? null, end: yIntervals[i]?.[1] ?? null, fromPixels: !yIntervals[i] }
    : { key: newKey('hy'), label: state ? heatmapCategory(yLabels[i]) : String(yLabels[i] ?? `Row ${i + 1}`) });
  proj.heatmap.pixels = { x: Array(nCols + 1).fill(null), y: Array(nRows + 1).fill(null) };

  if (Array.isArray(hm.grid_corners_px) && hm.grid_corners_px.length === 2 && nCols > 0 && nRows > 0) {
    const p1 = geom.toPoint(hm.grid_corners_px[0]);
    const p2 = geom.toPoint(hm.grid_corners_px[1]);
    if (p1 && p2) {
      const [x0, x1] = [p1.x, p2.x].sort((a, b) => a - b);
      const [y0, y1] = [p1.y, p2.y].sort((a, b) => a - b);
      proj.heatmap.pixels.x = Array.from({ length: nCols + 1 }, (_, i) => x0 + (x1 - x0) * i / nCols);
      proj.heatmap.pixels.y = Array.from({ length: nRows + 1 }, (_, i) => y0 + (y1 - y0) * i / nRows);
    }
  }
  if (Array.isArray(hm.x_boundaries_px) && hm.x_boundaries_px.length === nCols + 1) {
    proj.heatmap.pixels.x = hm.x_boundaries_px.map(v => geom.toScalar(v, 'x'));
  }
  if (Array.isArray(hm.y_boundaries_px) && hm.y_boundaries_px.length === nRows + 1) {
    proj.heatmap.pixels.y = hm.y_boundaries_px.map(v => geom.toScalar(v, 'y'));
  }

  aiApplyAxes(proj, raw, geom, warnings);
  for (const axis of heatmapAxes) {
    if (heatmapContinuous(proj, axis) && proj.axes[axis]?.calibrated) {
      updateHeatmapIntervals(proj, axis);
    }
  }

  if (!state && Array.isArray(hm.color_points)) {
    proj.heatmap.colorPoints = hm.color_points.map(cp => {
      const pt = geom.toPoint(cp?.px);
      const val = aiParseNumber(cp?.value);
      if (val.isPercent) (proj.percentLabels ??= {}).color = true;
      return pt && val.hasValue ? { x: pt.x, y: pt.y, value: val.value } : null;
    }).filter(Boolean);
  }

  const seen = new Set();
  const addCell = (r, c, value, omitted = false) => {
    if (!Number.isInteger(r) || !Number.isInteger(c) || !proj.heatmap.y[r] || !proj.heatmap.x[c])
      throw Error('热力图格子需要引用有效的零基行列位置');
    if (!omitted && heatmapBinary(proj)) {
      if (typeof value === 'string' && /^[01]$/.test(value.trim())) value = Number(value);
      if (!heatmapStateValue(proj, value))
        throw Error(`二元状态矩阵第 ${r + 1} 行第 ${c + 1} 列只允许 0、1 或 null`);
    }
    if (!omitted && value === undefined) return;
    const row = { _xKey: proj.heatmap.x[c].key, _yKey: proj.heatmap.y[r].key };
    const key = heatmapCellKey(row._xKey, row._yKey);
    if (seen.has(key)) throw Error(`热力图第 ${r + 1} 行第 ${c + 1} 列有重复记录`);
    seen.add(key);
    if (!omitted) {
      if (value === null || state && heatmapStateValue(proj, value)) row.value = value;
      else if (!state) {
        const parsed = aiParseNumber(value);
        if (parsed.hasValue) row.value = parsed.value;
        if (parsed.isPercent) row._percentData = { value: 'color' };
      }
      if (!Object.hasOwn(row, 'value')) {
        warnings.push(`热力图第 ${r + 1} 行第 ${c + 1} 列的值无效，请人工录入`);
        return;
      }
    }
    proj.rows.push(row);
    proj.evidence.push({ role: 'transcribed', source: omitted ? 'heatmap_omitted' : 'ai_printed_label' });
  };
  // Printed values and explicitly omitted cells take priority over color sampling.
  const matrix = Array.isArray(raw.data?.matrix) ? raw.data.matrix : (Array.isArray(hm.matrix) ? hm.matrix : null);
  if (matrix) {
    matrix.forEach((rowVals, r) => {
      if (!Array.isArray(rowVals)) return;
      rowVals.forEach((value, c) => addCell(r, c, value, value?.omitted === true));
    });
  } else if (Array.isArray(raw.data)) {
    for (const item of raw.data) addCell(item?.row, item?.col, item?.value, item?.omitted === true);
  }

  // If imageElement is available and colorbar + grid are calibrated, auto-sample remaining empty cells
  if (imageElement && proj.heatmap.colorPoints.length >= 2 && nCols > 0 && nRows > 0) {
    try {
      const read = imagePixelReader(imageElement);
      const ramp = heatmapColorRamp(proj.heatmap.colorPoints, read);
      const xRanges = heatmapPixelRanges(proj, 'x');
      const yRanges = heatmapPixelRanges(proj, 'y');
      const calSnap = JSON.stringify(proj.heatmap.colorPoints);
      for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++) {
          const xKey = proj.heatmap.x[c].key, yKey = proj.heatmap.y[r].key;
          if (seen.has(heatmapCellKey(xKey, yKey))) continue;
          if (!xRanges[c] || !yRanges[r]) continue;
          const res = measureHeatmapColor(read, ramp, { x: xRanges[c], y: yRanges[r] }, null, percentLabels(proj, 'color'));
          proj.rows.push({ _xKey: xKey, _yKey: yKey, ...(res.warning ? {} : { value: res.value }) });
          proj.evidence.push({ source: 'heatmap_color', role: 'observation', calibration: calSnap, ...res });
        }
      }
    } catch (err) {
      warnings.push('热力图色标自动取样跳过：' + err.message);
    }
  }
}

function aiImportBubble(proj, raw, geom, warnings, imageElement) {
  const cfg = raw.bubble || {};
  const b = proj.bubble;
  const data = Array.isArray(raw.data) ? raw.data : [];
  const types = { ...b.axisTypes };
  for (const axis of bubbleAxes) {
    const type = raw[axis + '_type'];
    if (type === undefined) continue;
    if (type === null) delete types[axis];
    else if (['nominal', 'quantitative'].includes(type)) types[axis] = type;
    else throw Error('气泡图位置轴仅支持 nominal、quantitative 或 null');
  }
  if (bubbleKind(types) !== proj.kind || !Object.keys(types).length ||
      (proj.kind === 'bubble_n' && !Object.values(types).includes('nominal')))
    throw Error('气泡图 kind 与位置轴类型不一致，请核对 x_type / y_type');
  b.axisTypes = types;
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, { ...raw, axes: Object.fromEntries(bubbleNumericAxes(proj).map(axis => [axis, raw.axes?.[axis]])) },
    geom, warnings);
  if (['manual', 'calibrated', 'relative'].includes(cfg.mode)) b.mode = cfg.mode;
  b.method = b.mode === 'manual' ? 'center' : 'center-edge';
  if (typeof cfg.title === 'string') b.title = cfg.title;
  if (cfg.percent) (proj.percentLabels ??= {}).size = true;
  const bounds = points => Array.isArray(points) && points.length === 2 ? points.map(geom.toPoint).filter(Boolean) : [];
  b.calibration.bounds = bounds(cfg.bounds);
  if (Array.isArray(cfg.references)) {
    cfg.references.slice(0, 2).forEach((ref, i) => {
      const val = aiParseNumber(ref?.value);
      const c = geom.toPoint(ref?.center);
      const e = geom.toPoint(ref?.edge);
      const radius = c && e ? bubbleDistance(c, e) : (finite(ref?.radius_px) ? ref.radius_px : null);
      if (val.hasValue && finite(radius) && radius > 0) {
        b.calibration.references[i] = {
          value: val.value, radius, ...(c ? { center: c } : {}), ...(c && e ? { points: [c, e] } : {})
        };
        if (val.isPercent) (proj.percentLabels ??= {}).size = true;
      }
    });
  }
  for (const axis of bubbleNominalAxes(proj)) {
    const positions = cfg[axis + '_categories'];
    const names = Array.isArray(positions) ? positions : unique(data.map(row => row?.[axis]).filter(bubbleLabel));
    b.categories[axis] = names.map((entry, i) => {
      const name = (typeof entry === 'string' ? entry : entry?.name)?.trim();
      if (!bubbleLabel(name)) throw Error(`气泡图 ${axis.toUpperCase()} 轴第 ${i + 1} 个类别需要非空名称`);
      const pixel = entry?.pixel === undefined ? null : geom.toScalar(entry.pixel, axis);
      return { key: newKey('category'), name, ...(finite(pixel) ? { pixel } : {}) };
    });
  }

  const color = cfg.color || {};
  if (['none', 'series', 'continuous'].includes(color.mode)) b.color.mode = color.mode;
  else if (proj.legend || proj.series.length > 1) b.color.mode = 'series';
  if (bubbleUsesSeries(proj) && raw.legend !== false) proj.legend = true;
  let read;
  if (bubbleColorActive(proj)) {
    b.color.title = typeof color.title === 'string' ? color.title : '';
    b.color.type = color.type === 'log' ? 'log' : 'linear';
    if (color.percent) (proj.percentLabels ??= {}).color = true;
    const cal = b.color.calibration;
    cal.bounds = bounds(color.bounds);
    const clampToColorBounds = pt => {
      if (!pt || cal.bounds.length !== 2) return pt;
      const xs = [Math.min(cal.bounds[0].x, cal.bounds[1].x), Math.max(cal.bounds[0].x, cal.bounds[1].x)];
      const ys = [Math.min(cal.bounds[0].y, cal.bounds[1].y), Math.max(cal.bounds[0].y, cal.bounds[1].y)];
      if (xs[1] - xs[0] < 1 || ys[1] - ys[0] < 1) return pt;
      const eps = 1e-3, tol = 2;
      if (pt.x < xs[0] - tol || pt.x > xs[1] + tol || pt.y < ys[0] - tol || pt.y > ys[1] + tol) return pt;
      return {
        x: Math.min(xs[1] - eps, Math.max(xs[0] + eps, pt.x)),
        y: Math.min(ys[1] - eps, Math.max(ys[0] + eps, pt.y))
      };
    };
    if (Array.isArray(color.anchors)) cal.anchors = color.anchors.map(anchor => {
      const point = clampToColorBounds(geom.toPoint(anchor?.px)), parsed = aiParseNumber(anchor?.value);
      if (parsed.isPercent) (proj.percentLabels ??= {}).color = true;
      return { ...(point ? { point } : {}), ...(parsed.hasValue ? { value: parsed.value } : {}) };
    });
    while (cal.anchors.length < 2) cal.anchors.push({});
    if (imageElement) {
      try {
        read = imagePixelReader(imageElement);
        if (color.bounds || color.anchors) cal.ramp = buildColorRamp(read, cal.bounds, cal.anchors, b.color.type);
      } catch (err) {
        cal.problem = err.message;
        warnings.push('气泡色标自动校准未完成：' + err.message);
      }
    } else if (color.bounds || color.anchors) {
      warnings.push('气泡色标需在载入原图后核对并重新采样');
    }
  }

  for (const item of data) {
    if (!item || item.omitted === true) continue;
    if (item.series_index !== undefined) {
      const indexed = Number.isInteger(item.series_index) && proj.series[item.series_index];
      if (!indexed || (present(item.series) && indexed.name !== String(item.series)))
        throw Error('气泡图 series_index 无效或与系列名称不一致');
    } else if (bubbleUsesSeries(proj) && proj.series.filter(s => s.name === item.series).length > 1) {
      throw Error('气泡图重名系列需要有效的 series_index');
    }
    const ser = aiResolveSeries(proj, item);
    const pt = geom.toPoint(item.px);
    const edge = geom.toPoint(item.edge_px);
    const row = { series: ser.name, _seriesKey: ser.key };
    for (const axis of bubbleNominalAxes(proj)) {
      const index = item[axis + '_index'];
      if (index !== undefined) {
        const category = Number.isInteger(index) && b.categories[axis][index];
        if (!category || (bubbleLabel(item[axis]) && item[axis].trim() !== category.name))
          throw Error(`气泡图 ${axis.toUpperCase()} 类别索引无效或与标签不一致`);
        row[bubbleAxisKey(axis)] = category.key;
        row[axis] = category.name;
      } else row[axis] = bubbleLabel(item[axis]) ? item[axis].trim() : null;
    }
    for (const axis of bubbleNumericAxes(proj)) {
      const parsed = aiParseNumber(item[axis]);
      row[axis] = parsed.hasValue ? parsed.value : null;
      if (parsed.isPercent) aiMarkPercentCell(proj, row, axis, axis);
    }
    const sizeField = bubbleField(proj);
    const size = aiParseNumber(item[sizeField]);
    if (sizeField === 'size_relative' && present(item.size))
      warnings.push(`第 ${proj.rows.length + 1} 个气泡的 size 属于真实大小，已忽略，请核对绘图区和气泡半径`);
    if (size.hasValue) row[sizeField] = size.value;
    if (size.isPercent && sizeField === 'size') (proj.percentLabels ??= {}).size = true;
    if (bubbleColorActive(proj)) {
      const parsed = aiParseNumber(item.color);
      if (parsed.hasValue) row.color = parsed.value;
      if (parsed.isPercent) (proj.percentLabels ??= {}).color = true;
    }
    const ev = { role: 'observation', source: 'pixel_measurement', createdAt: new Date().toISOString() };
    if (pt) ev.pixel = pt;
    const radius = pt && edge ? bubbleDistance(pt, edge) : item.radius_px;
    if (finite(radius) && radius > 0) ev.bubbleRadius = radius;
    if (read && pt && bubbleColorActive(proj) && !finite(row.color))
      ev.bubbleColor = sampleBubbleColor(read, pt, ev.bubbleRadius);
    if (!pt && !ev.bubbleRadius) Object.assign(ev, { role: 'transcribed', source: 'ai_printed_label' });
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
}

function aiImportRadar(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  const cfg = raw.radar || {};
  proj.radar = newRadarState();
  if (cfg.percent) (proj.percentLabels ??= {}).y = true;
  proj.radar.center = geom.toPoint(cfg.center_px);
  proj.radar.centerZero = !!cfg.center_zero;
  proj.radar.anchor = geom.toPoint(cfg.anchor_px);
  proj.radar.tickPoints = [geom.toPoint(cfg.tick1_px), geom.toPoint(cfg.tick2_px)];
  const v1 = aiParseNumber(cfg.tick1_val), v2 = aiParseNumber(cfg.tick2_val);
  proj.radar.tickValues = [v1.hasValue ? v1.value : (proj.radar.centerZero ? 0 : null), v2.hasValue ? v2.value : null];
  if (Array.isArray(cfg.domain) && cfg.domain.length === 2 && finite(cfg.domain[0]) && finite(cfg.domain[1])) {
    proj.radar.domain = [cfg.domain[0], cfg.domain[1]];
  }
  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  for (const item of dataArr) {
    const cat = aiResolveCategory(proj, item);
    const ser = aiResolveSeries(proj, item);
    if (!cat || !ser) continue;
    const valP = aiParseNumber(item.value);
    const row = { category: cat.name, series: ser.name, _categoryKey: cat.key, _seriesKey: ser.key, value: valP.hasValue ? valP.value : null };
    const ev = { role: 'observation', source: 'pixel_measurement' };
    if (valP.hasValue) {
      ev.role = 'transcribed'; ev.source = 'ai_printed_label';
    } else {
      const pt = geom.toPoint(item.px);
      if (pt) ev.pixel = pt;
    }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
  recalculateRadar(proj);
}

function aiImportForest(proj, raw, geom, warnings) {
  aiBuildSeriesAndCategories(proj, raw);
  aiApplyAxes(proj, raw, geom, warnings);
  const cfg = raw.forest || {};
  if (['color', 'shape', 'both'].includes(cfg.series_mark)) proj.forest.seriesMark = cfg.series_mark;
  if (typeof cfg.offset === 'boolean') proj.forest.offset = cfg.offset;
  if (Array.isArray(cfg.domain) && cfg.domain.length === 2 && finite(cfg.domain[0]) && finite(cfg.domain[1])) {
    proj.forest.domain = [cfg.domain[0], cfg.domain[1]];
  }
  if (Array.isArray(cfg.group_names)) proj.forest.groupNames = cfg.group_names.filter(present).map(String);
  if (Array.isArray(cfg.references)) {
    proj.forest.references = cfg.references.map(ref => {
      const v = aiParseNumber(ref?.value);
      const pt = geom.toPoint(ref?.px);
      if (v.hasValue) return { value: v.value, ...(pt ? { pixel: pt } : {}) };
      if (pt && proj.axes[valueAxis(proj)]?.calibrated) return { value: forestPointValue(proj,pt), pixel: pt };
      return null;
    }).filter(Boolean);
  }
  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  for (const item of dataArr) {
    const cat = aiResolveCategory(proj, item);
    if (!cat) continue;
    const row = { category: cat.name, _categoryKey: cat.key, value: null, lower: null, upper: null };
    const ev = { role: 'observation', source: 'pixel_measurement' };
    if (present(item.group)) row.group = String(item.group);
    if (FOREST_ROLES.includes(item.role)) row.role = item.role;
    const wP = aiParseNumber(item.weight);
    if (wP.hasValue) row.weight = wP.value;
    if (item.lower_clipped === true) row.lower_clipped = true;
    if (item.upper_clipped === true) row.upper_clipped = true;
    if (forestVariant(proj.kind) === 'forest_n' || present(item.series)) {
      const ser = aiResolveSeries(proj, item);
      if (ser) { row.series = ser.name; row._seriesKey = ser.key; }
    }
    let anyPx = false;
    for (const [f, pxKey, handle] of [['value', 'px', 'pixel'], ['lower', 'lower_px', 'lowerPixel'], ['upper', 'upper_px', 'upperPixel']]) {
      const parsed = aiParseNumber(item[f]);
      if (parsed.hasValue) {
        row[f] = parsed.value;
      } else {
        const pt = geom.toPoint(item[pxKey]);
        if (pt) {
          const categoryAxis=otherAxis(valueAxis(proj));
          if(ev.pixel)pt[categoryAxis]=ev.pixel[categoryAxis];
          ev[handle] = pt;
          anyPx = true;
          if (proj.axes[valueAxis(proj)]?.calibrated) row[f] = forestPointValue(proj,pt);
        }
      }
    }
    if (!anyPx) { ev.role = 'transcribed'; ev.source = 'ai_printed_label'; }
    proj.rows.push(row);
    proj.evidence.push(ev);
  }
}

function aiImportMosaic(proj, raw, geom, warnings) {
  const cfg = raw.mosaic || {};
  if (MOSAIC_MODES.includes(cfg.primary_mode)) proj.mosaic.modes.primary = cfg.primary_mode;
  if (MOSAIC_MODES.includes(cfg.secondary_mode)) proj.mosaic.modes.secondary = cfg.secondary_mode;
  if (cfg.gaps) {
    if (finite(cfg.gaps.primary)) proj.mosaic.gaps.primary = cfg.gaps.primary;
    if (finite(cfg.gaps.secondary)) proj.mosaic.gaps.secondary = cfg.gaps.secondary;
  }
  if (Array.isArray(cfg.bounds_px) && cfg.bounds_px.length === 2) {
    const b = cfg.bounds_px.map(geom.toPoint).filter(Boolean);
    if (b.length === 2) proj.mosaic.bounds = b;
  }
  const dataArr = Array.isArray(raw.data) ? raw.data : [];
  const catMap = new Map();
  for (const item of dataArr) {
    const catName = String(item?.category ?? 'Group 1');
    let group = catMap.get(catName);
    if (!group) {
      const cv = aiParseNumber(item?.category_value);
      group = { key: newKey('category'), name: catName, category_value: cv.hasValue ? cv.value : null, ...(cv.hasValue ? { manual: true } : {}) };
      catMap.set(catName, group);
      proj.categoryObjects.push(group);
      proj.mosaic.calibration.secondary[group.key] = newMosaicSpan();
    }
    const v = aiParseNumber(item?.value);
    let fallbackVal = null;
    let fallbackLabel = null;
    if (!v.hasValue && typeof item?.value === 'string') {
      const m = item.value.trim().match(/^([<>≤≥~≈])\s*([+-]?\d+(?:\.\d+)?)\s*(%?)$/);
      if (m) {
        const op = m[1], num = Number(m[2]);
        if (Number.isFinite(num) && num >= 0) {
          fallbackVal = (op === '<' || op === '≤') ? Number((num / 2).toPrecision(4)) : num;
          fallbackLabel = item.value.trim();
          warnings.push(`马赛克图「${catName} / ${String(item?.series ?? 'Sub 1')}」原图标签为 "${fallbackLabel}"，已暂填为 ${fallbackVal}，请人工核验`);
        }
      }
    }
    const resolvedVal = v.hasValue ? v.value : fallbackVal;
    const row = {
      _categoryKey: group.key,
      _mosaicKey: newKey('rectangle'),
      series: String(item?.series ?? 'Sub 1'),
      value: resolvedVal,
      ...(resolvedVal !== null ? { manual: true } : {}),
      ...(item?.missing ? { missing: true } : {})
    };
    const absV = aiParseNumber(item?.absolute_value);
    if (absV.hasValue) row.absolute_value = absV.value;
    const tsV = aiParseNumber(item?.total_share);
    if (tsV.hasValue) row.total_share = tsV.isPercent ? shiftDecimal(tsV.value, -2) : tsV.value;
    if (present(item?.value_label)) row.value_label = String(item.value_label);
    else if (fallbackLabel) row.value_label = fallbackLabel;
    proj.rows.push(row);
  }
  proj.categories = proj.categoryObjects.map(c => c.name);
  if (Array.isArray(cfg.primary_splits_px) && cfg.primary_splits_px.length === proj.categoryObjects.length - 1) {
    const pts = cfg.primary_splits_px.map(geom.toPoint).filter(Boolean);
    if (pts.length === proj.categoryObjects.length - 1) {
      proj.mosaic.primary = { keys: proj.categoryObjects.map(c => c.key), points: pts };
    }
  }
  if (cfg.secondary_splits_px && typeof cfg.secondary_splits_px === 'object') {
    for (const [catName, splits] of Object.entries(cfg.secondary_splits_px)) {
      const group = catMap.get(catName);
      if (!group || !Array.isArray(splits)) continue;
      const rows = mosaicPresentRows(proj, group.key);
      const pts = splits.map(geom.toPoint).filter(Boolean);
      if (pts.length === rows.length - 1) {
        proj.mosaic.secondary[group.key] = { keys: rows.map(r => r._mosaicKey), points: pts };
      }
    }
  }
  try {
    if (typeof recalculateMosaic === 'function') recalculateMosaic(proj);
  } catch (err) {
    warnings.push(err.message);
  }
}

function aiNormalizeImageName(name) {
  return String(name || '').replace(/\\/g, '/').trim().toLowerCase();
}
function aiBaseName(name) {
  return aiNormalizeImageName(name).split('/').pop() || '';
}
function aiStemName(name) {
  return aiBaseName(name).replace(/\.(png|jpe?g|webp|json)$/i, '');
}

function matchAiItemToQueue(item, queueItems, fallbackFileName = '') {
  const candidate = item?.image || item?.image_name || item?.file || item?.filename || fallbackFileName;
  if (!candidate) return null;
  const norm = aiNormalizeImageName(candidate);
  const base = aiBaseName(candidate);
  const stem = aiStemName(candidate);
  return queueItems.find(q => aiNormalizeImageName(q.name) === norm)
    || queueItems.find(q => aiBaseName(q.name) === base)
    || queueItems.find(q => aiStemName(q.name) === stem)
    || null;
}

function syncAiPreannotationBanner() {
  const banner = $('aiPreannotationBanner');
  if (!banner) return;
  const info = p?.aiPreannotation;
  if (!info) {
    banner.hidden = true;
    banner.innerHTML = '';
    return;
  }
  banner.hidden = false;
  if (info.supported === false) {
    banner.className = 'ai-banner ai-banner-unsupported';
    banner.innerHTML = `<strong>AI 判定不支持此图表</strong>：${esc(info.reason || '暂不支持')}（未生成数据，无法作为 GT 导出）`;
    return;
  }
  if (p.reviewed) {
    banner.className = 'ai-banner ai-banner-verified';
    banner.innerHTML = `<strong>AI 预标注已人工核验 ✓</strong>${info.model ? ' · 模型 ' + esc(info.model) : ''}`;
  } else {
    banner.className = 'ai-banner ai-banner-pending';
    const warnHtml = info.warnings?.length
      ? ` · <span title="${esc(info.warnings.join('；'))}">⚠ ${info.warnings.length} 条提示（${esc(info.warnings[0])}）</span>`
      : '';
    banner.innerHTML = `<strong>AI 预标注 · 待人工核验</strong>${info.model ? ' · ' + esc(info.model) : ''} · 请检查像素对齐与数值后勾选右侧核对确认${warnHtml}`;
  }
}

function applyAiPreannotationToCurrent(raw) {
  const dims = image ? { imageWidth: image.width, imageHeight: image.height, imageElement: image } : {};
  const result = importAiPreannotation(raw, dims);
  if (!result.supported) {
    change(() => {
      p.aiPreannotation = result.meta;
      p.reviewed = false;
      p.reviewedAt = null;
    }, { form: true, resetHistory: true });
    toast('AI 判定当前图表不受支持：' + result.reason);
    return result;
  }
  change(() => {
    p = editorProject(result.project);
    selected = -1;
    pendingStart = null;
  }, { form: true, resetHistory: true });
  setTool('select');
  stash();
  queueUI();
  toast(`AI 预标注已导入：${labels[chartKind(p)] || p.kind}（${result.meta.rowCount} 条记录），请人工核验后导出`);
  return result;
}

async function applyAiPreannotationBatch(entries) {
  stash();
  const items = visibleQueue();
  if (!items.length) throw Error('当前项目还没有导入原图，请先添加原图再批量导入预标注');
  const report = { imported: 0, unsupported: 0, unmatched: 0, failed: 0, details: [] };
  for (const { raw, sourceFile } of entries) {
    const target = matchAiItemToQueue(raw, items, sourceFile);
    if (!target) {
      report.unmatched++;
      report.details.push(`未匹配原图：${raw?.image || sourceFile || '未知项'}`);
      continue;
    }
    try {
      let imgEl = null;
      if (target.image) {
        try { imgEl = await decodeImage(target.image); } catch {}
      }
      const dims = imgEl ? { imageWidth: imgEl.width, imageHeight: imgEl.height, imageElement: imgEl } : {};
      const result = importAiPreannotation(raw, dims);
      if (!result.supported) {
        target.project.aiPreannotation = result.meta;
        target.project.reviewed = false;
        target.project.reviewedAt = null;
        report.unsupported++;
        report.details.push(`⊘ 不支持已跳过：${target.name}（${result.reason}）`);
      } else {
        target.project = result.project;
        report.imported++;
        report.details.push(`✓ 已预标注：${target.name} → ${labels[result.project.kind] || result.project.kind}（${result.meta.rowCount} 条）`);
      }
    } catch (err) {
      report.failed++;
      report.details.push(`✗ 导入失败：${target.name}（${err.message}）`);
    }
  }
  if (activeId) {
    const current = queue.find(q => q.id === activeId);
    if (current) {
      p = restoreHistogramBins(ensureIdentities(clone(current.project)));
      selected = -1;
      pendingStart = null;
      clearAnnotationHistory();
      refresh(true);
      stash();
    }
  }
  queueUI();
  return report;
}

function bindAiPreannotationTools() {
  const btn = $('aiPreannotateBtn');
  const dialog = $('aiDialog');
  if (!btn || !dialog) return;

  const promptPreview = $('aiPromptPreview');
  const promptModeSelect = $('aiPromptModeSelect');
  const currentPromptText = () => (promptModeSelect && promptModeSelect.value === 'training') ? AI_PREANNOTATION_TRAINING_PROMPT : AI_PREANNOTATION_PROMPT;
  if (promptPreview) promptPreview.value = currentPromptText();
  if (promptModeSelect) {
    promptModeSelect.onchange = () => {
      if (promptPreview) promptPreview.value = currentPromptText();
    };
  }

  btn.onclick = () => {
    const status = $('aiImportReport');
    if (status) status.hidden = true;
    if (promptModeSelect && typeof trainingMode !== 'undefined') {
      promptModeSelect.value = trainingMode ? 'training' : 'compact';
      if (promptPreview) promptPreview.value = currentPromptText();
    }
    dialog.showModal();
  };

  $('aiImportSingleBtn').onclick = () => $('aiSingleInput').click();
  $('aiImportBatchBtn').onclick = () => $('aiBatchInput').click();

  $('aiSingleInput').onchange = async e => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      const parsed = parseAiPreannotationText(await file.text());
      const list = normalizeAiBatchPayload(parsed);
      if (list.length > 1) {
        const report = await applyAiPreannotationBatch(list.map(raw => ({ raw, sourceFile: file.name })));
        showAiReport(report);
      } else {
        applyAiPreannotationToCurrent(list[0]);
        dialog.close();
      }
    } catch (err) {
      toast('预标注导入失败：' + err.message);
    } finally {
      e.target.value = '';
    }
  };

  $('aiBatchInput').onchange = async e => {
    try {
      const files = [...e.target.files];
      if (!files.length) return;
      const entries = [];
      for (const file of files) {
        const parsed = parseAiPreannotationText(await file.text());
        for (const item of normalizeAiBatchPayload(parsed)) {
          entries.push({ raw: item, sourceFile: file.name });
        }
      }
      const report = await applyAiPreannotationBatch(entries);
      showAiReport(report);
      toast(`批量预标注完成：成功 ${report.imported}，不支持跳过 ${report.unsupported}，未匹配 ${report.unmatched}，失败 ${report.failed}`);
    } catch (err) {
      toast('批量预标注失败：' + err.message);
    } finally {
      e.target.value = '';
    }
  };

  $('aiApplyPasteBtn').onclick = async () => {
    try {
      const parsed = parseAiPreannotationText($('aiPasteInput').value);
      const list = normalizeAiBatchPayload(parsed);
      if (list.length > 1) {
        const report = await applyAiPreannotationBatch(list.map(raw => ({ raw, sourceFile: '' })));
        showAiReport(report);
      } else {
        applyAiPreannotationToCurrent(list[0]);
        $('aiPasteInput').value = '';
        dialog.close();
      }
    } catch (err) {
      toast('粘贴导入失败：' + err.message);
    }
  };

  $('aiCopyPromptBtn').onclick = async () => {
    try {
      await navigator.clipboard.writeText(currentPromptText());
      toast('大模型预标注提示词已复制到剪贴板');
    } catch {
      toast('无法访问剪贴板，请点击“下载提示词”');
    }
  };

  $('aiDownloadPromptBtn').onclick = () => {
    const isTrain = promptModeSelect && promptModeSelect.value === 'training';
    const fname = isTrain ? 'chart-studio-ai-training-prompt.md' : 'chart-studio-ai-prompt.md';
    downloadBlob(fname, new Blob([currentPromptText()], { type: 'text/markdown;charset=utf-8' }));
    toast(`已下载大模型预标注提示词（${fname}）`);
  };

  if ($('aiDownloadToolBtn')) {
    $('aiDownloadToolBtn').onclick = () => {
      downloadBlob('chart-studio-preannotate.py', new Blob([decodeUtf8Base64(AI_PREANNOTATION_SCRIPT_B64)], { type: 'text/x-python;charset=utf-8' }));
      toast('已下载 L0+L1 批量预标注工具（chart-studio-preannotate.py，已内置最新提示词）');
    };
  }

  if ($('aiDownloadValidatorBtn')) {
    $('aiDownloadValidatorBtn').onclick = () => {
      downloadBlob('validate_studio.cjs', new Blob([decodeUtf8Base64(AI_PREANNOTATION_VALIDATOR_B64)], { type: 'application/javascript;charset=utf-8' }));
      toast('已下载离线校验器（validate_studio.cjs，需搭配 Node.js 与 index.html）');
    };
  }

  function showAiReport(report) {
    const el = $('aiImportReport');
    if (!el) return;
    el.hidden = false;
    el.textContent = `导入完成：成功 ${report.imported} 张 · 不支持跳过 ${report.unsupported} 张 · 未匹配 ${report.unmatched} 张 · 失败 ${report.failed} 张\n` +
      report.details.join('\n');
  }
}
