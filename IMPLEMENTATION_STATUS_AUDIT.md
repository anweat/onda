# Onda 当前实现状态盘点

> 日期：2026-06-28
> 目的：把已经可交付的架构、半成体系能力、临时/历史策略分开，避免后续开发把所有愿景和缺口堆成同一优先级。
> 状态：已根据外部审计与本地复核补充，并完成 Phase 0 文档批次更新；待最终审阅。本文是范围整理文档，不代表源码实现任务已批准。
>
> **审阅记录**：首版盘点后，经 `deepseek-v4-pro` 批判性全量审阅，并经本地代码核验后，补充/修正了以下遗漏条目：
> - 8 组件实战覆盖率分层（§2.5.1）
> - 示例文件结构不一致（§2.9.1）
> - renderer 内部代码重复（§3.8）
> - comparison 语义被过度描述（§3.9）
> - Lottie 时间模型硬编码（§3.10）
> - `spec/` 各文件逐项过期清单（§4.3）
> - `runs/` 手动调试产物堆积（§4.7）
> - `@onda/llm-claude` 包未被审计提及（§4.8）
> - `RWOp` 类型不在 contracts 中（§4.9）
> - 采样策略名存实亡（§4.10）
> - `RenderBackend` 接口 dormant、无实现者（§4.11）

---

## 1. 总体判断

Onda 当前不是"15+ 组件/几何求解/完整视频系统"的实现版，而是一个已经跑通并被测试保护的 **8 组件 AI 动画素材垂直闭环**。

应该把当前项目基线定义为：

- 两种数据前端统一到 `SnapshotLog`。
- `Manifest` 编译成无坐标的 `StageIR`。
- 8 个内置组件覆盖数组、指针、源码、旁白和基础 cartesian plot。
- layout 产出逐帧 `LayoutResult[]`，但仍是规则布局，不是 solver。
- renderer 可输出 Canvas PNG 帧和 Lottie DrawOp 子集。
- orchestrator/CLI 可完成生成、校验、诊断回喂和文件落盘。

这已经是可交付的架构切片。第三轮不应把"未做 15 个组件"理解为失败，而应明确：**8 个内置组件是当前稳定产品面；15+/19 个组件属于 DESIGN 远期愿景。**

### 1.1 设计哲学层面的肯定

在进入详细盘点之前，需要承认 Onda 的以下设计直觉在同类项目中是出类拔萃的：

- **LLM 不写坐标、不写帧号、不写时长。** 所有空间决策由布局求解器、组件锚点、清单编译器承担。这直击了 TheoremExplainAgent 式项目的核心痛点。
- **能力隔离物理强制：** 逻辑沙箱无绘图 API，清单层无自由计算；几何沙箱属于远期愿景，当前尚未落地。
- **自由度放在计算层，确定性和结构性放在视觉层。** LLM 写它最擅长的东西（算法代码、几何关系、内容清单），系统做它最擅长的事情（确定性渲染、布局、取景）。
- **cell ID + FLIP 身份追踪：** 给每个值一个稳定 cell ID，让交换操作变成"位移"而非"替换"，这是动画工具中的一流想法。

### 1.2 设计与实现之间的鸿沟（总体结论）

`DESIGN.md` 作为愿景文档质量很高，但以下能力在当前代码中**完全不存在**，却被 DESIGN 用大量篇幅描述：

| DESIGN 章节 | 描述的能力 | 实际状态 |
|-------------|-----------|---------|
| 3.2 几何构造引擎 | 构造式几何作图、约束求解、退化检查回喂、预制件库 | `packages/geometry/` 目录未创建，零行代码 |
| 3.3 逐步构建通道 | `add_item` / `set_emphasis` / `add_scene` / `commit` 多 tool 分步调用 | 仅有整批 `generate_onda_program` tool（代码名 `ondaGenerationTool`），零个逐步 tool |
| 3.4 SpaceAdapter | 测量-排布两遍协议、3D camera-fit | 接口存在于 contracts 但无人实现、无人调用 |
| 3.2 采样策略 | 5 种策略（on_write / every_nth / on_external_loop / on_event / adaptive） | 实际只有 2 种（on_write / every_nth），其余 3 种当 on_write 处理 |
| 3.5 组件自描述包 | `nodes/matrix-heatmap/{schema.json, adapter.ts, card.md, examples/}` | 所有 8 个组件全在单个 `builtin.ts` 文件中，无任何自描述包结构 |

---

## 2. 已落实且应稳定保留的可交付架构

这些能力已经有代码、测试和端到端示例支撑。除非写迁移计划，不应轻易推翻。

### 2.1 端口契约与模块边界

**状态：稳定基线。**

已落实：

- `packages/contracts/src/index.ts` 是跨模块类型来源。
- 核心数据端口已稳定存在：`SnapshotLog`、`Manifest`、`StageIR`、`ComponentDefinition`、`LayoutResult`、`RenderResult`。
- 模块依赖方向基本清楚：contracts -> interpreter/manifest/components/layout/renderer/orchestrator/cli。

