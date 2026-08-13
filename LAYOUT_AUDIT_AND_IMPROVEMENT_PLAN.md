# Onda Layout 审计与改进计划

> 日期：2026-06-28
> 范围：`packages/layout/` + 与 renderer / orchestrator / manifest 的集成点
> 目的：识别已发现的 bug、结构性缺陷、未实现能力、文档问题，并给出分阶段改进建议
> 状态：待审阅。几何引擎明确排除在外。

---

## 1. 当前 Layout 系统基线

Round3 的第一批 solver 骨架已经落地（commits `39c08b3` 到 `f19b06e`）：

```
layoutStage() → buildLayoutProblem() → generateCandidates() → scoreCandidate()
             → selectBestCandidate() → placeAnchoredNodes() → diagnose() → LayoutResult
```

**已实现的能力：**
- 5 种候选版式：`single-subject`、`subject-with-companion`、`comparison-row`、`multi-subject-grid`、`overlay-bottom`
- `measure()` 进入评分（`too_dense` warning + size deficit penalty）
- Comparison 语义诊断：channel/space/consumes 不兼容、过多 comparison、尺寸不对称
- 多 subject 检测 + `too_many_subjects` warning + `multi-subject-row`/`multi-subject-stack` 候选
- Anchored 节点四方向+第二圈贪心放置（8 个候选位置，按越界/重叠/距离评分）
- 逐帧稳定性：`layoutStageSequence()` + `layout_switch` penalty (90 weight)
- Anchor 缺失 fallback：target missing → 右上安全区；anchor missing → 目标中心
- 评分去 NaN：`normalizeSizeRequest()` / `positiveFinite()` / division-by-zero 防护

**已知的架构债务（已在 `IMPLEMENTATION_STATUS_AUDIT.md` 记录）：**
- 仍是硬编码候选生成，不是通用约束求解器
- 没有 Yoga / Cassowary
- SpaceAdapter 未落地
- `lottie.ts` / `canvas.ts` 有约 100 行重复的 timeline/layout helper 逻辑

---

## 2. 已发现的 Bug

### Bug 2.1（中等）：Comparison 组诊断过度包含 subject

**位置：** `layout.ts` L408-413 `comparisonItems()`

```ts
function comparisonItems(problem: LayoutProblem): LayoutProblemNode[] {
  const comparisonIds = new Set(
    problem.contentNodes
      .filter(node => node.layoutRole === "subject" || node.layoutRole === "comparison")
      .map(node => node.id),
  );
  return problem.nodes.filter(item => comparisonIds.has(item.node.id));
}
```

**问题：** 当场景中有 1 个 subject (Array1D, pixel) + 1 个 comparison (Trajectory, cartesian2d) 时，两者都被纳入 comparison group。`diagnoseComparison()` 会对整个 group（包含 subject）做 channel/space 兼容性检查，产生 `comparison_channel_incompatible` 和 `comparison_space_mismatch`。

**语义分析：** subject 和 comparison 的 consumes/space **不要求一致**——subject 是参照基准，comparison 是与参照对比的对象。正确行为应该是：只对 comparison 节点之间做互兼容检查，同时单独检查每个 comparison 与 subject 的兼容性（并给出不同的诊断措辞）。

**修复建议：**
```ts
// 拆分 comparison group：subjects vs comparisons
function diagnoseComparison(problem, rects, diagnostics) {
  const subjects = group.filter(item => item.node.layoutRole === "subject");
  const comparisons = group.filter(item => item.node.layoutRole === "comparison");
  // 只对 comparisons 之间做互兼容检查
  if (comparisons.length >= 2) {
    checkMutualCompatibility(comparisons, diagnostics);
  }
  // 对每个 comparison vs subject 做配对兼容检查
  for (const cmp of comparisons) {
    for (const subj of subjects) {
      checkPairCompatibility(subj, cmp, diagnostics);
    }
  }
}
```

### Bug 2.2（低）：Anchored 节点贪心顺序无意义

**位置：** `layout.ts` L77 `buildLayoutProblem()` — anchoredNodes 的分类

```ts
const anchoredNodes = stage.nodes.filter(
  node => node.layoutRole === "indicator" || node.layoutRole === "annotation",
);
```

