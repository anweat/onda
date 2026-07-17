# Onda Architecture V1 执行与接口审计日志

> 本日志按路线增量记录接口、producer/consumer、依赖方向、测试证据和停止条件。

## 2026-07-15 — AV1-P0-T1 本地基线

状态：首次本机证据已完成；后续阻断条件改为仓库外隔离部署验证，tag/remote/CI 延后处理。

证据：

- HEAD：`e5a6c713cc049e77688299482b4887847fec7c0e`，与规格行为基线一致。
- `pnpm test`：17/17 files、175/175 tests 通过。
- `pnpm build`：9 个 package 的 `tsc -b` 通过。
- examples smoke：8/8 通过。
- 本机首次运行：Windows、Node 24.14.0、pnpm 9.15.9；仅作为宿主基线。当前要求另建 Node 22 + pnpm 9.12 隔离环境验证。

接口/解耦确认：

- 无接口或代码变更。
- 包依赖仍为 contracts -> leaf packages -> orchestrator -> llm/cli。
- CodeGraph caller/impact 基线显示 `SpaceAdapter`、`GeometrySpec`、`RenderBackend`、`SamplingStrategy` 没有生产调用者，可作为 P1 stable/experimental 审计候选；在 fixture 审阅前不移动导出。

停止条件：仓库没有 remote/tag，Architecture V1 文档和其他工作区内容仍未跟踪；不得宣称远端基线已冻结。

## 2026-07-15 — 总体路线与子代理设计

产物：

- `EXECUTION_ROADMAP.md`：阶段目标、期望实现、依赖图、接口矩阵、门禁和文件所有权。
- `AGENT_PROMPTS.md`：P0-P6 受限提示词与独立审阅模板。
- `BASELINE_REPORT.md`：本地测试/构建/示例和环境差异。

独立审阅：首次发现 5 个阻断并全部修复：

1. 补回 P0-T3 完整骨架与 checkpoint；
2. P3/P4 拆为依赖明确的 T1/T2/T3 提示；
3. P2 类型在真实 core consumer 接线前保持 experimental；
4. 未冻结 Sampling/error/export/descriptor schema 时代理必须停止；
5. P5 foundation、built-ins、registry/context 切换按共享文件串行化。

最终文档复审：PASS。

## 2026-07-15 — AV1-P0-T2-bubble-sort

状态：实现与自动验证完成；fixture 等待人工审阅，不能进入 Phase 1。

变更：

- 新增 CLI 包内 characterization helper/test；
- 新增 bubble-sort 的 snapshot、StageIR、LayoutResult、Lottie summary 四份 JSON fixture；
- 未增加 PNG，留给后续 AV1-P0-T2 slice。

接口/解耦确认：

| 项目 | 结论 |
|---|---|
| 公共接口 | 无新增、变更或删除 |
| Helper 所有权 | CLI 包内，未从公共 index 导出 |
| Producer | 现有 `runPipeline()` 的 PipelineResult |
| Consumer | characterization test 与 JSON fixture |
| 包依赖 | 无变化 |
| 生产行为 | 无变化 |
| Legacy/TODO | 无新增 adapter；fixture review 是 Phase 1 前门禁 |

测试证据：

- 初始 RED：fixture 缺失，1 failed / 1 passed。
- 评审修复 RED：捕获 Lottie 中间 samples 缺失、unsupported summary 过弱、Layout 六位量化不等于 epsilon。
- review lifecycle RED：捕获内容更新错误继承 `reviewed`。
- 普通定向测试：5/5 通过。
- `pnpm test`：18/18 files、180/180 tests 通过。
- `pnpm build`：9 个 package 通过。
- 独立代码复审：最终 PASS。

行为护栏：

- Lottie track 保存逐帧规范化 samples，不保存完整 Lottie JSON；
- unsupported path 保存稳定 occurrence、track ids 和 sample；
- Layout 保存有限原始浮点，递归比较绝对误差 `<= 1e-6`，结构/数组顺序/非数值精确；
- fixture 内容更新只在 `ONDA_UPDATE_ARCH_V1_FIXTURES=1` 下发生；
- 每次更新无条件重置 `reviewStatus: pending-manual-review`。