应保留：

- renderer 不回推数据。
- layout 不渲染。
- manifest 不写坐标。
- component 只渲染给定 rect，不决定自己放哪。

需要注意：

- `SpaceAdapter` 和 `GeometrySpec` 虽在 contracts 里，但当前不是已交付能力，见 §4.1。
- `RWOp`（instrument.ts 的核心输出类型）定义在 `interpreter/src/rwop.ts`，**不在 contracts 里**。任何想消费低层读写事件的模块都必须依赖 interpreter 包。见 §4.9。
- `Record<string, unknown>` 在 `config`、`style`、`args` 处泛滥，类型安全在模块边界丢失。短期可接受，但随着组件数量增加会成为 bug 重灾区。

### 2.2 双数据前端：trace 与 emit

**状态：稳定基线。**

已落实：

- trace 前端：`algorithm.js + watch` 通过 js-interpreter 追踪。
- emit 前端：`emitJs` 通过 `viz` API 显式产出 `SnapshotLog`。
- 两者下游统一，不需要 manifest/layout/renderer 区分来源。
- emit 默认禁用，CLI 和 orchestrator 必须显式 `allowEmit` / `--allow-emit`。

测试保护：

- `trace.test.ts`
- `instrument.test.ts`
- `emit.test.ts`
- orchestrator emit/trace 端到端测试

应保留：

- `SnapshotLog` 作为唯一数据中间层。
- trace 适合算法逐步解释，emit 适合 js-interpreter 支持不了的数值/库场景。

已知限制：

- `instrument.ts` L26：`MAX_STEPS = 100_000` 硬编码，没有提供配置入口。
- emit 的 `node:vm` 不是安全沙箱，但默认禁用 + 需显式 allowEmit 已收住基本风险。

### 2.3 Cell ID 身份追踪与 FLIP

**状态：稳定核心资产。**

已落实：

- `by_value`：cell id 随值移动。
- `by_index`：cell id 固定槽位。
- `instrument.ts` 的 `pendingWrite` 跨语句桥接（temp 变量 swap 归并到同一 stmt）。
- swap/compare 事件提升。
- Canvas renderer 基于 `cellId` 做 FLIP。
- Lottie 也按 `cellId` 聚合 rect/text track。

应保留：

- 动画连续性的基础是 cell id，不是值或下标。
- 新组件只要需要"同一对象移动"，应优先暴露稳定 `cellId`。

已知限制：

- FLIP 当前只做位移插值（rect/text），不做形态插值。DESIGN 许诺的 `morph` 动词无对应实现。
- `interpolateOp` 不处理 `line` / `path`，意味着曲线/坐标轴在补间中是静止的。

### 2.4 Manifest -> StageIR

**状态：稳定基线。**

已落实：

- `Manifest.items` 编译成 `StageNode`。
- `role` 编译成 `layoutRole` 和 `anchorTo`。
- `bind: "snapshot.x"` 编译成 `channel`。
- `spaces` / `space` 被校验并透传。
- `script` 支持 `at` / `on`。

测试保护：

- `compiler.test.ts`
- orchestrator 端到端校验

应保留：

- LLM 不写坐标、不写帧号。
- Manifest 是模型可见边界。

已知限制：

- 编译规则与布局逻辑边界不够清晰：例如 DESIGN 描述的"subject + companion → 左右双栏"是在 layout 模块里硬编码的（`layout.ts` L51-61），而不是 manifest 编译出某种版式类型让 layout 执行。

### 2.5 当前 8 个内置组件

**状态：当前稳定产品面，不是临时缺口。**

实际注册组件：

1. `trace/Array1D`
2. `trace/Array2D`
3. `trace/Pointer`
4. `source-listing`
5. `narrator`
6. `plot/Curve`
7. `plot/Trajectory`
8. `plot/Point`

这 8 个组件对应 `componentCards`，也被 examples 和测试覆盖。DESIGN 中的 Matrix、Graph、Formula、VectorField、GeometryView 等属于远期组件规划，不应进入近期默认任务队列。

应保留：

- 短期围绕这 8 个组件提升质量，不扩组件数量。
- 新增组件前必须先说明它填补哪个 example 或算法类别的硬缺口。

#### 2.5.1 实战覆盖率分层（重要补充）

"8 个组件被测试覆盖" 的表述过于扁平，实际曝光度差异巨大：

