# Onda 第四轮开发计划：Layout Solver 真选择与关系契约

> 日期：2026-06-28，2026-06-29 根据 Round4 实现进展校正
> 状态：活文档。Round4 已部分落地，本文用于继续推进剩余 solver、renderer 与测试工作。
> 契约文档：`ROUND4_LAYOUT_SOLVER_CONTRACT.md`。
> 依据：`LAYOUT_ITERATION_AUDIT.md`、GLM-5.2 与 Kimi 外部审阅意见。

## 1. 目标

第四轮目标不是扩组件，而是让 layout solver 名副其实：

1. 维护 `companion(X)` / `comparison(X)` 在 StageIR 中的 `target` 契约，防止回退。
2. 继续强化 comparison 和 companion 的 target 分组，而不是靠角色共存猜测。
3. 为主路径补更多真实竞品候选，让 score 在复杂场景中持续改变最终布局。
4. 继续收敛 anchored placement 的候选评分、逐帧方向粘滞和 renderer 过渡策略。
5. 让 `measure()` 逐步进入空间分配，而不是只做 dense warning。
6. 将 `layout_switch` 与 renderer cut/fade policy 对齐，避免只诊断不处理。
7. 建立实验夹具，量化权重、候选选择、anchored 翻面和 renderer 过渡风险。

## 2. 当前基线反思

Round3 的成果是真实的：layout 已经从单一规则函数拆成 `buildLayoutProblem()`、`generateCandidates()`、`scoreCandidate()`、`selectBestCandidate()`、anchored placement 和 diagnostics。

但它仍不是完整 solver，原因有四个：

- 主路径候选数量已经不再恒为 1，但真实竞品仍偏少，复杂场景下仍可能退化为带权重的规则选择。
- `parseRole()` 解析的 target 已由 `compileItem()` 写入 `StageNode.target`，layout 已能知道 `comparison(A)` / `companion(A)` 的 A；后续重点是分组后的空间质量和诊断准确性。
- anchored 已进入候选评分，并记录上一帧方向；但选中候选后仍会重跑放置和公共诊断，且 renderer 对翻面过渡仍不感知。
- `layout_switch` 已能在实际候选翻转时触发；后续重点是和 renderer 的 cut/fade policy 对齐，而不是仅输出 warning。

因此 Round4 的真正问题不是“要不要上通用约束求解器”，而是先把 Onda 自己的语义候选层做完整。

## 3. 外部审阅共识与分歧

### 3.1 共识

GLM-5.2 与 Kimi 的意见高度一致：

- `StageNode.target?: string` 是已落地的关键契约，后续需要防回归测试和文档同步。
- `LayoutProblem`、`LayoutCandidate`、`CandidateScore`、权重和 anchored 方向枚举不要进 contracts。
- `LayoutResult` 的 `pass/rects/diagnostics` 形状应保持稳定。
- target 分组、候选真选择、anchored 下沉、measure 分配、renderer switch 策略要分层推进。
- 不要在 Round4 引入 Yoga/Cassowary/完整 SpaceAdapter。

### 3.2 需要本地收敛的分歧

Kimi 建议 measure 分配优先于 candidate 真选择；GLM 更强调真候选优先，认为没有竞品时 measure 仍难以证明价值。

本计划采用折中顺序：

1. 先补 target 与分组。
2. 接着为主路径加少量竞品候选。
3. 同时让其中至少一个竞品使用 measure-weighted 分配。

这样可以避免“measure 进了分配但没有候选可选”，也避免“候选很多但差异仍是硬编码”。

另一处分歧是 renderer 是否需要 `candidateKind`。本计划不把它放进 `LayoutResult`，先修 layout 内部状态和 rect-delta 过渡策略；如果后续必须暴露 transition hint，再单独设计 renderer-facing 接口。

## 4. 分层路线

### Layer 0：契约止血（已完成，后续防回归）

目的：修复 StageIR 数据丢失，但不改变布局结果。

内容：

- `StageNode` 增加 `target?: string`。
- compiler 写入 companion/comparison 的 target。
- annotation/indicator 继续以 `anchorTo` 为几何锚点。
- 补契约测试和 manifest 编译测试。

验收：

- `{ companion: "array" }` 编译后对应 node 有 `target: "array"`。
- `{ comparison: "plot" }` 编译后对应 node 有 `target: "plot"`。
- 现有 example smoke 不变。

### Layer 1：target 分组语义（已完成第一版，继续提高布局质量）

目的：让 comparison/companion 不再一锅炖。

内容：

- layout 内部 `LayoutProblemNode` 携带 `target`。
- comparison/companion 按 target 分组，组内独立做 consumes/space/size 诊断。
- subject 和 comparison 的配对兼容性与 comparison 之间的互兼容性分开。
- companion 按 target 贴近所属 subject，旧左栏规则只做 fallback。

验收：

- `A + comparison(A) + B + comparison(B)` 产生两组，不是四连排。
- 不同 target 的 comparison 不互相触发 size asymmetry。
- companion 不再无条件占所有 subject 的公共左栏。

