# Onda 第二轮执行级开发文档

> 日期：2026-06-28
> 依据：`ROUND2_DEVELOPMENT_PLAN.md`、`ARCHITECTURE.md`、`DESIGN.md`、`spec/*.md` 与当前代码实现。
> 状态：待审阅。审阅通过前不进入源码实现。

## 1. 第二轮目标

第二轮的核心目标不是扩组件数量，也不是立刻进入几何引擎，而是把已经跑通的“AI 生成算法动画素材”垂直闭环打磨成更可靠的素材系统：

1. Lottie 从 cell-only 预览升级到可用的矢量素材输出。
2. Canvas/mp4 动作从线性补间升级到基本可观看的运动质量。
3. Layout 从少量硬编码角色扩展到可组合版式规则。
4. cartesian2d 的投影与锚点逻辑从组件私有函数收口到共享 SpaceAdapter 小层。
5. 用 golden/smoke 回归固定已有三个 example，避免第二轮重构损坏第一轮成果。

本轮依旧遵守 Onda 的基本边界：LLM 不写坐标、不写帧号、不写任意动画程序。模型输出仍然限制在 `algorithmJs/watch` 或 `emitJs` + `manifest`，视觉结构由系统编译与渲染。

## 2. 当前实现基线

### 2.1 已稳定的闭环

- `interpreter` 已支持 trace 前端与 emit 前端，二者都产出 `SnapshotLog`。
- `manifest` 已能把 `Manifest` 编译为 `StageIR`，支持 `At` / `On(event)` timeline。
- `components` 已注册 `trace/Array1D`、`trace/Array2D`、`trace/Pointer`、`source-listing`、`narrator`、`plot/Curve`、`plot/Trajectory`、`plot/Point`。
- `layoutStage(stage, registry, snapshot?)` 已按快照计算布局，indicator/annotation 可基于当前 snapshot 吸附。
- `renderPngFrames()` / `planCanvasFrames()` 已支持 `LayoutResult | LayoutResult[]`，并做 cell FLIP 与 layout 线性插值。
- `orchestrator` 已能校验 LLM 产物、诊断回喂、内存渲染。
- `cli` 已能运行 `onda run` / `onda generate`，输出 snapshot、stage、layout、Lottie、PNG frames 和可选 mp4。

### 2.2 需要第二轮处理的关键缺口

- `renderLottie()` 当前签名为 `layout: LayoutResult`，只消费首帧 layout；Canvas 已支持逐帧 layout。
- `renderLottie()` 当前只收集带 `cellId` 的 `rect` 中心点，输出固定 `36x80` 矩形 layer，丢失真实尺寸、颜色、文字、指针、旁白、line/path。
- Canvas 插值 `t` 目前是线性的，缺少 easing 选项。
- `layoutStage()` 对 `subject` / `companion` / `overlay` / anchored 节点有规则，但 `comparison`、多 subject、measure 协议、overlap/too_dense 诊断尚未系统化。
- cartesian 投影仍在 `packages/components/src/builtin.ts` 内部的 `mapCartesianPoint()` / `axisOps()` / `polylineOps()` 中，尚未沉淀为空间适配层。
- examples 目前能跑，但缺少端到端摘要回归，重构时无法快速发现输出语义退化。

## 3. 第二轮设计约束

- 优先升级已有管线，不新增几何引擎、3D、公式排版或大规模新组件。
- 不改 `SnapshotLog` / `Manifest` / `StageIR` 的核心契约，除非审阅后明确需要。
- Lottie 只覆盖当前 `DrawOp` 子集：`rect`、`text`、`line`、基础 `path`。不追求 AE/Bodymovin 完整覆盖。
- Canvas 的 beat/timeline 语义保持线性时间轴；easing 只作用于视觉空间插值，不改变叙事触发时间。
- SpaceAdapter 第二轮先做共享函数层，不做大型 OO adapter 框架。
- 每个阶段都必须可单独测试、构建，并保持 `examples/bubble-sort`、`examples/gradient-descent`、`examples/emit-newton-sqrt` 可运行。