| 组件 | 出现于 example | 出现于测试 | 实战状态 |
|------|---------------|-----------|---------|
| `trace/Array1D` | bubble-sort | ✅ 单测 + 端到端 | **真实验证** |
| `trace/Pointer` | bubble-sort | ✅ 单测 + 端到端 | **真实验证** |
| `narrator` | 全部 3 个 | ✅ 单测 + 端到端 | **真实验证** |
| `plot/Trajectory` | gradient-descent, emit-newton-sqrt | ✅ 单测 + 端到端 | **真实验证** |
| `source-listing` | **零个 example** | ✅ 仅单测 | **仅单测** |
| `trace/Array2D` | **零个 example** | ✅ 仅单测 | **仅单测** |
| `plot/Curve` | **零个 example** | ✅ 仅单测 | **仅单测** |
| `plot/Point` | **零个 example** | ✅ 仅单测 | **仅单测** |

**结论**：应将表述从"8 组件产品面"改为"**4 个端到端验证 + 4 个仅单测覆盖**"。在 R3 之后可为 `source-listing` / `Array2D` 至少各补一个端到端 example，但这不应进入 solver 第一批。

### 2.6 Canvas renderer

**状态：稳定可交付后端。**

已落实：

- PNG 帧输出。
- cell FLIP。
- layout 插值。
- `easeOutCubic` 默认 easing，支持 `linear`、`easeInOutCubic` 和自定义函数。
- beat/timeline 使用线性时间，视觉 easing 不改变叙事时间。
- At/On timeline 驱动 narrator 文本。

测试保护：

- `canvas.test.ts` 覆盖 FLIP、easing、layout interpolation、space 传递、timeline beat、On(event)、trajectory head。

应保留：

- Canvas 是当前最可信渲染路径。
- 后续 solver 改造必须用 Canvas tests 保护视觉连续性。

### 2.7 Lottie DrawOp 子集输出

**状态：可交付子集，不是完整 Lottie 系统。**

已落实：

- `renderLottie()` 接收 `LayoutResult | LayoutResult[]`。
- 输出 `rect`、`text`、`line`、简单 `path` layer。
- 保留 `keyframeParams`：`cellPositions`、`rectTracks`、`textTracks`、`lineTracks`、`pathTracks`、`unsupportedPaths`。

测试保护：

- `lottie.test.ts`

应保留：

- Lottie 当前定位是"覆盖 Onda DrawOp 子集的素材后端"，不是 AE/Bodymovin 完整实现。

### 2.8 Orchestrator 与 CLI 闭环

**状态：稳定可交付编排层。**

已落实：

- `validateGeneration()`：shape -> trace/emit -> manifest -> registry/channel -> layout。
- `generateProgram()`：可注入 LLM client + 诊断回喂重试。
- `renderGeneration()` / `renderValidatedGeneration()`：内存渲染。
- CLI 支持 `onda run` 和 `onda generate`。
- 输出：snapshot、stage、layout、layout_results、lottie、render_result、PNG frames、可选 mp4。

测试保护：

- `orchestrator.test.ts`
- `pipeline.test.ts`
- `examples.test.ts`

应保留：

- orchestrator 不写文件、不持有 provider 凭据。
- CLI 做文件系统和 provider adapter 编排。

### 2.9 三个 example smoke

**状态：稳定回归基线。**

已落实：

- `examples/bubble-sort`
- `examples/gradient-descent`
- `examples/emit-newton-sqrt`

它们分别覆盖：

- 离散 cell 身份与 pointer/narrator。
- 连续数值轨迹与 cartesian2d。
- emit 模式与显式 `viz` API。

应保留：

- 后续任何 layout/renderer/orchestrator 改动必须保持三个 example smoke 通过。

#### 2.9.1 示例文件结构不一致（重要补充）

| 示例 | 结构 | 可运行方式 |
|------|------|-----------|
| `bubble-sort` | `algorithm.js` + `watch.json` + `manifest.json` | `onda run` ✅ |
| `gradient-descent` | `algorithm.js` + `watch.json` + `manifest.json` | `onda run` ✅ |
| `emit-newton-sqrt` | **仅 `program.json`**（LLM 产出格式，含嵌入的 emitJs） | `onda run` ❌，当前通过 orchestrator API / example smoke 测试渲染 |

`emit-newton-sqrt` 无法用 `onda run` 直接运行，与其他两个示例的 CLI 调用路径不同。当前测试路径是直接读取 `program.json` 后调用 `renderGeneration(program, { allowEmit: true })`。这是一个不应被忽略的实现细节；如果需要 CLI 对齐，应新增 program 输入命令或转换示例结构。

---

## 3. 非完整但已有体系的能力

这些不是临时代码，已经形成方向，但不能在文档中描述成完整实现。

### 3.1 Layout：候选式 solver skeleton，仍非通用约束求解器

**状态：已形成第一版候选/评分/诊断管线，下一轮继续扩主路径候选与分组语义。**

已落实：