### Layer 2：主路径真候选

目的：让 `scoreCandidate()` 能改变最终 rect。

首批候选：

- single-subject：full area vs centered/aspect-preserving。
- subject-with-companion：left vs right vs top，至少一个候选使用 companion measure。
- comparison：row vs column，宽屏优先 row，窄高优先 column。
- multi-subject：保留 grid/row/stack，并把 grid 列数从 sqrt-only 推向候选枚举。

验收：

- 构造 baseline 越界、alternative 不越界的 fixture，断言 alternative 胜出。
- 构造窄高 comparison 场景，断言 column 胜出 row。
- 记录每个 topology 平均候选数量，主路径不得再只有 1 个候选。

### Layer 3：anchored 下沉与粘滞（layout 侧基础版已完成，renderer 策略未完成）

目的：修复 pointer/annotation 事后放置和逐帧翻面问题。当前 layout 侧已把 anchored 放置纳入候选评分，并记录上一帧方向；剩余重点是 renderer 对翻面场景的 cut/fade 策略。

内容：

- 每个候选在评分阶段放置或模拟放置 anchored rect。（已完成基础版）
- anchored 的 out-of-canvas、overlap、距离进入 score。（已完成基础版）
- anchored 放置顺序改为语义稳定顺序：indicator 优先于 annotation，小 rect 优先于大 rect。（已完成基础版）
- `LayoutSolveState` 记录上一帧 anchored 方向或相对象限。（已完成基础版）
- 小位移优先保持方向，大位移或严重冲突允许翻面。

验收：

- 多个 anchored 指向同一 anchor 时不重叠或输出明确 warning。（已覆盖基础版）
- 三帧小幅移动 fixture 中 indicator 保持同侧。（已覆盖基础版）
- 插值帧中 indicator 中心不穿过 target rect。（未完成，renderer 侧）

### Layer 4：measure 分配与旧 bug 修复

目的：让组件请求真正影响区域分配。

内容：

- companion 宽度由 `measure()` 和 grow 协商，不再固定 30%。
- overlay 高度由 overlay 组件请求决定，不再固定 88px。
- grid/row/column 分配纳入 requested w/h/aspect/grow。
- `too_dense` 以最终分配 rect 重新判定，避免双重惩罚。
- 清理 score 阶段和最终 diagnostics 的双重遍历，复用选中候选的诊断。

验收：

- narrator 长文本 overlay 获得更高区域或输出 dense warning。
- source-listing 作为 companion 时宽度受 measure 影响。
- 无 measure 组件使用默认 request，不被挤成 `1x1`。

### Layer 5：renderer 过渡策略

目的：避免多候选上线后 renderer 对宏观大跳变做线性撕裂插值。

内容：

- 先用 rect delta、节点集合变化、diagnostics 判断是否可 morph。
- 大跳变默认 cut 或 fade，不做无条件 rect lerp。
- 两层插值要一致：rect lerp 和 cell FLIP 不能在宏观切换时单独开启。
- 如果 rect-delta policy 不够，再设计 renderer-facing transition hint，但不改 `LayoutResult`。

验收：

- kind/rect 分布大变时不产生穿插式中间帧。
- 同 topology 小幅移动仍保留平滑插值。
- bubble-sort、gradient-descent、newton sqrt 三个 example smoke 不退化。

## 5. Round4 分批计划

### Batch 1：契约与编译止血（已完成）

文件预期：

- `packages/contracts/src/index.ts`
- `packages/manifest/src/compiler.ts`
- `packages/manifest/src/compiler.test.ts`
- `ROUND4_LAYOUT_SOLVER_CONTRACT.md`

验收：

- target round-trip 测试通过。
- `pnpm build`、`pnpm test` 通过。
- 外部模型审阅本批 diff，重点看契约是否泄漏实现细节。

### Batch 2：comparison/companion target 分组（已完成基础版）

文件预期：

- `packages/layout/src/layout.ts`
- `packages/layout/src/layout.test.ts`
- 必要时补 `spec/layout.md` 状态说明。

验收：

- 多 subject + 多 comparison fixture 正确分组。
- comparison 诊断不再把 unrelated subject/comparison 混入同组。
- companion target 不再静默丢失。

### Batch 3：真候选与评分校准（已完成基础版，继续扩覆盖）

文件预期：

- `packages/layout/src/layout.ts`
- `packages/layout/src/layout.test.ts`
- 可新增 `packages/layout/src/fixtures` 或 test helper。

验收：

- single/companion/comparison 主路径都有两个以上候选。（已完成基础版）
- 至少一个测试证明非 baseline 候选胜出。（已完成基础版）
- 权重集中到常量表，并有测试覆盖候选排名。（未完成）

### Batch 4：anchored 下沉与逐帧粘滞（layout 侧已完成基础版，renderer 翻面仍待做）

文件预期：

- `packages/layout/src/layout.ts`
- `packages/layout/src/layout.test.ts`
- 可能需要 renderer canvas 测试增加穿心断言。

验收：