## 4. 推荐实施顺序

```mermaid
flowchart TD
  A["Phase 0: 文档与基线冻结"] --> B["Phase 1: Lottie 逐帧 layout + DrawOp 序列化"]
  B --> C["Phase 2: Renderer easing"]
  C --> D["Phase 3: Layout 规则扩展"]
  D --> E["Phase 4: SpaceAdapter 小层收口"]
  E --> F["Phase 5: Golden 回归"]
```

Phase 1 和 Phase 2 是第二轮第一批开发的主路径。Phase 3/4 涉及更大重构，应在 Lottie 和运动质量有测试保护后再做。

## 5. Phase 0：文档与基线冻结

**目标：** 让第二轮开始时不会把远期愿景误认为当前事实。

### Task 0.1：确认事实文档边界

**说明：** `DESIGN.md` 继续作为愿景文档，`ARCHITECTURE.md` 作为当前事实与端口契约文档，`ROUND2_DEVELOPMENT_PLAN.md` 作为路线文档，本文作为执行级任务文档。

**验收标准：**
- [ ] `ARCHITECTURE.md` 明确标注 Lottie cell-only、layout hardcoded、SpaceAdapter 未落地。
- [ ] 第二轮实现时以 `ROUND2_DEVELOPMENT_PLAN.md` 和本文为近期依据，不直接从 `DESIGN.md` 抽远期范围。

**验证：**
- [ ] `pnpm test`
- [ ] `pnpm build`

**预计文件：**
- `ARCHITECTURE.md`
- `ROUND2_DEVELOPMENT_PLAN.md`
- `ROUND2_IMPLEMENTATION_SPEC.md`

## 6. Phase 1：Lottie 后端升级

**目标：** 让 Lottie 表达 Canvas 当前能画出的核心 2D 内容，而不是只输出固定 cell 位置预览。

### Task 1.1：`renderLottie()` 接收逐帧 layout

**说明：** 对齐 Canvas 后端，把 `renderLottie()` 的 `layout` 参数改为 `LayoutResult | LayoutResult[]`。每个 snapshot 渲染时使用对应 layout，确保 pointer/narrator/annotation 等非首帧位置进入 Lottie 数据。

**建议 API：**

```ts
export function renderLottie(
  snapshots: SnapshotLog,
  stage: StageIR,
  layout: LayoutResult | LayoutResult[],
  registry: ComponentRegistry,
): RenderResult
```

**实现要点：**
- 从 `canvas.ts` 的 `layoutForFrame()` 思路提取或复制一个局部 helper，行为保持一致：数组 layout 按帧取，越界取最后一帧。
- `packages/orchestrator/src/render.ts` 从 `validation.layouts[0]` 改为 `validation.layouts`。
- `packages/cli/src/index.ts` 从首帧 `layout` 传入改为 `layouts`；落盘的 `layout_result.json` 是否保持首帧另行决定，建议新增 `layout_results.json`，保留 `layout_result.json` 兼容旧输出。

**验收标准：**
- [ ] Lottie 渲染时每帧使用对应 `LayoutResult`。
- [ ] `renderValidatedGeneration()` 和 `runPipeline()` 不再把 Lottie 限制为首帧布局。
- [ ] 现有 Lottie 测试通过，并新增逐帧 layout 测试。

**测试落点：**
- `packages/renderer/src/lottie.test.ts`
- `packages/orchestrator/src/orchestrator.test.ts`
- `packages/cli/src/pipeline.test.ts`

**验证：**
- [ ] `pnpm test -- packages/renderer/src/lottie.test.ts`
- [ ] `pnpm test`
- [ ] `pnpm build`

### Task 1.2：Lottie 输出真实 rect 尺寸、颜色和关键帧

**说明：** 当前 Lottie layer 固定 `36x80`，只看 rect 中心点。应改成从 `DrawOp.rect` 提取真实 `x/y/w/h/fill/stroke/cellId`，用 `cellId` 聚合为同一 layer 的位置、尺寸、颜色关键帧。

**建议数据模型：**

