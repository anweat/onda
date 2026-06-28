# Onda Round3 Layout Solver 接口与契约限制

> 日期：2026-06-28
> 状态：待审阅。本文是 Round3 layout solver 源码实现前的接口契约，不包含行为实现。
> 关联计划：`ROUND3_SOLVER_DEVELOPMENT_PLAN.md`。

## 1. 目标

Round3 的 layout 工作只把现有规则布局推进为可解释、可评分、可诊断的候选式 solver。它不改变模型可见的 Manifest，不引入坐标接口，也不落地完整 `SpaceAdapter`。

本契约的优先级：

1. 保护现有 renderer/orchestrator/CLI 调用链。
2. 让新增 solver 行为有明确输入、输出和诊断边界。
3. 避免内部候选/评分模型过早变成公共 API。

## 2. 保持不变的公共接口

### 2.1 单帧 layout 入口

```ts
export function layoutStage(
  stage: StageIR,
  registry: ComponentRegistry,
  snapshot?: Snapshot,
): LayoutResult;
```

约束：

- 函数保持纯计算：不写文件、不改 `stage`、不改 `snapshot`、不改 registry。
- 输入相同必须输出稳定结果。
- `snapshot` 仅用于读取当前帧数据，调用组件 `measure()` / `anchors()`。
- 不读取历史快照；逐帧稳定性由序列入口或调用方传递状态处理。

### 2.2 LayoutResult

```ts
interface LayoutResult {
  pass: boolean;
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}
```

约束：

- `rects` 的 key 必须是 `StageNode.id`。
- 对可渲染节点尽量给出 rect；即使存在 warning/error，也不要让 renderer 因缺 rect 崩溃。
- `pass=false` 只表示存在 `severity:"error"` 的诊断。
- warning 不阻塞渲染。
- rect 单位仍是 stage 像素坐标，但这些坐标只由系统生成，不能进入 Manifest。

## 3. 可新增的包内/模块接口

Round3 可以新增以下 layout 包内部函数；默认不从 `@onda/contracts` 导出。

```ts
function buildLayoutProblem(
  stage: StageIR,
  registry: ComponentRegistry,
  snapshot?: Snapshot,
  previous?: LayoutSolveState,
): LayoutProblem;
```

```ts
function layoutStageSequence(
  stage: StageIR,
  registry: ComponentRegistry,
  snapshots: Snapshot[],
): LayoutResult[];
```

约束：

- `layoutStageSequence()` 如需导出，也只作为 Onda 内部包 API 给 orchestrator/CLI 使用，不是模型可见接口。
- `layoutStage()` 必须继续可用；没有 snapshot 或只有单帧时不要求调用序列入口。
- `LayoutSolveState` 只携带候选 kind 和上一帧结果，不暴露评分细节为公共契约。
- 当前实现中 `layoutStageSequence()` 已供 orchestrator/CLI 使用；相邻帧候选 kind 变化时产生 `layout_switch` warning 并进入候选评分，评分权重为 90，位于 measure 权重 80 与 overlap 权重 120 之间。

## 4. 内部数据模型

建议内部类型：

```ts
interface LayoutProblem {
  stage: StageIR;
  canvas: Rect;
  contentArea: Rect;
  nodes: LayoutProblemNode[];
  previous?: LayoutSolveState;
}

interface LayoutSolveState {
  candidateKind: string;
  result: LayoutResult;
}

interface LayoutProblemNode {
  node: StageNode;
  componentId: string;
  consumes?: string;
  requested: SizeRequest;
  hasMeasure: boolean;
}

interface LayoutCandidate {
  kind: string;
  rects: Record<string, Rect>;
  reason: string;
}
```

限制：

- `kind` 第一批使用字符串，不设计复杂 union。
- 评分权重不进入 contracts。
- 内部类型可以随实现调整，但必须维持 §2 的公共输出。

## 5. SizeRequest 语义

当前 `SizeRequest` 只有 `w/h/grow/aspect`，Round3 不扩展 contracts 字段。

