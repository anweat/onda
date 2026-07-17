# Architecture V1 底层端口与安全边界计划

状态：Accepted（PROG-2 前置设计检查点；2026-07-17 自动 API/DAG + security/test 双审 PASS）
日期：2026-07-17
路线编号：AV1-P0-T3-FOUNDATION

## 1. 决策摘要

PROG-2 暂停。先在 interpreter、manifest、renderer/export 和 execution-security 四个底层边界建立真实 consumer、差分基线和失败语义，再允许 orchestrator 接入 `ProgramArtifactV1`。

本计划采用以下保守决策：

1. 现有 `validateGeneration()` 保留为 legacy generation 基线，不改称 V1 executor。
2. V1 数据只能进入模块自有的 V1 consumer；orchestrator 不合成 legacy 必填字段、不把结构化值压回有歧义的字符串。
3. 兼容胶水只放在拥有语义的叶子模块内部，并有删除条件；不得形成跨包通用 fallback。
4. 未实现的底层能力返回结构化 unsupported；不得调用 legacy 实现后把结果包装成 V1 成功。
5. Conda/独立 Node/空 pnpm store 解决可重复部署，不构成不可信 JavaScript 的权限隔离。
6. 扩展通过模块自有 parser/check/map 和窄端口增加；中央 orchestrator 只分发标准输入、结果和 capability facts。

## 2. 事实复核

### 2.1 Orchestrator 当前能力

| 命题 | 结论 | 证据与影响 |
|---|---|---|
| orchestrator 能处理当前生成结果 | PASS | `generateProgram -> validateGeneration` 消费 legacy `GeneratedOndaProgram`，可执行 trace/显式 opt-in emit、编译 manifest、校验 registry/channel/timeline 并布局。 |
| orchestrator 已解析 `ProgramArtifactV1` | FAIL | `parseProgramArtifactV1`、`parseWatchConfigV1`、`parseManifestV1`、`resolveExportRequestV1` 没有生产调用者。 |
| 已存在 V1 executor | FAIL | 没有 `executeProgramArtifactV1`、V1 execution DTO 或逐格式执行结果。 |
| 当前 renderer 消费 `ResolvedExportPlanV1` | FAIL | legacy render 路径直接调用 PNG/Lottie renderer，没有 export-plan consumer。 |

因此，“orchestrator 已经可以解析”只对 legacy generation shape 成立。现有链路是可靠的差分基线，不是 V1 已接线的证据。

### 2.2 隔离环境当前能力

| 能力 | 状态 | 允许声明 |
|---|---|---|
| 独立 Node 22 + pnpm 9、空 store、清洁副本 install/test/build/PNG | 已验证 | 可重复构建和部署验证已建立。 |
| 本机 Conda | 已安装可用 | `conda 26.1.1`、win-64；可用于独立验证环境。 |
| Docker CLI、WSL | 2026-07-17 检查：CLI 已安装，Docker daemon 不可用；`docker-desktop` WSL distribution 为 stopped | 可作为后续 sandbox/deployment 候选，当前不计入安全门禁。机器状态变化后须由仓库脚本重新取证。 |
| legacy emit 默认关闭 | 已实现 | 仅显式 `allowEmit=true` 的可信本地兼容入口。 |
| `node:vm` timeout、`maxSnapshots` | 已实现部分资源兜底 | 功能保护，不是权限边界。 |
| 独立低权限进程、env/FS/network/process/IPC/resource/process-tree 控制 | 未实现 | V1 emit 必须保持 unsupported。 |
| 逃逸、泄漏、DoS、进程树 abuse tests | 未实现 | 不得宣称不可信 emit 可部署。 |

安全门禁只接受仓库内可重建、可审计、可测试的配置。机器上“装有容器工具”不自动等于项目拥有 sandbox。

本阶段验证以 Windows + Conda/独立 Node 为准；不以前置 Linux 验证阻塞 FOUNDATION。Linux/远端 CI 仍按既定路线留到收口或发布准备，但未来若把某个 sandbox policy 声明为跨平台支持，必须在对应目标平台补齐相同 abuse matrix。

## 3. 目标依赖与执行顺序

```text
contracts/experimental (已冻结的数据和诊断)
        |
        +--> interpreter V1 trace consumer --> SnapshotLog
        |
        +--> manifest V1 compiler ----------> StageIR
        |
        +--> export resolver ---------------> ResolvedExportPlanV1
                                                   |
SnapshotLog + StageIR -----------------------------+
        |                                          |
        v                                          v
layout legacy-compatible path                render/export ports
        |                                          |
        +------------------> orchestrator V1 executor
                                  |
                                  +--> capability aggregation
                                  `--> per-format results
```

依赖方向保持：

```text
contracts -> interpreter/manifest/components/layout/renderer
          -> orchestrator -> providers/cli
```

底层包不得依赖 orchestrator、provider 或 CLI。orchestrator 只组合端口，不能拥有 watch 解释、anchor 编译、backend capability 映射或 sandbox policy 的实现细节。

## 4. 端口设计

以下签名是实现需求，不在本检查点导出代码。只有同一切片具备真实 producer、consumer 和测试时才能进入 experimental package surface。

### 4.1 Interpreter：V1 trace consumer

目标：让 `WatchConfigV1` 成为 interpreter 的真实输入，不要求 orchestrator 构造 legacy `component/into/label/highlight_on/assertions`。

推荐的包内边界（FND-1 先保持 package-private）：

```ts
interface TraceWatchPlan {
  variables: Record<string, {
    identity: "by_value" | "by_index";
    point?: { x: string; y: string };
  }>;
  sampling:
    | { kind: "on_write"; targets: readonly string[] }
    | { kind: "every_nth"; n: number; targets: readonly string[] };
  scope: { entry: string };
}

