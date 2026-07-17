# Onda Architecture V1 总体重构执行路线

> 状态：Execution Draft（2026-07-15）
> 上位规格：`TARGET_ARCHITECTURE.md`
> 迁移约束：`MIGRATION_PLAN.md`
> 验收规则：`TEST_STRATEGY.md`
> 行为基线提交：`e5a6c713cc049e77688299482b4887847fec7c0e`

## 1. 文档目的

本文把三份 Architecture V1 规格转换为可执行的阶段路线。它不改变目标架构，而是明确：

1. 每一阶段要解决的结构问题；
2. 要新增、迁移或删除的接口；
3. 每个接口的 producer、consumer 和依赖方向；
4. 每个增量的验收、回滚和停止条件；
5. 子代理可以并行处理的文件所有权及必须串行的依赖链。

## 2. 当前基线与差距

### 2.1 当前可验证基线

- HEAD 与目标行为基线一致：`e5a6c71`。
- 根测试命令：`pnpm test`。
- 根构建命令：`pnpm build`，实际执行 `pnpm -r build`。
- 当前包依赖顺序：

```text
contracts
  -> components / interpreter / manifest
  -> layout / renderer
  -> orchestrator
  -> llm-claude
  -> cli
```

- 当前工作区已有未跟踪内容：`.understand-anything/`、`LAYOUT_AUDIT_AND_IMPROVEMENT_PLAN.md`、`docs/`。任何实现任务都不得删除、覆盖或顺手整理这些内容。

### 2.2 当前关键耦合

| 区域 | 当前状态 | V1 目标 | 解耦证明 |
|---|---|---|---|
| CLI 输入 | `runPipeline()` 读取目录、解释文件并编排全链路 | CLI adapter 只负责 I/O；核心只接收 `ProgramArtifactV1` | 核心包中无 `algorithm.js/watch.json/ops.json` 路径推断 |
| Orchestrator | validation 同时解析输入、执行 interpreter、compile manifest、layout | producer 生成 V1；执行阶段消费稳定契约 | provider 不导入 interpreter/layout/renderer 细节 |
| Contracts | stable 入口含 dormant 类型和未落地诊断 | stable 只保留真实 producer/consumer；未来类型进 experimental | 每个 stable export 有 producer/consumer 清单 |
| Layout | candidate 直接 Rect、Box Tree、重复 score/finalize 并存 | 私有 `Problem -> Plan -> Evaluation -> Result` 单主线 | 每个候选只 placement/diagnostic/score 一次 |
| Renderer | Canvas/Lottie 分别解释 timeline 和 node data | 私有共享 `RenderPlan` | backend 只编码 plan，不读取 StageIR 业务语义 |
| Components | registry、实现、LLM cards 存在重复事实 | descriptor 是唯一事实源 | registry/cards 均从 descriptor 派生 |
| Export | timing/format 默认值分散在 CLI/renderer | default/explicit 统一解析成 `ResolvedExportPlanV1` | 两种等价输入产生相同 plan |

## 3. 工作决策

在上位规格未另行修订前，执行路线采用以下默认决定：

1. `ProgramArtifactV1` 放在 `@onda/contracts`，不提前增加 `@onda/program` 包。
2. 未来类型通过 `@onda/contracts/experimental` 隔离，stable 入口不得回导。
3. `RenderPlan`、`LayoutProblem`、`LayoutPlan`、`LayoutEvaluation` 都是包内 IR。
4. legacy 目录输入只存在于 CLI 边界，并在 Phase 6 删除。
5. Component Descriptor 属于 V1 必须项。
6. default 输入识别 `balanced-v1`、`fast-preview-v1`、`quality-v1`，但当前只有 `balanced-v1` 有冻结行为；其余返回 `AV1_EXPORT_POLICY_UNSUPPORTED`，policy 行为不可原地修改。
7. explicit 模式的 `durationMs` 必填，字段缺失或越界直接失败。
8. 当前阻断环境为仓库外隔离的 Node 22 + pnpm 9.12；Conda 或等价包管理器均可。前置 Linux CI 不阻断 Phase 0/1。
9. 不在架构迁移 PR 中同时引入 lint、coverage、视觉策略或布局行为优化。

## 4. 总体依赖图与关键路径