Phase 1 review gate：

```powershell
$env:ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW='1'
pnpm vitest run packages/cli/src/architecture-v1-characterization.test.ts
Remove-Item Env:ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW
```

当前预期结果：RED，准确列出 4 个 pending fixture。只有人工审阅并把它们标记为 `reviewed` 后，该 gate 才应通过；任何后续 fixture 更新会再次重置为 pending。

## 2026-07-15 — AV1-P0-T2 全场景 fixture foundation 与生成

状态：实现、生成和自动回归完成；8 个场景仍为 `pending-manual-review`，Phase 1 门禁保持关闭。

实现：

- 建立 8-scenario 精确 selector：`ONDA_ARCH_V1_SCENARIO`；update 未指定合法 selector 时立即失败；
- normal 模式只运行已有 fixture 目录，review gate 固定扫描全部 8 个场景并忽略 selector；
- trace 场景继续通过 `runPipeline()`，emit 场景通过 `renderGeneration(..., { allowEmit: true })`；
- 每个场景保存 4 个结构 JSON、`png-summary.json` 和首/中/末 3 张 PNG；
- PNG 固定索引为 `0 / floor((frameCount - 1) / 2) / frameCount - 1`，sidecar 保存尺寸、字节数与 SHA-256；
- normal 模式验证结构、epsilon、PNG sidecar 和完整 PNG 字节；update 使用同目录临时文件加 rename，并无条件重置 review 状态。

子代理与文件所有权：

- foundation 独占 characterization helper/test；独立代码审核最终 PASS；
- 7 个生成代理各自只写一个 `fixtures/architecture-v1/<scenario>/**`，未争用共享源码；
- 8 个场景均完成 update 8/8 与 normal 回读 8/8；每个目录均为 5 JSON + 3 PNG。

接口/解耦确认：

| 项目 | 结论 |
|---|---|
| 公共接口 | 无新增、变更或删除 |
| Helper 所有权 | CLI 包内，未从公共 index 导出 |
| Trace producer | `runPipeline()` 的 `PipelineResult` |
| Emit producer | `renderGeneration()` 的 validation/render/pngFrames |
| Consumer | characterization test、结构 fixture、PNG fixture 与 review gate |
| 包依赖/lockfile | 无变化 |
| 生产行为 | 无变化 |
| Legacy/TODO | 无新增 adapter；人工 fixture review 继续阻断 Phase 1 |

验证证据：

- foundation RED：bubble 缺少 `png-summary.json`；更新后定向回读 8/8 通过；
- 初始 gate RED：7 个场景缺失 + bubble pending，共聚合 61 条；
- 全场景 normal：15/15 通过；
- 最终 gate RED：准确聚合 40 条 pending，无 missing/invalid；selector 未缩小 gate 范围；
- `pnpm test`：18/18 files、190/190 tests 通过；
- `pnpm build`：9/9 package 通过；
- foundation 独立复审：PASS，无 P0/P1/P2 findings。

独立全场景审核：64/64 个产物存在，40 个 JSON metadata 均为 pending，24/24 PNG 的签名、尺寸、字节数、SHA-256 与固定帧索引全部匹配；逐张视觉检查完成。完整性审核 PASS，但人工 golden 接受仍需重点决定：`tiny-overlay` 第二行文字和底边可见裁切；bubble 指针疑似未对齐柱中心；heatmap 活动 cell 指针疑似落在矩阵边缘/间隙；function-morph 有 106 条 `too_dense` warning。

残余风险：多文件 fixture 更新不是整套事务；review gate 的 PNG 哈希/完整字节保障依赖同套件场景测试先执行；字体/渲染引擎可能造成跨平台 PNG 漂移。人工审阅前不得把 metadata 改为 `reviewed`。

## 2026-07-15 — AV1-P0 隔离部署终验

