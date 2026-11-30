# 多系列折线、平滑曲线和散点的双 Y 轴标注

在 `line_n`、`line_smooth_n` 或 `scatter_n` 勾选「启用双 Y 轴」，在系列列表为每个系列选择左轴或右轴。新系列和旧工程中没有分配记录的系列默认使用左轴。左右各完成至少一个系列的观测后，即可核对和导出。

左轴用 Y1/Y2 校准，右轴用 R1/R2 校准。两侧可分别选择线性或对数、填写标题、确认原图刻度是否带百分号。反向轴由刻度值和像素位置确定。折线和平滑曲线可共用离散 X，平滑曲线也可共用时间 X。散点共用连续 X。标注某个系列时，先校准该系列所属的 Y 轴和必要的 X 轴，即可取点。

修改校准会根据原始取点像素重新计算对应轴的数据。X 校准作用于全部系列。移动一个系列到另一轴时，如有已取点数据，需先校准目标轴。手填数据保留原值。关闭双轴会按左轴重算原右轴系列的取点值，并保存分配，重新启用时恢复。可选中记录后拖动或微调，也可点「重取选中点」重新标注其位置。离散 X 轴的重取以已定位的类别位置为准。

## 精简 GT

左表位于 `/data/values`，右表位于 `/layer/1/data/values`。顶层 `encoding` 保存共享的 X、系列以及左 Y，右层只覆盖自身的 Y。Vega-Lite 的 `resolve.scale.y` 为 `independent`。所有行都保存 `y`，所在数据表决定轴归属。重名系列的 `series_id` 在两个表之间统一编号。折线继续使用 `path_order`，平滑曲线继续使用 `monotone` 和原有时间、采样位置及缺测类别规则。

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