- anchored overlap/overflow 进入候选评分。（已完成基础版）
- 小位移不翻面，大位移可合理翻面。（已完成基础版）
- renderer 插值不穿过 target rect。（未完成）

### Batch 5：measure 分配、overlay 自适应与清理

文件预期：

- `packages/layout/src/layout.ts`
- `packages/components/src/builtin.ts` 或相关 component measure 实现
- `packages/layout/src/layout.test.ts`

验收：

- companion、overlay、grid 至少各有一个 measure-driven 测试。
- `too_dense` 不再按旧等分逻辑误报。
- `score.diagnostics` 不再死字段。

### Batch 6：renderer 切换策略与实验报告

文件预期：

- `packages/renderer/src/canvas.ts`
- `packages/renderer/src/canvas.test.ts`
- 新增或更新 layout 实验记录文档。

验收：

- 宏观大跳变不走 rect lerp + FLIP 双层插值。
- 小幅同 topology 变化仍平滑。
- 留下至少两组实验记录：权重敏感性、anchored 翻面对比。

## 6. 实验计划

### 6.1 权重敏感性

目的：避免候选选择只是权重噪声。

方法：

- 固定 5 个 manifest fixture。
- 对 overflow、overlap、measure、comparison、anchored、continuity 权重做小范围扰动。
- 记录候选是否翻转。

通过标准：

- 明确优势候选在 ±20% 权重扰动内不翻转。
- 翻转场景必须能解释为真实 tradeoff，而不是随机调参结果。

### 6.2 候选多样性

目的：证明 solver 不再空转。

指标：

- single-subject 平均候选数 >= 2。
- subject-with-companion 平均候选数 >= 2。
- comparison 平均候选数 >= 2。
- multi-subject 平均候选数 >= 3。
- 至少一组测试选中非 baseline 候选。

### 6.3 Anchored 翻面复现

目的：建立 pointer/annotation 视觉回归基线。

方法：

- 构造目标 anchor 小幅上下移动的三帧序列。
- Round4 前记录翻面或穿心行为。
- Round4 后断言方向稳定，插值中心不进入 target rect。

### 6.4 Measure 覆盖缺口

目的：验证没有 measure 的组件是否阻碍 solver。

方法：

- 统计 builtin component 中实现 `measure()` 的比例。
- 给 source-listing、narrator 或 plot 组件补最小 measure 后比较候选选择变化。

输出：

- 决定 Batch 5 是否先补 component measure，还是仅用默认 request。

### 6.5 Renderer 过渡

目的：验证多候选不会带来更差动画。

方法：

- 对比同 topology 小位移、大 topology 切换、节点增减三类场景。
- 检查 rect lerp 与 FLIP 是否同时关闭或同时开启。

通过标准：

- 大跳变无穿插式中间帧。
- 小位移仍保留连续动画。

## 7. 风险与规避

| 风险 | 严重度 | 规避 |
| --- | --- | --- |
| 把 solver 内部状态泄漏到 contracts | 高 | 只新增 `StageNode.target`，不导出 candidate/score/state |
| target 字段语义过载 | 高 | 文档规定 companion/comparison 必填 target，anchored 以 `anchorTo` 为准 |
| 候选数量爆炸 | 中 | 每个 topology 首批候选 <= 6，anchored 仍贪心 |
| 权重调参不可解释 | 高 | 权重集中化，建立候选排名和敏感性测试 |
| anchored 粘滞变成永不翻面 | 中 | 小位移保持，大位移/严重冲突允许翻面 |
| measure 分配后 dense 双重惩罚 | 中 | `too_dense` 只按最终 rect 判定 |
| renderer 对宏观切换线性插值 | 高 | Batch 6 引入 cut/fade policy，禁用大跳变 rect lerp |
| 旧 example 观感退化 | 高 | 每批跑 examples smoke，必要时加结构化 layout 序列断言 |

## 8. 成功标准

Round4 完成时应满足：

- `StageNode.target` 已进入 contracts，compiler 不再丢 companion/comparison target，并有防回归测试。
- comparison/companion 按 target 分组，支持多组场景，且复杂 examples 不产生 `layout_switch` / anchor / overlap / overflow 诊断。
- 主路径持续增加真实竞品候选，至少有测试证明评分改变布局。
- anchored placement 的风险进入候选评分，逐帧小位移不翻面；renderer 对翻面场景有明确 cut/fade policy。
- measure 至少影响 companion、overlay 或 grid 中两类分配。
- `layout_switch` 不再作为死诊断误导后续开发。
- `pnpm build`、`pnpm test`、三个 example smoke 每批通过。
- 每批结束后做本地审阅，并尽量调用外部强模型批判性复核；外部意见必须经本地代码事实验证后采纳。

## 9. 明确不做

- 不实现通用约束求解器。
- 不接入 Yoga/Cassowary。
- 不让 LLM 写坐标。
- 不新增大组件来掩盖 solver 问题。
- 不把 layout 内部候选和 score 写入公共契约。
- 不一次性重构 renderer、layout、components 三大模块；每批最多围绕一个主目标。