状态：PASS；按当前决定不要求前置 Linux，仓库外隔离环境已经证明可从空依赖缓存部署。

环境与证据：

- Node `22.23.1`，pnpm `9.12.0`；环境位于 `C:\Users\anwea\AppData\Local\onda\envs\av1-node22`；
- 新建清洁副本 `C:\Users\anwea\AppData\Local\Temp\onda-av1-final-20260715-145951-9403f5da`，排除 Git、node_modules、dist、coverage 和临时产物；
- 独立空 pnpm store，`pnpm install --frozen-lockfile` 下载/安装 54/54，退出码 0；
- `pnpm-lock.yaml` 安装前后与源仓库 SHA-256 一致：`7FD29F4D93F98677E4772893E1AD3A3FCDD01E717C6882E62D41AB8B43BAA512`；
- 隔离副本 `pnpm test`：18/18 files、190/190 tests；`pnpm build`：9/9 packages；
- `@napi-rs/canvas` 原生模块加载成功，32×24 PNG 探针签名有效。

接口/解耦确认：验证仅发生在仓库外环境和临时副本；未修改工作区、依赖、lockfile、公共接口或包依赖方向。

## 下一检查点

1. 审阅 `P0_3_CONTRACT_FREEZE_PLAN.md` 中仍为 Proposed 的 D-* 决策；
2. 由 contract-freeze integrator 单一 owner 收束决策，再由 API/security reviewer 只读复审；
3. 所有决定 Accepted 或带 unsupported/roadmap 的 Explicitly Deferred 后，才启动 CF-2 stable/experimental 边界；
4. 在 contract-freeze 接受前，不实现 P1 Sampling、P2 Export 或 P5 Descriptor；
5. Architecture V1 文档、fixture 与 characterization 文件仍需纳入版本控制；tag/remote 仍需单独授权。

## 2026-07-15 — Fixture 人工接受与架构实现审核

状态：fixture gate 已关闭；当前实现审核为 Request changes，P0.3 contract-freeze 已准备但尚未接受。

Fixture 接受：

- 用户确认继续架构重构，将 tiny-overlay 裁切、bubble/heatmap 指针对齐和 function-morph `too_dense` 视为已知布局基线；
- 40/40 metadata 从 `pending-manual-review` 改为 `reviewed`，未修改任何结构数据或 PNG；
- `ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW=1`：15/15 通过；
- 随后 `pnpm test`：18/18 files、190/190 tests；`pnpm build`：9/9 packages。

三路架构只读审核结论：

- contracts/public surface：dormant stable API、Sampling silent fallback、diagnostic 信息丢失、legacy anchor 边界和 export timing 未冻结；
- execution flow：CLI/orchestrator 双重 owner、emit 目录不能重放、backend/ffmpeg 伪成功；
- internal boundaries：Layout 重复 evaluation、Canvas/Lottie 语义重复、registry/cards 多事实源。

Critical 安全结论：`packages/interpreter/src/emit.ts` 使用 `node:vm` 在主进程执行 LLM 生成脚本，不能作为安全沙箱。Architecture V1 capability 中 emit 必须保持 unsupported，直至独立低权限进程、资源/文件系统/网络限制及滥用测试完成。

准备产物：

- `ARCHITECTURE_IMPLEMENTATION_REVIEW.md`：findings、接口矩阵和审核门禁；
- `P0_3_CONTRACT_FREEZE_PLAN.md`：非协商项、建议契约、未决 D-* 和执行拆分；
- `AGENT_PROMPTS.md`：新增 contract-freeze integrator、API reviewer 和 security reviewer 提示词。

下一门禁：只允许整合并接受 contract-freeze decision record；在所有 D-* 决策接受或显式延期前，不启动生产实现代理。

Contract-freeze 准备稿复审：