**问题：** anchored 节点按 `stage.nodes` 的插入顺序贪心放置。但此顺序是 manifest items 的声明顺序，没有任何语义含义。先放置的 anchored 节点占用更优的 anchor 方向，后放置的可能被迫选次优方向或被挤到第二圈。

**后果：** 如果 manifest 中 `ptr_i` 在 `ptr_j` 之前，但 `ptr_j` 在空间上离 target anchor 更近、更重要，它仍然被放在次优位置。这不是确定性问题（顺序是稳定的），但缺乏语义合理性。

**修复建议：** 先按"重要性"排序再贪心——indicator 优先于 annotation；同类型按 bounding box 从小到大（小的先放，更容易找到不重叠的位置）。

### Bug 2.3（低）：`resolveTimeline()` 在 `On(event)` 多次匹配时静默只取首次

**位置：** `canvas.ts` L286-287, `lottie.ts` L396-398

```ts
const snapshotIndex = snapshots.findIndex(snapshot =>
  snapshot.events.some(event => eventMatches(triggerEvent, snapshot, event.type)),
);
```

**问题：** `findIndex` 只返回第一个匹配的快照。如果同一个事件在算法执行中多次触发（如多次 `partition_done`），后续触发全部被静默跳过。这是 DESIGN.md 声明的行为（"首次命中"），但对使用者而言缺乏可见性——他们不知道为什么第二次 `On(partition_done)` 的旁白没出现。

**修复建议：** 当同一 event 在多个快照中出现时，至少产生一条 `GenerationDiagnostic` warning："event 'partition_done' fired on N snapshots; On() hook only activates on the first occurrence."。

### Bug 2.4（低）：Overlay 高度硬编码 88px，不随内容自适应

**位置：** `layout.ts` L7 `const OVERLAY_H = 88;`

**问题：** Narrator 文本任意长度都分配固定 88px。短文本浪费空间，长文本被裁剪（组件渲染时可能在 88px 内截断）。这与 DESIGN.md 的"组件 measure() 反馈影响布局"原则不一致——overlay 组件的 `measure()` 从未被调用。

**修复建议：** 在 `buildLayoutProblem()` 中调用 overlay 组件的 `measure()`，用返回的 SizeRequest 设置 overlay 区域高度。Narrator 组件的 `measure()` 根据文本长度、字号、气泡 padding 计算实际需要的高度。

---

## 3. 结构性缺陷（按严重程度排序）

### 缺陷 3.1（高危）：候选生成数量过少，对多 subject 场景覆盖弱

**当前状态：** `generateCandidates()` 在 `shouldGenerateMultiSubjectAlternatives()` 为 true 时（subjects > 2 且无 comparison）才生成 row/stack 替代候选。但：

- 3 个 subject 时的 `multi-subject-grid`（sqrt 列）是 2×2 grid，有一个空槽
- `multi-subject-row` 把所有 subject 排成一行——3 个 Array1D 在 960px 宽画布上各得 ~300px，是合理的
- `multi-subject-stack` 把所有 subject 堆成一列——每个只有 ~160px 高，对小数组也许够但对大数组不够

**缺失的候选：**
- **2-column grid**（固定 2 列，不限 sqrt）——对 4 个 subject 比 sqrt=2 的 2×2 一样，但对 6 个是 3×2，比 sqrt=2.4→3×2 也是等效。但对 3 个 subject，2-col = 2×2（与 grid 同但提供一个空槽更规则的布局）
- **weighted-by-measure** —— 不按等分，而是根据每个节点的 `measure()` 结果分配不同的比例。这是 `measure()` 进入候选生成（而非仅评分）的第一步
- **wide-screen** —— 对 subject+companion 场景，评估 companion 是否应该放在底部（竖屏场景）而非仅左侧

**建议：** R3 第二批（Phase 3 之后）至少增加 `weighted-columns` 候选：按 `measure()` 请求宽度的比例为每个节点分配列宽，而不是等分。

### 缺陷 3.2（高危）：评分权重完全硬编码且无文档化理由

**位置：** `layout.ts` L129-137