- `layoutStage()` 内部已拆成问题构建、候选生成、评分、选择、anchored 放置和公共诊断。
- `layoutStageSequence()` 已接入 CLI/orchestrator，上一帧 `candidateKind` 参与 `layout_switch` warning/penalty；但该信号目前只参与 layout 诊断/评分，renderer 尚未消费它做 cut/fade。
- companion 左栏、subject 主区、comparison 并排、多 subject grid、overlay 底栏仍保留为兼容基线。
- `StageNode.target` 已进入 contracts，compiler 不再丢 companion/comparison target；layout 已按 target 构建 subject/comparison/companion 组。
- single subject、companion、comparison、多 subject 已有基础备选候选，并输出 `too_many_subjects` warning。
- indicator/annotation 已有 top/right/bottom/left + 第二圈候选，按越界、overlap、距离与上一帧方向粘滞评分。
- out-of-canvas / overlap / too_dense / anchor_missing / comparison_* / layout_switch / too_many_subjects 诊断。

非完整点：

- `single-subject`、`subject-with-companion`、`comparison-row` 虽已有备选，但仍缺少足够覆盖真实复杂场景的真竞品候选。
- `measure()` 已参与评分和 dense 诊断，但尚未系统性参与 companion/overlay/grid 的空间分配。
- anchored 已进入候选评分，但选中候选后仍会重跑一遍放置与公共诊断，且 `candidate.score.diagnostics` 未被复用，存在冗余和维护风险。
- anchored 已有方向粘滞，但 renderer 仍可能对翻面后的 rect 做线性插值，需要 cut/fade 或方向感知过渡策略。
- `grid_cell_too_small` / `annotation_far` 仍是 reserved-but-no-producer，当前事实文档不得把它们列为已实现诊断。
- **没有使用 DESIGN 声称的 Yoga / Cassowary。** 当前纯手写坐标计算，对复杂布局（嵌套、弹性伸缩）没有支撑。

结论：

- 这是下一轮 layout 迭代的主战场。
- 不应同时扩组件、做几何引擎、做预览服务。

### 3.2 `measure()` 协议

**状态：接口存在，已进入评分，但尚未充分进入空间分配。**

已落实：

- `SizeRequest` 有 `w/h/grow/aspect`。
- `Array1D`、`Array2D` 实现了 `measure()`。
- layout 会调用并产生 dense warning。
- layout scoring 会使用 `w/h/aspect` 计算候选得分，且对非法/缺失请求做默认值防护。

非完整点：

- 大多数组件没有 `measure()`（当前只有 Array1D / Array2D 明确实现，约 6/8 builtin 仍缺）。
- `measure()` 尚未系统性参与 companion、overlay、grid 列数和 anchored 尺寸分配。
- 没有 `minW/minH/preferredW/preferredH` 的明确语义。

结论：

- `measure()` 应先进入 solver 评分，而不是马上扩展成复杂 flexbox 协议。

### 3.3 Cartesian space helper

**状态：半成体系，已从组件私有逻辑收口，但还不是 SpaceAdapter。**

已落实：

- `packages/components/src/space.ts`
- `projectPoint()`
- `axisOps()`
- `rangeStyle()`
- plot 组件使用共享 helper。

非完整点：

- 没有 `frame()`。
- 没有统一 `anchor()`。
- layout 不通过 adapter 获取空间测量。
- 3D、polar、geometry2d 不存在。

结论：

- 这是正确收口方向。
- 不应在 R3 第一批实现完整 SpaceAdapter。

### 3.4 Timeline `On(event)`

**状态：可用但诊断不完整。**

已落实：

- manifest 编译保留 `{ kind: "on", event }`。
- Canvas/Lottie renderer 会查找首次命中的 snapshot event 并映射到 beat。
- 支持 `event` 与 `scope.event` 两种匹配。

非完整点：

- 如果事件未命中，当前 renderer 静默跳过。
- `compileTimeline()` 的 `beatStart` 对 on 仍只是 fallback 字段。
- layout 不知道 timeline visibility。

结论：

- `On(event)` 是已有能力，不是空想。
- 但未命中 warning 应列为小型 polish，不应混入 solver 第一批。

### 3.5 Lottie 后端

**状态：DrawOp 子集后端，非完整成片后端。**

已落实：

- rect/text/line/simple path layer。
- 逐帧 layout。
- narrator timeline text。
- unsupported path 摘要。

非完整点：

- `FRAME_STEP = 15` 硬编码。
- path 只支持简单 `M/L/Z`。
- 颜色只支持 3/6 位 hex，非法颜色回退白色。
- text layer 不和 parent rect 建立真正父子 transform。
- 不做复杂 path morph。

结论：

- 可交付描述应写成"Lottie DrawOp 子集输出"，不是"完整 Lottie/AE 后端"。

### 3.6 Orchestrator 上下文选择

**状态：硬编码卡片 + examples，非检索系统。**

已落实：

- 8 个 `componentCards`。
- 3 个 `goldenExamples`。
- 中英文 token/alias + 概念扩展。

非完整点：

- 没有 card.md 文件体系。
- 没有 embedding/RAG。
- 没有组件包自描述目录。
- `expandConcepts` 规则覆盖窄（只处理了 sort/matrix/gradient/numeric/code），新增领域需改源码。
- 上下文选择命中概念时会裁剪 cards；无命中时回退全量。随着组件库扩大，硬编码 alias + 全量 fallback 仍会与 DESIGN 的"上下文成本不随库规模增长"承诺产生冲突。