```text
P0 基线/characterization/完整骨架
  |
  v
P1 stable/experimental contracts
  |
  v
P2 ProgramArtifactV1 + Export resolver
  |                         \
  v                          v
P3 Layout private IR       P4 Renderer private IR
  |                          |
  +------------+-------------+
               v
          P5 Component Descriptor
               |
               v
          P6 Legacy 删除
               |
               v
          P7 收口/接受
```

必须串行的主链：`P0.1 基线 -> P0.2 characterization -> 人工 fixture 审阅 -> P0.3 设计冻结与完整骨架 -> P1 -> P2`。P2 契约合并后，P3 与 P4 可以按不重叠文件所有权并行；P5 只有在 descriptor 契约和 registry 派生机制串行稳定后，才允许代理仅并行修改互不重叠的 built-in 定义；P6 删除任务必须逐项串行验证。

## 5. 阶段路线、具体目标与期望实现

### Phase 0：冻结行为与建立迁移护栏

目标：证明“重构前是什么”，使后续变化能归因到接口迁移而不是环境、fixture 或视觉策略。

期望实现：

- 记录 commit、环境、测试数量、示例与产物摘要；
- 建立结构化 fixture 生成/比较 helper，普通测试不得自动覆写 golden；
- 覆盖 SnapshotLog、StageIR、LayoutResult、Lottie summary 和关键 PNG；
- 为目标骨架建立 TODO/capability inventory，但不使用空成功实现。

门禁：

- `pnpm test`、`pnpm build` 通过；
- fixture 首次内容由人工审阅；全部 8 个 scenario 的 4 个结构 JSON、PNG sidecar 和 24 张 PNG 均纳入 review gate；
- 每个 skeleton TODO 都含路线号、关闭 Phase、测试和删除条件。

Fixture 生命周期：

- 显式更新使用 `ONDA_UPDATE_ARCH_V1_FIXTURES=1`；任何内容更新必须把对应 fixture 重置为 `pending-manual-review`，不得继承旧的 `reviewed`。
- 普通回归测试允许 pending fixture 继续比较数据，以便 Phase 0 增量保持可测试；但不得据此推进 Phase 1。
- 进入 Phase 1 前必须显式运行 review gate：

```powershell
$env:ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW='1'
pnpm vitest run packages/cli/src/architecture-v1-characterization.test.ts
Remove-Item Env:ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW
```

- review gate 只有在所有 fixture 的 `reviewStatus` 均为 `reviewed` 时通过；首版 fixture 已于 2026-07-15 接受，当前 gate 15/15 通过。任何更新仍会重置 pending 并重新关闭门禁。

#### Phase 0.3：设计冻结与完整骨架

目标：在迁移 producer/consumer 前，建立目标数据流的可编译结构，同时杜绝 dormant stable API 和伪成功实现。

执行 DAG：

1. `CF-1 contract-freeze`：文档整合 -> API/security 只读复审 -> 用户接受 -> Checkpoint CF-A；
2. `CF-2 stable/experimental`：唯一 contracts owner 建立 exports 与 compile-time 边界；
3. `CF-3 diagnostic/capability`：依赖 CF-2，由同一 contracts owner 串行冻结 experimental contract、不变量与 unsupported 形状 -> Checkpoint CF-B；首个真实 runtime consumer 属 CF-B 后的 PROG-2 orchestrator executor；
4. `WatchConfigV1`：先冻结并实现最小 experimental parser；排除无用 legacy 字段；
5. `ManifestV1`：随后冻结并实现最小 experimental parser；扩展/投影按模块所有权门禁，不预埋 dormant stable API；
6. deep-schema checkpoint：旧 V1 parse-equivalence、module-owned import/check/map、projection/FOV ownership 与双审；
7. `PROG-1`：contracts experimental artifact/parser/resolver（最多 4 文件）；
8. `FOUNDATION`：按 `FOUNDATION_PORTS_AND_SECURITY_PLAN.md` 先完成 FND-1/FND-2、FND-3A result amendment、FND-4 窄 renderer seam、FND-FACTS 首批 leaf producers；FND-1/FND-2 可按包并行，FND-FACTS 按 owner 并行；
9. `FND-PORT-PROMOTE + PROG-2R`：leaf experimental subpath export 与 orchestrator 首次 import 同一集成 checkpoint 接线；随后建立唯一纯内存 executor 与 legacy-ops port；V1 emit 在隔离 gate 关闭前保持 unsupported；
10. `PROG-3`：CLI legacy-directory adapter producer（2 文件）；program slices 串行且暂不提升 stable；
11. `PUB-PORT-PROMOTE + PUB-1`：orchestrator internal/unsupported verified handoff/materializer 与 CLI-owned publisher 首次 import 同 checkpoint 接线；用 export-surface/consumer-allowlist guard 约束该技术上可导入的 subpath；publisher 只消费 private trust anchor，完成 produced-only staging、commit、rollback；
12. `PROV-PORT-PROMOTE + PROV-1 + CLI-PROVIDER-1`：`runProviderArtifactV1` 与其 experimental result algebra、显式 `onda generate-v1` 首个 production consumer 同 checkpoint 接线；现有 `generateProgram/maxRetries` 与默认命令不变；
13. PROG-3/PUB/PROV-CLI 合并后，`AV1-P0-T3-layout` private compatibility skeleton 与后续完整 RenderPlan 可按包并行；
14. Checkpoint P0.3-Skeleton：底层端口、layout/renderer 差分、unsupported contract、全量 test/build、所有权表与独立 review；
15. `AV1-P0-T3-descriptor`：先接 registry consumer，再串行接 context consumer；
16. `AV1-P0-T3-skeleton-test`：最小主线 import、unsupported、TODO inventory contract tests。

