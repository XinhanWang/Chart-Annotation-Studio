# AI 图表预标注（半自动标注流程）

Chart-Annotation-Studio 新增了 **AI 图表预标注** 能力，支持「**多模态大模型预标注 → 平台导入恢复状态 → 人工核验与交互修正 → 导出 Compact Vega-Lite GT**」的半自动标注流程。

平台沿用上游 `chart-studio-preannotation` v1 导入流程和离线单文件 `index.html`。模型提示词和导入器同时支持本地扩展，继续使用各类型现有的 Compact Vega-Lite GT。

---

## 1. 使用流程

1. **获取大模型提示词**：
   - 点击页面顶部 **`AI 预标注`** 按钮，在弹窗中直接查看、复制或下载最新的预标注提示词（`chart-studio-ai-prompt.md`，源文件位于 [`prompts/chart-preannotation-prompt.md`](../prompts/chart-preannotation-prompt.md)）。
2. **调用多模态大模型生成中间 JSON**：
   - 将提示词作为 System Prompt，连同待标注图表图片发送给支持视觉理解的多模态大模型（如 Qwen 4 Max、GPT-4o、Gemini 等）。
   - 模型会输出符合 `chart-studio-preannotation` v1 格式的紧凑 JSON（单个图表对象，或 `{ "items": [...] }` 批量数组）。
3. **导入预标注结果**：
   - **单张导入**：导入当前图像对应的 `.json` 文件，或在弹窗内粘贴 JSON 直接应用。
   - **批量导入**：先向项目导入一批原图，再点击 **`批量导入预标注（按文件名匹配）`**，支持同时选择多个 `.json` 文件或一个批量合集 JSON（按完整路径、文件名或去后缀名自动匹配队列中的原图）。
4. **人工核验与交互修正**：
   - 导入后平台会自动恢复图表类型、标题、坐标轴校准点、类别/系列顺序、像素证据叠加层和数据表格。
   - 交互能力与人工标注 **100% 一致**：可直接拖动数据点/误差棒/堆叠边界、重新校准坐标轴、增删记录、撤销/重做。
   - 所有 AI 预标注默认强制标记为 **`待人工核验（reviewed: false）`**，页面顶部会显示醒目提示条；只有人工检查并勾选右侧 **`已核对确认`** 后，才允许导出最终 GT。

---

## 连续轴上的散点与曲线

`scatter_line` 共用顶层 `axes`。散点在 `points` 下选 `scatter_1` 或 `scatter_n`，曲线在 `lines` 下选 `line_1` 或 `line_n`。两层分别设置 `kind`、`legend`、`series`、`data`。通过 `lines.series[].curve_type` 指定 `straight`、`linear` 或 `monotone`。原图使用颜色、形状、线型或两种组合时，按层设置 `mapping` 为 `color`、`shape`、`strokeDash` 或 `both`，共用颜色时顶层设置 `shared_color: true`。

## 连续轴上的直方图与曲线

`kind` 使用 `histogram_line`。两层共用顶层 `axes`。两层分别在 `bars` 和 `lines` 下使用原子类的 `kind`、`series`、`legend` 和 `data`。仅共用图例时设置 `shared_color: true`。导入后按[复合图说明](composite-annotations.md)逐层核验。

## 2. 核心设计规范

### 2.1 原图数值标签优先原则
- **有印刷数值标签**：原图明确印有数字（如柱顶 `36%`、饼图占比、热力图格内数值、折线数据标签）时，模型直接输出该数值（保留 `%` 和有效位数），**不输出该字段的像素坐标**；平台标记为 `source: "ai_printed_label"`，后续重新校准坐标轴时**绝不会覆盖**原图精确数值。
- **无印刷数值标签**：模型严禁肉眼猜测数值，而是输出坐标轴校准点（`axes.*.p1/p2/v1/v2`）和数据元素的像素位置（`px`、`start_px`、`end_px`、`lower_px`、`upper_px` 等），由平台复用现有校准与测量函数精确计算数值。
- **混合情况按字段独立处理**：例如柱顶有印刷数值 `36%`、误差棒无数值，则柱值保留 `36%`，误差棒通过 `lower_px`/`upper_px` 由平台自动换算并支持拖动/重校准。

### 2.2 连续光滑曲线采样规范
- 无离散标记的连续光滑曲线（`line_smooth_1` / `line_smooth_n`）采用**曲率驱动采样**，**每条曲线最多 100 个点**：
  - 决定采样密度的主要因素是**曲率**（而非斜率），同时必含科学特征点（起点、终点、峰/谷极值点、拐点、交点）。
  - 陡峭直线段或平直段稀疏采点；峰顶、谷底及高曲率弯曲段加密采点。

### 2.3 不支持图表的安全处理与 3D 饼图特例
- **带明确数值标签的 3D 饼图 / 3D 环形图**：若所有扇区均印有具体数值或百分比标签，直接按普通 2D `pie` 或 `pie_multi_ring` 录入数值标签（省略透视变形的圆心角像素测量）。
- 多子图/分面图、其他 3D 图表（3D 柱图/曲面/散点及缺失数值标签的 3D 饼图）、网络图、流程图、断轴图、无数值刻度的定性示意图等平台暂不支持的图表，模型直接输出：
  ```json
  {
    "format": "chart-studio-preannotation",
    "version": 1,
    "supported": false,
    "unsupported_reason": "简明说明不支持原因"
  }
  ```