结论：

- 当前能力足够支撑 8 组件闭环。
- 不应把 card.md/embedding 放进 solver 之前。

### 3.7 Emit 安全边界

**状态：本地可信执行方案，不是安全沙箱。**

已落实：

- `node:vm` + timeout + maxSnapshots。
- 默认禁用 emit。
- 混用 trace/emit 会被拒绝。

非完整点：

- `node:vm` 不是安全沙箱。
- 没有 worker_threads / 子进程隔离。
- 没有内存/CPU 资源隔离。

结论：

- 当前可用于本地可信生成。
- 面向开放平台前必须重新设计执行隔离。

### 3.8 Renderer 内部代码重复（新增）

**状态：技术债，需提取共享模块。**

`lottie.ts` 与 `canvas.ts` 各自实现了**完全相同**的以下逻辑（约 100 行重复代码）：

```
resolveTimeline()     — lottie.ts L382-394 ≈ canvas.ts L275-292
snapshotBeatsFor()    — lottie.ts L376-380 ≈ canvas.ts L269-273
eventMatches()        — lottie.ts L396-398 ≈ canvas.ts L294-296
narratorTextFor()     — lottie.ts L400-410 ≈ canvas.ts L324-334
actionText()          — lottie.ts L412-415 ≈ canvas.ts L336-339
readNodeData()        — lottie.ts L333-338 ≈ canvas.ts L215-226
layoutForFrame()      — lottie.ts L340-342 ≈ canvas.ts L228-230
```

**这不是"设计选择"，这是复制粘贴**。任何一个函数的 bug fix 都需要改两个文件。应将上述逻辑提取到共享模块（如 `packages/renderer/src/timeline.ts`）。

建议：在 R3 solver 完成后（避免与大面积重构混改）的小批次中处理。

### 3.9 Comparison 语义被过度描述（新增）

**状态：当前仅是多节点横排，语义约束全部缺失。**

审计 §3.1 说 layout 支持"comparison 并排"，但实际代码中 comparison 只是走 `layoutColumns`（与任意多节点相同的简单横排）。缺失：

- **只有等列布局，没有比较语义校验。** 当前 `layoutColumns()` 会给 subject/comparison 分配等宽等高列，但这只是几何排布，不代表可比较性成立。
- **没有 consumes/space 兼容校验。** 一个 cartesian2d 的 Trajectory 和一个 pixel 的 Array1D 可以被放在"比较"关系里而不报错。
- **没有数量上限诊断。** 10 个对象放 comparison 里不会产生 warning。
- **comparison 与 companion 在 `parseRole` 中都不处理 `anchorTo`，但实际上 comparison 应该并排等大（部分逻辑在 `layoutContentNodes` 的 comparison 分支）。**

结论：在文档中应将 comparison 描述为"等列排布基本存在，语义约束待实现"。

### 3.10 Lottie 时间模型硬编码（新增）

**状态：素材节奏限制，需配置化。**

`renderLottie` 使用 `FRAME_STEP = 15`，并返回 `durationMs: snapshots.length * 500`。这表示 Lottie 端固定按 30fps 下每个 snapshot 0.5s 处理。它不接收 Canvas 的 `interpolationFrames`，所以不能把问题归因于 Canvas 插值帧数；真正的问题是 Lottie 的 keyframe spacing / duration 不可配置。

建议：在 renderer polish 小批次中让 Lottie timing 可配置，并让 `durationMs` 从同一 timing 配置推导。

---

## 4. 临时、历史或需要归档说明的策略

这些内容容易误导后续开发，需要单独标注。

### 4.1 Dormant contracts：`SpaceAdapter` 与 `GeometrySpec`

**状态：契约中存在，但实现中无人调用。**

代码验证：`codegraph_callers` 对 `SpaceAdapter` 返回零个调用者。

风险：

- 新贡献者会以为 SpaceAdapter/GeometrySpec 已经是当前架构的一部分。
- 后续实现可能被迫兼容一个未验证过的旧接口。

建议：

- 短期不删除，避免大范围契约 churn。
- 在 `ARCHITECTURE.md` 和 contracts 注释中明确 `@experimental / dormant`。
- 真正实现前重新设计接口，不把当前接口视作冻结 API。

### 4.2 `DESIGN.md` 是愿景文档，不是事实文档

**状态：需要加醒目标注。**

风险：

- DESIGN 中提到几何构造、15+/19 组件、逐步构建 tool、Yoga/flexbox、card.md 检索、3D 等远期内容。
- 当前实现并不具备这些能力。
- DESIGN 六、七、八、九等章节混写了已有实现和蓝图，对第一次读的人严重误导。

建议：

