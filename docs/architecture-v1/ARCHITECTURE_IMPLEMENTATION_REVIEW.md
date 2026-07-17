# Onda Architecture V1 当前实现审核

> 日期：2026-07-15
> 范围：当前实现相对 `TARGET_ARCHITECTURE.md`、`MIGRATION_PLAN.md` 与 `EXECUTION_ROADMAP.md` 的差距
> 结论：Request changes；行为基线已冻结，但 Architecture V1 骨架尚未确认

## 1. 审核结论

当前包依赖方向总体正确，fixture、测试、构建和隔离部署基线均可作为后续差分依据；布局器已出现 `Problem -> Candidate -> Score -> Select` 雏形，CLI/orchestrator 也已有 trace/emit 两种输入路径。

但 P0.3 前存在安全边界、silent fallback、双重编排、dormant stable API 和 backend 伪成功等阻断。下一步只能先完成 contract-freeze decision record；不得直接开始 P1/P2，也不得借架构重构修改已接受的布局输出。

## 2. Findings

### Critical

#### C-001：emit 在主进程执行不可信 LLM 代码

- `packages/interpreter/src/emit.ts:1,15-16,160-170` 使用 `node:vm` 执行 emit 脚本，文件注释明确承认 VM 可以逃逸；
- `packages/orchestrator/src/validation.ts:53-56` 在 `allowEmit` 后直接调用该实现；
- 当前 timeout/maxSnapshots 只能限制部分资源消耗，不构成权限、文件系统、网络或进程隔离。

决定：Architecture V1 capability inventory 必须把 emit 标为 `unsupported`。只有独立低权限进程、明确文件系统/网络策略、CPU/内存/时间限制及滥用测试完成后才能改为 supported；`worker_threads` 本身不是安全边界。

#### C-002：Sampling 接受未知/未实现策略并静默降级

- `packages/contracts/src/index.ts:66-84` stable 类型公开未实现策略及 `debounce_ms`；
- `packages/orchestrator/src/schema.ts:70-79` 向模型暴露这些值；
- `packages/orchestrator/src/validation.ts:194-195` 只验证 strategy 是字符串；
- `packages/interpreter/src/trace.ts:150-153` 把所有非 `every_nth` 值当作 `on_write`，并把缺失/非法 `n` 修正为 1。

决定：冻结 discriminated union 与稳定错误码前不得实现 P1 Sampling；任何未知、未实现或字段冲突必须失败。

#### C-003：Lottie 丢弃不支持内容后仍返回成功

- `packages/renderer/src/lottie.ts:107-113` 对 general path 跳过 layer；
- `packages/renderer/src/lottie.ts:127-138` 只把信息放入无类型 `keyframeParams.unsupportedPaths`；
- `packages/orchestrator/src/render.ts:29-42` 仍返回 `ok: true`。

决定：P0.3 必须冻结 `unsupported: error|report`、partial artifact 和逐格式 diagnostic 语义；不支持内容不得只藏在 sidecar。

### Important

#### I-001：CLI 与 orchestrator 同时拥有执行编排

`packages/cli/src/index.ts:40-83` 直接完成目录读取、trace、manifest compile、layout、render 和输出；`packages/orchestrator/src/validation.ts:46-142` 另有一套 shape/channel/timeline/layout validation。两条路径的失败语义不一致。

目标：后续建立唯一纯内存 executor；CLI legacy adapter 只负责 I/O 到 artifact，run/generate 都消费同一 executor。

#### I-002：generate 的 emit 产物不能由 run 重放

generate 会写 `program.json/emit.js/manifest.json`，而 run 强制读取 `watch.json` 并只在 `algorithm.js/ops.json` 间选择。contract-freeze 必须定义 legacy 文件集合、冲突、优先级和删除阶段。

#### I-003：dormant 类型位于 stable contracts

`SpaceAdapter`、`RenderBackend/Frame`、`GeometrySpec/GeoShape`、`DataAssertion`、未生产的 diagnostic 值均从 `@onda/contracts` 根入口暴露；仓库内没有真实 producer/consumer。`packages/contracts/package.json` 也没有 `./experimental` exports。