function executeTraceSourceV1(
  source: string,
  watch: WatchConfigV1,
): TraceExecutionOutcome;

type TraceExecutionOutcome =
  | { ok: true; snapshots: SnapshotLog }
  | {
      ok: false;
      failure: { kind: "interpreter_error" | "step_limit"; message: string };
    };
```

实现规则：

- `TraceWatchPlan` 为 interpreter private IR，不进入 contracts。
- FND-1 只由 interpreter 包内测试消费，不从 package root 导出；PROG-2R 首个生产 consumer 接线时，experimental subpath export 与 orchestrator import 必须在同一提交出现。
- V1 adapter 和 legacy adapter 分别映射到同一 private IR；映射函数属于 interpreter。
- private IR 不保留可含糊解释的缺失值：`identity` 缺失物化为 `by_value`；V1 `targets` 缺失按声明 channel 的 `Object.keys` 顺序物化为全部 channels；legacy `targets` 缺失显式物化为 `[]`，以保留当前旧语义。
- V1/legacy `scope` 缺失都物化为 `{entry:"global"}`；显式 entry 原样保留。
- FND-1 不伪造尚未冻结的公共 interpreter diagnostic。package-private `TraceExecutionOutcome` 保存 typed failure kind；FND-3A 冻结 execution diagnostic amendment 后，FND-PORT-PROMOTE 由 interpreter leaf 自己包装为 `ResultV1<SnapshotLog>` 窄端口。orchestrator 只透传/排序，不按 `failure.kind` 生成 interpreter diagnostic。
- legacy 中当前未被 interpreter 消费的 `component/into/label/highlight_on/assertions` 不进入 private IR。
- V1 原生迭代通过新增受判别字段或 variant 完成；旧输入默认语义必须保持。
- 自定义变量解释由 interpreter 模块自有 importer/checker/mapper 扩展，不注册到 orchestrator 的统一解释器表。
- unknown 或未支持 variant 返回稳定 diagnostic，不尝试 legacy sampling fallback。

兼容证明：对 trace fixtures 同时执行 legacy adapter 和 V1 adapter，比较 snapshot 数、cell id/value/event/line/scope 和 diagnostic 顺序。

### 4.2 Manifest：结构化编译 consumer

目标：`ManifestV1` 直接编译为 `StageIR`，结构化 `AnchorRefV1` 不经过 legacy dotted string。

推荐边界（FND-2 先保持 package-private）：

```ts
function compileManifestV1(manifest: ManifestV1): ResultV1<StageIR>;
```

实现规则：

- 新旧 compiler 共享 private compile primitives，但各自拥有输入 adapter。
- FND-2 只由 manifest 包内测试消费，不从 package root 导出；PROG-2R 首个生产 consumer 接线时，experimental subpath export 与 orchestrator import 必须在同一提交出现。
- `annotation/indicator` 的 `{node, anchor}` 直接写入 StageIR 所需结构；禁止先拼接字符串再调用 `parseAnchorRef()`。
- `bind` 已是 direct channel；禁止补回 `snapshot.` 前缀再剥离。
- `pixel/cartesian2d` importer/check/map 属 manifest/space 模块。
- 新空间 adapter 必须提供模块自有 `import -> shape check -> semantic check -> map`，返回标准 `ResultV1`；core 不保存全局解释器映射。
- 自定义 check 只能收紧模块语义，不能绕过 core JSON shape、security、finite-number 和 ownership 检查。
- 当前 V1 不导出 dormant extension registry；首个真实第三方/内建扩展 producer 与 consumer 同切片落地时再引入。

兼容证明：对 V1 可表达的 legacy fixtures 比较 StageIR canvas/clock/spaces/nodes/timeline；另外以包含 `.` 的 node/anchor id 证明结构化路径无字符串歧义。

### 4.3 Projection/Geometry：预留所有权，不预埋空实现

投影属于 space/geometry 模块，不属于 orchestrator 或 layout fallback。

未来端口的最小语义：

```ts
interface ProjectionContext {
  viewport: { width: number; height: number };
  camera?: CameraSpec;
  fieldOfView?: FieldOfViewSpec;
}

interface ProjectionProvider<Input> {
  project(input: Input, context: ProjectionContext): ResultV1<readonly Point2D[]>;
}
```

约束：

- 2D、3D 或多维输入最终都明确投影到 x/y；layout 只消费投影结果及边界。
- camera、view、FOV 属 projection context；不得塞进通用 `style` 或由 layout 猜测。
- V1 当前没有真实 geometry consumer，因此只记录需求和 capability roadmap，不导出上述接口。
- 第一个实现切片必须同时包含 provider、space consumer、invalid/unsupported tests 和 capability fact。
- 第一个 provider 切片再冻结 `CameraSpec`/FOV 的坐标系、单位、near/far/aspect 语义；当前只冻结字段所有权，不冻结其公共 shape。

### 4.4 Emit：可信 legacy 与不可信 V1 分线

`traceEmit()` 保留为可信本地 legacy API；它不得成为 V1 emit port 的 fallback。

未来隔离端口应由独立模块实现：

```ts
interface IsolatedEmitRequestV1 {
  source: string;
  policyId: string;
}

