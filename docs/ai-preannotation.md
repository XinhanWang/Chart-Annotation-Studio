# AI 图表预标注（半自动标注流程）

Chart-Annotation-Studio 新增了 **AI 图表预标注** 能力，支持「**多模态大模型预标注 → 平台导入恢复状态 → 人工核验与交互修正 → 导出 Compact Vega-Lite GT**」的半自动标注流程。

所有既有人工标注交互、离线单文件 `index.html` 运行能力以及 Compact Vega-Lite GT 规范均保持完全不变。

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

## 2. 核心设计规范

### 2.1 原图数值标签优先原则
- **有印刷数值标签**：原图明确印有数字（如柱顶 `36%`、饼图占比、热力图格内数值、折线数据标签）时，模型直接输出该数值（保留 `%` 和有效位数），**不输出该字段的像素坐标**；平台标记为 `source: "ai_printed_label"`，后续重新校准坐标轴时**绝不会覆盖**原图精确数值。
- **无印刷数值标签**：模型严禁肉眼猜测数值，而是输出坐标轴校准点（`axes.*.p1/p2/v1/v2`）和数据元素的像素位置（`px`、`start_px`、`end_px`、`lower_px`、`upper_px` 等），由平台复用现有校准与测量函数精确计算数值。
- **混合情况按字段独立处理**：例如柱顶有印刷数值 `36%`、误差棒无数值，则柱值保留 `36%`，误差棒通过 `lower_px`/`upper_px` 由平台自动换算并支持拖动/重校准。

### 2.2 连续光滑曲线采样规范
- 无离散标记的连续光滑曲线（`line_smooth_1` / `line_smooth_n`）采用**曲率驱动采样**，**每条曲线最多 100 个点**：
  - 决定采样密度的主要因素是**曲率**（而非斜率），同时必含科学特征点（起点、终点、峰/谷极值点、拐点、交点）。
  - 陡峭直线段或平直段稀疏采点；峰顶、谷底及高曲率弯曲段加密采点。

### 2.3 不支持图表的安全处理
- 多子图/分面图、3D 图表、网络图、流程图、断轴图、无数值刻度的定性示意图等平台暂不支持的图表，模型直接输出：
  ```json
  {
    "format": "chart-studio-preannotation",
    "version": 1,
    "supported": false,
    "unsupported_reason": "简明说明不支持原因"
  }
  ```
- 平台导入时会清晰展示「AI 判定不支持此图表」提示条，不编造数据、保持 `reviewed: false`，并阻止 GT 导出。

---

## 3. 中间 JSON 格式（`chart-studio-preannotation` v1）

- 坐标空间默认 `"coord_space": "norm1000"`（`[0, 1000]` 归一化坐标，左上角 `[0, 0]`，右下角 `[1000, 1000]`），同时兼容 `"pixel"` 原图像素坐标和 `"norm1"`（`[0, 1]`）。
- 支持平台全部 40+ 图表类型：`barv_*` / `barh_*`（含 `*_error`、堆叠、百分比堆叠、无轴比例堆叠）、`barline_n`、`line_*` / `line_smooth_*`（含双 Y 轴与时间轴）、`scatter_*` / `scatter_bubble_*`、`area_*`、`histogram_*`、`heatmap_*`（支持印刷矩阵与色标自动采样）、`pie`（支持印刷数值与圆心+分界线角度测量）、`boxplot_*`、`radar_*` / `polar_bar_*`、`forest_*`、`mosaic_*`。
- 完整字段说明与示例见 [`prompts/chart-preannotation-prompt.md`](../prompts/chart-preannotation-prompt.md)。

---

## 4. 自动化测试

```bash
node build.mjs
node tests/ai-preannotation.cjs
node tests/ai-preannotation-browser.mjs
```