P0.3 render 切片不创建 dormant `RenderPlan`；完整 private RenderPlan 在 P4 由 planner producer 与两个 backend consumer 同切片接线。

每个骨架切片通常限制 3–5 个主要文件；简单边界 adapter 允许 2 个，禁止一次性横跨所有包。未接线的跨包类型只能进入 `experimental`；只有已有真实 parser/adapter/registry producer 和 consumer 的类型才能从 stable 入口导出。

Phase 0.3 设计冻结至少必须明确：

- `SamplingSpecV1` 的 discriminated union；本文建议 `on_write` 不接受 `n`，`every_nth` 要求有限整数 `n >= 1`，不再保留 `debounce_ms`；
- contract validation 的统一 result/diagnostic shape、稳定错误码和字段 path 表达；
- `resolveExportRequest()` 是否接收 `snapshotCount/canvas` 这类纯上下文，以便 default policy 复现当前 `snapshots.length * 500`；
- 三个 export policy 的完整数值表、默认 formats、limits 和所有合法边界；
- `unsupported: error|report` 的返回结果和部分产物语义；
- ComponentDescriptor 的 input/capability schema。

这些项未写入已审阅的 decision record 前，P1 Sampling、P2 Export、P5 Descriptor 实现代理不得自行选择默认值或错误结构。

### Phase 1：收紧公共 Contracts

目标：让 stable 契约成为真实跨包能力表，而不是未来设想仓库。

期望实现：

- 新增 `experimental` 子路径；
- 为 stable export 建立 producer/consumer 清单和 contract tests；
- 定义 `SamplingStrategyV1 = "on_write" | "every_nth"`；
- 定义结构化 `AnchorRefV1`；legacy string 只在 adapter 中解析；
- 未实现策略通过结构化诊断拒绝。

接口验收：stable 入口新增的每个符号都必须在同一 PR 中有 producer/consumer 或 capability consumer。

### Phase 2：统一顶层输入和导出计划

目标：在所有核心执行发生前，把输入归一化为一个版本化、严格、可复现的 artifact。

期望实现：

- `ProgramArtifactV1` 使用 `version: "1"` 和 trace/emit discriminated union；
- `ExportRequestV1` 支持 default/explicit；
- 纯函数 `resolveExportRequest()` 生成 `ResolvedExportPlanV1`；
- legacy directory adapter 不读写核心状态、不执行算法；
- orchestrator 成为 V1 producer，CLI/core pipeline 成为 V1 consumer；
- 未知 version、未知 policy、冲突 union、越界参数均返回稳定错误码。

接口验收：default 与等价 explicit 必须深度等价；核心 pipeline 不得读取目录协议。

### Phase 3：Layout 单主线

目标：在不改变候选、评分权重、常量和视觉结果的前提下，把内部数据流收敛为一次性评估。

期望实现：

