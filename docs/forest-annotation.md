# 森林图标注与 GT

在图表大类选择「森林图」。下面四类均可选择横向或纵向，观测字段相同。参见[纵向多系列 GT 示例](../examples/forest/vertical-multi-series.gt.json)。

| 子类 | 标注方式 | 示例 |
| --- | --- | --- |
| 普通森林图 | 每个类别位置一条中心估计值和区间。 | [GT](../examples/forest/ordinary.gt.json) · [重绘](../examples/forest/ordinary.svg) |
| 合并效应森林图 | 在数据记录中将总体合并效应设为「总体汇总」。 | [GT](../examples/forest/pooled.gt.json) · [重绘](../examples/forest/pooled.svg) |
| 分组森林图 | 按组内研究、可选分组汇总、下一组、可选总体汇总的顺序填写记录。在分组下拉菜单中为相应记录选择组别。 | [GT](../examples/forest/grouped.gt.json) · [重绘](../examples/forest/grouped.svg) |
| 多系列森林图 | 先录入系列名，再设置类别位置数。按类别和系列推进。缺失系列可在数据记录中勾选「标空」，或在取点时选择「标空当前行并跳过」。标空仅影响当前类别的这一条记录，工程保留原值，预览和导出会跳过该行。取消标空即可恢复。每行可选择分组，并选择普通研究、分组汇总或总体汇总。选择颜色、形状或两者作为系列区分方式。同类系列沿类别轴错开时，勾选对应方向的错位选项。 | [GT](../examples/forest/multi-series.gt.json) · [重绘](../examples/forest/multi-series.svg) |

只校准数值轴。横向使用 X 轴，纵向使用 Y 轴。在校准面板选择线性或对数轴，在原图截取两个已知刻度并填写对应数值。轴反向由校准刻度确定，纯手工录入时也可直接设为反向。原图数值轴刻度带百分号时启用现有百分比选项，并按原图显示值录入，例如把 25% 录入为 25。画布取点遵循现有 Precision V2 精度规则。

横向从上到下、纵向从左到右设置类别位置，直接编辑类别标签和数据行。取点依次读取 `value`、`lower`、`upper`。反向坐标仍按数值确定上下限。合并效应取菱形中心及沿数值轴的两个顶点。可直接改数、选择重测字段、拖动已有标记、增删行和用 ↑ / ↓ 调整原图行序。多系列每个类别的记录共享类别位置。分组和多系列森林图可在「批量输入分组名称」中逐行粘贴组名，应用后在数据记录中选择组别。已分配的组名会保留，也可在数据记录中选择「无分组」。导入 GT 时，已有组名自动加入下拉菜单。未分配的组名随工程保存。

在参考线区通过输入或原图点击逐条录入参考线。绘图区边界明确且需表达量程或截断位置时，可填写最小值和最大值。勾选对应截断标识，已知端点保留真实值，未知端点留空。研究权重仅按原图明确数值录入，表格接受 `25%` 或 `0.25`。

## 附加数据列

四种森林图都可勾选「附加数据列」，填写可选标题和单位。在数据表格中逐行输入，或从目标单元格粘贴一列数据。空行对应缺失值，超出剩余记录数时整次粘贴取消。纯数字按数值录入，`P < 0.01`、`25%` 等按原文保存，不参与轴换算。移动或删除记录时附加值随行处理。关闭开关后工程保留输入，GT 和表格导出省略该列。

启用后，非空记录保存 `extra_value`。GT 在参考线之后追加一个 `text` 层，`encoding.text` 绑定 `extra_value`，类型为 `nominal`，有标题时保存 `title`。CSV 和 Markdown 使用该标题，缺省为 `extra_value`。附加值的位置和标题由平台预览绘制，同一类别的多条记录在预览中错开以对齐各自的附加值。

## Compact GT

- `data.values` 统一保存研究、分组汇总和总体汇总，行序与原图一致。基础字段为 `category`、`value`、`lower`、`upper`。正常端点满足 `lower <= value <= upper`，对数轴的数值、参考线及量程端点必须大于零。
- 遇到缺失类别名称，`category` 保存字符串 `"null"`。存在未命名位置或不同位置重名时，按首次出现顺序为全部类别位置分配 `C1`、`C2` 等 `category_id`。同一类别位置的系列共用 ID。类别通道（横向 Y、纵向 X）绑定 `category_id` 或 `category`，使用 `type: "nominal"`、`sort: null`。见[身份与字段顺序](gt-identity-contract.md)。
- 存在汇总行时保存 `role`，可为 `study`、`subtotal`、`overall`。明确分组时保存 `group`，总体汇总省略 `group`。多系列保留实际观测的 `series`，共享 `color` 和/或 `shape` 按系列编码。同类系列在原图错位时横向保存共享 `yOffset`，纵向保存共享 `xOffset`。`series` 可与 `group`、`role` 共存。权重 `weight` 使用数值和共享 `size` 编码，百分比存为比例。
- 通过 `lower_clipped: true`、`upper_clipped: true` 标识截断。只有端点确实截断且实际数值未知时，才允许对应端点为 JSON `null`。
- 顶层横向用 `encoding.x`、纵向用 `encoding.y` 映射 `value`，记录原图标题、百分比格式及必要的轴配置。`scale.type: "log"`、`scale.reverse: true` 按需要保存。`scale.domain` 使用已知绘图区量程。无标题时省略各级 `title`。
- 默认两层分别是 `{ "mark": { "type": "point" } }` 和 `errorbar`，后者横向用 `x` 和 `x2`、纵向用 `y` 和 `y2` 分别绑定 `lower` 和 `upper`。每条参考线追加一层 `rule`，横向使用 `x.datum`，纵向使用 `y.datum`，均指定 `type: "quantitative"`。只有原图实际存在的参考线才导出。
- `usermeta` 放在末尾，包含 `chartType: "forest"` 和 `table_export.tables: [{ "id": "data", "path": "/data/values" }]`。通过 Studio 导入和导出 compact GT，同一张观测表还可导出 CSV、Markdown 和 JSON。

Studio 预览根据角色绘制汇总菱形。沿数值轴的两个顶点是区间端点，另两个顶点对应中心值。真实端点未知的截断汇总行用可见区间、中心点和箭头呈现。无确切量程时，预览临时根据可见数值推导边界。分组布局、错位像素、菱形顶点、箭头和参考线样式都只存在于预览配置。

## 验证

运行 `npm run test:forest`。第四个示例包含反向对数轴、部分系列缺失以及已知和未知的截断端点。另有[重名、未命名和百分比 GT](../examples/forest/identity-percent.gt.json)。用 `STUDIO_FOREST_RENDER=1 node --test tests/forest.cjs` 可从仓库根目录重新生成四张 SVG。