```ts
interface RectTrackFrame {
  frame: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string;
  stroke?: string;
}
```

**实现要点：**
- cell layer 的 `p` 使用 rect 中心点。
- shape rect 的 `s` 使用 `[w, h]` 关键帧，而不是固定 `[36, 80]`。
- fill/stroke 颜色先支持静态或逐帧 keyframe；如果实现成本过高，至少使用首帧颜色并把逐帧颜色放入 `keyframeParams`。
- `keyframeParams` 保留一个可读摘要，如 `rectTracks`，便于测试和后期导入。

**验收标准：**
- [ ] Array1D 柱子的 Lottie layer 尺寸与组件实际输出一致。
- [ ] cell swap 后仍是一 cell 一 layer，不因位置变化新建 layer。
- [ ] `lottie.test.ts` 不再只断言位置变化，还断言尺寸来自真实 rect。

**测试落点：**
- `packages/renderer/src/lottie.test.ts`

### Task 1.3：Lottie 输出 text layer

**说明：** 将 `DrawOp.text` 序列化为 Lottie text layer。先覆盖 Array1D 数字文本与 narrator say 文本。

**实现要点：**
- 对带 `cellId` 的文本，可选择：
  - 跟随对应 cell rect layer，作为独立 text layer 使用相同 `cellId` 派生名，如 `c0:text`。
  - 或输出到 `keyframeParams.textTracks`，再逐步升级为 text layer。
- 对 narrator/source-listing 等无 `cellId` 文本，按 node/op 顺序生成稳定 layer id。
- 至少支持 `text`、`x/y`、`fill`、`size`、`align`、`baseline` 的基础映射。

**验收标准：**
- [ ] bubble-sort Lottie 的 layer 或 `keyframeParams` 中能看到 Array1D 数字文本。
- [ ] narrator 的 `say` 文本能进入 Lottie 输出。
- [ ] 空 narrator 不产生无意义空文本 layer。

**测试落点：**
- `packages/renderer/src/lottie.test.ts`
- 可在 `packages/renderer/src/canvas.test.ts` 复用 narrator timeline 场景构造。

### Task 1.4：Lottie 输出 line/path 基础图元

**说明：** 覆盖 plot/Curve、plot/Trajectory 和 Pointer 的基础图元。优先让信息进入素材，不做复杂 morph。

**实现要点：**
- `line` 可以输出为 shape path。
- `path` 先支持当前 Pointer 三角形这类 `M/L/Z` 简单路径；复杂 path 先放入 `keyframeParams.unsupportedPaths`。
- 对 trajectory path，至少输出每帧 path 摘要；如果直接 Lottie path 关键帧不稳定，则先明确降级策略并测试。

**验收标准：**
- [ ] gradient-descent Lottie 中有 curve/trajectory 相关 layer 或可后期消费的 path 参数。
- [ ] Pointer 三角形不再完全从 Lottie 中消失。
- [ ] 不支持的 path 形式有可见诊断或 keyframeParams 摘要，而不是静默丢弃。

## 7. Phase 2：Renderer easing

**目标：** 让 Canvas/mp4 的空间运动更自然，同时不改变 beat/timeline 的语义。

### Task 2.1：增加 easing option

**建议 API：**

```ts
export type EasingName = "linear" | "easeOutCubic" | "easeInOutCubic";

export interface CanvasRenderOptions {
  scale?: number;
  interpolationFrames?: number;
  easing?: EasingName | ((t: number) => number);
}
```

**实现要点：**
- `planCanvasFrames()` 内保留 `linearT` 用于 `beat = lerp(from.beat, to.beat, linearT)`。
- `visualT = ease(linearT)` 用于 `interpolateLayout()` 和 `applyFlip()`。
- 默认建议 `easeOutCubic`，但如果担心改变现有测试，可先默认 `linear`，CLI/测试显式启用 easing。该默认值需要审阅确认。

**验收标准：**
- [ ] 中间补间帧的 cell 位置不等于线性中点。
- [ ] anchored pointer 与 cell 使用同一个 `visualT`，不出现指针领先/滞后。
- [ ] At/On narrator 仍按线性 beat 激活。

