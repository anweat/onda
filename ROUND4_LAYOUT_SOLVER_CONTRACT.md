# Onda Round4 Layout Solver 接口与契约限制

> 日期：2026-06-28，2026-06-29 根据 Round4 实现进展校正
> 状态：活文档。本文记录 Round4 layout solver 的稳定公共契约、已落地事实和仍需实现的边界。
> 依据：`LAYOUT_ITERATION_AUDIT.md`、GLM-5.2 与 Kimi 外部审阅意见。

## 1. 目标

Round4 的核心目标是把 Round3 已建好的候选式 layout skeleton 推进为真正会选择、会分组、会把锚点风险纳入评分的语义 solver。

本轮仍然不让 LLM 写坐标，不引入通用 Yoga/Cassowary，不落地完整 `SpaceAdapter`。所有新增接口都必须服务于现有 Onda 路线：LLM 写数据和 manifest，系统生成 layout 与 renderer 可消费的像素 rect。

## 2. Round4 契约原则

1. 只把跨包必须共享的语义放入 `@onda/contracts`。
2. solver 的候选、权重、评分细节、跨帧记忆留在 `packages/layout` 内部。
3. 对外接口优先做可选字段追加，不做破坏性改名或删除。
4. 诊断必须回到语义层，不建议用户写 `x/y/w/h`。
5. 每个契约变化必须先有测试，再有行为实现。

## 3. 保持不变的公共接口

### 3.1 Manifest role 语法

Round4 不改变模型可见 role 语法：

```ts
type Role =
  | "subject"
  | { companion: string }
  | { comparison: string }
  | { annotation: string }
  | { indicator: string }
  | "overlay";
```

约束：

- `{ companion: "array" }` 表示该节点伴随 `array`。
- `{ comparison: "plot_a" }` 表示该节点与 `plot_a` 属于同一 comparison 组。
- `{ annotation: "array.element_1" }` / `{ indicator: "array.element_1" }` 的几何锚点仍由 `anchorTo` 表达。
- `ManifestItem.target?: string` 目前不作为 Round4 布局关系来源；role 对象是 source of truth，避免 loose `target` 覆盖 role 语义。

### 3.2 LayoutResult

```ts
interface LayoutResult {
  pass: boolean;
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}
```

Round4 不向 `LayoutResult` 添加 `candidateKind`、score、meta 或 solver trace。

原因：

- `LayoutResult` 是 renderer、orchestrator、CLI 的稳定边界。
- candidate 名称和评分权重是 solver 内部实现细节。
- renderer 如果需要处理宏观切换，应通过受控的 renderer/layout 集成接口或 rect-delta policy，而不是依赖 `LayoutResult` 中的私有 solver 状态。

### 3.3 ComponentDefinition.measure

```ts
measure?(data: unknown, constraint: SizeConstraint): SizeRequest;
```

签名不变。Round4 冻结 `SizeRequest` 语义：

- `w/h`：组件在当前约束下的 preferred minimum。
- `grow`：富余空间分配优先级；`0` 或缺省表示不主动吃剩余空间，数值越大越优先增长。
- `aspect`：组件理想宽高比 `w / h`；solver 应优先满足，但不能为了 aspect 破坏画布边界或主要语义分组。
- 未实现 `measure()` 的组件不得被视作 `0x0`；layout 必须提供保守默认请求。

### 3.4 Diagnostic

`Diagnostic` 结构不变，类型值只允许追加，不允许改旧值含义。

Round4 必须处理两类现状：

- `layout_switch` 已基于相邻帧实际选中的 candidate kind 触发，能暴露热力图一类复杂样例的宏观候选翻转；后续需要与 renderer 的 cut/fade policy 对齐，避免只诊断不处理。
- `grid_cell_too_small` / `annotation_far` 当前仍是 reserved-but-no-producer。本轮选择在事实文档中明确未实现，后续若要启用必须补 producer 和测试。

## 4. 新增公共契约

### 4.1 `StageNode.target?: string`（已落地，需防回归）

Round4 唯一必须进入 `@onda/contracts` 的新增字段，当前已进入 `StageNode`：

```ts
interface StageNode {
  id: string;
  component: string;
  space: string;
  channel?: string;
  layoutRole: LayoutRole;
  target?: string;
  anchorTo?: { node: string; anchor: string };
  style: Record<string, unknown>;
}
```

语义：

- `target` 是 role 关系指向的 StageNode id。
- `companion` 与 `comparison` 编译后必须写入 `target`。
- `annotation` 与 `indicator` 的几何锚点仍以 `anchorTo` 为准；如果实现选择也写入 `target`，它必须等于 `anchorTo.node`，但 anchored 放置不得只依赖 `target`。
- `subject` 与 `overlay` 不应有 `target`。

编译约束：

- `parseRole()` 解析出的 target 不得再在 `compileItem()` 中丢失。
- `validateManifest()` 已校验 role target 存在；Round4 测试必须覆盖编译后字段。
- 缺失或非法 target 是 manifest 层错误，不应留到 layout 猜测。

为什么不用 `comparisonGroupId`：