- 在 `DESIGN.md` 顶部添加免责声明：当前事实以 `ARCHITECTURE.md`、Round 文档和代码为准。
- 不从 DESIGN 直接抽任务，除非先写执行级 spec。
- 建议在 DESIGN 开头加一个按章节标注 ✅/🟡/🔶 状态的总览表。

### 4.3 `spec/` 是 MVP 历史规格 — 各文件逐项过期清单（补充详细）

**状态：需要归档或标注版本。**

`spec/README.md` 仍说 MVP 不实现 On(event)、PNG 序列、真实 JS 解释器等，但当前代码已全部超过这些限制。**所有 7 个文件全部是 MVP 时代的描述**，与当前代码严重脱节：

| 文件 | 过期描述 | 当前事实 |
|------|---------|---------|
| `spec/README.md` | "MVP 不实现 On(event)、PNG 序列、真实 JS 解释器" | 全部已实现 |
| `spec/interpreter.md` | "MVP 只覆盖 JS-Interpreter ES5" | 已有 emit 前端支持 full ES |
| `spec/manifest.md` | "MVP 只创建一个 pixel space" | 已支持 cartesian2d space + 多空间 |
| `spec/renderer.md` | 可能未提 FLIP/easing/Lottie | 全部已实现 |
| `spec/components.md` | 可能只列了 MVP 组件 | 现有 8 组件 |
| `spec/layout.md` | 可能只有基础规则 | 已有 comparison/grid/anchored/diagnose |
| `spec/cli.md` | 没有 `onda generate` 命令 | 已有完整 generate 管线 |

建议：

- **每个 spec 文件顶部加声明**："⚠️ MVP 历史规格。当前模块状态见 `ARCHITECTURE.md` 和 `IMPLEMENTATION_STATUS_AUDIT.md`。"
- 或者将整个 `spec/` 移动到 `spec/mvp-archive/`，新建 `spec/current/` 按模块更新。
- 后续如继续保留 spec，应选择**更新 spec 使其成为 current**，而不只是加标签。

### 4.4 `ops.json` fallback

**状态：早期 fixture 兼容路径。**

已存在：

- CLI `readSnapshots()` 先读 `algorithm.js`，找不到时读 `ops.json` 并走 `trace(ops, watch)`。
- `examples/bubble-sort/ops.json` 仍存在。

风险：

- 容易让人误以为 ops JSON 是长期模型输入面。

建议：

- 保留作低层测试/调试入口。
- 文档中明确用户主入口是 `algorithm.js + watch` 或 `program.json` emit。

### 4.5 Provider adapter 与外部模型评审

**状态：工程辅助，不是核心架构。**

已落实：

- CLI OpenAI Responses adapter。
- `@onda/llm-claude` adapter（packages/llm-claude/ 含 client.ts、prompt.ts 及测试）。
- 外部模型评审依赖本地 Codex skill / OpenCode 环境，不在 repo 运行时内。

风险：

- 把外部模型评审流程误当作 Onda runtime 能力。

建议：

- 保留为开发流程。
- 不在 ARCHITECTURE 中写成产品能力。

### 4.6 `ROUND3_SOLVER_DEVELOPMENT_PLAN.md`

**状态：已与本文交叉对齐。**

原风险：

- 它是在本次盘点前写出的 solver 计划，可能过早把任务堆起来。

当前状态：

- 已与本文交叉审阅，Round3 范围已收缩为"文档事实清理 + solver 第一批骨架"。该计划的方向性设计（候选式 solver、measure 进入评分、逐帧粘滞惩罚、四方向 anchored）正确，但 Phase 0 文档任务应以本文为准，Phase 1-6 实现顺序不变。

### 4.7 `runs/` 目录手动调试产物堆积（新增）

**状态：REPL 驱动开发的痕迹，需清理或归档。**

当前 `runs/` 下有多个子目录，全部为 git-untracked 的本地运行产物。本地复核时包括：

```
bubble-sort
bubble-sort-a1
bubble-sort-after-points
bubble-sort-audit-check
bubble-sort-bc-check
bubble-sort-bc-final
bubble-sort-clock-final
bubble-sort-js
bubble-sort-numeric-slice-check
bubble-sort-review-fix
gradient-descent-audit-check
gradient-descent-check
gradient-descent-final
```

这是手工 REPL 驱动开发模式的痕迹。风险：

- 无法快速定位哪个是最新一次成功运行。
- 新人看到这些目录会困惑。

建议：

- 本批采用非破坏策略：加 `runs/.gitignore` 排除所有子目录，保留 `runs/` 目录骨架，不删除本地调试产物。
- 如后续要整理历史产物，再单独选择保留最新/最代表的一次运行并删除其余。
- 文档明确 `onda run examples/bubble-sort --out runs/bubble-sort` 是标准运行方式。

### 4.8 `@onda/llm-claude` 包未被审计提及（新增）

**状态：已存在但首版审计遗漏。**

