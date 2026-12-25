# 双 Y 轴标注与 Compact GT

勾选「启用双 Y 轴」，在系列列表选择所属轴。左右各有至少一个有效观测系列后才能作为双轴图导出。

| 图表 | 轴归属 |
| --- | --- |
| 多系列折线、平滑曲线 | 逐系列选择。误差棒和误差带的中心及边界共用所属轴 |
| 多系列散点、类别 X 的多系列离散散点 | 逐系列选择。类别 Y 或时间 Y 不适用 |
| 纵向分组柱及其误差棒子类 | 逐系列选择。连续色标独立校准 |
| 柱线、直方图与曲线复合图 | 柱或所有分箱统一选轴，默认左轴。曲线逐系列选择，默认右轴 |
| 散点与曲线复合图 | 两层逐系列选择，默认散点左轴、曲线右轴。同名系列可独立换轴 |

左轴用 Y1/Y2 校准，右轴用 R1/R2 校准。两侧可分别选择线性或对数、填写标题、确认原图刻度是否带百分号。反向轴由刻度值和像素位置确定。折线和平滑曲线可共用离散 X，平滑曲线也可共用时间 X。散点与曲线共用数值或时间 X。标注某个系列时，先校准该系列所属的 Y 轴和必要的 X 轴，即可取点。

修改校准会根据原始取点像素重新计算对应轴的数据。X 校准作用于全部系列。移动一个系列到另一轴时，如有已取点数据，需先校准目标轴。手填数据保留原值。关闭双轴会按左轴重算原右轴系列的取点值，并保存分配，重新启用时恢复。可选中记录后拖动或微调，也可点「重取选中点」重新标注其位置。离散 X 轴的重取以已定位的类别位置为准。

## 精简 GT

左表位于 `/data/values`，右表位于 `/layer/1/data/values`。顶层 `encoding` 保存共享的 X、系列以及左 Y，右层只覆盖自身的 Y。Vega-Lite 自动将第二个 Y 轴放在右侧，导出时省略 `orient`，没有格式或刻度设置时省略整个 `axis`。Vega-Lite 的 `resolve.scale.y` 为 `independent`。折线和散点使用 `y`，柱和分箱沿用 `value`，所在数据表决定轴归属。重名系列的 `series_id` 在两个表之间统一编号。折线继续使用 `path_order`，平滑曲线继续使用 `monotone` 和原有时间、采样位置及缺测类别规则。

同轴多个标记嵌套在同一组，误差层直接使用中心数据表。复合图的其他表由子图层的 `data` 引用，`usermeta.table_export.tables` 每张表只登记一次。直方图和曲线各自编码分箱边界和 X 观测，共享 X 尺度。堆叠直方图使用对数轴时，零无法投影，在没有给定范围时将显示下限设为最小正观测的十分之一，并用 `clamp` 截止。分箱观测值保持原值。

纵向分组柱的 `xOffset` 在顶层共享，使用 `series` 或重名时的 `series_id`。拆表后仍能维持顺序时用 `sort: null`，顺序变化时用显式排序数组，仅整系列缺失需留槽时使用 `scale.domain`。连续颜色和系列槽位互相独立。见[三系列交替用轴示例](../examples/dual-y/grouped-bars.json)。

百分比按两侧原图刻度分别判断。只有带百分号的刻度才将该轴的观测值以小数保存，格式和可确定的导入刻度范围随各自的 Y 编码保存。标题中的 `(%)` 不参与这一判断。

```json
{
  "data": {"values": [{"x": 2025, "y": 180, "series": "Sales"}]},
  "encoding": {
    "x": {"field": "x", "type": "quantitative"},
    "y": {"field": "y", "type": "quantitative", "title": "Sales"},
    "color": {"field": "series", "type": "nominal", "sort": null}
  },
  "layer": [
    {"mark": {"type": "point"}},
    {
      "data": {"values": [{"x": 2025, "y": 0.126, "series": "Growth"}]},
      "mark": {"type": "point"},
      "encoding": {
        "y": {"field": "y", "type": "quantitative", "title": "Growth", "axis": {"format": ".4~p"}}
      }
    }
  ],
  "resolve": {"scale": {"y": "independent"}},
  "usermeta": {
    "table_export": {
      "tables": [
        {"id": "left_y", "path": "/data/values"},
        {"id": "right_y", "path": "/layer/1/data/values"}
      ]
    }
  }
}
```

JSON、Markdown 和 CSV 导出均包含两侧的数据。工程文件另存校准点和像素证据，双轴 GT 重新导入时可手工编辑，也可加载原图并校准后重新取点。
