# Ordinary stacked bars

普通横向和纵向堆叠柱图按类别与系列自动列出所有位置。可以直接填写段值，或点击该行的「取点」测量。手填段值会解除该段的像素绑定，重新校准时保留手填值。填入 0 表示真实零值，清空段值恢复待填写状态。「标空」移除该段记录并跳过该位置，可以撤销，也可以直接补填或重新取点。待填写和已标空的位置均不生成 GT 观测。

批量应用系列名称时按名称保留数据、颜色和测量点，重名系列按出现顺序逐个匹配。新系列留空。移除或改名会清除旧系列在所有类别下的记录，之后重新添加同名系列也从空行开始。

行首 ↑ ↓ 调整表格及画布的编号，随工程保存。要改变图中实际堆叠顺序，请调整系列列表。补录时优先沿用同一系列已有的堆叠序号，手填或从 GT 导入的段值可以没有测量端点。

Vertical stacks use x categories from left to right; within each category, data.values runs from the lowest visible segment to the highest. Horizontal stacks (barh_stack) use y categories from top to bottom; within each category, data.values runs from the leftmost segment to the rightmost. Axis reversal affects physical order, not source values.

value is the segment amount, not its cumulative endpoint. Measurement records and project backups may keep start/end, with value = end - start. For ordinary zero-based stacks, the compact GT panel, single-file export and ZIP export all use category, value, stack_order, series (plus identity fields only when needed), stack: zero and order bound to stack_order. Measurement endpoints are not copied into that GT. Historical endpoint GT is converted to this canonical form when its boundaries match cumulative segment amounts. Only an explicitly imported non-zero origin or non-cumulative interval GT that requires endpoints retains the explicit start/end form allowed by the specification; it omits stack_order and binds end/start to the value axis/value-axis-2. Shared boundaries must agree exactly.

For N segments, click the first start, N-1 shared boundaries, and the final end: N+1 clicks. Series follow bottom-to-top or left-to-right order; after the last segment the next category starts with a fresh start click. Undo, reload, calibration changes and boundary edits preserve adjacent segments.

Historical zero-stack GT with an ordinary numeric title can still be imported as an ordinary stack. The application accepts recorded values and preserves their scale.

Encoding priority: x → y → xOffset → yOffset → other positional channels → color → remaining channels.

## Input order instructions

The type selector shows the current recording order. Instructions next to the series and category inputs stay visible when bulk input is collapsed. Vertical stacks: series bottom to top, categories left to right. Horizontal stacks: series left to right, categories top to bottom. Grouped vertical bars: series within each group left to right; grouped horizontal bars: top to bottom. Line/scatter series follow first visible appearance when scanning left to right, breaking ties top to bottom. Ordinal line categories run left to right. Missing readable legends use Series 1, Series 2 in that order.

A manually clicked start boundary, including small measurement offsets from zero, remains measurement evidence; annotation exports use segment lengths and canonical cumulative stacking. The explicit endpoint preservation mode is only enabled when importing a GT whose interval placement requires it.

## 百分比堆叠

原图有明确百分比含义时，在「柱状图」下选择「纵向百分比堆叠」或「横向百分比堆叠」。百分比含义不明确的图请选择普通堆叠，按原图数值轴测量。连续取点固定逐类别推进。纵向在类别内从下到上、横向从左到右填写系列。

- 原图有直接标注的百分数时，在数据表直接填写，例如 70% 填 70。手填值按输入精度保存，重新取点或校准时优先。清空手填值可恢复自动计算。
- 先按原图数值校准两个刻度，再标注各段的起止点。初始数值取各段的端点差值。原图已有百分比轴时，以百分数填写刻度值。

选中目标后可用「取段起点」或「取段终点」指定端点。每个类别的第一段默认先取起点，后续段默认沿用上一可见段的终点，直接取本段终点。缺少系列时可点击「跳过缺失系列」。端点按其数值轴语义应用 Precision V2。自动段占比从原始端点计算差值，再舍入到最多两位小数。如果纯自动段从 0 到 100 连续闭合，按最大余数法分配尾差。

「数据记录」的「端点差值」显示每段起止值的绝对差。可在「按类别自动计算比值」逐项勾选或取消，也可「全选」或「全不选」。新类别默认关闭。