```ts
total =
  1000 * hardViolations +
  200 * overflowRatio +
  120 * overlapRatio +
  LAYOUT_SWITCH_PENALTY * switchPenalty +
  80 * measurePenalty +
  60 * comparisonPenalty +
  40 * multiSubjectPenalty;
```

**问题：**
- 权重数值的选择没有任何文档说明。为什么 overlap 是 120 而不是 100？为什么 comparison 是 60？
- 不同惩罚的量纲不一致：`hardViolations` 是 count (0-N)，`overflowRatio` 是比例 (0-1)，`measurePenalty` 也是比例。1000×1 的 hard violation 等价于 200×5 的溢出，等价于 80×12.5 的 measure deficit——这些等价关系未经标定
- 如果未来加了新惩罚项，权重往哪放？插入中间会改变所有现有候选的相对排名

**建议：**
1. 给每个权重写一行注释，解释其数值来源（测试回归、经验法则、还是有数学推导）
2. 将权重收口到一个内部 dictionary（不求外部可配置，但最少要能在一处看到全部），而不是分散在 `total` 表达式里
3. 在 layout 测试中用"场景-预期排名"的方式固定行为，保护权重不被意外修改

### 缺陷 3.3（中危）：无"全局失败"阈值——再烂的布局也被返回

**位置：** `layout.ts` L143-146 `selectBestCandidate()` + L148-181 `solveLayoutProblemWithState()`

**问题：** 无论所有候选的得分有多高（即使全部 out_of_canvas），`selectBestCandidate` 仍然返回得分最低的候选。renderer 拿到这些 rects 时，元素被挤到画布外或被压成 1px 宽，产出无法观看的画面。用户得到的是静默的垃圾输出而非明确的错误信号。

**建议：** 在 `solveLayoutProblemWithState()` 中增加一个 `UNUSABLE_THRESHOLD`。如果最佳候选的得分超过阈值（或 hardViolations > 0 且 rects 无法覆盖所有内容节点），保持当前 rects 但设置 `pass = false` 并追加一条 error 级别诊断："Layout is unusable: all candidates failed. Consider splitting the scene into beats."

### 缺陷 3.4（中危）：Companion 固定 30% 宽度

**位置：** `layout.ts` L235-244 `layoutCompanions()`

```ts
const companionW = Math.floor(contentArea.w * 0.3);
```

**问题：**
- 不论 companion 的实际内容宽度需求（code listing 可能只要 200px 就够了）
- 不论 subject 是否需要更多空间
- 固定左侧，不支持右侧或底部 placement

**建议：**
1. 调用 companion 组件的 `measure()`，将测量结果作为 companion 的最小宽度
2. 生成"左 companion"和"底 companion"两种候选，让评分决定
3. 考虑 subject 的 `measure()` 需求——如果 companion + subject > canvas，优先保证 subject

### 缺陷 3.5（中危）：Grid 列数计算不考虑 measure() 和宽高比

**位置：** `layout.ts` L288-304 `layoutGrid()`

```ts
const columns = Math.ceil(Math.sqrt(nodes.length));
```

**问题：** `sqrt(n)` 列意味着 3 个 subject 排成 2×2（一个空槽），4 个是 2×2，5 个是 3×2。这没有考虑：
- 每个节点的 measure 请求尺寸——两个需要 400px 宽的节点在 sqrt=2 的 grid 中各得 ~450px 没问题，但三个各要求 400px 的节点在 sqrt=2 的 grid 中各得 ~300px 就会 too_dense
- 画布宽高比——横屏画布（1920×540）更适合一行排列，sqrt 列的"方形 grid"会浪费大量纵向空间

**建议：** Grid 列数应从"内容最小宽度需求"推导，而非纯 sqrt。算法：`columns = max(1, min(n, floor(canvas.w / minItemWidth)))`，在候选生成时尝试 2-4 个不同的 column 值。

### 缺陷 3.6（中危）：Content area 扣除 overlay 时不调 overlay 的 measure()

**位置：** `layout.ts` L81-82

```ts
const contentH = stage.canvas.height - MARGIN * 2 -
  (overlayNodes.length > 0 ? OVERLAY_H + GAP : 0);
```

