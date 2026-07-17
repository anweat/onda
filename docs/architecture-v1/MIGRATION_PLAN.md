# Onda Architecture V1 迁移计划

> 状态：Proposed，等待人工审阅。
>
> 目标架构见 `TARGET_ARCHITECTURE.md`，测试门禁见 `TEST_STRATEGY.md`。

## 1. 迁移策略

采用完整骨架优先、短分支、独立 worktree、契约优先、增量切换：

```text
round5 baseline
    |
    v
arch-v1 integration
    |-- contracts-v1
    |-- program-artifact-v1
    |-- layout-plan-ir
    |-- render-plan
    |-- component-descriptors
    `-- remove-legacy-paths
```

集成分支只合并已经通过完整门禁、可独立回滚的切片。任何 Agent 不得直接在集成分支开展大规模实现。骨架可以先包含受控 TODO，但每个 TODO 必须绑定路线编号、目标测试和关闭 Phase。

## 2. 启动前置条件

- [ ] 审阅并接受三份 Architecture V1 文档。
- [ ] 决定 `LAYOUT_AUDIT_AND_IMPROVEMENT_PLAN.md` 是否纳入版本控制。
- [ ] 决定 `.understand-anything/` 的跟踪策略，使工作区干净。
- [ ] 给 `e5a6c71` 建立不可移动的 baseline tag。
- [ ] 配置私有 remote，推送 baseline branch/tag。
- [ ] 仓库外隔离环境能以锁定版本完成 frozen install、`pnpm test` 与 `pnpm build`；远端 CI 延后到收口阶段。
- [ ] 建立 Architecture V1 integration branch。

## 3. 分支和 Agent 规则

每个任务：

- 使用独立分支和 worktree；
- 修改不超过 3–5 个主要文件；
- 不与其他任务共享文件所有权；
- 先写或锁定测试，再修改实现；
- 每个提交只做一个逻辑变化；
- 每个提交保持 build/test 通过；
- 推送自己的任务分支，通过 Draft PR 合并；
- 禁止对共享 integration branch force push。
- 分支必须可以单点合并，不依赖另一个尚未合并的工作分支；确需依赖时，先合并上游契约 PR，再从最新 integration 新建后续分支。
- 一个路线项可以由多个连续 PR 完善，但每个 PR 都必须保持结构有效、测试通过且可独立回滚。

路线编号统一使用：

```text
AV1-P<Phase>-T<Task>[-<Slice>]
```

例如：`AV1-P3-T2-grid` 表示 Phase 3、Task 2 的 grid flow 迁移。

每个 PR 描述必须包含：

```markdown
Roadmap: AV1-Px-Ty[-slice]
Completes: 本 PR 完成的具体路线部分
References: 引用的现有接口/规格章节
Interfaces added: 新增接口；无则写 None
Interfaces changed: 变更接口；无则写 None
Legacy/TODO: 新增或关闭的兼容层和 TODO 编号
Tests: 新增及执行的测试
Follow-ups: 后续 PR，不得作为当前 PR 未完成的隐藏依赖
```

PR 未注明路线编号、接口变化和测试时不得合并。

### 3.1 临时实验分支

允许创建临时测试分支验证未知风险，但必须满足：

- 名称使用 `experiment/AV1-<topic>`；
- 不作为其他正式分支的依赖基础；
- 不直接合并未经整理的实验提交；
- 结束时必须形成“采用、拒绝或部分采用”的书面结论；
- 采用时将结论整理成新的正式任务分支/PR；
- 拒绝时保留结论或 ADR，并删除远端和本地实验分支/worktree；
- 每个实验必须有负责人和结束日期，不允许无限悬置。

### 3.2 环境收敛

Architecture V1 当前以仓库外独立环境作为强制验收环境，不以前置 Linux CI 阻断迁移：

- 运行时：Node 22 + pnpm 9.12，版本必须记录并锁定；
- 隔离方式：Conda、独立 Node distribution 或等价包管理器均可，但不得复用全局 pnpm 或工作区现有 `node_modules`；
- 部署验证：在新的临时仓库副本中执行 frozen install、`pnpm test` 与 `pnpm build`；
- PNG golden：由已记录的同一隔离环境生成和比较；环境变化后必须重新人工审阅，不能静默覆盖；
- Linux/远端 CI 与跨平台矩阵延后到 Architecture V1 收口或发布准备，不作为当前 Phase 0/1 前置条件。

Agent 任务模板：

```text
目标：本任务要建立的单一能力。
允许修改：明确文件列表。
禁止修改：相邻模块和行为策略。
保持不变量：输入、输出和失败行为。
验收：具体测试名称与命令。
删除条件：本任务引入 adapter 时必须填写。
路线编号：AV1-Px-Ty[-slice]。
接口引用/新增：逐项列出。
```

## 4. Phase 0：迁移基线与 Characterization

### Task 0.1：冻结行为基线

**内容：** 记录 baseline commit、Node/pnpm 版本、测试数量、示例列表和关键产物。

**验收：**

- [ ] baseline commit 唯一且已推送。
- [ ] 所有当前测试和示例可重复运行。
- [ ] 基线产物不依赖未提交文件。

**验证：** `pnpm test && pnpm build`

**预计文件：** 文档和测试 fixture 配置，S。

### Task 0.2：补迁移所需 characterization fixtures

**内容：** 锁定 SnapshotLog、StageIR、LayoutResult、Canvas/Lottie 关键结果。

**验收：**

- [ ] 至少覆盖 bubble-sort、gradient-descent、dual-array-compare、tiny-overlay、emit-newton-sqrt。
- [ ] fixture 更新需要显式命令，不在普通测试中自动覆盖。
- [ ] 差异能定位到数据、布局、时间或编码层。

**依赖：** Task 0.1。

**预计文件：** CLI example tests、fixture helper、新 fixture，M。

### Task 0.3：搭建完整 Architecture V1 骨架

**内容：** 在不迁移业务逻辑的前提下建立完整模块边界、接口文件、capability 状态和 TODO 路线编号，使目标数据流可以编译并通过最小 contract tests。

**骨架范围：** ProgramArtifact、双模式 ExportRequest/ResolvedExportPlan、stable/experimental contracts、LayoutPlan/LayoutEvaluation、RenderPlan、ComponentDescriptor、backend capability/unsupported 结果。

**验收：**

- [ ] 每个阶段均有输入、输出、错误和 capability 状态。
- [ ] 未实现路径返回明确 unsupported，不返回空成功结果。
- [ ] 每个 TODO 使用 `AV1-TODO-<Phase>-<Topic>`，注明关闭任务和测试。
- [ ] 骨架接口有 producer/consumer 或 capability registry 引用。
- [ ] 不改变当前 pipeline 默认行为。

**依赖：** Task 0.2。

**预计文件：** 应拆成多个独立 PR，每个 PR 3–5 个文件；不得作为一个大提交。

### Checkpoint 0

- [ ] 基线测试全绿。
- [ ] 视觉/结构 fixture 已由人工确认。
- [ ] 后续迁移不允许无理由更新 fixture。
- [ ] 完整骨架可编译，未实现路径均显式 unsupported。
- [ ] 所有 TODO 已映射到路线任务和关闭测试。

## 5. Phase 1：稳定 Contracts 边界并接线骨架

### Task 1.1：拆分 stable 与 experimental contracts

**内容：** 将没有 producer/consumer 的类型移出稳定入口，不修改运行行为。

**候选对象：** `SpaceAdapter`、`GeometrySpec`、`RenderBackend`、无 producer diagnostics。

**验收：**

- [ ] stable 入口的每个导出均能列出 producer 和 consumer。
- [ ] experimental 类型不会被稳定包入口重新导出。
- [ ] 所有消费者仍可编译。

**预计文件：** contracts index、experimental 文件、contracts tests，S/M。

### Task 1.2：定义 V1 Sampling 与 Anchor

**内容：** 增加稳定 Sampling 子集和结构化 AnchorRef；保留 legacy 类型但明确 deprecated。

**验收：**

- [ ] V1 Sampling 只允许 `on_write/every_nth`。
- [ ] 未实现策略返回结构化诊断。
- [ ] AnchorRef 不依赖字符串拆分。
- [ ] 当前 StageIR 行为不变。

**依赖：** Task 1.1。

**预计文件：** contracts、manifest compiler/tests，M。

### Checkpoint 1

- [ ] contracts 公共面已人工审阅。
- [ ] 没有逻辑迁移或视觉变化。
- [ ] `pnpm test && pnpm build` 通过。

## 6. Phase 2：ProgramArtifactV1

### Task 2.1：增加 ProgramArtifactV1、双模式 ExportRequest 和纯 adapter

**内容：** 定义版本化 artifact；增加旧目录/生成结果到 V1 的纯转换函数。

**验收：**

- [ ] 未知版本失败。
- [ ] trace/emit discriminated union 排除冲突字段。
- [ ] adapter 不读写文件、不执行代码。
- [ ] 旧输入转换后保持相同验证结果。
- [ ] default export 使用版本化 policy 解析。
- [ ] explicit export 字段完整、严格验证，不补隐式默认。
- [ ] 两种模式解析到同一 ResolvedExportPlan。

**预计文件：** contracts、CLI artifact module/tests，M。

### Task 2.2：迁移 orchestrator producer

**内容：** validation/generation 以 ProgramArtifactV1 为内部入口，Provider schema 暂可通过 adapter 输出。

**验收：**

- [ ] trace/emit 两种生成模式均产生 V1。
- [ ] 现有诊断回喂语义不变。
- [ ] Provider adapter 不感知 interpreter/layout 细节。

**依赖：** Task 2.1。

**预计文件：** orchestrator schema/validation/runner tests，M。

### Task 2.3：迁移 CLI consumer

**内容：** `runPipeline` 接收 V1；目录协议只在 CLI adapter 中保留。

**验收：**

- [ ] 旧示例目录继续运行。
- [ ] V1 JSON 可以直接运行。
- [ ] 核心 pipeline 不再自行查找 `algorithm.js/ops.json`。
- [ ] `ops.json` fallback 产生 deprecation 信息。

**依赖：** Task 2.2。

**预计文件：** CLI index/artifact/pipeline tests，M。

### Checkpoint 2

- [ ] 所有输入在进入核心 pipeline 前已经是 V1。
- [ ] legacy 目录协议只存在于 CLI 边界。
- [ ] examples 与生成流程通过。

## 7. Phase 3：Layout 内部 IR

### Task 3.1：添加 LayoutPlan/LayoutEvaluation 兼容层

**内容：** 新类型包装现有候选和评估结果，不改变候选生成或评分。

**验收：**

- [ ] 新旧 API 对同一 problem 产生等价结果。
- [ ] 新 IR 不从 `@onda/layout` 公共入口导出。
- [ ] 现有 layout tests 不修改预期即可通过。

**预计文件：** layout plan/evaluate、新测试，M。

### Task 3.2：逐条迁移 flow 到 Box Tree

按以下顺序拆成独立小任务：

1. row；
2. column；
3. grid；
4. companion；
5. comparison/multi-subject；
6. overlay；
7. anchored 保持后处理，但接入统一 evaluation。

每个 flow 的验收：

- [ ] 迁移前后 rects/diagnostics/candidate kind 一致。
- [ ] 当前 fallback 语义被显式保留并测试。
- [ ] 不增加新候选，不修改 measure/score 常量。
- [ ] 删除该 flow 对应的直接 Rect helper。

**依赖：** Task 3.1；各 flow 顺序执行。

**预计文件：** 每个任务 2–4 文件，S/M。

### Task 3.3：统一 evaluation

**内容：** anchored placement、diagnostics 和 score 每个候选只运行一次；选中结果直接转为 LayoutResult。

**验收：**

- [ ] 不再在 score 和 finalize 阶段重复诊断。
- [ ] diagnostics 顺序与内容受测试保护。
- [ ] previous candidate/direction 稳定策略不变。

**依赖：** Task 3.2 全部完成。

### Checkpoint 3

- [ ] Layout 只有 Box Tree 主线。
- [ ] 现有 layout 行为和示例视觉基线不变。
- [ ] 旧 LayoutCandidate/直接 Rect helper 可以进入删除阶段。

## 8. Phase 4：共享 RenderPlan

### Task 4.1：抽取共享 timeline 与 data binding

**内容：** 将 Canvas/Lottie 重复的 `readNodeData()`、`resolveTimeline()` 提取到 renderer 内部模块。

**验收：**

- [ ] 两个 backend 使用同一 timeline 结果。
- [ ] At/On、Narrator、dataSnapshot 语义不变。
- [ ] 原重复实现删除。

**预计文件：** renderer shared module、canvas/lottie tests，M。

### Task 4.2：引入 RenderPlan

**内容：** 在编码前生成共享帧计划；backend 不再解释 StageIR 业务语义。

**验收：**

- [ ] Canvas/Lottie 编码层输入为 RenderPlan。
- [ ] macro layout switch 决策有单一来源。
- [ ] unsupported DrawOp 产生 backend capability diagnostic。
- [ ] 时间常量暂时保持旧值。

**依赖：** Task 4.1。

### Task 4.3：接入 ResolvedExportPlanV1

**内容：** 将 default/explicit export 统一解析，把 frame rate、interpolation、duration、formats、limits 和 unsupported policy 集中化。

**验收：**

- [ ] 缺省配置复现旧输出。
- [ ] Canvas/Lottie/MP4 使用一致时钟。
- [ ] 配置边界有合法性测试。
- [ ] default 和等价 explicit 参数产生相同 RenderPlan。
- [ ] explicit 缺字段/越界直接失败。
- [ ] default policy id 进入产物元数据，保证可复现。

**依赖：** Task 4.2。

### Checkpoint 4

- [ ] 两个 renderer backend 不再重复业务解释。
- [ ] 默认输出保持兼容。
- [ ] 新时间配置通过跨后端测试。

## 9. Phase 5：Component Descriptor

### Task 5.1：为现有组件增加 descriptor

**内容：** descriptor 与现有 ComponentDefinition 并存，先覆盖 8 个 built-in。

**验收：**

- [ ] Registry 可从 descriptor 创建。
- [ ] 组件 cards 可从 descriptor 派生。
- [ ] 组件 id/default style/measure/anchors/render 只有一个事实源。
- [ ] 不新增组件或改变样式。

### Task 5.2：删除手写 context cards 重复字段

**依赖：** Task 5.1。

**验收：**

- [ ] orchestrator context snapshot 保持等价。
- [ ] 每个组件 descriptor 至少关联一个现有 example/test。

### Checkpoint 5

- [ ] 组件实现与 LLM 上下文不存在重复定义。
- [ ] 8 个组件的现有测试和示例通过。

## 10. Phase 6：Legacy 删除

每项删除必须独立提交：

- [ ] 删除 `ops.json` runtime fallback；测试 fixture 不再依赖它。
- [ ] 删除未实现 Sampling strategy 的稳定类型入口。
- [ ] 删除 legacy anchor 字符串解析。
- [ ] 删除旧 LayoutCandidate/ScoredLayoutCandidate。
- [ ] 删除直接 Rect flow helpers。
- [ ] 删除 Canvas/Lottie 重复 timeline/data binding。
- [ ] 删除手写 component card 重复数据。
- [ ] 删除或隔离 dormant contracts。

删除条件：

1. `rg` 无生产调用者；
2. 替代路径有 unit/contract/integration 测试；
3. 完整 CI 和 example smoke 通过；
4. 迁移文档更新；
5. PR 明确列出被删除的兼容承诺。

## 11. Phase 7：收口

- [ ] 将 Architecture V1 状态改为 Accepted。
- [ ] 更新 ARCHITECTURE.md 指向 V1 文档。
- [ ] 将历史 Round/spec 文档标记为 historical 或归档。
- [ ] 完成 integration branch 的最终 review。
- [ ] 合并正式主干并建立 Architecture V1 tag。
- [ ] 删除 integration 和任务分支/worktree。

## 12. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 接口和行为同时变化 | 无法判断回归来源 | 结构迁移与行为优化分开 PR |
| legacy adapter 永久保留 | 新旧架构长期并存 | 每个 adapter 写删除条件和截止 Phase |
| Agent 修改范围重叠 | 合并冲突和语义漂移 | 文件所有权、独立 worktree、短任务 |
| Golden fixture 掩盖 bug | 错误结果被固化 | 首次 fixture 必须人工审阅，更新需说明原因 |
| Layout 等价比较过严 | 浮点噪声阻断迁移 | 使用明确 epsilon，禁止宽泛 snapshot |
| Integration branch 长期分叉 | 合并主干成本升高 | 每个 Checkpoint 合并/同步，限制迁移周期 |
| 文档继续漂移 | Agent 使用过期事实 | V1 文档成为唯一迁移事实源，旧文档加状态标记 |
| 骨架 TODO 变成永久空实现 | 架构看似完整但能力不可用 | TODO 编号、unsupported 行为、关闭 Phase 和测试 |
| 实验分支长期悬置 | 云端分支和结论失控 | 强制结束日期、采用/拒绝结论和远端清理 |
| 默认导出策略漂移 | 相同输入在不同时间产生不同结果 | policy id 版本化，禁止原地修改 |

## 13. 待审阅项

- [ ] 是否接受一个临时 integration branch？
- [ ] 是否要求每个迁移任务独立 PR？
- [ ] 是否保留 legacy 目录输入到 Architecture V1 之后一个版本？
- [ ] Component Descriptor 是否属于本轮必须项？
- [ ] Golden PNG 在当前锁定隔离环境中比较；未来切换 Linux/CI 时采用差异审阅还是重新建立基线？
- [ ] 是否在迁移前先补 ESLint/coverage 工具链？
- [x] 当前不以前置 Linux 为阻断环境，使用仓库外锁定 Node/pnpm 的隔离环境验证可部署性。
- [ ] 默认 export policy 是否采用 `balanced-v1/fast-preview-v1/quality-v1` 三档？
- [ ] 临时实验分支最长生命周期设为多少天？