- 第一轮发现 executor owner、legacy replay、emit ambient authority 和逐格式 publish 状态缺失；
- 第二轮发现 D-* 状态不可机械核验、Sampling 稳定性过早、Program 切片跨三包；
- 后续修订建立 30+ 项 decision registry、execution/publish 分层、legacy ops transitional port、三阶段 limits、路径安全、descriptor capability、精确 Program stacked slices；
- 最终 API/接口 reviewer：PASS，可提交用户选择；
- 最终 security/runtime reviewer：PASS，emit 仍保持 unsupported；
- 最终 task/DAG reviewer：PASS，PROG-1 contracts -> PROG-2 orchestrator -> PROG-3 CLI 的文件所有权和依赖顺序一致。

当前状态：用户于 2026-07-15 接受推荐 decision package；30 项 Accepted，`D-CLK-001` 作为 behavior debt Deferred 到 `AV1-P4-UNIFIED-CLOCK`。Checkpoint CF-A PASS，现按 DAG 启动 CF-2；尚未启动 CF-3、Program、Sampling、Export 或 Descriptor 生产迁移。

## 2026-07-15 — CF-2 stable/experimental contract boundary

状态：PASS；CF-2 完成，允许同一 contracts owner 串行进入 CF-3。

实现与接口确认：

- `@onda/contracts` 新增显式 package exports，仅公开根入口和 `./experimental`，未声明深路径由 Node 返回 `ERR_PACKAGE_PATH_NOT_EXPORTED`；
- 无生产 consumer 的 `DataAssertion`、`SpaceAdapter`、`Frame`、`RenderBackend`、`GeometrySpec`、`GeoShape` 从 stable 根入口移至 experimental；stable 根不回导 experimental；
- experimental 只以 type-only 方向依赖 stable，依赖方向为 `experimental -> stable`，没有循环或运行时耦合；
- 保留现有 `WatchConfig`/Sampling/`SpaceNode`/`Diagnostic`/`RenderResult` 的字段级 legacy surface，避免与 orchestrator schema 和 `GeneratedOndaProgram` 不一致；这些字段必须在 versioned `WatchConfigV1`/`ManifestV1`/`DiagnosticCodeV1` 建立真实 consumer 时按 D-STAB-002 收窄，不视为新的 V1 stable 能力；
- breaking surface：外部代码若直接从 `@onda/contracts` 导入上述 6 个无 consumer 草案类型，需改为 `@onda/contracts/experimental`；仓库内 CodeGraph impact 未发现此类 consumer，不提供 deprecated root alias。

TDD 与验证：

- RED：contracts build 因缺少 experimental 模块、stable 负向导出守卫未生效而失败；定向 Vitest 因缺少 exports map 失败；
- GREEN：包自引用正向/负向类型守卫覆盖 9 个 experimental 类型，完整锁定 `types/import/default` targets，两个公开入口可解析，未声明深路径被拒绝；
- `pnpm --filter @onda/contracts build`：PASS；定向 Vitest：1 file / 2 tests PASS；
- 最终仓库回归：19/19 test files、192/192 tests PASS；9/9 packages build PASS；
- 独立 surface/consumer reviewer：PASS；独立 contract-test reviewer：PASS。

范围确认：未修改 interpreter、layout、renderer、orchestrator 或 CLI 逻辑；未改变布局、fixture、emit 安全状态、Sampling 运行行为或默认 pipeline。下一步只能执行 CF-3 diagnostic/capability，完成后进入 Checkpoint CF-B。

## 2026-07-17 — CF-3 启动前自动 checkpoint 审核

状态：路线门禁修正后 PASS，可启动 contracts-only CF-3。

两路只读审核发现原路线同时要求“CF-3 已有真实 runtime inventory consumer”和“首个 orchestrator executor 在 CF-B 后 PROG-2”，且 CF-3 文件范围限定为 contracts；三者无法同时成立。采用保持 DAG 的修正方案：