`packages/llm-claude/` 包含：
- `src/client.ts` — Claude Onda client adapter
- `src/prompt.ts` — prompt 构建逻辑
- `src/client.test.ts` / `src/prompt.test.ts` — 测试

它应在审计中被列为"工程辅助"或"已落实的 provider adapter"。当前只在 §4.5 提了"CLI OpenAI adapter"，完全未提及 claude adapter 的存在。

建议：在 §2.8（Orchestrator 与 CLI 闭环）或 §4.5 中补充提及。

### 4.9 `RWOp` 类型不在 contracts 中（新增）

**状态：跨模块核心类型未在契约层定义。**

`RWOp`（读写操作类型）是 `instrument.ts` 产出的低层数据的核心类型，定义在 `interpreter/src/rwop.ts`。这意味着任何想直接消费低层读写事件的模块都必须依赖 interpreter 包——违背了"contracts 是跨模块类型唯一来源"的原则。

当前影响不大（因为只有 `trace.ts` 消费 `RWOp`），但如果未来想在其他模块中做基于 RWOp 的分析（如 MoVer 式运动验证），要么依赖 interpreter，要么复制类型。

建议：

- 短期不移入 contracts（减少 churn）。
- 在 contracts 注释中标注 `RWOp` 是 interpreter 内部类型，外部模块如需消费应通过 `SnapshotLog` 接口。

### 4.10 采样策略名存实亡（新增）

**状态：类型系统宣称 5 种策略，实际仅 2 种可区分。**

`contracts/src/index.ts` 定义了 5 种策略：

```typescript
type SamplingStrategy = "on_write" | "every_nth" | "on_external_loop" | "on_event" | "adaptive";
```

但 `trace.ts` 的实际采样逻辑：

```typescript
function shouldEmitSample(watch, sampledStatements, isLastStatement) {
  if (watch.sampling.strategy !== "every_nth") return true;
  const n = Math.max(1, watch.sampling.n ?? 1);
  return sampledStatements % n === 0 || isLastStatement;
}
```

即：`on_write` → 每条语句都吐帧。`every_nth` → 每 N 条吐一帧。其余三种（`on_external_loop` / `on_event` / `adaptive`）全当 `on_write` 处理 —— 这在生成 schema（`ondaGenerationSchema`）里仍然作为合法值被接受，LLM 选它们不会报错，但行为与 `on_write` 完全相同。

建议：

- 在 contracts/schema 中对这三种策略加 `@unimplemented` 注释。
- 或在 schema 的 `description` 中注明只有 `on_write` 和 `every_nth` 当前可用。
- 不应在 R3 补采样策略（与 solver 无关），适合放在后续数据层 polish 批次。

### 4.11 `RenderBackend` 接口 dormant（新增）

**状态：契约中存在，但当前 renderer 没有实现该抽象。**

当前实际后端入口是：

- `renderLottie()`
- `renderPngFrames()`

`RenderBackend` 在 contracts 中没有实现者或调用者。风险与 `SpaceAdapter` 类似：新贡献者可能误以为当前存在统一后端插件层。

建议：

- 短期保留接口但标记 dormant，避免误导。
- 不在 R3 solver 批次中重构 renderer 后端抽象。
- 若未来要增加后端插件层，应重新设计 `emit()` 输入，而不是默认沿用当前占位接口。

---

## 5. 建议的范围收缩

为了避免任务堆积，建议近期只保留三条主线。

### 主线 A：事实文档清理

目标：

- 让文档不再夸大当前实现。
- 把愿景、历史 MVP、当前事实分开。

最小任务：

- 更新 `DESIGN.md` 顶部免责声明 + 按章节标注 ✅/🟡/🔶 状态总览表。
- 更新 `ARCHITECTURE.md` 中 Round2 后的真实状态。
- 新增 `ROUND3_LAYOUT_SOLVER_CONTRACT.md`，先冻结 solver 第一批接口和契约限制，再进入源码实现。
- 更新 `spec/` 下全部 7 个文件，加"MVP 历史规格"声明标头（或整包迁移到 `spec/mvp-archive/`）。
- 在 contracts 对 dormant `SpaceAdapter` / `GeometrySpec` / `RenderBackend` / 未实现采样策略加注释。
- 将 8 组件实战覆盖率分层写进 `ARCHITECTURE.md`（区分 4 个端到端验证 vs 4 个仅单测）。
- `runs/` 清理或加 .gitignore。

### 主线 B：Layout solver 第一批

目标：

- 只解决当前最大结构缺口。

范围：

- `layoutStage()` 外部签名不变。
- 内部拆出候选/评分骨架。
- `measure()` 进入评分。
- comparison 增加语义诊断（等大 + consumes/space 兼容校验 + 数量上限）。
- anchored 四方向贪心。
- 逐帧候选粘滞惩罚。
- 不做 SpaceAdapter。
- 不扩组件。

执行依据：`ROUND3_SOLVER_DEVELOPMENT_PLAN.md`（已与本文交叉对齐）。

