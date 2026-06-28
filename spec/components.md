# Components 开发文档

> ⚠️ **MVP 历史规格**：本文记录早期组件切片；当前已注册 8 个内置组件，其中 4 个端到端验证、4 个仅单测覆盖。
> 当前事实请以 `../ARCHITECTURE.md` 和 `../IMPLEMENTATION_STATUS_AUDIT.md` 为准。

## MVP 范围

提供内置注册表和四个 MVP 组件：

- `trace/Array1D`
- `trace/Pointer`
- `source-listing`
- `narrator`

## ComponentDefinition 约束

- `render(data, style, rect)` 必须是纯函数。
- `anchors(data, rect)` 只根据数据和矩形输出屏幕锚点。
- `DrawOp` 上的 `cellId` 是 renderer 做 FLIP 的唯一身份来源。

## Array1D

- 输入：`Cell[]`。
- 输出：等距柱状/格子矩形，每个 cell 至少一个带 `cellId` 的 `rect`。
- 锚点：`element_{i}` 位于单元顶部中心；`range_{lo}_{hi}` 可后续扩展。

## Pointer

- 输入：`number` 或 `{ index: number; label?: string }`。
- 位置由 layout 吸附后的 `rect` 决定。
- 输出：三角指针和标签文字。

## CodeListing

- 输入：源码字符串。
- 输出：每行 text，当前高亮由 renderer 后续通过 style 或 snapshot line 扩展。

## Narrator

- 输入：字符串。
- 输出：底部气泡矩形和旁白文本。
- 数据来源：renderer 根据 `StageIR.timeline` 的 `At(beat)` + `say` action 注入。

## MVP 验收

- 注册表能取回三个内置组件。
- Array1D 对 `[c0,c1,c2]` 输出 3 个带 `cellId` 的矩形。
- Array1D 暴露 `element_0..element_n` 锚点。