**问题：** 即使实现了 Bug 2.4 的修复（overlay 高度自适应），此处仍用问号表达式判断"有没有 overlay"来决定扣不扣，而不是累加所有 overlay 的实际请求高度。多个 overlay 节点（如 narrator + subtitle）各自需要不同的高度。

**建议：** 遍历所有 overlay 节点，调用 `measure()`，累计高度（加 GAP）。

### 缺陷 3.7（低）：Anchored placement 不区分 indicator 和 annotation

**位置：** `layout.ts` L586-608 `placeAtPoint()` → `anchoredCandidates()`

**问题：** indicator (Pointer 56×44) 和 annotation (可能是 TextBox 或其他组件) 共享相同的 `POINTER = { w: 56, h: 44 }` 尺寸来生成候选位置。如果 annotation 是 Narrator 气泡（约 200×60），候选位置生成的偏移量就完全错了。

**修复建议：** `anchoredCandidates()` 应该接收该 anchored 节点的实际组件 `measure()` 结果（或默认 rect 尺寸），而不是硬编码 POINTER 常量。

### 缺陷 3.8（低）：Candidate generation 中 companion/content 编排强耦合

**位置：** `layout.ts` L96-113 `generateCandidates()` + L218-233 `buildContentCandidate()`

**问题：** 每个候选的生成都重复 `layoutCompanions()` → `layoutContentNodes()` → `layoutGrid(overlayNodes)` 三部曲。如果添加新的宏观布局元素（如 footer、header、sidebar），需要修改 3 处候选生成代码 + `buildContentCandidate()`。

**建议：** 将"宏观区域划分"（companion 区、content 区、overlay 区）抽象成一个 `partitionCanvas(problem) → zones` 函数，候选只描述各 zone 的 rect 分配比例，由统一的 `applyZones(zones, nodes, rects)` 落地具体坐标。

### 缺陷 3.9（低）：`generateCandidates` 不根据 problem 过滤无意义的候选

**问题：** 当 `shouldGenerateMultiSubjectAlternatives` 为 true 时，row 和 stack 候选都会被加入。但：
- 如果画布宽度太小（< 400px），row 候选必然导致每个 subject < 100px，永远 win 不了评分。这个候选的生成是浪费的。
- 如果画布高度太大，stack 候选（竖排）可能让每个 subject 区域很高，但 `measure()` 返回的请求高度只有 220px——大量空间浪费。

**建议：** `generateCandidates()` 应该接收画布尺寸约束，提前排除不可能胜出的候选（快速剪枝）。这避免了评分阶段的无用计算和诊断噪音。

---

## 4. Renderer / Orchestrator 集成副作用

### 副作用 4.1：`interpolateLayout` 在宏观版式切换时产生视觉抖动

**位置：** `canvas.ts` L237-255 `interpolateLayout()`

```ts
function interpolateLayout(from, to, t) {
  // 对同一 node id 在两个 LayoutResult 中的 rect 做线性 lerp
}
```

**问题：** 当 layout solver 在帧 N 选择 `comparison-row`，帧 N+1 被迫切换到 `multi-subject-grid` 时，同一 node 在两个版式中的 rect 位置和尺寸完全不同——线性插值会让它在屏幕中央"撕裂漂移"。

当前缓解：`layout_switch` penalty 降低了切换概率。但如果切换不可避免（如帧 N+1 新增了一个 comparison 节点），抖动仍然发生。

**建议（R3 后续批次）：** 在 `layout_switch` 发生时，renderer 应收到一个 flag 表明"此帧切换了宏观版式"。Canvas 可以在此帧使用 `t=1` 的硬切（teleport）而非 lerp；Lottie 可以插入一个 opacity keyframe 做淡入淡出过渡。

### 副作用 4.2：Validation 的 channel 校验在 layout 之前，但 layout 可能暴露更多 channel 问题

**位置：** `validation.ts` L205-222 `validateChannels()` → L126 `layoutStageSequence()`

**问题：** `validateChannels()` 只检查"manifest 声明的 channel 是否在 snapshot 中存在"。但 layout 中 comparison 诊断会检查"comparison 组内的 channel 是否兼容"——这是一个更细粒度的语义校验。当前 `validateChannels()` 返回 error 时会阻止 layout 执行，意味着 comparison channel 兼容性诊断在某些错误路径下永远不会被看到。

