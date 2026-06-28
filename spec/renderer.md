# Renderer 开发文档

> ⚠️ **MVP 历史规格**：本文记录早期 renderer 目标；当前 Canvas/Lottie 已扩展到 Round2 状态，但 Lottie 仍只是 DrawOp 子集而非完整 Bodymovin 后端。
> 当前事实请以 `../ARCHITECTURE.md` 和 `../IMPLEMENTATION_STATUS_AUDIT.md` 为准。

## MVP 范围

实现两个输出：

- `renderLottie(snapshotLog, stage, layout, registry)`：输出最小可播放的 Lottie JSON。
- `renderPngFrames(snapshotLog, stage, layout | layout[], registry)`：用 `@napi-rs/canvas` 输出 PNG 帧序列；传入逐帧 layout 时按帧取对应矩形，保证 Pointer/annotation 等锚点节点可以移动。

## 关键规则

- 相邻帧按 `DrawOp.cellId` 做身份对齐。
- 同一 `cellId` 的矩形中心变化生成位置 keyframes。
- 非 cell 图元可作为静态 shape/text 输出，MVP 不追求完整 Lottie 形状覆盖。
- `RenderResult.frameCount` 等于生成的关键帧数量或补间帧数量。

## MVP Lottie 要求

- JSON 包含 `v`、`fr`、`w`、`h`、`ip`、`op`、`layers`。
- 每个 cell 至少生成一个 shape layer。
- swap 后同一 cell layer 的 position keyframes 发生变化，而不是新建不同 layer 表示替换。

## MVP 验收

- 两帧数组交换后，值对应的 `cellId` layer 位置发生变化。
- 输出对象可序列化为 JSON。
- Canvas 后端能为每个 snapshot 输出一个 PNG buffer。
- `interpolationFrames > 0` 时，Canvas 后端在相邻 snapshots 间插入 FLIP 补间帧。
- `At(beat)` + `say` action 能给 `narrator` 节点提供文本。