### 主线 C：小型 polish

目标：

- 修补已经明确的低风险缺口。

候选项：

- `On(event)` 未命中 warning。
- Lottie `FRAME_STEP` 可配置。
- Lottie timing / `durationMs` 从配置推导。
- 提取 `lottie.ts` / `canvas.ts` 共享 timeline 逻辑。
- renderer fuzz/边界测试。

这些应在 solver 第一批后再做，避免混改。

---

## 6. 暂不进入近期任务队列的内容

以下内容不应在当前阶段继续堆任务：

- 新增到 15+/19 个组件。
- Geometry engine。
- 完整 SpaceAdapter。
- 3D/Three.js。
- card.md/embedding 检索。
- 逐步构建 tool 通道。
- 完整 Bodymovin/Lottie path morph。
- 开放平台级 emit 沙箱。
- 预览服务/GUI。
- `spec/` 各模块文件更新为 current spec（当前只加历史声明，不做内容重写）。
- 补全 `on_external_loop` / `on_event` / `adaptive` 采样策略（与 solver 无关，应在后续数据层 polish 批次处理）。
- `source-listing` / `Array2D` / `plot/Curve` / `plot/Point` 的端到端 example（可在 solver 稳定后安排）。

这些不是否定，而是顺序问题：当前 8 组件闭环、layout solver、文档事实边界没有稳定前，不宜继续扩张。

---

## 7. 推荐完成定义

下一步不是"继续加功能"，而是先完成一次基线固化：

### 文档侧

- [ ] 本文审阅通过。
- [ ] `DESIGN.md` 顶部添加免责声明 + 按章节标注 ✅/🟡/🔶 状态总览表。
- [ ] `ARCHITECTURE.md` 与当前代码一致（含 8 组件实战覆盖率分层）。
- [ ] `ROUND3_LAYOUT_SOLVER_CONTRACT.md` 明确 `layoutStage()`、`LayoutResult`、诊断枚举、`SizeRequest`、comparison、anchored 和 `SpaceAdapter` 限制。
- [ ] `spec/` 下全部 7 个文件加"MVP 历史规格"标头（或整包迁移到 `spec/mvp-archive/`）。
- [ ] 在 contracts 对 dormant `SpaceAdapter` / `GeometrySpec` / `RenderBackend` / 未实现采样策略加注释。
- [ ] `RWOp` 的归属在 contracts 注释中说明。

### 代码侧

- [ ] 8 个内置组件的实战覆盖状态被准确描述（4 个端到端验证 + 4 个仅单测）。
- [ ] `SpaceAdapter` / `GeometrySpec` 被标记为 dormant/experimental。
- [ ] Round3 solver 计划根据本文收缩后再执行。
- [ ] `runs/` 清理或加 .gitignore。
- [ ] `pnpm test` 和 `pnpm build` 通过。

### 后续批次（R3 solver 完成后）

- [ ] `On(event)` 未命中 warning。
- [ ] Lottie `FRAME_STEP` 可配置。
- [ ] Lottie timing / `durationMs` 从配置推导。
- [ ] 提取 `lottie.ts` / `canvas.ts` 共享 timeline 逻辑。
- [ ] `source-listing` / `Array2D` 至少各补一个端到端 example。
- [ ] renderer fuzz/边界测试。

---

## 附录：关键类型与模块依赖速查

### 包依赖图（无环）

```
contracts     →  (纯类型，零依赖)
interpreter   →  contracts (+ js-interpreter)
manifest      →  contracts
components    →  contracts
layout        →  contracts, components
renderer      →  contracts, components (+ @napi-rs/canvas)
orchestrator  →  contracts, interpreter, manifest, components, layout
llm-claude    →  orchestrator
cli           →  编排以上全部
```

### 测试文件清单（15 个测试文件）

```
packages/interpreter/src/instrument.test.ts
packages/interpreter/src/trace.test.ts
packages/interpreter/src/emit.test.ts
packages/manifest/src/compiler.test.ts
packages/components/src/builtin.test.ts
packages/components/src/space.test.ts
packages/layout/src/layout.test.ts
packages/renderer/src/canvas.test.ts
packages/renderer/src/lottie.test.ts
packages/orchestrator/src/orchestrator.test.ts
packages/llm-claude/src/client.test.ts
packages/llm-claude/src/prompt.test.ts
packages/cli/src/openai.test.ts
packages/cli/src/pipeline.test.ts
packages/cli/src/examples.test.ts
```

### 核心数据流（实线 = 已实现）

```
代码+watch ─interpreter─▶ SnapshotLog ─┐
                                        ├─▶ renderer ─┬─▶ Lottie JSON
Manifest ─manifest─▶ StageIR ─layout─▶ LayoutResult[]─┘            └─▶ PNG 帧 ─(cli)─▶ mp4
                        ▲                  ▲
                        └─ components (Registry) ─┘
```