「类别高度」位于数值轴校准下方。用逐项勾选、全选或全不选指定要使用整柱高度的类别。高度可用与端点差值相同的单位手填，或点击「原图取点」，依次选取整柱起点和终点。开启「高度一致」后，按类别顺序使用首个勾选项的高度，其余勾选项自动沿用。关闭后可继续使用各自此前记录的高度。

开启自动比值后，每段占比等于舍入前的端点差值除以整柱高度，再乘 100。类别高度留空或取消勾选时，使用已记录段的差值合计作分母。整柱高度已知时，只要单段的端点差值有效，就能计算该段的占比。自动占比舍入到最多两位小数。纯自动且分母覆盖全部柱段时使用最大余数法，手填占比保留录入精度。关闭自动比值会恢复直接差值。含历史系列高度的旧项目在使用原有分母时保留其计算方式，填写整柱高度后按段端点差值计算。

精简 GT 使用 `bar`、`stack: "zero"`、`stack_order`、百分数 `value` 以及现有类别和系列字段。数值轴标题只填写原图的标题，无标题则留空。各类别合计按实际记录保留，偏离 100% 时仅提示核对。类别高度、共享设置、比值开关、端点差值及测量证据随工程保存。导入已知具有百分比含义的 GT 时，可先选择对应方向的百分比子类。未指定子类时，导入仍识别历史示例的 `Share (%)` 标题。

## 无轴比例校准与双数值录入

在柱状图中选择「横向无轴比例堆叠」或「纵向无轴比例堆叠」。普通堆叠和百分比堆叠继续使用原有的坐标轴校准流程。先前使用无轴比例校准的工程会迁移至对应方向的新子类。

1. 设置堆叠段数，并按实际顺序录入系列名称。原图只有一根柱且没有类别轴时勾选「单根柱无类别轴」。
2. 点击「开始取点 / 重测」，先取整柱起点和终点，再依次取内部边界。横向从左到右，纵向从下到上。相邻两段共享同一个边界。取点和重测可撤销。多根柱可在当前类别选中缺失的系列并点击「跳过缺失系列」。已取的分界点会保留，跳过操作可撤销，其它类别仍可标注该系列。
3. 直接在数据记录中录入原图标签，或用取点估计。无轴图的绝对值估计需要填写当前柱的绝对总量。总量未知时，百分比模式可按长度得出比例，绝对值仍可人工录入。

| 录入方式 | 精简 GT |
| --- | --- |
| 绝对值 | `value` 为实际数值。 |
| 百分比 | 表中按原图百分数录入，接受 `12.6` 或 `12.6%`，GT 保存 `value: 0.126`。 |
| 双数值 | `value` 保存比例。已知的绝对数值放在同一行的 `absolute_value`，例如 `78`。保留合法的 `0`，未知值省略。 |

百分比格式沿用 Precision V2 的数值轴格式规则。纯自动闭合的比例使用现有最大余数法。原图手填标签保持输入精度，覆盖同一字段的自动测量值。人工百分比合计偏离 100% 时，质量检查给出提示且可继续导出。清空手填字段可恢复已具备条件的自动测量。

精简 GT 沿用 `bar` 对象、`stack: "zero"` 和 `stack_order`。单根无类别轴的图省略类别字段和对应编码，方向由数值通道确定。`absolute_value` 只写入观测表。CSV、Markdown 和 JSON 表格沿用 `table_export`。Studio 重绘将段名称、百分比和实际可用的绝对值列在柱图下方。无轴显示、总量、分界取点及手填优先状态随工程备份保存。带类别编码的图可先选好对应方向的无轴子类再导入 GT。工程备份会恢复原有子类和各类别跳过的系列。

| 例图 | 横向 | 纵向 |
| --- | --- | --- |
| 无轴绝对值 | [GT](../examples/stack-entry/horizontal-absolute.gt.json) · [SVG](../examples/stack-entry/horizontal-absolute.svg) | [GT](../examples/stack-entry/vertical-absolute.gt.json) · [SVG](../examples/stack-entry/vertical-absolute.svg) |
| 无轴百分比 | [GT](../examples/stack-entry/horizontal-percent.gt.json) · [SVG](../examples/stack-entry/horizontal-percent.svg) | [GT](../examples/stack-entry/vertical-percent.gt.json) · [SVG](../examples/stack-entry/vertical-percent.svg) |
| 双数值 | [GT](../examples/stack-entry/horizontal-dual.gt.json) · [SVG](../examples/stack-entry/horizontal-dual.svg) | |