**建议：** channel presence 检查是 error（不可恢复），但 channel compatibility 诊断是 warning（可渲染但警告）。应该将 channel presence 独立于 compilation 做 early return，但让 layout 在所有 error-free 场景中都能执行。

### 副作用 4.3：`readNodeData()` 在三个文件中独立实现

**位置：** `layout.ts` L649-652, `canvas.ts` L211-226, `lottie.ts` L333-338

**问题：** 同一逻辑的三个拷贝。如果 `Snapshot` 契约扩展（如增加新的 data 字段），需要改三处。已在 `IMPLEMENTATION_STATUS_AUDIT.md` §3.8 记录。

**建议：** 提取到 `packages/renderer/src/data.ts`（供 renderer 内部使用）或 `packages/contracts/src/helpers.ts`（如果要跨模块共享）。改动的风险极低（纯函数提取），适合放在小型 polish 批次而非 solver 重写时混改。

---

## 5. 测试覆盖缺口

### 缺口 5.1：无 comparison-row vs multi-subject-grid 选择测试

**场景：** 2 个 subject + 1 个 comparison（共 3 个 node）。当前 `candidateKindFor()` 返回 `comparison-row`，`shouldGenerateMultiSubjectAlternatives()` 返回 false（因为 comparisons.length > 0）。所以只有一个候选。无法测试"如果 comparison-row 得分很差，是否有 alternative"——因为根本没有 alternative。

**需要：** 测试确认这种场景下 alternative candidates 是否需要存在。

### 缺口 5.2：无"所有候选都糟糕"的行为测试

**场景：** 12 个 subject 在 120×120 画布上。已有测试 (`layout.test.ts` L478-497) 验证 rects 不产生负数。但没有测试验证：
- `pass` 字段是否正确反映全局失败
- diagnostics 中是否有指示"全局不可用"的信息

### 缺口 5.3：无 measure() 变化的逐帧稳定性测试

**场景：** 帧 0 的 array 有 3 个元素（measure 请求 240×220），帧 1 的 array 有 5 个元素（measure 请求更大）。当前测试 (`layout.test.ts` L236-247) 只用相同 snapshot 测试序列布局，不测试数据变化下的候选稳定性。

**需要：** 测试确认 cell count 变化（如数组增长）不触发 layout_switch。

### 缺口 5.4：无 overlay 多节点测试

当前只有单 overlay (narrator) 的测试。无多个 overlay 节点（narrator + subtitle）共存时的行为测试。

### 缺口 5.5：无 `layoutStageSequence()` 跨 example 的集成测试

`examples.test.ts` 验证 example smoke 通过，但没有针对 layout sequence 的结构化检查——如"bubble-sort 的 30 帧 layout 应该全程保持 subject-with-companion，不出现 layout_switch"。

---

## 6. 文档问题

### 文档问题 6.1：`spec/layout.md` 是 MVP 时代的历史规格

**位置：** `spec/layout.md`

**问题：** 该文件描述的是 MVP 阶段的规则布局（"MVP 只创建一个 pixel space"、"基础规则布局"），与当前 solver 架构完全脱节。新贡献者读完后会以为 layout 是规则驱动的而非候选驱动的。

**建议：** 在文件顶部加警告 banner（与其他 spec 文件一致），或归档为 `spec/mvp-archive/layout.md`。优先级：**在 R3 下一批开始前完成**。

### 文档问题 6.2：`ARCHITECTURE.md` §3.5 对 layout 的描述已过时

**位置：** `ARCHITECTURE.md` L300-308

**当前描述：** "当前路由是硬编码分支，不是可组合策略"、"`measure()` 已被调用，但当前只产生 `too_dense` warning"、"comparison 当前只有几何等列排布，没有 consumes/space/channel 同构校验"

**问题：** 这些描述在 Round3 第一个 solver 批次后部分已不准确：
- `measure()` 已进入评分（不仅 warning）
- comparison 已有 consumes/space/channel 兼容性诊断
- 已有候选生成/评分 pipeline（不再是纯硬编码分支）