- 私有 `LayoutPlan` 包装现有 candidate；
- 私有 `LayoutEvaluation` 同时持有 rects、anchors、diagnostics、score；
- row、column、grid、companion、comparison/multi-subject、overlay 逐条迁入 Box Tree；
- anchored 仍可作为后处理，但只能进入统一 evaluation；
- selected result 直接来自 evaluation，禁止二次 placement/diagnostic。

接口验收：`LayoutResult` 公共结构不变；新 IR 不从 `@onda/layout` 公共入口导出；差分测试满足 INV-003。

### Phase 4：Renderer 单语义、多 backend

目标：Canvas 与 Lottie 只负责编码，不再各自解释业务数据、时间轴和布局切换。

期望实现：

- 先抽取共享 timeline 与 `readNodeData`；
- 建立私有 `RenderPlan`，统一 frame、beat、binding、layout transition 和 DrawOp capability；
- Canvas/Lottie 接收 RenderPlan；
- `ResolvedExportPlanV1` 驱动时钟、格式、limits 和 unsupported policy；
- complex path 等不支持能力返回 diagnostic，不静默丢弃。

接口验收：同一 node/frame 两 backend 得到相同逻辑输入；default 输出保持基线。

### Phase 5：Component Descriptor 单一事实源

目标：消除组件实现、registry 和 LLM context cards 的字段漂移。

期望实现：

- descriptor 包含 id、summary、concepts、input、defaultStyle、measure、anchors、render、examples；
- 8 个 built-in 逐个迁移；
- registry 和 orchestrator cards 均从 descriptor 派生；
- descriptor render 只能产生已声明 backend capability。

接口验收：每个 descriptor 至少有一个测试或示例消费者；不新增组件、不改变样式。

### Phase 6：逐项删除 Legacy

目标：删除迁移期间的双轨路径，使 V1 成为唯一运行主线。

期望实现：每个 adapter/helper 单独提交删除，禁止批量清扫。

删除前必须同时满足：

1. 生产调用者为 0；
2. 替代路径已有 unit/contract/integration 测试；
3. 完整 test/build/examples/visual regression 通过；
4. 文档已更新；
5. PR 明确列出被取消的兼容承诺。

### Phase 7：收口

目标：将 Architecture V1 从迁移方案变为项目当前事实。

期望实现：

- 三份规格和本文状态改为 Accepted；
- 根架构文档指向 V1；
- 所有遗留 TODO 都有明确后续路线，且运行时不会伪造成功；
- 在锁定隔离环境完成最终 install、test、build、examples、visual regression；Linux/远端 CI 作为收口或发布准备项；
- 建立 V1 tag，并清理集成/任务分支。

## 6. 接口与解耦确认矩阵

| 接口/IR | 所属 | Producer | Consumer | 稳定性 | 禁止依赖 | 核验方式 |
|---|---|---|---|---|---|---|
| `ProgramArtifactV1` | contracts | CLI adapter、orchestrator | core pipeline | P2-T1/T2 experimental；P2-T3 core consumer 接线后 stable | provider/底层包反向依赖 CLI | contract + integration |
| `ExportRequestV1` | contracts | human/LLM/CLI | export resolver | stable | renderer 直接补默认值 | EXP-001..012 |
| `ResolvedExportPlanV1` | contracts/执行边界 | resolver | renderer pipeline | P2 experimental；P4-T3 renderer consumer 接线后稳定执行边界 | 模型直接生成 | 等价与边界测试 |
| `SamplingStrategyV1` | contracts | artifact/watch adapter | interpreter | stable | 未实现策略 silent fallback | SMP-001..005 |
| `AnchorRefV1` | contracts | manifest/legacy adapter | compiler/layout | stable | compiler 猜测字符串 | ANC-001..005 |
| `LayoutProblem` | layout | `buildLayoutProblem` | plan generator | private | contracts/public index | 参数化差分测试 |
| `LayoutPlan` | layout | plan generator | evaluator | private | renderer/orchestrator | candidate 等价测试 |
| `LayoutEvaluation` | layout | evaluator | selector/result mapper | private | 二次 score/finalize | 单次调用计数测试 |
| `RenderPlan` | renderer | render planner | Canvas/Lottie encoders | private | backend 读取 StageIR 业务语义 | REN/CAP 测试 |
| `ComponentDescriptor` | components/contracts | built-in definitions | registry/context generator | stable cross-package | 手写重复 cards | 参数化 descriptor 测试 |
| `CapabilityResult` | contracts/experimental | registry/backend adapter（PROG-2 起接线） | orchestrator executor；CLI 仅呈现 | stable only when producer/consumer wired | 空对象/无条件 ok | CF-3 contract invariants；PROG-2 consumer tests |