- CF-3 只建立 experimental Diagnostic/Result/Capability contract、运行时不变量 helper、首批 capability ID 和 unsupported metadata 约束；
- CF-B 只审核契约、隔离和不变量，不宣称 production facts/consumer 已接线；
- PROG-2 orchestrator executor 是首个真实 runtime consumer；backend/adapter 在各自后续切片提供 facts；CLI 只呈现；
- 不在 contracts 硬编码 emit、geometry2d、general path 或 ffmpeg 的环境事实，不猜测尚未冻结的 roadmapId 映射；
- emit spy/无产物污染、general-path/ffmpeg failed、partial publish/rollback 测试随 PROG-2、renderer、CLI 切片执行。

## 2026-07-17 — CF-3 diagnostic/capability 与 Checkpoint CF-B

状态：PASS；CF-3 完成，Checkpoint CF-B 经 API/architecture、test、security/dependency 三路自动审核全部 PASS。下一切片为 PROG-1 contracts experimental artifact/parser/resolver。

实现与接口：

- 新增 experimental `DiagnosticV1`、23 项 `DiagnosticCodeV1`、code-specific required details/source、segment-array path、`ResultV1<T>`；现有 layout `Diagnostic` 与 orchestrator `GenerationDiagnostic` 均未迁移或 alias；
- `okResultV1`/`failedResultV1` 在唯一构造路径检查 success 只能 warning、failure 必须 error；`sortDiagnosticsV1` 按 source/path/code 做 locale-independent 稳定排序，同 code/path 不去重；
- 新增冻结的 5 项 `CapabilityIdV1`、完整 mapped inventory、requirement/assessment/result DTO、unsupported closure metadata 与 diagnostic factory；
- capability producer 按 ID 精确绑定：emit-adapter、space-adapter、renderer、export-adapter；orchestrator 不生产 facts；
- `AV1_SMP_UNSUPPORTED_STRATEGY`、`AV1_CAP_UNSUPPORTED`、`AV1_EMIT_ISOLATION_REQUIRED`、`AV1_FORMAT_UNSUPPORTED` 在类型层强制 `roadmapId`；emit factory 固定产生 isolation-required 与 `sandboxPolicyRequired:true`；
- contracts 不包含当前环境的 supported/unsupported facts，也不导入 emitter、renderer、CLI、orchestrator、文件系统或进程 API；stable 根入口不回导 V1 experimental 类型和值。

TDD 与门禁证据：

- RED：contracts build 因 13 个缺失 experimental 导出和未生效负向守卫失败；专属 Vitest 6 项中 4 项失败；
- 首轮 review 发现 producer union 过宽、unsupported roadmap 可绕过、inventory/source/value 隔离测试不足；补负向 compile guards 后 build 再次 RED，再以逐 ID owner mapping、conditional roadmap、完整 synthetic inventory 和跨 source 排序修复；
- 定向：`pnpm --filter @onda/contracts build` PASS；public-surface + diagnostic-capability 2 files / 8 tests PASS；
- 全量：20/20 test files、198/198 tests PASS；9/9 packages build PASS；
- API/architecture reviewer：PASS；contract-test reviewer：PASS；security/dependency reviewer：PASS；`git diff --check` PASS。

延期且未误宣称完成：production backend/adapter facts、PROG-2 runtime consumer、emit spy/无产物污染、general-path/ffmpeg failed、逐格式 partial publish/rollback、相对逻辑路径 producer validation。用户已授权后续 Checkpoint 自动审核，并在测试/构建/review 收束后自动原子提交。

## 2026-07-17 — PROG-1 启动前自动 checkpoint

状态：Request changes；未进入 parser RED/实现，先执行 CF-B targeted amendment 与 prerequisite slices。

两路独立只读审核得到一致结论：

- `ManifestV1`/`WatchConfigV1` 没有深层字段表；alias legacy 类型会把 assertions、debounce/未实现 sampling、geometry2d 与 string anchor 泄漏进 V1；
- 原 Anchor prompt 要求消费 PROG-3 输出，而 PROG-3 又依赖 PROG-1/2，形成 DAG 环；
- accepted D-EXP-002 要求 fast-preview/quality unsupported，但 `AV1_CAP_UNSUPPORTED` 强制 backend capabilityId+format，不能合法表示 policy rejection；
- TEST_STRATEGY 尚未定义 ART-009..012/EXP-013..026，且 EXP-003/004 与 accepted 决策相反；
- 旧 Target MP4 `h264+crf:number` 与 accepted `mpeg4/encoder-default` baseline 冲突，`ResolvedExportPlanV1.policyId` 也妨碍 default/等价 explicit 深度相等。