- 平台导入时会清晰展示「AI 判定不支持此图表」提示条，不编造数据、保持 `reviewed: false`，并阻止 GT 导出。

### 2.4 公式统一使用 LaTeX
- 标题、坐标轴标题及单位、图例系列名、类别标签等文本字段中遇到数学公式、上下标、希腊字母、化学式上下标或特殊数学符号时，统一使用 `$...$` 包裹的 LaTeX 表示（JSON 字符串内反斜杠双写转义，定量数值字段仍保持纯数字）。

---

## 3. 中间 JSON 格式（`chart-studio-preannotation` v1）

- 坐标空间默认 `"coord_space": "norm1000"`（`[0, 1000]` 归一化坐标，左上角 `[0, 0]`，右下角 `[1000, 1000]`），同时兼容 `"pixel"` 原图像素坐标和 `"norm1"`（`[0, 1]`）。
- 上游的柱图、柱线复合图、折线、散点、面积图、直方图、连续数值热力图、单环饼图、箱线图、雷达图、森林图和马赛克图继续使用原有 v1 字段。旧版气泡类型 `scatter_bubble_1` 和 `scatter_bubble_n` 仍可导入，平台将其迁移到 `bubble_qq`。
- 完整字段说明与示例见 [`prompts/chart-preannotation-prompt.md`](../prompts/chart-preannotation-prompt.md)。

### 本地扩展的预标注类型

| 类型 | 导入与人工核验 |
| --- | --- |
| 小提琴图 `violin_1`、`violin_split`、`violin_n` | [按类别间距归一化](violin-annotation.md)。支持成对边界点、已归一化的轮廓和独立统计行。核对方向、类别中心与左右系列顺序。 |
| 多环饼图 `pie_multi_ring` | `pie.rings` 指定由内到外的环序，`absent_categories` 标明确认空缺。原图值优先，其余根据共享圆心和本环分界线计算。绝对数值计算需要本环已知总量，完整单扇区环无需边界。 |
| 气泡图 `bubble_qq`、`bubble_nq`、`bubble_nn`、`bubble_n` | 还原横纵布局、完整类别顺序、重名位置和系列身份。支持手填大小、参考圆校准和相对面积。连续颜色可输入数值或在原图已载入时按色条和参考点取样。 |
| 二元状态矩阵 `heatmap_binary` | 用数字 `0` 和 `1` 标注。显式缺测用 `null`，结构空白可省略，重复标签通过零基行列位置区分。 |
| 离散状态矩阵 `heatmap_state` | 保留文字与数字状态的类型，可提供状态列表和等级顺序。行列域包含没有数据的原图位置。 |

多环饼图完整保留原图零值，分界点只对应有角度的扇区。气泡图的系列名称和索引同时出现时须指向同一系列。相对面积按气泡半径和绘图区计算，也可读取已归一化的 `size_relative`。误填的真实大小 `size` 会触发提示。二元状态兼容字符串 `"0"`、`"1"`，导入时转为数字。其他无效二元格值会阻止该图导入并提示行列。

预标注可供人工核对，像素证据和校准参数随工程保存。单张、批量导入均使用同一套解析规则。连续颜色自动取样需要载入原图，色差或匹配歧义会留待复核。预标注按钮用于获取提示词及导入 JSON，模型由标注人员在平台外运行。

---

## 4. 批量预标注 CLI 工具（L0 + L1 视觉自检闭环）

仓库内置开箱即用的批量预标注工具 [`tools/preannotate/preannotate.py`](../tools/preannotate/preannotate.py) 与离线校验器 [`tools/preannotate/validate_studio.cjs`](../tools/preannotate/validate_studio.cjs)，也可在页面顶部 **`AI 预标注`** 弹窗内直接下载（下载的 `.py` 已内置最新提示词，可单文件离线运行）：

- **L0**：调用 OpenAI 兼容多模态接口（SSE 流式），经平台原生离线校验（含连续色标气泡图与热力图的原图 RGBA 像素取色校验）并在报错时自动修复 1 轮。
- **L1**：对依赖像素标定的图表渲染全图型坐标叠加图（覆盖坐标轴、柱/线/曲线、误差棒、堆叠、雷达、箱线、小提琴左右轮廓、饼图、热力图、直方图、气泡、森林、马赛克），发回模型执行 1 轮视觉纠偏；若破坏合法性则安全回退 L0。
- **批量输出**：支持高并发与断点续跑，直接产出 `batch_preannotations.json`、`final/*.json`、`overlays/*_compare.png` 与 `summary.md`。详见 [`tools/preannotate/README.md`](../tools/preannotate/README.md)。

---

## 5. 自动化测试

```bash
node build.mjs
node tests/ai-preannotation.cjs
node tests/ai-preannotation-browser.mjs
```