interface IsolatedEmitExecutorV1 {
  execute(request: IsolatedEmitRequestV1): Promise<ResultV1<SnapshotLog>>;
}
```

在 sandbox gate 关闭前：

- capability provider 必须报告 `AV1_EMIT_ISOLATION_REQUIRED`；
- V1 executor 不得调用 `traceEmit`；
- 不产生 snapshots、stage、layout 或 final artifact；后续步骤标记为未尝试，而不是伪失败或空成功。

sandbox gate 的最低要求：

1. 独立低权限进程或等价 OS 权限边界；
2. 默认清空环境，只允许显式 env allowlist；
3. 默认禁止文件系统、网络、子进程和非协议 IPC；
4. IPC schema 版本化，并限制消息大小、数量和速率；
5. CPU/wall time、内存、snapshot、进程数限制；
6. timeout/violation 后终止整个进程树；
7. 禁止或严格限制系统调用和 inherited handles；
8. 临时 workspace 创建、权限、清理和异常恢复生命周期可证明；
9. policy artifact 与安全审计记录可版本化、可审计、可在目标平台重建，且审计记录不泄漏 secret/绝对敏感路径；
10. Windows 与实际声明支持的部署平台分别通过 escape、env/FS/network/process、memory/CPU、IPC flood、process-tree 和数据泄漏 abuse tests。

Conda 可用于建立验证环境；Docker/WSL 可作为实现载体候选。两者都不能替代上述逐项证据，也不要求本阶段先完成 Linux 环境验证。

### 4.5 Renderer/Export：编码与发布分离

目标：renderer 生产内存编码产物，publisher 负责文件系统提交；orchestrator 不直接写文件。

模块责任：

| 模块 | 输入 | 输出 | 不负责 |
|---|---|---|---|
| P0.3 narrow render seam | 现有 renderer inputs + resolved format config | 现有 PNG/Lottie producer 的规范化内存结果 | 完整共享 timeline/RenderPlan、文件路径、目录、重试 |
| PNG encoder | 现有 PNG render input | ordered in-memory PNG frames | MP4、最终写盘 |
| Lottie encoder | 现有 Lottie render input | in-memory JSON/bytes | silent capability drop |
| MP4 adapter | PNG/frame stream + frozen codec config | in-memory/temp encoded artifact | 选择默认 policy |
| publisher | encoded artifacts + destination | staged/committed publish result | 解释 StageIR |

每个拥有 capability ID 的 adapter 自己声明 facts 和 checker；orchestrator 在 PROG-2R 聚合注入的 facts，不维护按 backend 硬编码的中央映射。PNG/keyframes 当前没有 `CapabilityIdV1`，其可用性由真实内存 producer 和逐格式结果证明，不虚构 capability fact。

FND-4 只围绕现有 `renderPngFrames`/`renderLottie` 建立窄的 in-memory encoder/result/capability seam，不建立完整共享 `RenderPlan`。完整 RenderPlan 仍在 P4 由 planner producer 与 Canvas/Lottie consumers 同切片接线。

`unsupported=error` 必须在 final commit 前整体失败；`unsupported=report` 只提交成功格式并保留每个缺失 capability 的诊断。`maxOutputBytes` 由 PROG-2R execution assembler 在全部请求格式编码完成后、返回 ExecutionResult/调用 publisher/创建 staging 前按实际 produced artifact 总字节检查；超限保留各格式已经发生的真实 status，追加 job-level `AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED` 并令 execution `ok:false`、publish `not_attempted`。publisher rollback 只处理已经进入 publish 后的 commit/recovery 失败。

### 4.6 Orchestrator：最后接线

只有 4.1、4.2、FND-3A result amendment、最小 render/export consumer 和全部首批 capability fact producers 通过后才实现 PROG-2。

orchestrator V1 executor 负责：

1. 调用 contracts parser；
2. 读取底层 capability facts；
3. 调用 source、manifest、layout、render/export 端口；
4. 保留 diagnostic 顺序和 path；
5. 生成逐阶段、逐格式结果；
6. 不执行 I/O、不读取 env/provider/CLI 状态。

V1 executor API 不接受也不读取 legacy `allowEmit`。`allowEmit` 仅存在于 legacy trusted-local characterization。

它不负责：

- 合成 legacy watch 字段；
- 解析 dotted anchor；
- 在 backend unsupported 时换另一 backend；
- 在 emit isolation 缺失时调用 `node:vm`；
- 把空数组、空对象或 skipped 步骤包装成成功。

## 5. 扩展性规则

### 5.1 无阻塞原生迭代

V1 后续原生增强必须满足：

- optional 字段新增时，缺失仍产生已冻结默认语义；
- 新 variant 通过 discriminant 增加，旧 parser/consumer 对未知 variant 明确失败；
- parser、module mapper、consumer、capability fact 和测试同切片提交；
- 旧 fixture 通过差分测试，禁止连锁修改无关包；
- 对公共符号先走 experimental，真实双端接线后才提升 stable。

### 5.2 模块自有扩展

模块可以在内部提供胶水、覆写导入和检查函数，但必须满足：

- importer/checker/mapper 与其解释器映射保存在所属模块；
- core/orchestrator 只认识标准 Result、diagnostic 和 capability fact；
- 自定义检查不能放宽 core 安全和结构约束；
- 扩展失败不可触发其他模块的隐式 fallback；
- 扩展点没有真实 consumer 时只记录 requirement，不导出 dormant API。

## 6. 模块实现切片与门禁

### FND-1：Interpreter private watch plan

允许范围：`packages/interpreter/**` 和专属测试。
产物：private `TraceWatchPlan`、legacy/V1 adapters、package-private `executeTraceSourceV1` consumer。
门禁：FND-WATCH-001..008、legacy/V1 snapshot differential、无 orchestrator/contracts stable 修改。

### FND-2：Manifest V1 compiler

允许范围：`packages/manifest/**` 和专属测试。
产物：共享 private compile primitives、package-private `compileManifestV1` consumer、结构化 anchor path。
门禁：FND-MFT-001..010、StageIR differential、dot-containing anchor test、无 lossy stringify。

FND-1 与 FND-2 可并行；二者不得编辑同一 contracts 或 orchestrator 文件。

### FND-3A：Execution result algebra

前置：FND-1/FND-2 PASS。
允许范围：contracts experimental 专属文件/测试；先文档/API review，后单一 owner 实现。
产物：由单一 contracts owner 同时完成 D-EXEC-001/002/003 与 D-CAP-004 amendment；本切片不声明 backend support facts。D-CAP-004 必须新增 `AV1_CAP_INVENTORY_INVALID` 到 DiagnosticCodeV1/DetailsByCode/SourceByCode；`AV1_FORMAT_UNSUPPORTED` 只允许 Lottie/MP4 的精确 capability 组合；`AV1_FORMAT_FAILED` 改为 format/cause discriminated union：PNG/keyframes 禁止 capabilityId，Lottie 只允许 Lottie capability，MP4 只允许 export.mp4，legacy_mp4_encode_failed 只允许 MP4。D-EXEC-003 分离 renderer-owned candidate、public canonical artifact 与 orchestrator-private verified publish batch，新增 `AV1_OUTPUT_ARTIFACT_INTEGRITY_FAILED` code/details/source mapping，并冻结 runtime byte/integrity verification；`AV1_OUTPUT_HANDOFF_INVALID` 延后到 PUB-PORT-PROMOTE 与首个 acquisition consumer 同 checkpoint 的 targeted amendment，避免 dormant code；全部要正负 compile guards/contract tests；FND-FACTS leaf agents禁止并发修改 contracts。
门禁：不能把未来 backend/sandbox 设为 supported；没有 consumer 的 convenience helper 不导出。

冻结 amendment：

```ts
type FormatResultV1 =
  | { format: RequestedFormatV1; status: "produced"; artifacts: EncodedArtifactV1[] }
  | { format: RequestedFormatV1; status: "unsupported"; diagnostics: DiagnosticV1[] }
  | { format: RequestedFormatV1; status: "failed"; diagnostics: DiagnosticV1[] }
  | {
      format: RequestedFormatV1;
      status: "not_attempted";
      blockedBy: "source" | "manifest" | "layout" | "capability" | "limit";
    };
```

- format 列表始终保持 exact requested order/cardinality，包括 error/report 和早期失败；
- source/manifest/layout 失败时所有格式为 `not_attempted`；
- `unsupported=error` capability preflight 保留 unsupported 项，其他项为 `not_attempted`，不调用 encoder/publisher；
- `unsupported=report` 保留完整格式列表，produced 与 unsupported/failed 可并存；只有 produced artifacts 交给 publisher；
- `blockedBy:"limit"` 只用于 frame/duration 等在对应 backend 调用前触发的 gate；post-encode actual byte gate 不回写 format status；
- zero produced 始终 execution failed；publish 为 `not_attempted`。

同一 amendment 冻结 job-level trace diagnostics，避免 FND-1 猜测 public code：

| Code | Source | 必需 details |
|---|---|---|
| `AV1_SOURCE_EXECUTION_FAILED` | interpreter | `mode:"trace"`、`causeCode:"interpreter_error"|"step_limit"` |
| `AV1_SOURCE_NO_SNAPSHOTS` | interpreter | `mode:"trace"` |

message 不逐字稳定；causeCode、severity=error、source 和 path absent 属兼容面。

实现该 amendment 时必须同步修改 `DiagnosticSourceV1`、`DiagnosticCodeV1`、`DiagnosticDetailsByCodeV1`、`DiagnosticSourceByCodeV1` 与 compile guards：source union 增加 `"interpreter"`；两个 code 映射到 interpreter；guards 锁定 severity=error、path absent 和 exact causeCode。只改文档表格不算完成。

Encoded artifact amendment：

- renderer experimental port 返回 renderer-owned、非 contracts 的 exported experimental `EncodedArtifactCandidateV1`：只允许从 `@onda/renderer/experimental` 导入，package root/stable 不导出；`kind:"bytes"` 只允许 `Uint8Array`，`kind:"json"` 只允许 runtime-safe `JsonValueV1`，可带 declared byteLength，但不含 assembler-owned logicalArtifactId/integrity；candidate 首次 export 与 PROG-2R 首次 import 必须在同一原子 checkpoint 接线；public `EncodedArtifactV1` 不暴露这两个可变 runtime value；
- JSON candidate 禁止 cycle、accessor、symbol key、稀疏/附加属性数组、非 plain object、undefined/function/bigint 和非有限 number；
- execution assembler 一次性规范化：bytes 为 RFC 4648 standard base64 string（含 padding），JSON 为无空白 `JSON.stringify` UTF-8 string；public variant 以 `contentEncoding:"base64"|"utf8-json"` 区分，content 只允许 immutable string；
- execution assembler 重算实际长度并验证 candidate declared `byteLength` 是相等的 non-negative safe integer；任何错配使整个格式 failed，causeCode=`invalid_encoded_artifact`；
- assembler 按 `${format}:${artifactIndex}`（artifactIndex 是该格式内零基十进制 index）生成 `logicalArtifactId`；producer 不得声明，且不得从 `suggestedRelativeName` 推导；
- actual maxOutput 汇总只用 verified lengths；safe-integer overflow 使用 `AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED.details.actualBytes="greater-than-max-safe-integer"`；
- execution assembler 生成 owner-isolated canonical byte copy，计算 lowercase 64-hex SHA-256，并递归冻结 execution result 的全部对象/数组/artifacts；public content/byteLength/integrity 只作观察；max gate 消费 private snapshot；
- 只有最终 `execution.ok:true` 才为其中 produced artifacts 生成 orchestrator-private `VerifiedPublishBatch`；failed execution 不生成 batch。对外只在 workspace integration 中表现为不可构造 opaque handle，真实 canonical bytes、trusted length/digest、logicalArtifactId 与所绑定 frozen execution result identity 保存于 module-private WeakMap；调用方不能读取或同步改写 expected metadata；
- PUB-1 不接受裸 ExecutionResult，只接受 `{execution,verifiedBatch}` private handoff；orchestrator-owned materializer 先验证 handle membership/result identity，再完全不读取 public content/byteLength/integrity，按每个 private record 的确定性首错顺序 `canonicalization -> byteLength -> digest` 自检；任一失败返回含 private stable logicalArtifactId 的 `AV1_OUTPUT_ARTIFACT_INTEGRITY_FAILED` 且不创建 staging；全部匹配后只向 publisher 返回一份新 private byte copy。这属于完整性检查，不重算 max policy；
- 同一 internal subpath 提供 `acquireVerifiedPublishHandoffV1(execution)`：只对 WeakMap 中同一递归冻结的 `ok:true` execution identity 返回 `{execution,verifiedBatch}`；failed execution 以 `AV1_OUTPUT_HANDOFF_INVALID/details.reason="execution_not_successful"` 拒绝，foreign/clone/substituted identity 以 `reason="unrecognized_execution_identity"` 拒绝；source=export、severity=error、path absent；该 code/details/source mapping 由 PUB-PORT-PROMOTE 内单一 contracts owner 与首个 runtime consumer 原子增加，不在 FND-3A 提前实现；不重新执行/编码，不从 public digest 重建 batch；
- batch/materializer 在 PROG-2R 内部保持未导出；到 `PUB-PORT-PROMOTE + PUB-1` 时与 CLI consumer 同一 checkpoint 经 `@onda/orchestrator/internal/publish-v1` 接线。Node/TS export map 使该 subpath 技术上可被依赖者导入，因此它被诚实分类为 internal/unsupported package surface（无 semver 承诺），不是安全边界；仓库必须用静态 import allowlist 只允许 CLI publisher 与 orchestrator 自有测试，另以 root/experimental negative guard 防止回导；禁止进入 contracts、package root、stable/experimental public surface 或形成 dormant 中间提交。

### FND-4：Renderer/export ownership seam

前置：FND-3A PASS。
允许范围：renderer 内部 planner/encoder seam 与专属测试；publisher 另切片。
产物：围绕现有 PNG/Lottie 路径的 PNG、Lottie 和 keyframes 窄内存 producer/result seam；renderer-owned `EncodedArtifactCandidateV1` 是 `@onda/renderer/experimental` exported type，package root/stable 不导出，并与同 checkpoint 的 PROG-2R 首个 consumer 原子接线；不进入 contracts；与 Lottie producer 同切片产生 `lottie.path.simple/general` facts。
门禁：不得创建 PNG/keyframes 虚构 capability ID，不得声明 MP4 fact；不得创建完整 RenderPlan；默认 fixture 差分、format order、内存结果、无 I/O core。

### FND-FACTS：首批 capability producer 闭合

前置：FND-1/FND-2/FND-4 已建立实际 adapter/producer seam。各叶子任务可按文件所有权并行。
产物与 owner：

| Capability ID | Producer literal | 实现 owner | 当前事实 |
|---|---|---|---|
| `emit.execution` | `emit-adapter` | interpreter 的 V1 emit adapter | unsupported；closure 指向 SEC-EMIT |
| `space.geometry2d` | `space-adapter` | manifest/space adapter | unsupported；`pixel/cartesian2d` 不需要此 fact |
| `lottie.path.simple` | `renderer` | Lottie encoder | supported，由现有 simple path producer 证明 |
| `lottie.path.general` | `renderer` | Lottie encoder | unsupported，保留 closure |
| `export.mp4` | `export-adapter` | `packages/renderer/src/export-adapter-v1.ts` package-private pure adapter（FND-FACTS-EXPORT） | unsupported，直到真实内存 MP4 producer 与安全资源门禁接线 |

FND-FACTS-EXPORT 在 PROG-2R 前创建 `packages/renderer/src/export-adapter-v1.ts` 及专属 test：只生产无 I/O 的 MP4 fact/provider 与窄 executor dependency，不执行 ffmpeg、不写文件；先保持 package-private。PUB-1 不创建或重算 capability，只消费 execution produced artifacts。FND-PORT-PROMOTE 时该 provider 随 renderer experimental subpath 与 orchestrator consumer 原子接线。FND-FACTS 只建立各模块自有 producer；inventory completeness、duplicate/missing producer 和请求映射由 PROG-2R 聚合测试证明。

Capability diagnostic amendment 必须产生唯一 RED：

| 情形 | Code / source / details | Severity |
|---|---|---|
| inventory 缺项或重复 | `AV1_CAP_INVENTORY_INVALID` / capability / `{capabilityId,constraint:"missing"|"duplicate"}` | 始终 error，path absent |
| unsupported fact preflight | 一般为 `AV1_CAP_UNSUPPORTED`；emit 唯一例外为 `AV1_EMIT_ISOLATION_REQUIRED` | error policy=error；warning policy=report |
| encoder 接受请求后发现已建模内容能力不支持 | `AV1_FORMAT_UNSUPPORTED` / renderer 或 export；只允许 Lottie 的精确 path capability 或 MP4 的 `export.mp4` | error policy=error；warning policy=report |
| 宣称 supported 后 runtime failure | `AV1_FORMAT_FAILED` / renderer 或 export / format/cause discriminated details | error policy=error；warning policy=report |

`AV1_FORMAT_FAILED` 精确 algebra：PNG/keyframes 的 `encoder_error|invalid_encoded_artifact` 无 capabilityId；Lottie 同两项 cause 只允许 `lottie.path.simple|lottie.path.general`；MP4 同两项 cause 只允许 `export.mp4`；`legacy_mp4_encode_failed` 只允许 `{format:"mp4",capabilityId:"export.mp4"}`。原始命令/异常不进入公共 diagnostic。

`AV1_FORMAT_UNSUPPORTED` 精确 algebra：只允许 `{format:"lottie",capabilityId:"lottie.path.simple"|"lottie.path.general"}` 或 `{format:"mp4",capabilityId:"export.mp4"}`。PNG/keyframes 当前没有 capability ID，内容拒绝/encoder 失败必须进入其无 capabilityId 的 `AV1_FORMAT_FAILED`，不得虚构 capability。

### FND-PORT-PROMOTE：端口接线切片

原子集成前置：FND-1/FND-2/FND-3A/FND-4/FND-FACTS 独立 PASS。FND-PORT-PROMOTE 不是 PROG-2R 的“已完成前置”，两者作为一个 integration checkpoint 一起验证。
由 interpreter、manifest、renderer leaf owners 与 orchestrator owner 在同一集成 checkpoint 协作：三个 leaf packages 各自增加窄 experimental subpath export，orchestrator 同提交首次导入消费。仅暴露 trace/compile/encode/fact providers；interpreter leaf 自己把 private failure 映射为已冻结 ResultV1 diagnostic；禁止深路径导入、提前 root export 或把 private IR/checker registry 暴露为跨包类型。

### SEC-EMIT：隔离执行实现（独立路线）

不阻塞 trace 主线的底层接线，但阻塞 V1 emit supported。
任何实现前先冻结 threat model、目标平台和 policy artifact。完成第 4.4 节全部 gate 后才能把 capability 从 unsupported 改为 supported。

### PROG-2R：Orchestrator V1 executor

前置：FND-1、FND-2、FND-3A、FND-4、FND-FACTS 独立 PASS；SEC-EMIT 可以未完成，但 emit 必须返回 isolation required。
产物：通过原子的 FND-PORT-PROMOTE + PROG-2R checkpoint，将 interpreter/manifest/renderer experimental subpath exports 与首个 orchestrator imports 同提交接线；唯一纯内存 executor、真实 capability aggregation、逐阶段/逐格式 result。
门禁：不得含底层 fallback；trace/default vertical path 成功；执行 INT-002、INT-004(V1 half)、INT-006(core propagation)、FND-EXEC-001/002、FND-ARTIFACT-001..007、FND-LIMIT-001、EXP-010/011 execution-only、CAP-001..009 与 CAP-011..020 的 execution 部分；emit exact diagnostic 为 `code=AV1_EMIT_ISOLATION_REQUIRED`、`severity=error`、`source=capability`、path absent、`details={sandboxPolicyRequired:true}`、roadmapId 来自 emit fact，且 `traceEmit/traceCode/manifest/layout/encoder` spies 全部为 0。通过静态 dependency audit 证明无 fs/CLI/publisher import。

### PUB-PORT-PROMOTE + PUB-1：CLI export publisher

前置：PROG-2R 产生纯内存 execution result。
允许范围：单一 contracts owner 的 handoff diagnostic targeted amendment/guards，orchestrator internal publish handoff/materializer、专属 test、package export map/import-allowlist guard，以及 `packages/cli/src/export-publisher-v1.ts`、专属测试和最小 CLI integration；最多 10 个主要文件，不修改 renderer 或 orchestrator execution 语义。
产物：CLI publisher integration 把 runner 返回的同一 frozen successful execution 交给 `acquireVerifiedPublishHandoffV1`，取得 opaque handoff 后才调用只接受 handoff 的低层 publisher；低层入口经 orchestrator-owned materializer 从 private backing 取得 canonical byte copy 后只写该 copy；acquisition/materializer 都不读取 public artifact content/byteLength/integrity；staging、commit、rollback/recovery；不得改写 ExecutionResult 或成为 maxOutputBytes 语义 owner。
门禁：`AV1_OUTPUT_HANDOFF_INVALID` code/guards、internal/unsupported subpath、acquisition 与首个 CLI import 同 worktree/checkpoint/commit，无 dormant intermediate；export-surface guard 锁定 no root/experimental re-export、无 semver 承诺和 production consumer allowlist=`packages/cli/src/export-publisher-v1.ts`；orchestrator 自有测试只允许就地测试，不作为 production consumer；CAP-010、PUB-001..008；execution failed（含 actual bytes 超限）时不存在 verified batch，CLI integration 不调用 acquisition/低层 publisher；foreign/clone/substituted identity 在 staging 前结构化失败；test-only private-record fault injection 锁定 canonicalization→length→digest 首错顺序，且不进入 production export；进入 publish 后的 commit failure 才测试 rollback/recovery；绝对路径和底层异常只进入受控审计。

### PROV-PORT-PROMOTE + PROV-1 + CLI-PROVIDER-1：Provider candidate integration

前置：原子 FND-PORT-PROMOTE + PROG-2R、PROG-3 与 PUB-PORT-PROMOTE + PUB-1 checkpoints PASS。
允许范围：orchestrator 新 `runner-v1.ts`、`schema-v1.ts`、专属 test、experimental barrel/package export map，以及 CLI 显式 `generate-v1` command integration 与专属 test；最多 9 个主要文件。禁止修改现有 `runner.ts`、orchestrator root `index.ts` 或 legacy result/options。
产物：新增 `runProviderArtifactV1`，只从 `@onda/orchestrator/experimental` 导出；provider 只生产 unknown candidate artifact，runner 调 V1 parser/executor，并使用 V1 diagnostics 做有界 retry。同一 checkpoint 的唯一首个 production consumer 是显式 opt-in `onda generate-v1` CLI command：成功时把 runner 返回的原对象交给 CLI publisher integration，由后者通过 internal acquisition seam 取得 handoff；experimental result 仍只含 execution，不暴露 batch。现有默认 `onda generate` 不切换。
PROV-1 retry contract：

以下 algebra 属 orchestrator-owned experimental surface，与 `runProviderArtifactV1` 同时 export/import；不进入 contracts 或 orchestrator root：

```ts
type AttemptOutcomeV1 =
  | { readonly attempt: number; readonly kind: "provider_failed" }
  | {
      readonly attempt: number;
      readonly kind: "parse_failed";
      readonly diagnostics: readonly DiagnosticV1[];
    }
  | {
      readonly attempt: number;
      readonly kind: "execution_failed";
      readonly execution: Extract<ExecutionResultV1, { ok: false }>;
      readonly diagnostics: readonly DiagnosticV1[];
    }
  | {
      readonly attempt: number;
      readonly kind: "execution_succeeded";
      readonly execution: Extract<ExecutionResultV1, { ok: true }>;
    };

type GenerateProgramV1Result =
  | {
      readonly ok: true;
      readonly reason: "success";
      readonly attempts: readonly AttemptOutcomeV1[];
      readonly execution: Extract<ExecutionResultV1, { ok: true }>;
    }
  | {
      readonly ok: false;
      readonly reason: "non_retryable" | "retry_exhausted";
      readonly attempts: readonly AttemptOutcomeV1[];
      readonly diagnostics: readonly DiagnosticV1[];
    }
  | {
      readonly ok: false;
      readonly reason: "provider_call_failed";
      readonly attempts: readonly AttemptOutcomeV1[];
      readonly attempt: number;
      readonly maxAttempts: 3;
    };
```

- 固定 `MAX_ATTEMPTS_V1=3`（首次 + 2 次 retry），本切片不暴露可配置 maxRetries；
- 每轮产生统一 `AttemptOutcomeV1`：`provider_failed`、`parse_failed{diagnostics}`、`execution_failed{execution,diagnostics}` 或 `execution_succeeded{execution}`；attempt 从 1 连续递增，parse_failed 明确没有 execution 字段；
- 只有当该 attempt 的全部 error diagnostics source 都属于 `parser|interpreter|manifest|layout` 时才可 retry；任一 `capability|renderer|export` error 立即以 `reason:"non_retryable"` 停止；
- runner 为每轮创建递归冻结的 outcome/diagnostic snapshot；retry request 只携带上一 parse/execution failed outcome 的 readonly 完整 diagnostics，保持 path/details/roadmap、顺序与对象不被 provider 改写；
- success variant 固定为 `{ok:true,reason:"success",attempts,execution}`，最后 outcome 必须是 execution_succeeded，execution 为同一对象；
- non_retryable variant 固定为 `{ok:false,reason:"non_retryable",attempts,diagnostics}`，最后 outcome 必须是 parse_failed/execution_failed，diagnostics 精确等于该 outcome diagnostics；
- 第 3 次 parse/execution 仍失败返回 `{ok:false,reason:"retry_exhausted",attempts,diagnostics}`；attempts 长度精确为 3，diagnostics 精确等于最后 attempt diagnostics，不要求存在 execution；
- provider throw/reject 不 retry，返回 `{ok:false,reason:"provider_call_failed",attempts,attempt,maxAttempts:3}`；最后 outcome 为 provider_failed，attempt/attempts 序号一致；无 public diagnostics，原始异常仅受控内部审计；
- 四个 result variant 不允许额外可选字段互相渗透；不伪造 provider diagnostic。

Legacy coexistence 冻结：现有 root `generateProgram`、`GenerateProgramOptions.maxRetries`、`GenerateProgramResult`、默认 `onda generate` 与 characterization 全部保持逐字段/行为不变；它们不调用或包装 V1 runner。`runProviderArtifactV1` 不接受 maxRetries，固定 3 attempts，只由 `onda generate-v1` 消费。experimental export 与 CLI import 必须同 worktree/checkpoint/commit，任一侧不能先形成 dormant commit。

门禁：INT-003、PROV-001..006（覆盖 INT-005）；experimental surface/root-negative compile guards；CLI command success 必须走 acquire→publisher 且不重复执行；CodeGraph caller 精确包含 `generate-v1` production caller；provider 不执行 source、不编译 manifest、不编码格式、不生产 ExecutionResult；legacy generation characterization 保持。

## 7. 验证矩阵

| ID | 验证 | 期望 |
|---|---|---|
| FND-WATCH-001 | 最小 V1 watch | 直接产生与 legacy baseline 等价 SnapshotLog |
| FND-WATCH-002 | by_value/by_index | identity 语义不变 |
| FND-WATCH-003 | x/y point binding | point series 等价 |
| FND-WATCH-004 | every_nth/targets | 采样边界与显式 targets 顺序等价；V1 缺失 targets 物化为全部声明 channels |
| FND-WATCH-005 | scope entry | scope 传播等价 |
| FND-WATCH-006 | legacy 无用字段 | 不进入 private plan，不影响结果 |
| FND-WATCH-007 | targets differential | omitted=全部声明 channels；explicit 保序；legacy omitted 保持旧语义 |
| FND-WATCH-008 | unsupported/dependency audit | unsupported 无 fallback；interpreter 不依赖 orchestrator/CLI/provider |
| FND-MFT-001 | 最小 V1 manifest | StageIR 与可表达 legacy baseline 等价 |
| FND-MFT-002 | structured annotation | 直接保留 node/anchor |
| FND-MFT-003 | id 含 `.` | 无 split/stringify 歧义 |
| FND-MFT-004 | indicator | 直接编译为 `layoutRole:"indicator" + anchorTo` |
| FND-MFT-005 | direct bind | channel 不补/删前缀 |
| FND-MFT-006 | pixel default stage | 默认语义等价 |
| FND-MFT-007 | cartesian2d ranges | finite checks 与映射归 manifest/space |
| FND-MFT-008 | unknown adapter | 结构化失败，无 pixel fallback |
| FND-MFT-009 | 内建 cartesian2d/space checker | semantic check 不能绕过 core shape/security；第三方覆写测试延期到首个真实扩展切片 |
| FND-MFT-010 | dependency audit | manifest 不依赖 orchestrator/CLI/provider |
| FND-EXEC-001（PROG-2R） | source failed | manifest/layout/formats 为 `not_attempted`，保持 exact format order/cardinality |
| FND-EXEC-002（PROG-2R） | emit isolation 缺失 | exact diagnostic；source/downstream spies 为 0；静态证明无 publisher dependency |
| FND-ARTIFACT-001..007 | EncodedArtifact runtime | kind/content XOR、JSON-safe/UTF-8、byteLength/SHA-256、错配 failed、safe-sum、gate 后突变隔离 |
| FND-EXP-001（FND-4） | PNG/Lottie/keyframes seam | 内存 producer 可用；仅 Lottie 已有 capability IDs/facts |
| EXP-010（PROG-2R） | unsupported=error | unsupported 项保留、其他项 not_attempted；encoder 不调用，execution-only |
| EXP-011（PROG-2R） | unsupported=report | 完整 formats 列表；non-produced 无 artifacts，execution-only |
| FND-LIMIT-001（PROG-2R） | actual byte limit | 保留真实 format statuses；job-level failed，execution-only |
| FND-DEPLOY-001 | Conda/独立 Node clean install | frozen install/test/build/PNG 可重建 |
| FND-SEC-001 | sandbox policy absent | emit capability 保持 unsupported |

测试 owner 冻结：PROG-2R 测 execution result、artifact runtime validation、post-encode actual byte gate 与 dependency-free orchestration；PROG-3 测 INT-001/CLI presentation；PROV-1 测 INT-003/005；PUB-1 测 CAP-010、只转交 produced artifacts、failed execution 不调用 publisher、staging/commit/rollback。

## 8. Checkpoint 审核协议

每个 FND 切片自动运行：

1. API/依赖审阅：端口是否属于正确模块，是否有 dormant export 或反向依赖；
2. 行为审阅：legacy/V1 differential 是否覆盖默认和失败语义；
3. 安全审阅：是否把 timeout/Conda/container availability 误报为 sandbox；
4. 测试审阅：测试 ID、spy、负向断言和诊断精度是否真实证明实现；
5. 定向 test/build；
6. 全量 `pnpm test`、`pnpm build`；
7. 绿色且工作树仅含本切片时自动提交。

任一审阅为 Request changes 时自动修订并重审，不进入下一个切片。

## 9. 当前结论

- 可继续：FND-1/FND-2 的实现前审阅与并行实现；Conda/独立 Node 部署复验脚本化。
- 暂停：原 PROG-2、PROG-3、stable promotion。
- 禁止：让 orchestrator 合成底层兼容数据、把 `traceEmit` 接到 V1、宣称 Docker/Conda 已满足 emit sandbox、提前导出 projection/extension dormant API。
- 恢复集成的条件：FND-1、FND-2、FND-3A、FND-4、FND-FACTS 独立 PASS；随后执行并通过一个原子的 `FND-PORT-PROMOTE + PROG-2R` integration checkpoint，不能要求 PORT 在 consumer 出现前单独 PASS。