**建议：** 更新 §3.5，将"规则布局"改为"候选式求解器（skeleton）"，列出已实现的候选和诊断能力。标注仍缺失的：通用约束求解器、Yoga/Cassowary、SpaceAdapter。

### 文档问题 6.3：评分权重无任何文档

**位置：** 无

**问题：** 评分权重 (1000/200/120/90/80/60/40) 的数值选择原因存在于 git history 的 commit message 中（部分），但没有在设计文档或代码注释中体现。当 layout 行为异常时，无人知道哪个权重需要调整。

**建议：** 在 `layout.ts` 顶部加一段注释，解释每个权重的角色和调整依据。或者在 `ROUND3_LAYOUT_SOLVER_CONTRACT.md` 中增加"Scoring Rationale"小节。

---

## 7. 改进路线图

### Phase A：Bug 修复（低风险，可直接提交）

| # | 项目 | 优先级 | 预计改动 |
|---|------|--------|---------|
| A1 | Bug 2.1: Comparison 诊断过度包含 subject | P1 | `comparisonItems()` 拆分 subject/comparison；互兼容检查只对 comparisons 做 |
| A2 | Bug 2.2: Anchored 贪心顺序无意义 | P2 | 在放置前按"类型>尺寸"排序 |
| A3 | Bug 2.3: On(event) 多次匹配静默 | P2 | `resolveTimeline()` 后追加 warning 检查 |
| A4 | Bug 2.4: Overlay 高度不自适应 | P1 | `buildLayoutProblem()` 中调 overlay `measure()` |
| A5 | 缺陷 3.7: Anchored 不使用组件实际尺寸 | P1 | `anchoredCandidates()` 接收组件 `measure()` 或注册表尺寸 |

### Phase B：测试补强（低风险，可在 Phase A 并行）

| # | 项目 | 优先级 |
|---|------|--------|
| B1 | 缺口 5.1: comparison-row vs multi-subject-grid 选择测试 | P2 |
| B2 | 缺口 5.2: "所有候选都糟糕"行为测试 | P1 |
| B3 | 缺口 5.3: measure() 变化下的逐帧稳定性 | P1 |
| B4 | 缺口 5.4: 多 overlay 节点测试 | P2 |
| B5 | 缺口 5.5: example smoke 中的 layout sequence 结构化检查 | P2 |

### Phase C：候选生成扩展（中等风险，需要设计讨论）

| # | 项目 | 优先级 |
|---|------|--------|
| C1 | 缺陷 3.1: `weighted-columns` 候选（按 measure 比例分配列宽） | P1 |
| C2 | 缺陷 3.5: Grid 列数从内容宽度推导（非 sqrt） | P1 |
| C3 | 缺陷 3.4: Companion 支持右侧+底部 placement 候选 | P2 |
| C4 | 缺陷 3.9: 按画布尺寸剪枝无效候选 | P2 |
| C5 | 缺陷 3.8: Canvas zone 分区抽象 | P3（重构，solver 稳定后再做） |

### Phase D：评分系统改进（中等风险）

| # | 项目 | 优先级 |
|---|------|--------|
| D1 | 缺陷 3.2: 评分权重文档化 + 收口到集中 dictionary | P1 |
| D2 | 缺陷 3.3: 全局失败阈值 (`UNUSABLE_THRESHOLD`) | P1 |
| D3 | 缺陷 3.6: Content area 累计所有 overlay 的 measure() | P2 |

### Phase E：集成副作用处理（低-中风险）

| # | 项目 | 优先级 |
|---|------|--------|
| E1 | 副作用 4.3: 提取共享 `readNodeData()` | P2（小型 polish） |
| E2 | 副作用 4.1: `layout_switch` 时 renderer 硬切/淡入淡出 | P3（renderer 改动，solver 稳定后） |
| E3 | 副作用 4.2: channel presence 与 compatibility 诊断分层 | P3（orchestrator 改动） |

### Phase F：文档更新

| # | 项目 | 优先级 |
|---|------|--------|
| F1 | 文档问题 6.1: `spec/layout.md` 加 MVP 历史警告 | P0（R3 下批前） |
| F2 | 文档问题 6.2: `ARCHITECTURE.md` §3.5 更新为 solver skeleton 状态 | P0（R3 下批前） |
| F3 | 文档问题 6.3: 评分权重文档化 | P1 |

