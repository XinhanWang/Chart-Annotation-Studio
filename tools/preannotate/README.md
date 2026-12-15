# Chart-Annotation-Studio 批量 AI 预标注工具（L0 + L1 视觉闭环）

本工具实现了 **「多模态大模型初标（L0）→ 平台原生离线校验与自动修复 → 全图型坐标叠加图视觉自检纠偏（L1）→ 生成一键可导入的 `batch_preannotations.json`」** 完整批量预标注流水线。

## 1. 环境准备

- **Python 3.9+**（必选）：
  ```bash
  pip install pillow requests
  ```
- **Node.js 18+**（可选但强烈推荐）：配合同目录的 `validate_studio.cjs` 与仓库根目录的 `index.html`，可离线调用 Chart-Annotation-Studio 真实导入器 `importAiPreannotation + validate + makeSpec` 做 100% 精确校验；无 Node.js 时自动回退到内置 Python 校验。

## 2. 快速运行

### PowerShell (Windows)

```powershell
$env:OPENDATALAB_API_KEY = "你的_API_KEY"
python tools/preannotate/preannotate.py `
  --input-dir "path/to/charts" `
  --output-dir "path/to/output" `
  --mode l1 `
  --model "gpt-6.2-sol-azure" `
  --reasoning-effort high `
  --workers 50
```

### Bash (macOS / Linux)

```bash
export OPENAI_API_KEY="你的_API_KEY"
python3 tools/preannotate/preannotate.py \
  --input-dir ./charts \
  --output-dir ./preannotation_out \
  --api-base https://api.openai.com/v1 \
  --model gpt-4o \
  --reasoning-effort none \
  --mode l1 \
  --workers 8
```

## 3. 核心特性

- **L0（初标 + 平台离线校验）**：复用官方提示词 [chart-preannotation-prompt.md](../../prompts/chart-preannotation-prompt.md)，SSE 流式传输防止长输出网关超时；校验报错时自动携带精确错误信息触发 1 轮修复。
- **L1（1 轮视觉叠加自检纠偏）**：自动跳过 `supported: false` 及纯印刷数字图；对其余依赖像素标定的图表，将坐标轴刻度（X/Y/R）、柱顶、折线/平滑曲线路径、误差棒、堆叠交界、雷达圆心与径向刻度、箱线五数与离群点、饼图圆心与射线、热力图网格与色标采样点、直方图分箱、气泡半径、森林图参考线、马赛克分割线全部叠加渲染回原图，再交由模型看图纠偏 1 轮；若 L1 破坏结构合法性则安全回退到 L0。
- **高并发 + 断点续跑**：支持 `--workers 50` 并发，原子写盘，中断后直接重跑同一命令即可自动跳过已成功样本（如需覆盖重跑加 `--no-resume`）。

## 4. 产出物与导入平台

运行完成后，`--output-dir` 中会生成：
- `batch_preannotations.json`：全量汇总包。打开 Chart-Annotation-Studio → 导入原图文件夹 → 点击顶部 **「AI 预标注 → 批量导入预标注（按文件名匹配队列）」** → 选择此文件即可一键恢复全部预标注状态。
- `final/*.json`：每张图独立的最终预标注 JSON（另保留 `l0/` 与 `l1/` 方便对比）。
- `overlays/*_compare.png`：L0 与 L1 并排叠加对比图（如不需要保留可加 `--no-save-overlays`）。
- `summary.md` / `summary.json` / `errors.json`：类型分布、不支持统计、耗时、Token 与费用汇总及失败清单。