Round3 解释规则：

- `w/h`：组件在给定约束下的请求尺寸；solver 将其视为 preferred minimum，用于评分和 dense 诊断。
- `aspect`：理想宽高比，只产生评分惩罚，不强制裁剪。
- `grow`：首批不作为硬约束；可作为候选 tie-breaker。
- 组件没有 `measure()` 时，solver 必须生成保守默认 request，不能产生 `NaN` 或缺失评分。

## 6. 候选布局契约

第一批核心候选：

- `single-subject`
- `subject-with-companion`
- `comparison-row`

保留现有行为等价候选：

- `multi-subject-grid`
- `overlay-bottom`

Round3 追加候选：

- `multi-subject-row`
- `multi-subject-stack`

限制：

- 不实现通用 Cassowary/Yoga。
- 不自动改写 Manifest role。
- 不自动拆 timeline；只输出建议。
- 候选切换必须有稳定性惩罚，避免相邻帧因轻微尺寸变化抖动。
- 同场 subject 超过 2 且没有 comparison 时输出 `too_many_subjects` warning；若 consumes 和 space 兼容，建议改为 subject + comparison 组。

## 7. Comparison 语义契约

`comparison` 不是普通横排的别名。Round3 起它至少具备这些诊断语义：

- subject 与 comparison 节点并排等大。
- comparison 数量超过 3 时 warning。
- comparison 组内组件 `consumes` 不一致时 warning。
- comparison 组内 `space.adapter` 或关键 `space.config` 不兼容时 warning。
- 分配区域低于 `measure()` 请求时 warning。
- comparison 组内测量请求面积比例超过 2.25 或长宽比例超过 1.5 时 warning。
- `comparison_too_many.elements` 只标注超出前三个 comparison 的节点；其他 comparison 诊断标注整个不兼容组。

首批只诊断，不自动把多 subject 改写成 comparison。

## 8. Anchored 节点契约

适用角色：`indicator`、`annotation`。

首批 placement 规则：

- 对目标 anchor 生成 `top/right/bottom/left` 方向候选；为避让已放置 anchored 节点，可在同方向追加第二圈候选。
- 按越界、与已有 rect overlap、离 anchor 距离评分。
- target 或 anchor 缺失时输出 `anchor_missing` warning，并给出稳定 fallback rect。
- 多个 anchored 节点按稳定顺序贪心放置，不做组合爆炸搜索。

## 9. Diagnostic 约束

诊断必须回到语义层，不能建议写坐标或像素尺寸。

允许新增的 `Diagnostic.type` 已在 `packages/contracts/src/index.ts` 预留：

- `comparison_space_mismatch`
- `comparison_channel_incompatible`
- `comparison_too_many`
- `comparison_size_asymmetry`
- `grid_cell_too_small`
- `too_many_subjects`
- `layout_switch`
- `anchor_missing`

建议文本允许：

- 减少同屏元素数量。
- 拆到后续 beat。
- 改用 `comparison` / `companion` / `annotation`。
- 统一 comparison 对象的 space 或数据通道。

禁止建议：

- 手写 `x/y/w/h`。
- 移动到具体像素位置。
- 在 `style` 里塞布局坐标。

## 10. SpaceAdapter 限制

Round3 不落地完整 `SpaceAdapter`。

允许：

- 读取 `StageNode.space` 和 `SpaceNode.adapter/config` 做 comparison 兼容诊断。
- 继续把 cartesian 投影留在组件 helper 中。

禁止：

- 新建 adapter registry。
- 让 layout 依赖尚不存在的 `frame()` / `anchor()` 多态实现。
- 把 `SpaceAdapter` 当前 dormant 接口视作冻结 API。

## 11. 验收要求

每个实现批次必须满足：

- `pnpm test` 通过。
- `pnpm build` 通过。
- 现有三个 example smoke 不退化。
- 新增 solver 行为有单测。
- 批次结束后完成本地审阅，并尽量调用外部模型做批判性复核；外部意见必须经本地代码事实验证后才采纳。