## 7. 每一步强制确认协议

每个增量在合并前必须回答并用测试证明：

1. **接口**：新增/变更/删除了什么签名、错误码和可观察行为？
2. **所有权**：接口属于 stable、experimental 还是包内 private？
3. **接线**：producer 和 consumer 分别是谁？是否存在 dormant export？
4. **依赖方向**：是否保持 `contracts -> leaf packages -> orchestrator -> providers/cli` 的单向关系？
5. **兼容层**：adapter 是否只在边界？诊断、删除条件和截止 Phase 是什么？
6. **行为**：characterization/differential 结果是否与基线一致？
7. **失败语义**：unsupported/invalid 是否明确失败，而非 silent fallback？
8. **验证**：定向测试、受影响包 build、全量 test/build 分别是什么结果？

任一问题无法回答时，该增量不得进入下一阶段。

## 8. 子代理波次与文件所有权

### Wave 0：只读基线（可并行）

- Agent A：`pnpm test`、版本、测试数；不修改文件。
- Agent B：`pnpm build`、包构建顺序；不修改文件。
- Agent C：示例/fixture/commit/dirty tree 清单；不修改文件。

### Wave 1：Characterization（契约前，有限并行）

- 串行 foundation：独占 `packages/cli/src/architecture-v1-characterization.{ts,test.ts}`，建立 8-scenario registry、emit adapter、PNG/sidecar、selector 和全量 review gate；同时升级 bubble fixture。
- 并行 generators：foundation 复审通过后，每个代理只能写一个 `fixtures/architecture-v1/<scenario>/**`，禁止再改共享 test/helper。
- 串行 reviewer：所有目录生成后，统一运行全场景数据门禁、查看 24 张 PNG、修改 review metadata、执行全量 test/build/隔离部署验证。
- Layout/Renderer 独立差分测试在 fixture schema 冻结后另行启动，禁止与 foundation 争用共享文件。

### Wave 1.5：完整骨架（先串行冻结、再按包有限并行）

- CF-1 接受后，由同一 contracts owner 串行完成 CF-2 stable/experimental 与 CF-3 capability/error；
- Checkpoint CF-B 后先完成 export-policy diagnostic targeted amendment、Sampling/Anchor experimental prerequisites、WatchConfigV1 parser、ManifestV1 parser 与 deep-schema checkpoint；PROG-1 后插入 FOUNDATION gate：FND-1 interpreter 与 FND-2 manifest 可并行，之后按 FND-3A result amendment -> FND-4 窄 renderer seam -> FND-FACTS leaf producers 收口；FND-PORT-PROMOTE 与 PROG-2R 在同一集成 checkpoint 接线；随后 PROG-3 -> PUB-PORT-PROMOTE+PUB-1 串行；最后 PROV-PORT-PROMOTE+PROV-1 与显式 CLI-PROVIDER-1 consumer 原子接线；
- PROG-3 合并后，layout private compatibility skeleton 与 renderer timeline inventory 才可并行，且禁止修改 contracts；
- Checkpoint P0.3-Skeleton 汇合两包差分、unsupported contract、全量 test/build 和独立 review；
- descriptor 骨架只有在 registry capability consumer 已定义后落地；
- skeleton integration test 最后接线，未实现路径必须返回 unsupported。

### Wave 2：Contracts 稳定晋升（串行）

CF-2 experimental split、Sampling/Anchor experimental contract 和 P0.3 PROG-1 parser/resolver 是 Wave 2 前置项，不得重复启动。顺序：Anchor 真实主线 -> Sampling adapter/interpreter vertical consumer -> ProgramArtifact/ExportRequest stable promotion -> production resolver migration。共享 `contracts/src/index.ts`，因此全部由单一 contracts owner 串行编辑；任何晋升都必须已有真实 producer/consumer。

### Wave 3：Producer/Consumer 迁移（有限并行）

只有契约 PR 合并后，orchestrator producer 与 CLI adapter 才可使用独立文件并行；核心 pipeline 切换最后进行。