**测试落点：**
- `packages/renderer/src/canvas.test.ts`

### Task 2.2：为 Lottie 暴露同等 easing 语义

**说明：** Lottie keyframe 可以先记录 easing metadata，不必第一步就完整生成 Bezier ease。

**验收标准：**
- [ ] `RenderResult.keyframeParams` 中包含 renderer easing 配置。
- [ ] Lottie 输出的时间点仍与 snapshot/frame 对齐。

## 8. Phase 3：Layout 规则扩展

**目标：** 支持 `comparison`、多 subject 和 measure 协议，减少“看似可渲染但语义版式错误”的输出。

### Task 3.1：建立宏观布局规则表

**规则建议：**

| 场景 | 行为 |
|------|------|
| 单 subject | 主内容区 |
| subject + companion | companion 左栏，subject 右侧 |
| subject + comparison(subject) | 两个主体并排等大 |
| subject + overlay | overlay 固定底部 |
| 多 subject 无 comparison | 先 grid，若过密则 warning |
| 无 subject | 非 overlay 节点平分主内容区，并给 warning |

**验收标准：**
- [ ] `comparison` 不再落入默认全屏重叠路径。
- [ ] 多 subject 有确定行为或结构化诊断。
- [ ] 旧 subject+companion 布局不退化。

**测试落点：**
- `packages/layout/src/layout.test.ts`

### Task 3.2：让组件 `measure()` 进入布局

**说明：** `Array1D` / `Array2D` 已实现 `measure()`，但 layout 未消费。第二轮先用它影响最小尺寸和宽高比，不追求完整 flexbox。

**实现要点：**
- 为宏观节点计算 `SizeRequest`。
- 若分配区域小于请求最小尺寸，产生 `too_dense` 或 `font_too_small` warning。
- 不让组件自行决定最终坐标，仍由 layout 统一分配 rect。

**验收标准：**
- [ ] `measure()` 被调用并覆盖测试。
- [ ] dense 布局有 warning。
- [ ] 组件仍只通过 `Rect` 接收最终布局。

### Task 3.3：增强 anchored fallback 与诊断

**说明：** 当前 anchor 缺失时 fallback 到左上角，容易产生误导性画面。第二轮应改成 warning + 可预测降级。

**建议行为：**
- target 不存在：隐藏该 anchored 节点或放到目标 rect 附近不可用区域，同时 warning。
- anchor 不存在：使用目标中心或首个可用 anchor，同时 warning。
- scalar pointer 越界：贴近最近合法元素或隐藏，同时 warning。

**验收标准：**
- [ ] 缺失 target/anchor 不再静默落到固定左上角。
- [ ] 诊断建议仍要求修改 manifest/watch 语义，不建议手写坐标。

## 9. Phase 4：SpaceAdapter 小层收口

**目标：** 先把 cartesian2d 的投影、轴线、锚点 helpers 从组件文件中抽出，避免 plot 组件继续复制空间逻辑。

### Task 4.1：新增共享 `space.ts`

**建议位置：**
- 首选：`packages/components/src/space.ts`
- 若希望 layout 也直接复用，可后续迁移到 `packages/layout` 或新包；第二轮第一步不新增 package。

**建议 API：**

```ts
export function projectPoint(space: SpaceNode | undefined, rect: Rect, point: Point, style?: Record<string, unknown>): Point;
export function axisOps(space: SpaceNode | undefined, rect: Rect, style?: Record<string, unknown>): DrawOp[];
export function rangeStyle(value: unknown, fallback: [number, number]): [number, number];
```

**验收标准：**
- [ ] `plot/Curve`、`plot/Trajectory`、`plot/Point` 都用共享投影函数。
- [ ] 零跨度、非法 range、反向 y 轴行为有单测。
- [ ] 组件渲染输出与改造前保持一致。

**测试落点：**
- `packages/components/src/builtin.test.ts`
- 新增 `packages/components/src/space.test.ts`