`RWOp` 有 CLI legacy consumer，只能标为 transitional；`PlannedCanvasFrame` 是 renderer private planner 产物，不应从 renderer public index 暴露。

#### I-004：诊断结构不一致并发生信息丢失

contracts layout diagnostic、manifest exception diagnostic 与 orchestrator result diagnostic 使用三种形状；`packages/orchestrator/src/validation.ts:128-137` 映射 layout diagnostic 时丢失 `elements`，并只保留第一条 suggestion。

#### I-005：legacy anchor parser 位于 compiler 核心

`packages/manifest/src/compiler.ts:119-126` 按第一个点号猜测 legacy string；空段、多点号和含点 ID 均没有契约。V1 只接受结构化 `AnchorRefV1`，字符串 parser 应留在 CLI legacy adapter。

#### I-006：`geometry2d` 当前等价 silent fallback

contracts stable union 接受 `geometry2d`，但 `packages/components/src/space.ts` 没有对应能力判断，实际按通用 range 投影。冻结前应视为 unsupported/experimental。

#### I-007：Layout 候选被放置和诊断两次

`packages/layout/src/layout.ts:190-218` 在 score 时执行 placement/diagnostic，`229-256` 选中后再次执行。现有 `CandidateScore` 没有保存最终 rects/anchor directions；未来 private `LayoutEvaluation` 应承接一次性结果，但本轮不得调整候选、权重、常量或布局输出。

#### I-008：Canvas/Lottie 重复解释语义且已有差异

Canvas 与 Lottie 各自解释 timeline、binding、layout frame 和 component render。Canvas 插值帧区分 visual snapshot 与 data snapshot，Lottie 只有单 snapshot；共享 RenderPlan 不能通过简单合并函数实现，必须先冻结并差分测试该语义。

#### I-009：组件存在三份事实源

builtin definition、registry 枚举、orchestrator component cards 分别维护 id/artifact/capability/usage。descriptor schema 未冻结前不得并行引入第四份事实源。

#### I-010：输出目录与格式失败语义未冻结

ffmpeg 失败只写 `mp4Error` 且 CLI 仍报告 complete；PNG 重跑不会清理旧尾帧；目标文档要求 h264，而当前实际使用 mpeg4。必须在 export/partial-artifact 决策中明确。

## 3. 已确认边界

| 接口/IR | 当前 producer | 当前 consumer | 结论 |
|---|---|---|---|
| SnapshotLog | interpreter trace/emit | layout、renderer、orchestrator、CLI | 真实稳定主线 |
| Manifest/StageIR | human/LLM、manifest compiler | layout、renderer、orchestrator | 真实主线；边界验证需统一 |
| ComponentDefinition/Registry | components | layout、renderer | 真实跨包契约 |
| LayoutResult | layout | renderer、orchestrator、CLI | 真实契约；diagnostic 映射需冻结 |
| LayoutProblem/Candidate/Score | layout internal | layout internal/tests | private transitional，不进入 public index |
| PlannedCanvasFrame | canvas planner | canvas/tests | renderer private；当前 public type 泄漏 |
| SpaceAdapter/GeometrySpec/RenderBackend | 无 | 无 | experimental 或删除 |
| RWOp | interpreter | CLI ops.json legacy fallback | transitional，绑定 P6 删除条件 |
| ProgramArtifactV1/ExportRequestV1 | 无 | 无 | 文档草案，未冻结前不得进入 stable |
| ComponentDescriptor/CapabilityResult | 无 | 无 | 需要真实 consumer 后才能稳定 |

包依赖方向仍为 `contracts -> leaf packages -> orchestrator -> providers/CLI`，未发现循环或反向 package dependency。问题主要是职责重复和公共面泄漏，不是包图反转。

## 4. 审核门禁

允许：编写和审阅 P0.3 contract-freeze decision record、contract test 计划、capability inventory 和子代理提示词。

禁止：

- 在 contract-freeze 接受前实现 P1/P2 schema；
- 把 emit 标为 supported 或继续将 `node:vm` 视为安全沙箱；
- 修改布局候选、权重、常量或已接受 fixture；
- 用空成功、sidecar-only 或 silent fallback 表示 unsupported；
- 同时修改 contracts、CLI executor、layout、renderer 和 descriptors。