### Wave 4：Layout 与 Renderer（可并行）

Layout agent 仅拥有 `packages/layout/**`；Renderer agent 仅拥有 `packages/renderer/**`。公共 contracts 已冻结，禁止各自修改公共签名。

### Wave 5：Descriptors 与 Legacy 删除

descriptor 契约、registry 派生机制和 context generator 先串行锁定；8 个 built-ins 代理只拥有各自组件定义文件和各自测试，不得修改共享 registry/context。全部 built-ins 合并后，再由单一 owner 串行切换 registry，最后由另一个串行任务切换 orchestrator context。legacy 删除按调用链逆序逐项执行。

## 9. 当前启动门禁状态

| 门禁 | 状态 | 说明 |
|---|---|---|
| baseline commit | 已满足 | HEAD 为 `e5a6c71` |
| 本地测试 | 已满足 | 最终 18/18 文件、190/190 tests 通过 |
| 本地构建 | 已满足 | 9 个包 `tsc -b` 通过 |
| 隔离部署环境 | 已满足 | Node 22.23.1 + pnpm 9.12.0；空 store frozen install、190/190 tests、9/9 build、原生 PNG 通过；本机 Conda 26.1.1 可用 |
| V1 emit 安全隔离 | 未满足 | Conda/独立依赖环境不等于运行时 sandbox；独立低权限进程、ambient authority/IPC/resource/process-tree 控制与 abuse tests 尚未实现 |
| dirty tree 策略 | 未满足 | 现有未跟踪目录/文档需保留并确认跟踪策略 |
| baseline tag/remote | 未执行 | 涉及 Git/远端状态，需单独授权 |
| fixture 人工审阅 | 已满足 | 用户接受布局缺陷为行为基线；40/40 metadata reviewed，review gate 15/15 通过 |
| Phase 0.3 contract freeze | CF-A PASS | 用户于 2026-07-15 接受推荐决策整包；30 项 Accepted，D-CLK-001 作为 behavior debt Deferred；允许按 DAG 启动 CF-2 |
| CF-2 stable/experimental | PASS | 无 consumer 的 6 个顶层 dormant 类型已移至 `@onda/contracts/experimental`；包自引用、公开入口、深路径拒绝、兼容性和全量回归通过；两路独立复审 PASS |
| CF-3 diagnostic/capability | CF-B PASS | experimental Diagnostic/Result/Capability contract 与不变量完成；20/20 files、198/198 tests、9/9 build；API/test/security 三路复审 PASS；runtime consumer 保持在 PROG-2 |
| FOUNDATION design checkpoint | PASS | legacy/V1 parser 与部署/sandbox 事实已复核；底层 ports、candidate/verified artifact、private publish trust anchor、provider attempt algebra 与原子 consumer DAG 已冻结；API/DAG + security/test 双审 PASS；25/25 files、372/372 tests、9/9 build |
| 远端 CI | 延后 | 不阻断当前 Phase 0/1；在收口/发布准备阶段补齐 |

因此当前事实是：PROG-1 experimental parser/resolver 已 PASS，但没有生产调用者；legacy orchestrator 可作为差分基线，不能视为 V1 executor。下一步执行 `FOUNDATION_PORTS_AND_SECURITY_PLAN.md` 的 FND-1/FND-2 设计与实现检查点。当前不应执行：直接启动原 PROG-2/PROG-3、提前导出 leaf V1 端口、让 orchestrator 合成 legacy watch/anchor 数据、把文档级 module/projection port 导出为 dormant API、删除 legacy、把 emit 标为 supported、切换公共默认入口、创建/推送 tag、覆盖 golden。

## 10. 完成定义

Architecture V1 只有在以下条件同时成立时才完成：

- 核心唯一输入为 `ProgramArtifactV1`；
- stable contracts 没有 dormant API；
- Layout 只有 Plan/Evaluation 主线；
- Canvas/Lottie 共享 RenderPlan 语义；
- descriptor 是组件与 LLM context 的单一事实源；
- legacy runtime 路径全部删除或被明确延期并返回 unsupported；
- default/explicit export 进入同一确定性执行主线；
- 全量 CI、examples、结构 fixture 和视觉回归通过；
- 每个公共接口都有 producer、consumer、契约测试和失败语义。