---

## 8. 推荐执行顺序

```
┌─────────────────────────────────────────────────────────┐
│ Wave 1（立即，1-2 个提交）                                │
│                                                         │
│  F1 + F2: 文档更新（spec 警告 + ARCHITECTURE 状态同步）    │
│  A1 + A4 + A5: Bug 修复（comparison 诊断 + overlay       │
│                measure + anchored 组件尺寸）              │
│  D1: 评分权重文档化                                      │
│                                                         │
│  验证: pnpm test && pnpm build                           │
├─────────────────────────────────────────────────────────┤
│ Wave 2（随后，1-3 个提交）                                │
│                                                         │
│  B2 + B3: 测试补强（全局失败 + 逐帧稳定性）               │
│  D2: 全局失败阈值                                        │
│  C1 + C2: 候选生成扩展（weighted-columns + grid 推导）     │
│  A2 + A3: Bug 修复（贪心排序 + On(event) 多次命中）       │
│                                                         │
│  验证: pnpm test && 三个 example smoke 不退化            │
├─────────────────────────────────────────────────────────┤
│ Wave 3（实验性，可在 Wave 2 后并行探索）                  │
│                                                         │
│  C3: Companion 多方向候选                                │
│  C4: 候选剪枝                                           │
│  D3: Content area 累计 overlay measure                  │
│  B1 + B4 + B5: 剩余测试补强                              │
│  F3: 评分权重正式文档                                    │
│                                                         │
│  验证: layout.test.ts 覆盖所有新候选                      │
├─────────────────────────────────────────────────────────┤
│ Wave 4（R3 收尾 / R4 前）                                │
│                                                         │
│  E1: 提取共享 readNodeData()                             │
│  C5: Canvas zone 分区抽象（如需要）                       │
│  E2 + E3: Renderer / orchestrator 副作用处理             │
│                                                         │
│  验证: 完整 CI + 外部模型审阅                             │
└─────────────────────────────────────────────────────────┘
```

---

## 9. 不做的事（明确排除）

- ❌ 不实现通用 Cassowary / Yoga 约束求解器
- ❌ 不落地完整 SpaceAdapter
- ❌ 不让 layout 依赖尚不存在的 GeometrySpec
- ❌ 不让 layout 自动重写 manifest role（只诊断建议）
- ❌ 不做几何引擎相关任何工作
- ❌ 不自动拆 timeline
- ❌ 不在 solver 未稳定时做 renderer 大面积重构

---

## 附录：关键文件与行号索引

| 关注点 | 文件 | 行号 |
|--------|------|------|
| 评分权重表达式 | `packages/layout/src/layout.ts` | L129-137 |
| Candidate 生成入口 | `packages/layout/src/layout.ts` | L96-113 |
| Comparison 组定义 | `packages/layout/src/layout.ts` | L408-413 |
| Companion 宽度 | `packages/layout/src/layout.ts` | L237 |
| Grid 列数计算 | `packages/layout/src/layout.ts` | L290 |
| Overlay 高度 | `packages/layout/src/layout.ts` | L7, L81-82 |
| Anchored 候选生成 | `packages/layout/src/layout.ts` | L586-608 |
| Anchored 放置入口 | `packages/layout/src/layout.ts` | L306-351 |
| layout_switch 惩罚 | `packages/layout/src/layout.ts` | L12, L136, L353-362 |
| Timeline On(event) 匹配 | `packages/renderer/src/canvas.ts` | L286-287 |
| readNodeData 重复（layout） | `packages/layout/src/layout.ts` | L649-652 |
| readNodeData 重复（canvas） | `packages/renderer/src/canvas.ts` | L211-226 |
| readNodeData 重复（lottie） | `packages/renderer/src/lottie.ts` | L333-338 |
| Validation channel 校验 | `packages/orchestrator/src/validation.ts` | L121-126 |
| Layout 调用点 | `packages/orchestrator/src/validation.ts` | L126 |
| CLI layout 调用 | `packages/cli/src/index.ts` | L53 |
