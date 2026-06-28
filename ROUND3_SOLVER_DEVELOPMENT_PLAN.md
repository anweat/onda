# Onda 第三轮开发计划：Layout Solver

> 日期：2026-06-28
> 状态：待审阅。审阅通过前不进入源码实现。
> 依据：`IMPLEMENTATION_STATUS_AUDIT.md`。
> 接口契约：`ROUND3_LAYOUT_SOLVER_CONTRACT.md`。
> 重点：先完成事实文档清理，再把 layout 从硬编码规则推进到可解释的语义候选求解器。

## 1. 背景与判断

Round2 已经把 Onda 的垂直闭环推到更稳的状态：Lottie 不再只是 cell-only 预览，renderer 有 easing，layout 覆盖了 comparison/grid/measure warning，cartesian 投影也已收口到共享 helper，example smoke 已成为回归基线。

第三轮的核心问题不是继续扩组件，而是修正一个结构性缺口：`packages/layout/src/layout.ts` 仍然主要是固定规则集合，而不是能解释、比较、失败回喂的求解器。尤其是：

- `measure()` 已被调用，但只用于事后 dense warning，没有参与空间分配。
- `comparison` 只是并排规则，还没有数据/space/尺寸兼容性语义。
- anchored 节点仍是单点放置逻辑，没有对越界、重叠、距离做候选选择。
- `validateGeneration()` 对每个 snapshot 都调用一次 `layoutStage()`，所以新的 solver 必须控制逐帧抖动。
- contracts 中 `SpaceAdapter` 仍是远期契约，当前不应为它做大规模实现重构。

本轮目标分两步：先固化"当前事实 vs 远期愿景"的文档边界，再建立一个最小、可测试、可解释的 layout solver 内核，同时保持现有外部契约稳定。

## 2. 外部模型讨论结论

本计划吸收了一次 `deepseek/deepseek-v4-pro` 只读架构评审。它的主要批判如下：

- 不要在第一批实现完整 Cassowary/Yoga、完整 `SpaceAdapter` 或结构化 `LayoutDecisionTrace`。
- 候选式 solver 是合理方向，但第一批候选必须少，先覆盖 `single-subject`、`subject+companion`、`comparison-row`。
- `measure()` 不能是唯一评分信号，因为当前很多组件没有实现 `measure()`；评分必须同时考虑越界、重叠、面积利用率、宽高比和锚点距离。
- 逐帧 layout 最大风险是不同 snapshot 选择不同候选版式，导致 renderer 的 layout 插值产生视觉抖动；R3 必须引入稳定性惩罚或候选粘滞策略。
- anchored placement 不能做组合爆炸搜索；第一批只做贪心四方向选择。
- `LayoutResult` 外部形状应保持不变，新增内部类型尽量不导出。

这些建议被纳入下面的实施分批和非目标。

## 3. 第三轮目标

1. 把 `layoutStage()` 内部改造成候选生成、评分、诊断的 pipeline。
2. 让组件 `measure()` 影响候选选择和 dense 诊断，而不是只做事后抱怨。
3. 让 `comparison` 成为第一等语义：等大、空间兼容、通道兼容、过多比较项诊断。
4. 为多 subject 场景给出确定布局或清晰拆幕建议。
5. 为 indicator/annotation 建立小型 anchored placement solver。
6. 降低逐帧 layout 候选切换造成的抖动。
7. 保持 `LayoutResult`、`layoutStage()`、renderer/orchestrator 调用链兼容。
8. 先完成 `DESIGN.md` / `ARCHITECTURE.md` / `spec/` / dormant contracts 的事实标注，避免继续堆积误读任务。

## 4. 非目标

第三轮第一阶段不做：

