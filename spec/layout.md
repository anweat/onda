# Layout 开发文档

> ⚠️ **MVP 历史规格**：本文记录早期规则布局目标，正文中的固定 30% companion、单一路由等规则不是当前实现状态；当前 layout 已有候选式 solver skeleton，但仍不是完整求解器。
> Round4 layout 接口与开发计划请以 `../ROUND4_LAYOUT_SOLVER_CONTRACT.md` 和 `../ROUND4_LAYOUT_SOLVER_DEVELOPMENT_PLAN.md` 为准；Round3 历史契约见 `../ROUND3_LAYOUT_SOLVER_CONTRACT.md`。

## MVP 范围

实现 `layoutStage(stage, registry, snapshot?)`，输出 `LayoutResult`。

## 布局规则

- `subject`：默认占右侧主区域；若没有 companion，则居中占主要画布。
- `companion`：占左侧 30% 宽度。
- `overlay`：放底部字幕区域。
- `indicator` / `annotation`：不参与宏观布局，使用目标组件 anchors 吸附。

## 数据依赖

layout 可以读取当前 snapshot 中对应 channel 的数据来调用组件 `anchors()`，但不能读取历史快照，也不能改写数据。

## 诊断

- 矩形超出画布输出 `out_of_canvas` error。
- 可见元素重叠超过阈值输出 `overlap` warning/error。
- MVP 诊断以不阻塞渲染为主，`pass=false` 仅用于 error。

## MVP 验收

- subject + companion 生成稳定左右布局。
- 指针绑定 `array.element_1` 后放在该单元上方。
- renderer/CLI 对每个 snapshot 重新计算 indicator/annotation 的吸附矩形，指针必须跟随标量下标移动。
- 所有矩形在画布内。