采用修正：新增 `AV1_EXPORT_POLICY_UNSUPPORTED`（source=export、roadmap required），更新 Target codec union/canonical policyId 与完整测试归属；先串行完成 Sampling/Anchor experimental contract，再冻结 ManifestV1/WatchConfigV1 deep schema，之后重新审核 PROG-1。Anchor 的真实 manifest/layout consumer 接线保留在 Wave 2，legacy string parsing 仍只属于 PROG-3。未修改 interpreter、manifest、layout、renderer、CLI 或现有 pipeline 行为。

Targeted amendment 状态：PASS。补齐 ART/export required/unknown/invalid/policy diagnostic 映射，严格区分 known-but-unsupported 与 unknown policy，冻结 formats 顺序/空值/重复规则及 ART/EXP 测试归属；首轮两路 review 的全部 findings 关闭，最终 architecture 与 test reviewer 均 PASS。定向 contracts build 与 8/8 tests PASS；全量 20/20 files、198/198 tests、9/9 package build PASS；`git diff --check` PASS。下一允许切片为 Sampling experimental。

## 2026-07-17 — Sampling experimental 启动前 checkpoint

状态：规格补齐后 PASS，进入 TDD。两路只读 preflight 先判定 TEST_STRATEGY、declaredChannels 与 malformed-input diagnostic 未冻结；现已逐项定义 SMP-001..017，补齐 4 项 sampling-specific shape diagnostic，并冻结 `parseSamplingSpecV1(input,{declaredChannels,path?})`。缺失 targets 保持缺失并表示全部 declared channels，显式空数组失败，其他 targets 保序且不去重；context 为必填 readonly 可信 manifest context。parser 只依赖 experimental Diagnostic/Result，不接入 legacy WatchConfig、interpreter、manifest、layout、renderer 或 stable root。

实现状态：PASS。RED 阶段 contracts build 因缺少 Sampling exports 失败，Sampling runtime 9 项中 8 项失败；GREEN 后实现 strict union、n/targets/channel validation、roadmap-bound legacy/unknown strategy 与 segment paths。首轮实现 review 发现 inherited property 接受、NaN/Infinity JSON 失真、every_nth targets/非字符串 target/stable context 门禁不足；全部以 own-property 检查、稳定字符串规范化和负向/分支测试关闭。最终 API/architecture 与 test reviewer 均 PASS；定向 contracts build、3 files/17 tests、`git diff --check` PASS；全量 21/21 files、207/207 tests、9/9 package build PASS。Sampling 仍只从 experimental 导出，无 production consumer，不宣称 stable。

## 2026-07-17 — Anchor experimental 启动前 checkpoint

状态：规格补齐后 PASS，允许进入 RED。CodeGraph 确认当前 manifest 私有 `parseAnchorRef` 仍解析 legacy string 并补 default；本切片禁止导入或修改它。两路 preflight 发现旧 ANC-001..005 与 prompt 归属冲突、`AV1_ANC_REF_INVALID {node,anchor}` 无法表达 shape 错误；现已冻结 ANC-001/005..008 为 experimental parser，ANC-002..004 为后续 manifest/layout，ANC-009..012 为 PROG-3，并新增 required/unknown/value-invalid diagnostics。parser 不验证 node/anchor existence，不接 manifest/layout/registry，不接受 legacy string。