- 不实现通用 Cassowary/Yoga 求解器。
- 不落地完整 `SpaceAdapter` 类/registry。
- 不改变模型可见 manifest schema，让 LLM 写坐标或像素尺寸。
- 不自动改写 manifest 或自动拆幕；只输出诊断建议。
- 不做完整结构化 `LayoutDecisionTrace`；首批用候选名称和 suggestion 文本。
- 不重构 renderer 时间轴系统。
- 不引入 3D、geometry engine 或新大组件。
- 不补 `source-listing` / `Array2D` / `plot/Curve` / `plot/Point` 的端到端 example；这些可在 solver 稳定后安排。

## 5. 设计原则

### 5.1 外部契约优先保持稳定

第三轮首批实现不改这些签名：

```ts
export function layoutStage(stage: StageIR, registry: ComponentRegistry, snapshot?: Snapshot): LayoutResult
```

```ts
interface LayoutResult {
  pass: boolean;
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}
```

新增类型先放在 `packages/layout/src` 内部，不从包入口导出，避免过早固化。

### 5.2 Solver 是语义候选求解器，不是自由几何优化器

layout solver 不接受坐标指令，也不尝试解任意约束。它做的是：

1. 从 `StageIR`、组件 registry、当前 snapshot 构造 `LayoutProblem`。
2. 根据角色和关系生成少量候选版式。
3. 用统一评分函数选择候选。
4. 输出 `LayoutResult` 与面向 LLM 的诊断建议。

### 5.3 诊断必须回到语义层

所有 suggestion 都应指导 LLM 修改 manifest/watch/script 的语义，而不是建议写坐标。

允许的建议：

- 减少同屏元素数量。
- 将某个 subject 拆到后续 beat。
- 使用 `comparison` 或 `companion` 角色。
- 统一 comparison 对象的 space 或数据通道类型。

禁止的建议：

- 手写 `x/y/w/h`。
- 手动移动到某个像素位置。
- 在 style 中偷塞布局坐标。

## 6. 内部模型草案

首批内部类型建议：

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

interface CandidateScore {
  total: number;
  penalties: string[];
}
```

注意：

- `LayoutProblem` 是纯数据，不挂方法。
- `LayoutCandidate.kind` 首批用字符串，避免过早设计复杂 discriminated union。
- `CandidateScore` 内部可结构化，但最终仍映射到现有 `Diagnostic`。
- `previous` 必须同时携带上一帧 `candidateKind` 和 `LayoutResult`，否则 `layout_switch` 惩罚没有输入。
- 若保持 `layoutStage()` 签名不变，可新增包内 `layoutStageSequence()`，由 orchestrator 后续切换调用。

## 7. 求解流水线

建议内部 pipeline：

```text
StageIR + Registry + Snapshot
  -> buildLayoutProblem()
  -> generateCandidates()
  -> scoreCandidate()
  -> selectBestCandidate()
  -> placeAnchoredNodes()
  -> diagnose()
  -> LayoutResult
```

### 7.1 `buildLayoutProblem()`

职责：

- 分类 nodes：content、companion、overlay、anchored。
- 读取组件定义与 `consumes`。
- 调用 `measure(data, constraint)` 得到 `SizeRequest`。
- 对无 `measure()` 的组件提供保守默认请求。
- 收集 role/target/space/channel 信息，供 comparison 诊断使用。

### 7.2 `generateCandidates()`

第一批核心候选只生成：

- `single-subject`
- `subject-with-companion`
- `comparison-row`

同时保留现有行为等价的支撑布局：

- `multi-subject-grid`
- `overlay-bottom`

第二批再加：

- `comparison-column`
- `comparison-grid`
- `split-suggest-only`

### 7.3 `scoreCandidate()`

首批评分硬编码，不暴露策略接口。

建议惩罚项：

| 惩罚 | 触发 |
|------|------|
| `out_of_canvas` | rect 越出画布 |
| `overlap` | 非 anchored 可见元素重叠超过阈值 |
| `min_size_deficit` | 分配区域小于组件请求尺寸 |
| `aspect_error` | `SizeRequest.aspect` 与实际 rect 宽高比差异过大 |
| `comparison_mismatch` | comparison 内 consumes/space/channel 不兼容 |
| `layout_switch` | 与上一帧候选版式差异过大 |
| `anchor_distance` | anchored 节点离目标 anchor 过远 |

第一版权重可以硬编码，例如：

```ts
total =
  1000 * hardViolations +
  200 * overflowRatio +
  120 * overlapRatio +
  80 * minSizeDeficit +
  30 * aspectError +
  40 * comparisonMismatch +
  60 * layoutSwitchPenalty;
