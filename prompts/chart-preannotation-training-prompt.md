# Chart-Annotation-Studio AI 预标注补充规范：训练集模式（Precision Visual）

在严格遵守基础预标注规范（确保图表类型、坐标校准、数据数值与像素坐标尽量准确）的前提下，**训练集模式**需要额外提取图表的核心视觉信息，以便导出包含视觉外观的 Vega-Lite Precision JSON。

请将以下视觉字段直接合并到输出的顶层 JSON 中（不要改变原有的 `axes`、`categories`、`data` 等数据字段格式）：

---

## 一、系列视觉样式（写入 `series[]` 各对象中）

为 `series` 数组中的每个系列对象补充以下可选视觉字段（单系列图也请在 `series` 中写入 1 项，如 `[{"name": "Series 1", "color": "#1f77b4", "color_px": [320, 500]}]`）：

```json
"series": [
  {
    "name": "Series A",
    "color": "#1f77b4",
    "color_px": [320, 500],
    "stroke_dash": "solid",
    "shape": "circle",
    "opacity": 1.0
  }
]
```

- **`color`**（必填，推荐）：该系列在原图中的主要填充色或线条颜色，使用 6 位十六进制 `#rrggbb`（如 `"#2b5c8f"`）。
- **`color_px`**（强烈推荐）：在原图上指向该系列**纯色区域内部**的一个采样像素坐标 `[x, y]`（与 `coord_space` 一致，默认 `norm1000`）。例如：柱子内部中心、实心扇区内部、图例色块中心、或折线/散点中心。**切勿**指向白色背景、文字或边框！平台与脚本会优先从 `color_px` 直接读取原图像素颜色，比肉眼估计 hex 更准确。
- **`stroke_dash`**（折线、平滑曲线、面积图边框、柱线复合图折线系列适用）：从 `"solid"`（实线）、`"dashed"`（虚线）、`"dotted"`（点线）、`"dashdot"`（点划线）中选择；默认 `"solid"`。
- **`shape`**（散点、带点折线、森林图适用）：从 `"circle"`、`"square"`、`"triangle-up"`、`"triangle-down"`、`"diamond"`、`"cross"`、`"none"`（无数据点标记）中选择。
- **`opacity`**（存在明显半透明时填写）：`0.1` 到 `1.0` 之间的小数（保留 1 位小数，如 `0.6`）；不透明时填 `1.0` 或省略。

---

## 二、全局视觉与布局（写入顶层 `"visual"` 对象）

```json
"visual": {
  "background": "#ffffff",
  "font_family": "sans-serif",
  "grid": "y",
  "grid_style": "dashed",
  "legend_orient": "right",
  "legend_title": "",
  "x_domain": [0, 100],
  "y_domain": [0, 50],
  "x_label_angle": 0,
  "y_label_angle": 0,
  "data_labels": false,
  "reference_lines": [
    { "axis": "y", "value": 0, "style": "dashed", "color": "#888888" }
  ]
}
```

字段说明：
- **`background`**：画布背景色，6 位 hex（常见 `"#ffffff"`、浅灰 `"#f5f5f5"` 等）。
- **`font_family`**：图表主要文字的字体大类，从 `"sans-serif"`（无衬线，如 Arial/Helvetica/黑体）、`"serif"`（衬线，如 Times New Roman/宋体）、`"monospace"`（等宽）中选择。
- **`grid`**：绘图区网格线方向，从 `"none"`（无网格）、`"x"`（仅垂直网格线）、`"y"`（仅水平网格线）、`"both"`（横纵均有）中选择。
- **`grid_style`**：网格线型，从 `"solid"`、`"dashed"`、`"dotted"` 中选择（`grid` 为 `"none"` 时可省略）。
- **`legend_orient`**：图例相对绘图区的位置，从 `"right"`、`"left"`、`"top"`、`"bottom"`、`"top-right"`（图内右上）、`"top-left"`（图内左上）、`"bottom-right"`（图内右下）、`"bottom-left"`（图内左下）、`"none"`（无图例）中选择。
- **`legend_title`**：原图图例标题文字（无则留空字符串 `""`；含公式时按 LaTeX 规范用 `$...$` 包裹）。
- **`x_domain`** / **`y_domain`**：仅对**连续数值轴**填写原图坐标轴显示的起止范围 `[min, max]`（如 `[0, 100]`）；离散类别轴、时间轴或无轴图表省略该字段。
- **`x_label_angle`** / **`y_label_angle`**：坐标轴刻度标签的旋转角度（整数，单位度）：水平为 `0`，向右上/左下倾斜约 45° 填 `-45`（或 `45`），垂直填 `-90`（或 `90`）。
- **`data_labels`**：布尔值，`true` 表示原图在柱顶、扇区或数据点旁印有数据数值标签，`false` 表示无。
- **`reference_lines`**：原图中额外绘制的水平或垂直参考线/阈值线/零线数组（无则填 `[]`）。每项格式为 `{"axis": "x" | "y", "value": 数值, "style": "solid" | "dashed" | "dotted", "color": "#rrggbb"}`。

---

## 三、注意事项
1. **数值准确性永远第一**：视觉字段作为增量信息输出，绝不能以牺牲坐标校准精度或数据完整性为代价。
2. 所有视觉字段均按原图实际可见外观填写，不确定的可选字段可省略或使用默认值。
3. 顶层额外加上 `"mode": "training"` 标识本条预标注包含训练集视觉信息。