实现状态：PASS。RED 阶段 contracts build 因缺少 Anchor exports 失败，Anchor runtime 10 项中 9 项失败；GREEN 后实现 strict own `{node,anchor}` parser、fresh output、segment paths 与 required/unknown/value/ref diagnostics。首轮 review 要求补空/空白字段对称覆盖、inherited unknown success guard，并关闭 legacy 无点字符串“补 default/空 anchor 失败”的文档冲突；按 accepted D-ANC-002 统一为 PROG-3 无点失败。最终 API/architecture 与 test reviewer 均 PASS；定向 contracts build、4 files/27 tests、`git diff --check` PASS；全量 22/22 files、217/217 tests、9/9 package build PASS。现有 manifest/compiler/layout/StageIR 行为未变，Anchor 仍为 experimental-only。

## 2026-07-17 — Deep-schema 人工决策收束与自动 checkpoint

状态：PASS；用户逐项确认的 1–10 条决策已登记为 D-DSC-001..004，无剩余人工选择。下一切片为 WatchConfigV1 experimental parser。

冻结结论：

- Watch/Manifest 只保留当前真实消费字段，排除 legacy 无用字段；必要 glue 只能位于所属 adapter/module；
- 原生迭代采用 additive field/variant 与旧 V1 parse-equivalence gate；收窄既有合法输入的 blocking error 必须新 version/policy；
- 模块拥有 import/check/map/interpreter binding plan；composition root 每次 execution 显式构造 immutable registry snapshot，core 不保存中央映射定义或全局注册；
- custom hook 必须纯、确定、无 I/O/ambient state，异常或非法结果由 core 归一化为稳定失败；
- 几何/3D/多维投影在模块内输出 versioned NDC x/y；camera 使用 orthographic/perspective union 并冻结 FOV/near/far/view basis 门禁；无真实 adapter 前不导出 dormant port；
- 组件未来 params/style schema/逻辑 asset index 由 descriptor/module 拥有，不以 open config、style 逃生口或绝对路径预埋。

Watch 实现输入已冻结为 WAT-001..020、5 类 parser diagnostic 和 A-G 固定解析顺序；Sampling 子树 diagnostics 原样透传。两路最终只读复审分别覆盖 extension/projection/native evolution 与 Watch/parser/test surface，均 PASS；`git diff --check` PASS。该 checkpoint 只冻结文档和提示词，不宣称 module registry、projection、Watch/Manifest runtime consumer 已接线。

## 2026-07-17 — WatchConfigV1 experimental contract

状态：PASS；Watch deep-schema experimental parser 完成，下一切片为 ManifestV1。

实现与接口：

- 新增 `WatchConfigV1`、成对 x/y 的 `WatchVariableBindingV1` union、`WatchScopeV1`、`WatchParseContextV1` 与纯 `parseWatchConfigV1`；仅从 experimental 入口导出；
- 新增 5 类 code-specific Watch parser diagnostic；固定 root -> variables/binding -> scope -> Sampling 的首错顺序，Sampling failure Result 原样透传；
- variables 至少一个 own channel，保持 `Object.keys` 顺序；identity 不物化 by_value 默认；x/y 成对且引用声明 channel；scope 缺失不物化 global；
- 排除 component/into/label/highlight_on/assertions 与 extension/module/import/check/validator dormant 字段；未修改 legacy WatchConfig 或 interpreter；
- 所有成功输出 fresh；使用 entries 构造 record，安全保留 `__proto__`/`constructor` channel；NaN/Infinity 规范化，object/function/symbol/bigint/undefined 不进入 diagnostic actual；
- stable 负向 compile guards 覆盖 config/context/binding/scope/parser；未接入 module registry、projection、manifest、layout、renderer 或 fixture。

TDD 与门禁：

- RED：专属 WAT-001..020 产生 47 cases，46 failed / 1 passed；原因是 parser/types 尚未实现；contracts build 同步因 experimental exports 缺失失败；
- GREEN 后追加 prototype-like channel、非有限/非 JSON-safe actual、own undefined x/y、完整首错顺序与类型互斥守卫，最终定向 58/58 PASS；
- contracts 相邻 5 files / 85 tests PASS；最终全仓 23/23 files、275/275 tests PASS；9/9 package build PASS；
- API/architecture/security 与 test/adversarial 两路最终只读复审均 PASS；CodeGraph impact 无 production consumer；`git diff --check` PASS。