- group id 是 layout 从 `target` 派生出的内部概念。
- 把派生 group 固化进 contracts 会锁死未来多 subject、多 comparison、nested scene 的分组策略。

## 5. 不进入 contracts 的内部接口

以下类型可以在 `packages/layout` 内部扩展，但不进入 `@onda/contracts`：

```ts
interface LayoutProblem {
  stage: StageIR;
  canvas: Rect;
  contentArea: Rect;
  nodes: LayoutProblemNode[];
  previous?: LayoutSolveState;
}

interface LayoutProblemNode {
  node: StageNode;
  componentId: string;
  consumes?: string;
  target?: string;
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
  diagnostics: Diagnostic[];
  breakdown: Record<string, number>;
}

interface LayoutSolveState {
  result: LayoutResult;
  candidateIdentity: string;
  anchoredDirections: Record<string, AnchorDirection>;
}
```

限制：

- `candidateIdentity` 可以比现有 `candidateKind` 更细，例如包含具体 row/column/weighted 变体，但仍是 layout 内部。
- `anchoredDirections` 只服务于逐帧粘滞，不写入 `LayoutResult`。
- 评分权重必须集中在 layout 内部常量表，并在文档中说明大致量级，但不暴露为配置 API。

## 6. Solver 行为契约

### 6.1 Comparison

Round4 后 `comparison` 不再是普通并排别名。

约束：

- 每个 comparison 必须有 `target`。
- comparison 组按 `target` 分组：`subject X + comparison(X)` 属于同组。
- 不同 target 的 comparison 不得混为一组做 consumes/space/size 诊断。
- 组内可以检查 consumes、space adapter/config、measure size/aspect 对称性。
- subject 与 comparison 的兼容性诊断要和 comparison 之间的互兼容诊断区分，避免把 subject 当作普通 comparison 项。

### 6.2 Companion

Round4 后 `companion(X)` 也必须保留目标。

约束：

- companion 应优先贴近其 target，而不是无条件占整个画布左侧 30%。
- 多 subject 场景下，companion 必须和对应 target 分区绑定。
- 初期可以保留兼容 fallback，但必须输出诊断或测试证明不是静默误分组。

### 6.3 Anchored

Round4 已把 anchored placement 从“候选选中后事后放置”推进到“候选评分可见”的基础版；后续重点是 renderer 对翻面场景的过渡策略。

约束：

- 每个候选应包含 anchored rect，或至少在评分阶段能模拟 anchored rect。（已完成基础版）
- anchored 的越界、重叠、距离过远要进入 candidate score，不再只做事后诊断。（已完成基础版）
- 多 anchored 仍允许贪心，不做组合爆炸搜索。
- `LayoutSolveState` 应记录上一帧方向或相对位置，避免相邻帧小幅移动时翻面。（已完成基础版）
- 大幅移动或原方向严重越界/重叠时允许翻面，粘滞不是绝对锁死。

### 6.4 Measure Allocation

Round4 的 measure 消费要从“只评分/诊断”推进到“影响空间分配”。

最小要求：

- companion 宽度不再只由 `contentArea.w * 0.3` 决定。
- overlay 高度不再只由固定 `OVERLAY_H = 88` 决定。
- grid/row/column 的列宽或行高至少有一种 weighted-by-measure 候选。
- `too_dense` 的判断必须基于最终分配后的 rect，避免 measure 既影响分配又被旧逻辑重复惩罚。

## 7. Renderer 边界

Round4 不把 solver 内部状态直接泄漏给 renderer。

renderer 的 layout 切换策略按以下原则推进：

- 同一节点在相邻帧 rect 差异小，允许现有 rect lerp + cell FLIP。
- 相邻帧出现宏观大跳变时，不应无条件 lerp rect；应使用 cut 或 fade 策略。
- 初期可以用 rect delta 阈值和节点集合变化判断，而不是依赖 contracts 中的 `candidateKind`。
- 如果后续确实需要 solver 输出 transition hint，应先设计专门的 renderer-facing 内部接口，不改 `LayoutResult`。

## 8. 非目标

Round4 不做：

- 不引入 Yoga/Cassowary/Simplex 作为主 solver。
- 不落地完整 `SpaceAdapter` registry。
- 不让 Manifest 或 style 承载坐标。
- 不把 `LayoutProblem` / `LayoutCandidate` / `CandidateScore` 提升到 contracts。
- 不自动拆幕，只输出诊断建议。
- 不扩 3D、geometry engine 或大型新组件。

## 9. 契约验收

Round4 需要持续保持或补齐这些防回归测试：

- `compileManifest()` 将 `{ companion: "x" }` / `{ comparison: "x" }` 编译成 `StageNode.target === "x"`。
- `annotation` / `indicator` 继续生成正确 `anchorTo`。
- `LayoutResult` 形状不变，现有 renderer/orchestrator 测试不需要改调用方式。
- 无 `measure()` 组件不会得到 `0x0` 请求。
- `layout_switch` 若保留，必须有能触发的测试；若不能触发，应降级或移除相关声明。