```

权重本身不是 API，只能靠测试固定行为。

### 7.4 `selectBestCandidate()`

选择最低分候选。如果所有候选都严重失败，仍返回得分最低的 rects，同时产出 error/warning 诊断。这样 renderer 不会因为没有 layout 直接崩溃。

### 7.5 `placeAnchoredNodes()`

第一批不做全局排列，只做贪心：

1. 对每个 anchored node 找 target anchor。
2. 生成 `top/right/bottom/left` 四个候选位置。
3. 按越界、与已有 rect overlap、离 anchor 距离评分。
4. 选最低分。
5. target/anchor 缺失时 warning，fallback 到目标中心或画布右上安全位置。

不做多个 annotation 的排列组合搜索。

## 8. 逐帧稳定性策略

这是本轮必须处理的风险。

当前 `validateGeneration()` 对每个 snapshot 独立调用 `layoutStage()`。如果第 N 帧选择 `comparison-row`，第 N+1 帧选择 `multi-subject-grid`，renderer 的布局插值会把两个不同宏观版式强行补间，视觉上会抖动或拉伸。

第三轮采用分层方案：

### R3.1：候选粘滞惩罚

当上一帧候选 kind 可用时，同类候选减小惩罚，异类候选增加 `layout_switch` 惩罚。只有当新候选显著更好时才切换。

实现上如果不想改变 `layoutStage()` 签名，可新增内部序列函数：

```ts
function layoutStageSequence(stage: StageIR, registry: ComponentRegistry, snapshots: Snapshot[]): LayoutResult[]
```

然后让 orchestrator 调用序列函数。`layoutStage()` 继续作为单帧兼容入口。

### R3.2：活跃节点语义调查

当前 layout 对所有 nodes 排版，并未按 timeline action 的 appear/disappear 过滤。第三轮先调查现有 timeline 是否有足够 visibility 语义；如果没有，不在本轮硬造复杂可见性模型。

规划目标：

- narrator 文本变化不应改变宏观 layout。
- 仅样式/文本内容变化不应触发布局候选切换。
- 未来如果实现 visibility，应由 `LayoutProblem.visibleNodeIds` 输入，而不是让 renderer 回推布局。

### R3.3：候选切换诊断

当 solver 被迫切换宏观版式时，添加 warning：

```text
layout switched from comparison-row to grid between adjacent snapshots; consider splitting this scene into beats.
```

这条诊断用于回喂 LLM 拆幕。

## 9. Comparison 语义

comparison 不再只是横排，它是一组语义约束。

### 9.1 首批行为

- subject 与 comparison 并排等大。
- comparison 组内节点优先共享同一高度。
- 横排列宽低于请求尺寸时输出 `too_dense`。
- comparison 数超过 3 时输出 `comparison_too_many` warning。

### 9.2 兼容性诊断

新增诊断建议类型可复用现有 `Diagnostic.type` 扩展。

| 诊断 | 触发 | 建议 |
|------|------|------|
| `comparison_space_mismatch` | comparison 对象使用不同 adapter 或不同关键 range | 统一 space，或拆成独立场景 |
| `comparison_channel_incompatible` | 组件 `consumes` 不一致 | 使用同构数据通道，或改为 companion/annotation |
| `comparison_too_many` | 同屏比较项超过 3 | 拆成多幕或改网格 |
| `comparison_size_asymmetry` | measure 请求比例差异过大 | 改竖排、拆幕或减少较大组件内容 |

首批只输出诊断，不自动重写角色。

### 9.3 多 subject 与隐式比较

DeepSeek 建议 solver 可检测两个 subject 的 `consumes` 兼容并自动提升为 de facto comparison。这个方向有价值，但第一批不建议直接自动改版式语义，避免 layout 过度猜测 LLM 意图。

第一批策略：

- 多 subject 默认 grid。
- 若多个 subject 的 component/consumes/space 高度相似，输出 suggestion：可改用 `comparison` 角色获得等大并排语义。
- 第二批再评估是否把兼容 subject 作为低优先级 comparison 候选。

## 10. 多 subject 策略

多 subject 的目标不是一次塞下所有内容，而是给出稳定布局和拆幕建议。

第一批：

- 2-4 个 subject：grid。
- 超过 4 个 subject：grid + `too_dense` 风险评估。
- 超过 6 个 subject：强 warning，建议拆幕。
- 单格小于组件请求尺寸：`grid_cell_too_small` warning。

不自动拆 timeline。

## 11. SpaceAdapter 策略

第三轮不落地完整 `SpaceAdapter`，但文档和实现要避免继续扩大债务。

本轮只做两件事：

1. 在 solver 文档中明确 `SpaceAdapter` 是 R4/R5 的适配器层，不是 R3 第一批目标。
2. comparison 诊断读取 `SpaceNode.adapter` 和关键 config，判断是否适合并排比较。

未来目标形态：

```ts
interface SpaceAdapter {
  measure(space: SpaceNode, content: StageNode[], constraint: SizeConstraint): SizeRequest;
  frame(space: SpaceNode, rect: Rect, content: StageNode[], snapshot: Snapshot): SpaceFrame;
  anchor(frame: SpaceFrame, ref: string): Point;
}
```

但该接口不应在 R3 第一批进入代码。

## 12. 旁支改进纳入计划

第三轮以 layout/solver 为主，但上一轮批判中有几个低风险改进应排入文档或后续小批次：

| 项 | 优先级 | 处理方式 |
|----|--------|----------|
| 事实文档清理 | P0 | 在第三轮 Phase 0 更新 DESIGN/ARCHITECTURE/spec/contracts 状态标注 |
| `On(event)` 未命中 warning | P1 | 放在 solver 后的小批次，属于 timeline diagnostics，不阻塞 layout |
| Lottie timing / `FRAME_STEP` 可配置 | P1 | 放在 renderer polish 小批次，不与 solver 混改 |
| renderer fuzz/边界测试 | P2 | 在 solver 完成后补，覆盖异常 `LayoutResult` 不崩溃 |
| style 粗粒度布局提示 | P2 | 暂缓；先验证现有 role + diagnostics 是否足够 |

## 13. 分批实施计划

### Phase 0：事实文档清理

**说明：** 先根据 `IMPLEMENTATION_STATUS_AUDIT.md` 把事实文档修到和当前代码一致，再进入 solver 实现。此阶段不做行为改动。

**任务：**

- [ ] 审阅并确认 `IMPLEMENTATION_STATUS_AUDIT.md` 与本文。
- [ ] 在 `DESIGN.md` 顶部标注：本文含远期愿景，当前事实以 `ARCHITECTURE.md`、Round 文档和代码为准。
- [ ] 在 `DESIGN.md` 增加按章节标注的 ✅/🟡/🔶 状态总览表。
- [ ] 更新 `ARCHITECTURE.md` 中 Round2 后的真实状态：8 个内置组件、4 个端到端验证 + 4 个仅单测覆盖、Lottie DrawOp 子集、renderer easing、layout 仍非 solver。
- [ ] 在 `spec/` 下全部 7 个文件顶部加"MVP 历史规格"声明，或将 `spec/` 归档为 `spec/mvp-archive/`。
- [ ] 新增并审阅 `ROUND3_LAYOUT_SOLVER_CONTRACT.md`，在源码实现前冻结首批接口边界。
- [ ] 在 contracts 注释中标记 dormant `SpaceAdapter` / `GeometrySpec` / `RenderBackend` / 未实现采样策略。
- [ ] 明确 `RWOp` 是 interpreter 内部类型，外部模块应以 `SnapshotLog` 为边界。
- [ ] 处理 `runs/` 调试产物策略：清理、保留代表样例，或加 `.gitignore`。

**验证：**

- [ ] 文档审阅通过。
- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] 不进入 solver 源码实现。

### Phase 1：Solver 内部骨架

**说明：** 重构 `layoutStage()` 内部结构，但输出保持一致。

**任务：**

- [ ] 新增内部 `buildLayoutProblem()`。
- [ ] 新增内部 `generateCandidates()`，只覆盖现有等价行为。
- [ ] 新增内部 `scoreCandidate()`，先复用现有 out-of-canvas/overlap/too_dense 逻辑。
- [ ] `layoutStage()` 返回值与现有测试行为保持兼容。

**验收标准：**

- [ ] 现有 `layout.test.ts` 全部通过。
- [ ] 新增测试证明候选 pipeline 被使用。
- [ ] `LayoutResult` 类型不变。

**预计文件：**

- `packages/layout/src/layout.ts`
- `packages/layout/src/layout.test.ts`
- 可选新增 `packages/layout/src/solver.ts`

**验证：**

- [ ] `pnpm test -- packages/layout/src/layout.test.ts`
- [ ] `pnpm build`

### Phase 2：Measure 进入评分

**说明：** 让 `SizeRequest` 参与候选选择和诊断。

**任务：**

- [ ] 对每个可见 node 读取 `measure()`。
- [ ] 无 `measure()` 时使用默认 request。
- [ ] 增加 `min_size_deficit` / `aspect_error` 惩罚。
- [ ] 保留 `too_dense` 诊断，但让它来自评分结果。

**验收标准：**

- [ ] 当两个候选都可用时，solver 会选择更满足 `measure()` 的候选。
- [ ] 小画布下产生明确 dense warning。
- [ ] 无 `measure()` 组件不会导致评分缺失或 NaN。

### Phase 3：Comparison 诊断与候选

**说明：** 把 comparison 从“横排规则”提升为有语义校验的候选。

**任务：**

- [ ] 实现 `comparison-row` 候选显式生成。
- [ ] 对 comparison 组做 consumes/space/channel 检查。
- [ ] comparison 数过多时输出 warning。
- [ ] 多 subject 相似时给出“可改 comparison” suggestion。

**验收标准：**

- [ ] subject + comparison 仍等大并排。
- [ ] 不兼容 comparison 有结构化诊断。
- [ ] 多 subject grid 有拆幕建议。

### Phase 4：逐帧稳定性

**说明：** 避免相邻 snapshot 因小变化切换宏观版式。

**任务：**

- [ ] 设计并实现序列布局入口或等价内部状态传递。
- [ ] 增加 `layout_switch` 惩罚。
- [ ] 测试相邻帧数据尺寸小幅变化时候选保持稳定。
- [ ] 必要时调整 orchestrator 调用从逐帧独立 layout 转为序列 layout。

**验收标准：**

- [ ] 连续帧不会因为轻微 measure 变化在 row/grid 之间抖动。
- [ ] 当确实排不下时仍允许切换，并输出 warning。
- [ ] renderer 现有 layout 插值行为不退化。

### Phase 5：Anchored placement 小求解器

**说明：** indicator/annotation 围绕目标锚点做四方向贪心选择。

**任务：**

- [ ] 为 anchored node 生成 `top/right/bottom/left` 候选。
- [ ] 根据越界、overlap、距离评分。
- [ ] target/anchor 缺失时输出 warning 并合理 fallback。
- [ ] 保持 scalar pointer 的默认 element anchor 逻辑。

**验收标准：**

- [ ] pointer/annotation 不再轻易压到画布外。
- [ ] 缺失 anchor 不会固定落到误导性角落。
- [ ] 多个 anchored 节点时采用稳定贪心顺序。

### Phase 6：测试与批判性复审

**说明：** 完成 solver 第一轮后做集中回归和外部审阅。

**任务：**

- [ ] `pnpm test`
- [ ] `pnpm build`
- [ ] example smoke 通过。
- [ ] 调用 `deepseek/deepseek-v4-pro` 对 diff 做批判性审阅。
- [ ] 根据审阅结果决定是否进入 `comparison-column` / `SpaceFrame` 后续小批次。

**验收标准：**

- [ ] 无现有 example 回归。
- [ ] 所有新增 solver 行为有单测。
- [ ] DeepSeek 审阅无 P0/P1 未处理问题。

## 14. 测试计划

新增或强化测试：

- `single-subject` 候选选择。
- `subject+companion` 兼容旧布局。
- `comparison-row` 等大并排。
- comparison space mismatch 诊断。
- comparison channel/consumes mismatch 诊断。
- 多 subject grid 与 `too_many_subjects_for_grid` warning。
- `measure()` 影响候选得分。
- 无 `measure()` 组件使用默认尺寸。
- 小画布不产生负数/NaN rect。
- 相邻帧候选稳定性。
- anchored 四方向选择。
- 缺失 target/anchor fallback。
- example smoke 不退化。

## 15. 风险与应对

| 风险 | 影响 | 应对 |
|------|------|------|
| 候选数量膨胀 | solver 难测、行为不稳定 | 第一批只实现 3-5 个候选 |
| 评分权重拍脑袋 | 布局结果难解释 | 权重硬编码但由测试固定，后续再调 |
| `measure()` 覆盖不足 | 候选无法区分 | 给无 measure 组件默认尺寸，多维评分 |
| 逐帧候选切换 | renderer 插值抖动 | 引入 layout switch penalty 或序列布局 |
| 自动理解 LLM 意图过度 | layout 语义不可预测 | 第一批只诊断不自动改角色 |
| SpaceAdapter 过早实现 | 大规模重构分散焦点 | R3 只做诊断读取与文档预留 |

## 16. 审阅关注点

请重点确认：

- 第三轮是否接受“候选式 solver 优先，通用约束求解器暂缓”的方向。
- Phase 0 是否按 `IMPLEMENTATION_STATUS_AUDIT.md` 先做事实文档清理，再进入 solver 源码。
- 第一批核心候选是否只做 `single-subject`、`subject+companion`、`comparison-row`，并把 `multi-subject-grid` / `overlay-bottom` 作为现有行为等价支撑。
- `layoutStage()` 是否保持单帧签名，同时新增内部/包内 `layoutStageSequence()` 解决稳定性。
- `Diagnostic.type` 是否允许扩展 comparison/grid 相关枚举。
- `runs/` 调试产物是清理、归档，还是仅加 `.gitignore`。

## 17. 完成定义

第三轮第一阶段完成时应满足：

- [ ] `pnpm test` 通过。
- [ ] `pnpm build` 通过。
- [ ] `DESIGN.md`、`ARCHITECTURE.md`、`spec/`、contracts 注释已完成事实状态标注。
- [ ] `ROUND3_LAYOUT_SOLVER_CONTRACT.md` 已完成并通过审阅。
- [ ] `IMPLEMENTATION_STATUS_AUDIT.md` 与本文不再存在已知事实偏差。
- [ ] `layoutStage()` 外部调用兼容。
- [ ] `LayoutResult` 外部形状兼容。
- [ ] `measure()` 参与候选评分。
- [ ] comparison 有语义诊断。
- [ ] 多 subject 有稳定布局或拆幕建议。
- [ ] anchored 节点使用四方向贪心放置。
- [ ] 相邻 snapshot 的布局候选不会因轻微变化频繁切换。
- [ ] 三个 example smoke 不退化。
- [ ] 外部模型批判性复审完成，P0/P1 问题已处理或明确延期。