范围声明：本切片是 experimental data/parser producer，不冒充 interpreter runtime consumer，也不提升 stable。后续 consumer slice 仍须对 by_value/by_index、point、scope/global、on_write/every_nth 执行当前 trace fixture differential tests。

## 2026-07-17 — ManifestV1 experimental preflight

状态：PASS；MFT-001..016、五类 diagnostic、A-H 首错顺序和 parser/consumer 所有权已冻结，允许进入 RED。

冻结结论：

- parser 返回 fresh strict ManifestV1，不物化 canvas/stage/item.space/style/beat 等 consumer defaults；
- beat/at 为 finite non-negative number；canvas width/height 为 positive safe integer；range 为有限二元 tuple并保留相等/反向；
- items 非空；spaces/script/do 可显式为空；parser 只检查 shape/局部 union，不检查 duplicate/reference/existence 或 at>beat；
- direct bind、结构化 Anchor、Say/args.text-only；identifier/reference 为 non-empty-non-whitespace 且不 trim，text 仍允许任意 string；
- geometry2d 与 7 个 legacy actions 分别返回 roadmap-bound capability unsupported；unknown module/projection/verb 为 invalid；
- style 为 plain own JSON-safe DFS/deep copy，拒绝 nonfinite/unsupported/cycle/exotic；
- role 与 step 在类型层使用 `?:never` XOR；Anchor failure Result 原样透传；trigger missing/both 的 code/details/path 唯一。

首轮两路 preflight 均判定 Request changes，要求关闭 defaults、numeric/empty、semantic owner、unsupported、style 与 parse order 歧义；文档修订后 architecture/API reviewer PASS。test/adversarial reviewer 再发现 identifier grammar 与 trigger XOR mapping 两项歧义，补齐后最终 PASS。`git diff --check` PASS；未修改生产代码、legacy compiler、renderer、fixture 或 stable surface。

## 2026-07-17 — ManifestV1 experimental contract

状态：PASS；WatchConfigV1/ManifestV1 deep-schema checkpoint 关闭，下一步回到 PROG-1 自动 preflight。

实现与边界：

- 新增 Manifest/Canvas/Item/Role/Space/Script/Say/ParseContext experimental 类型与纯 `parseManifestV1`；role 和 at/on 用类型 XOR；
- parser 不物化 consumer defaults，不验证 duplicate/existence/cross-field references；不修改 legacy compiler、renderer 或 stable root；
- strict own fields 覆盖 root/canvas/space/config/item/role/step/action/args；direct bind、structured Anchor、Say/text-only；ANC failure Result 原样透传；
- geometry2d 与 7 个 legacy actions 返回 roadmap-bound capability diagnostics；unknown adapter/verb 为 invalid，无 fallback；
- style 使用显式栈 DFS，plain own JSON-safe deep copy；拒绝 cycle/exotic/nonfinite/undefined/function/symbol/bigint、sparse/extra/accessor，getter 不执行；shared non-cycle 分别 fresh clone；prototype-like key 保持 own data；
- range 使用 own data descriptor 校验，拒绝 holes/extra/accessor 并保留 equal/reversed；所有 nested arrays/objects/ranges/anchors/actions fresh。

TDD 与门禁：

- RED：MFT-001..016 共 63 cases，62 failed / 1 passed；runtime 缺 parser，contracts build 缺 experimental types/exports；
- 初始 GREEN 63/63；review 后补 range/style adversarial、config exact、bubble unknown、B-H 首错、nested freshness 与 type guards，最终定向 68/68 PASS；
- contracts 相邻 6 files / 153 tests PASS；全仓 24/24 files、343/343 tests PASS；9/9 package build PASS；
- API/architecture/security 与 test/adversarial 两路最终复审均 PASS；`git diff --check` PASS。

范围声明：本切片仅为 experimental shape/parser producer；默认 StageIR、reference/existence validation 与 legacy migration 仍属后续 consumer/adapter，不得用本切片宣称已接线。