### Task 4.2：为后续 adapter 预留 anchor 接口

**说明：** 不实现完整 `SpaceAdapter` 类接口，只把语义 anchor 的公共计算点收口。

**验收标准：**
- [ ] trajectory latest、point center 等 anchor 使用共享投影。
- [ ] 新增网格线/刻度时不需要改每个 plot 组件。

## 10. Phase 5：Golden 回归

**目标：** 把 examples 变成长期回归基线，保障第二轮重构不会损坏“有逻辑有含量”的基本输出。

### Task 5.1：添加 example smoke 测试

**覆盖 examples：**
- `examples/bubble-sort`
- `examples/gradient-descent`
- `examples/emit-newton-sqrt`

**摘要内容：**
- snapshot 数量、事件类型、绑定通道。
- StageIR nodes/timeline/spaces 摘要。
- Layout rect keys 与 diagnostics 摘要。
- Lottie layer 数量、layer 名称、text/rect/path 摘要。
- PNG frame count 与 PNG header。

**验收标准：**
- [ ] `pnpm test` 可在不依赖 ffmpeg 的情况下跑完 example smoke。
- [ ] 不直接 snapshot 大量 PNG 二进制。
- [ ] 输出摘要稳定、可读，失败时能定位是哪一层退化。

**测试落点：**
- `packages/cli/src/pipeline.test.ts`
- 或新增 `packages/cli/src/examples.test.ts`

### Task 5.2：增加轻量视觉 sanity

**说明：** 不做重型像素金图。先做低成本确认：非空 PNG、关键颜色存在、Lottie 有关键 layer。

**验收标准：**
- [ ] PNG 非空像素比例超过阈值。
- [ ] bubble-sort 输出包含 array cell/text/pointer/narrator 摘要。
- [ ] gradient-descent 输出包含 curve/trajectory/head 摘要。

## 11. 第一批开发任务建议

审阅通过后，建议只启动前三个任务：

1. Task 1.1：`renderLottie()` 接收 `LayoutResult | LayoutResult[]`，并更新 orchestrator/cli 调用点。
2. Task 1.2：Lottie rect layer 使用真实尺寸/颜色/关键帧，更新 `lottie.test.ts`。
3. Task 1.3：Lottie 输出 text layer 或稳定 `textTracks`，覆盖 Array1D/narrator。

这三项完成后再进入 easing。原因是 Lottie 目前与 Canvas 的布局输入不一致，先补齐数据入口，再提升运动质量，风险更低。

## 12. 非目标

第二轮第一批不做：

- 几何构造引擎。
- 3D / Three.js / Scene3D。
- 大规模新增组件。
- embedding/card.md 语义检索。
- 完整 Lottie path morph 或 AE 级表达式支持。
- 安全执行 untrusted emit 的 worker/子进程隔离。
- 自由帧动画 DSL。

## 13. 审阅关注点

请重点确认：

- Lottie 第一阶段是否接受“先覆盖当前 DrawOp 子集，不追求完整 Bodymovin”的边界。
- Canvas easing 默认值是改为 `easeOutCubic`，还是保持 `linear` 并由调用方显式启用。
- CLI 是否新增 `layout_results.json`，还是只保留兼容的 `layout_result.json`。
- `SpaceAdapter` 小层先放在 `packages/components/src/space.ts` 是否可接受。
- Golden 回归是否放在 CLI 测试里，还是单独建 example 测试文件。

## 14. 完成定义

第二轮完成时应满足：

- [ ] `pnpm test` 通过。
- [ ] `pnpm build` 通过。
- [ ] 三个 example 可生成 snapshot/stage/layout/lottie/png。
- [ ] Lottie 至少包含 rect/text/line/path 子集，不再只是固定 cell 位置预览。
- [ ] Canvas 补间可配置 easing，timeline beat 不被 easing 改写。
- [ ] `comparison` 和多 subject 不再无规则重叠。
- [ ] plot 投影逻辑集中到共享空间函数。
- [ ] 文档能清楚区分当前事实、第二轮范围和远期愿景。
