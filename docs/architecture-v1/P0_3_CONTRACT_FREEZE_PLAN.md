# AV1-P0-T3 Contract Freeze 准备稿

> 状态：Prepared for review；只准备决策，不授权生产实现
> 前置：64 个 characterization fixture 已接受，review gate 15/15 通过
> 审核输入：`ARCHITECTURE_IMPLEMENTATION_REVIEW.md`

## 1. 机械退出门禁

本文件中每个约束实现的决定都必须有 D-* ID 和状态。允许状态：

- `Proposed`：等待用户接受，不得作为实现输入；
- `Accepted`：用户明确接受，并记录日期；
- `Deferred`：暂不实现。capability deferral 必须记录 unsupported code、roadmap、关闭条件和测试；behavior-debt deferral 必须记录 roadmap、兼容影响和关闭测试，不强制 unsupported code；
- `Rejected`：不得实现。

CF-1 只有在以下条件同时成立时通过：

1. 所有 D-* 均为 Accepted、Deferred 或 Rejected；
2. Accepted 有测试 ID；Deferred 按 capability/behavior-debt 分类满足上述字段；
3. API reviewer 与 security reviewer 均 PASS；
4. 用户明确接受最终 decision registry。

禁止用标题中的“建议”“已确定”绕过状态列。生产实现只能在 Checkpoint CF-A PASS 后启动。

## 2. Decision registry

统一接受记录：用户于 2026-07-15 接受本表推荐决策整包；`D-CLK-001` 按推荐方案登记为 behavior-debt Deferred，其余推荐项登记为 Accepted。

| ID | Status | 决策摘要 | 依据/接受记录 | Test / close gate |
|---|---|---|---|---|
| D-BEH-001 | Accepted | 当前布局缺陷作为已知行为基线；架构切片不修改布局策略或 fixture。 | 用户，2026-07-15 | 64 fixtures；review gate |
| D-SEC-001 | Accepted | V1 部署入口中 emit 当前为 unsupported；parser 可识别 emit，但 executor 不得调用 `traceEmit` 或发布产物。 | C-001 / LLM trust boundary | SEC-EMIT-001..003 |
| D-SEC-002 | Accepted | emit supported 的退出条件为独立低权限进程、版本化 sandbox policy、ambient authority 清理、资源/FS/network/process/IPC 控制和跨平台滥用证据。 | C-001 / STRIDE | SEC-EMIT-010..019 |
| D-SEC-003 | Accepted | 现有 `--allow-emit` 仅为 unsafe/local-only transitional；不计入部署能力，不可由 V1 executor 调用。 | 当前行为兼容 | SEC-EMIT-004；P6 close |
| D-ART-001 | Accepted | `ProgramArtifactV1.version` 精确为 `"1"`，严格 trace/emit source union，export 必填，边界 parser 返回 Result。 | Target `5.1 | ART-001..008 |
| D-ART-002 | Accepted | 拒绝未知顶层/source/export 字段；Manifest style extension 继续作为显式扩展字典。该决定不等于 `ManifestV1`/`WatchConfigV1` 深层 schema 已冻结。 | 边界严格性/兼容 | ART-009..012 |
| D-DSC-001 | Accepted | `WatchConfigV1`/`ManifestV1` 采用已消费字段的最小严格 schema；无用 legacy 字段排除，必要兼容 glue 只留在所属模块。 | 用户逐项确认，2026-07-17；`DEEP_SCHEMA_EXTENSION_DECISIONS.md` | WAT-001..020；MFT-001..016 |
| D-DSC-002 | Accepted | 原生迭代只做可加式字段/variant；改变既有含义、默认或必填性必须使用新 version/policy，并通过旧 V1 parse-equivalence 与 impact gate。 | 用户逐项确认，2026-07-17 | EVO-001..006 |
| D-DSC-003 | Accepted | 扩展模块自有 import/check/map 与解释器映射；core 只按显式 module/version envelope 分发和合并标准 Result，不保存中央解释器映射。 | 用户逐项确认，2026-07-17 | MOD-001..008；首个真实模块切片关闭 |
| D-DSC-004 | Accepted | 未来几何/3D/多维由空间模块投影到 x/y；projection context 预留 viewport/camera/FOV/view 参数，但无真实 adapter 前只作 private 文档约束。 | 用户逐项确认，2026-07-17 | PRJ-001..008；首个 3D/多维 adapter 切片关闭 |
| D-OWN-001 | Accepted | 唯一纯内存 executor 归 `@onda/orchestrator`，目标模块 `packages/orchestrator/src/execute.ts`；禁止 fs、provider、CLI 依赖。 | I-001 | OWN-001..004 |
| D-LEG-001 | Accepted | legacy directory 文件矩阵、program.json 优先级、冲突、缺失、debug mirror 与 P6 删除条件按 `4 冻结。 | I-002 | LEG-001..012 |
| D-LEG-002 | Accepted | 无 version 的现有 `program.json` 由 legacy adapter 识别并迁移；unknown version 仍 hard fail。 | 现有 generate 兼容 | LEG-013..016 |
| D-LEG-003 | Accepted | `ops.json` 只进入 orchestrator-owned transitional LegacyOpsExecutionRequest；不得进入 ProgramArtifact/stable contracts，P6 删除。 | RWOp 兼容 | LEG-017..022；P6 close |
| D-SMP-001 | Accepted | V1 Sampling 为严格 discriminated union；`every_nth.n` 必填 safe integer >=1；on_write 禁止 n/debounce。 | C-002 | SMP-001..007 |
| D-SMP-002 | Accepted | V1 targets 缺失表示所有已声明 watch channels；legacy adapter 显式保存旧语义。 | 当前语义未定义 | SMP-008..010 |
| D-SMP-003 | Accepted | targets 重复值失败而非规范化；n 上限为 `Number.MAX_SAFE_INTEGER`。 | 避免隐藏输入改写 | SMP-011..013 |
| D-SMP-004 | Accepted | 未知或旧策略返回稳定 unsupported，不得映射为 on_write。 | C-002 | SMP-014..017 |
| D-ANC-001 | Accepted | V1 AnchorRef 为非空 `{node,anchor}`；parser/manifest/layout 按 `6 分阶段验证。 | I-005 | ANC-001..008 |
| D-ANC-002 | Accepted | legacy string 维持“第一个点号分隔”，空段失败；只存在 CLI adapter，绑定 P6 删除。 | 行为兼容 | ANC-009..012 |
| D-DIAG-001 | Accepted | Diagnostic 基础字段、segment-array path、message 兼容性和稳定排序按 `7 冻结。 | I-004 | DIAG-001..007 |
| D-DIAG-002 | Accepted | parser/resolver 使用 ResultV1；execution value 单独表达 complete/partial 与逐格式状态。 | partial 语义闭合 | DIAG-008..012 |
| D-DIAG-003 | Accepted | 本阶段稳定 code/details 表按 `7.3 冻结；映射不得丢 elements/suggestions。 | I-004 | DIAG-013..020 |
| D-EXEC-001 | Accepted | `FormatResultV1` 增加带 `blockedBy` 的 `not_attempted`；所有分支保持 exact requested-format order/cardinality。 | 自动 API/DAG + security/test checkpoint，2026-07-17 | FND-EXEC-001/002；CAP-007..020 |
| D-EXEC-002 | Accepted | trace job-level failure 使用 `AV1_SOURCE_EXECUTION_FAILED/NO_SNAPSHOTS`，不把未运行 backend 伪装为 format failed。 | 自动 API/DAG + security/test checkpoint，2026-07-17 | FND-WATCH-008；FND-EXEC-001 |
| D-EXEC-003 | Accepted | renderer-owned candidate 与 public encoded artifact 分离；public content/integrity 仅观察且 result 递归冻结；internal acquisition 仅凭同一 successful result identity 取得 private batch，publisher 不以 public 字段为信任根，按 canonicalization→length→digest 自检并写 private copy。 | 自动 API/DAG + security/test checkpoint，2026-07-17 | FND-ARTIFACT-001..007；FND-LIMIT-001；PUB-007/008 |
| D-STAB-001 | Accepted | stable/experimental/private/transitional 的类型级清单按 `8.1。 | I-003 | API-001..006 |
| D-STAB-002 | Accepted | dormant 字段/union member 按 `8.2 删除、V1 排除或 transitional，不只移动顶层类型。 | API review | API-007..012 |
| D-STAB-003 | Accepted | 无仓库 consumer 的 dormant 根导出直接移动到 experimental；迁移说明记录 breaking surface。 | CodeGraph impact | API-013..015 |
| D-CAP-001 | Accepted | capability inventory producer 属 backend/adapter，orchestrator executor 聚合，CLI 只呈现。 | C-003 / I-006 | CAP-001..006 |
| D-CAP-002 | Accepted | unsupported:error/report 对能力缺失的发布语义按 `9。 | C-003 | CAP-007..012 |
| D-CAP-003 | Accepted | 能力检查后 runtime format failure 也进入逐格式状态机；禁止“complete + mp4Error”。 | I-010 | CAP-013..020 |
| D-CAP-004 | Accepted | inventory missing/duplicate 使用 exact `AV1_CAP_INVENTORY_INVALID`；preflight/content/runtime diagnostics 按 owner 与 policy 冻结。 | 自动 API/DAG + security/test checkpoint，2026-07-17 | CAP-004/007..020 |
| D-EXP-001 | Accepted | resolver 纯上下文与 timing 换算按 `10.1；balanced-v1 精确候选按 `10.2。 | timing drift | EXP-001..008 |
| D-EXP-002 | Accepted | 当前只支持 `balanced-v1`；fast-preview/quality 返回 `AV1_EXPORT_POLICY_UNSUPPORTED`，直至后续路线建立基线。 | 无行为证据 | EXP-009..012 |
| D-EXP-003 | Accepted | balanced-v1 先保持当前 mpeg4；h264 作为单独可观察行为变更。 | 当前 fixture/CLI | EXP-013..016 |
| D-EXP-004 | Accepted | limits、逐格式发布与同盘 staging/恢复协议按 `10.3。 | stale frame/Windows | EXP-017..026 |
| D-CLK-001 | Deferred | 为保持当前输出暂时保留 dual-clock，作为 behavior debt Deferred 到 AV1-P4-UNIFIED-CLOCK。 | 用户，2026-07-15；behavior debt；兼容影响：Lottie/MP4 暂时维持不同时钟 | roadmap=`AV1-P4-UNIFIED-CLOCK`；关闭测试 EXP-035..042 |
| D-DESC-001 | Accepted | descriptor 先位于 components private/experimental；registry/context 双 consumer 接线后才稳定。 | I-009 | DESC-001..006 |

## 3. ProgramArtifact 与 executor ownership

### 3.1 Artifact

D-ART-001/002 的目标形状：

```ts
interface ProgramArtifactV1 {
  version: "1";
  source: TraceSourceV1 | EmitSourceV1;
  manifest: ManifestV1;
  export: ExportRequestV1;
}
```

- 缺失、数字 1、未知 version、trace/emit 混合字段均失败；
- V1 parser 可以把合法 EmitSourceV1 解析成数据；D-SEC-001 要求 executor 在 capability 阶段失败，且失败发生在执行脚本和写最终产物之前；
- repository-owned emit fixture 继续走 legacy characterization 只为冻结当前行为，不代表 V1 部署支持；
- parser/resolver 处理可预期输入错误时返回 ResultV1，不抛裸异常。
- `ManifestV1`/`WatchConfigV1` 不得 alias 当前 legacy `Manifest`/`WatchConfig`；其深层字段表必须在 Sampling/Anchor experimental contract 后另行冻结。该门禁关闭前，PROG-1 不得实现 parser。

### 3.2 唯一 executor

D-OWN-001 冻结后：

- owner：`@onda/orchestrator`；
- 目标模块：`packages/orchestrator/src/execute.ts`；
- producer：CLI legacy adapter、provider generation adapter；
- consumer：`executeProgramArtifactV1`；
- 下游：interpreter、manifest、layout、renderer 的明确端口；
- 禁止依赖：`node:fs`、CLI argument/output、Claude/OpenAI client、环境变量和全局可变配置；
- CLI 只做 artifact I/O 与结果呈现；provider 只生产 candidate artifact。

## 4. Legacy directory/replay matrix

D-LEG-001 建议矩阵：

| 输入 | 规则 | 结果 |
|---|---|---|
| versioned `program.json` | 只把它作为可执行输入；同目录 mirrors 不参与解析 | parse V1；未知 version 失败 |
| unversioned `program.json` | 仅当精确匹配旧 GeneratedOndaProgram shape 时进入 legacy migration；mirrors 不参与解析 | 转成 experimental V1 artifact，并附 deprecation diagnostic |
| trace legacy algorithm | 必须有 `manifest.json + watch.json + algorithm.js`，且无 ops/emit | 产出 trace artifact |
| trace legacy ops | 必须有 `manifest.json + watch.json + ops.json`，且无 algorithm/emit | 产出 D-LEG-003 transitional request，不产出 ProgramArtifactV1 |
| emit legacy | `manifest.json + emit.js`，且不得混入 trace source | 产出 emit artifact，随后 D-SEC-001 capability 失败 |
| algorithm.js + ops.json | 不再隐式优先 | `AV1_LEGACY_INPUT_CONFLICT` |
| emit.js + 任一 trace source | 冲突 | `AV1_LEGACY_INPUT_CONFLICT` |
| 缺少 manifest/watch/source | 不补默认值 | `AV1_LEGACY_INPUT_MISSING` |

当 `program.json` 存在时，`emit.js/algorithm.js/watch.json/ops.json/manifest.json` 只能作为人类可读 debug mirrors，adapter 不读取它们，因此 stale mirror 不改变执行。P6 删除 legacy 组合，只保留 program artifact。

D-LEG-002 明确兼容影响：当前 `generatePipeline` 写出的无 `version/export` 的 trace/emit `program.json` 不直接交给 V1 parser；CLI legacy adapter 先用严格旧 shape 识别，再补入已接受的 legacy export policy。未知 `version`、近似但不完整的旧 shape 和额外 source 冲突均失败。trace 可继续重放；emit 完成数据迁移后仍由 D-SEC-001 在执行前返回 `AV1_EMIT_ISOLATION_REQUIRED`。

D-LEG-003 的 owner/边界：CLI 只读取并生产 `LegacyOpsExecutionRequest`；该 transitional type 和 `executeLegacyOpsRequest` 由 `@onda/orchestrator` 的显式 legacy 子入口拥有，内部调用现有 interpreter RWOp frontend 后进入共同 post-source pipeline。它不得出现在 `@onda/contracts`、ProgramArtifactV1 或 provider schema。每次使用返回 `AV1_LEGACY_OPS_TRANSITIONAL` deprecation warning；P6 在 production caller=0 且 replay migration 完成后删除该入口。

## 5. Sampling

D-SMP-001..004 的目标形状：

```ts
type SamplingSpecV1 =
  | { strategy: "on_write"; targets?: string[] }
  | { strategy: "every_nth"; targets?: string[]; n: number };
```

- `n` 为 safe integer，范围 `1..Number.MAX_SAFE_INTEGER`；
- on_write 出现 n/debounce、every_nth 缺 n、未知字段、未知 channel、重复 target 均失败；
- D-SMP-002 若接受，targets 缺失在 V1 表示所有声明 channels；legacy adapter 必须显式转写旧 artifact，不能让 core 猜测；
- parser API 为 `parseSamplingSpecV1(input, {declaredChannels,path?})`；context 必填且只读，调用方保证 channel 为唯一非空字符串；缺失 targets 保持缺失，显式 `[]` 失败，其他 targets 保持请求顺序；
- `on_external_loop/on_event/adaptive` 与任意未知字符串返回 `AV1_SMP_UNSUPPORTED_STRATEGY`。

## 6. Anchor 与验证阶段

D-ANC-001 分工：

1. experimental parser：`parseAnchorRefV1(input,{path?})` 只验证 own `{node,anchor}` 严格 shape 和非空字符串；纯空白失败，但不 trim 合法值；不接受 string shorthand、不拆点或补默认值；
2. manifest compile：验证 node 是否存在；
3. registry/layout capability：在具有 component、data、snapshot 上下文时验证具体 anchor；动态 anchor 允许由数据产生，但每个相关 snapshot 必须明确成功或返回 `AV1_ANC_ANCHOR_UNKNOWN`。

legacy parser 按 D-ANC-002 保持第一个点号分隔；空 node/anchor 失败，多点号进入 anchor 部分；V1 核心不接收字符串形式。

## 7. Diagnostic 与结果

### 7.1 基础结构

```ts
interface DiagnosticV1 {
  code: DiagnosticCodeV1;
  severity: "error" | "warning";
  source: DiagnosticSourceV1;
  message: string;
  path?: ReadonlyArray<string | number>;
  details?: DiagnosticDetailsV1;
  roadmapId?: string;
}

type ResultV1<T> =
  | { ok: true; value: T; diagnostics: DiagnosticV1[] }
  | { ok: false; diagnostics: DiagnosticV1[] };
```

- `ok:true` 只能含 warning；`ok:false` 至少一条 error；
- code/path/details 是兼容面；message 供人阅读，不承诺逐字稳定；
- diagnostic 按 source/path/code 稳定排序，同 code/path 不隐式去重。

### 7.2 Execution value

2026-07-17 FOUNDATION amendment（Accepted；自动 API/DAG + security/test 双审 PASS）：早期 source/manifest/layout/capability/limit 阻断必须仍满足 exact requested-format order/cardinality，因此增加显式 `not_attempted` variant；不能用 `failed` 冒充未调用的 backend。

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

interface ExecutionValueV1 {
  completion: "complete" | "partial";
  /** Exact requested-format order; one and only one entry per requested format. */
  formats: FormatResultV1[];
}

interface ExecutionFailureValueV1 {
  completion: "failed";
  /** Same exact requested-format cardinality/order invariant as success. */
  formats: FormatResultV1[];
}

type ExecutionResultV1 =
  | { ok: true; value: ExecutionValueV1; diagnostics: DiagnosticV1[] }
  | { ok: false; value: ExecutionFailureValueV1; diagnostics: DiagnosticV1[] };

type PublishResultV1 =
  | { ok: true; status: "published"; generationId: string }
  | {
      ok: false;
      status: "not_published" | "rollback_restored";
      previousGenerationPreserved: boolean;
      recoveryState: "clean" | "backup_restored" | "manual_recovery_required";
      diagnostics: DiagnosticV1[];
    };

interface PipelineResultV1 {
  execution: ExecutionResultV1;
  publish: PublishResultV1 | { status: "not_attempted" };
}

type EncodedArtifactV1 =
  | {
      kind: "bytes";
      logicalArtifactId: string;
      mediaType: string;
      suggestedRelativeName: string;
      contentEncoding: "base64";
      /** Canonical RFC 4648 standard base64, including required padding. */
      content: string;
      byteLength: number;
      integrity: { algorithm: "sha256"; digestHex: string };
    }
  | {
      kind: "json";
      logicalArtifactId: string;
      mediaType: string;
      suggestedRelativeName: string;
      contentEncoding: "utf8-json";
      /** Exact no-whitespace JSON.stringify result. */
      content: string;
      byteLength: number;
      integrity: { algorithm: "sha256"; digestHex: string };
    };
```

- report 模式有至少一个 produced 时可 `ok:true`，`completion:"partial"`，unsupported/failed diagnostics 为 warning；
- 零 produced 或 error 模式任一 requested format 非 produced 时 `ok:false`；
- source/manifest/layout 早期失败时全部 requested formats 为 `not_attempted`；error 模式 capability preflight 保留对应 unsupported 项，其余项为 `not_attempted`；
- `blockedBy:"limit"` 只表示 backend 调用前的 frame/duration gate；post-encode actual byte gate 保留已发生的 format statuses，只追加 job-level error 并令 execution failed/publish not_attempted；
- format 列表在所有成功、部分和失败分支始终保持 exact requested order/cardinality；report 只把 produced artifacts 交给 publisher；
- 单个 artifact 不允许“缺 layer 但 status=produced”；缺内容使整个格式 unsupported/failed。
- executor 只返回内存/JSON encoded artifacts，不返回文件路径；CLI publisher 拥有 staging、commit、rollback；renderer-owned pure export adapter 只生产 MP4 capability fact/encoding port；
- renderer experimental port 返回 renderer-owned、非 contracts 的 exported experimental type `EncodedArtifactCandidateV1`，只允许从 `@onda/renderer/experimental` 导入，package root/stable 不导出；可使用 `Uint8Array`/`JsonValueV1` 并携带 declared byteLength，但没有 logicalArtifactId/integrity；该 type 的首次 export 与 PROG-2R 首次 import 在同一原子 checkpoint 接线，不形成 dormant surface；execution assembler 不信任 candidate：先验证 JSON-safe/bytes shape，再一次性规范化为上面的不可变 string representation；bytes 固定 RFC 4648 standard base64（含 padding），JSON 固定无空白 `JSON.stringify` UTF-8；不一致使所属格式 `failed + causeCode:"invalid_encoded_artifact"`；
- assembler 按 exact requested-format 与该格式 artifact 的零基十进制 index 生成 `logicalArtifactId = `${format}:${artifactIndex}``；它不从文件名推导，也不允许 producer 提供；
- maxOutputBytes 使用重算后的 verified lengths 安全求和；若总和不能表示为 safe integer，`actualBytes` 使用冻结 sentinel `"greater-than-max-safe-integer"`，不得相信 producer 数值或发生精度截断；
- execution assembler 对 canonical bytes 计算 lowercase 64-hex SHA-256，并递归冻结 execution result 的对象、数组与 artifact；public content/byteLength/integrity 仅为观察 metadata；只有最终 `execution.ok:true` 才为其 produced artifacts 创建 orchestrator-private `VerifiedPublishBatch`（不可构造 opaque handle + module-private WeakMap backing），保存 canonical bytes、trusted length/digest、logicalArtifactId 和绑定的 frozen result identity；failed execution 没有 batch；调用方不能读取或同步改写该 backing；
- publisher 不接受裸 `ExecutionResultV1`，只接受 `{execution, verifiedBatch}` private integration handoff；orchestrator-owned materializer 验证 opaque membership/result identity 后，完全不读取 public content/byteLength/integrity，而是对 private canonical bytes 按确定性首错顺序 `canonicalization -> byteLength -> digest` 自检；失败 details 使用 private backing 的稳定 `logicalArtifactId`；全部匹配后才返回一个新 private byte copy，publisher 只写该 copy；同时篡改或替换 public content/digest 不能改变落盘 bytes，也不能绕过 authoritative maxOutputBytes；
- `@onda/orchestrator/internal/publish-v1` 另提供 `acquireVerifiedPublishHandoffV1(execution)`：只对 WeakMap 中同一递归冻结的 `ok:true` execution identity 返回 opaque handoff；failed execution 返回 `AV1_OUTPUT_HANDOFF_INVALID/reason="execution_not_successful"`，foreign/clone/substituted identity 返回 `reason="unrecognized_execution_identity"`；不执行二次编码、不重新执行 program，不把 batch 加入 experimental result；
- `VerifiedPublishBatch`/materializer 只允许在 `PUB-PORT-PROMOTE + PUB-1` 与 CLI consumer 同一 checkpoint 通过 `@onda/orchestrator/internal/publish-v1` 接线。该 export-map subpath 技术上可导入，因此明确分类为 internal/unsupported package surface（不承诺 semver），而非“不可见私有 API”；仓库静态 allowlist 只允许 CLI publisher 和 orchestrator 自有测试导入，root/experimental 入口不得回导，不得形成无 consumer 的中间导出；
- `ExecutionResultV1` 不声称发布状态；CLI publisher 产生 `PublishResultV1`，顶层 pipeline 只组合二者。execution 失败时 publish 必须 `not_attempted`；
- execution 顶层 diagnostics 是 job-level diagnostics 加上按 requested format 顺序扁平化的 format diagnostics；CLI 只展示顶层列表，format 列表用于精确归因；
- report 模式可以把 runtime failure 降为顶层 warning 以允许 partial 交付，但 `status:"failed"` 与 causeCode 必须保留，不能改写为普通成功。

### 7.3 本阶段 code/details

| Code | Source | 必需 details |
|---|---|---|
| `AV1_ART_VERSION_REQUIRED` | parser | expected |
| `AV1_ART_VERSION_UNKNOWN` | parser | expected/supportedVersions/actual?；non-JSON-safe actual 省略 |
| `AV1_ART_SOURCE_MISSING` | parser | requiredFields |
| `AV1_ART_SOURCE_CONFLICT` | parser | fields |
| `AV1_ART_FIELD_REQUIRED` | parser | field |
| `AV1_ART_FIELD_UNKNOWN` | parser | field/allowedFields |
| `AV1_ART_VALUE_INVALID` | parser | constraint=`object|non-empty-string|known-source-mode`/receivedType/actual? |
| `AV1_SMP_N_REQUIRED` | parser | path |
| `AV1_SMP_N_INVALID` | parser | actual/min/max |
| `AV1_SMP_FIELD_REQUIRED` | parser | field |
| `AV1_SMP_FIELD_UNKNOWN` | parser | field/allowedFields |
| `AV1_SMP_FIELD_FORBIDDEN` | parser | field/strategy |
| `AV1_SMP_VALUE_INVALID` | parser | field/constraint/receivedType/actual? |
| `AV1_SMP_TARGET_UNKNOWN` | parser | target |
| `AV1_SMP_TARGET_DUPLICATE` | parser | target/index |
| `AV1_SMP_UNSUPPORTED_STRATEGY` | capability | strategy |
| `AV1_ANC_FIELD_REQUIRED` | parser | field |
| `AV1_ANC_FIELD_UNKNOWN` | parser | field/allowedFields |
| `AV1_ANC_VALUE_INVALID` | parser | field/constraint/receivedType/actual? |
| `AV1_ANC_REF_INVALID` | parser | node/anchor |
| `AV1_ANC_NODE_UNKNOWN` | manifest | node |
| `AV1_ANC_ANCHOR_UNKNOWN` | layout | node/anchor/snapshotStep |
| `AV1_MFT_FIELD_REQUIRED` | parser | field/oneOf? |
| `AV1_MFT_FIELD_UNKNOWN` | parser | field/allowedFields |
| `AV1_MFT_VALUE_INVALID` | parser | field/constraint/receivedType/actual? |
| `AV1_MFT_SPACE_UNSUPPORTED` | capability | adapter/supportedAdapters + roadmap |
| `AV1_MFT_ACTION_UNSUPPORTED` | capability | verb/supportedVerbs + roadmap |
| `AV1_CAP_UNSUPPORTED` | capability | capabilityId/format |
| `AV1_EMIT_ISOLATION_REQUIRED` | capability | sandboxPolicyRequired |
| `AV1_CAP_INVENTORY_INVALID`（FOUNDATION amendment accepted） | capability | capabilityId/constraint=`missing|duplicate` |
| `AV1_SOURCE_EXECUTION_FAILED`（FOUNDATION amendment accepted） | interpreter | mode=`trace`/causeCode=`interpreter_error|step_limit` |
| `AV1_SOURCE_NO_SNAPSHOTS`（FOUNDATION amendment accepted） | interpreter | mode=`trace` |
| `AV1_FORMAT_UNSUPPORTED` | renderer/export | 只允许 `{format:"lottie",capabilityId:"lottie.path.simple"|"lottie.path.general"}` 或 `{format:"mp4",capabilityId:"export.mp4"}`；PNG/keyframes 不得使用此 code |
| `AV1_FORMAT_FAILED` | renderer/export | cause-discriminated：PNG/keyframes 无 capabilityId；Lottie 精确 Lottie capability；MP4 精确 export.mp4；legacy_mp4_encode_failed 只允许 MP4 |
| `AV1_OUTPUT_COMMIT_FAILED` | export | generationId/logicalArtifactId/recoveryState |
| `AV1_OUTPUT_ARTIFACT_INTEGRITY_FAILED`（FOUNDATION amendment accepted） | export | logicalArtifactId/reason=`canonicalization_failed|length_mismatch|digest_mismatch` |
| `AV1_OUTPUT_HANDOFF_INVALID`（FOUNDATION amendment accepted；PUB-PORT 同 consumer 实现） | export | reason=`execution_not_successful|unrecognized_execution_identity` |
| `AV1_EXPORT_MAX_FRAMES_EXCEEDED` | export | actual/max |
| `AV1_EXPORT_MAX_DURATION_EXCEEDED` | export | actual/max |
| `AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED` | export | actualBytes=`safe number|greater-than-max-safe-integer`/maxBytes |
| `AV1_EXPORT_FIELD_REQUIRED` | export | field |
| `AV1_EXPORT_VALUE_INVALID` | export | constraint/receivedType/actual?；含 positive-finite、safe integer、derived-safe-integer 与 exact literal/union |
| `AV1_EXPORT_POLICY_UNKNOWN` | export | actual/knownPolicies |
| `AV1_EXPORT_POLICY_UNSUPPORTED` | export | policy/supportedPolicies |
| `AV1_LEGACY_INPUT_CONFLICT` | parser | files |
| `AV1_LEGACY_INPUT_MISSING` | parser | files |
| `AV1_LEGACY_OPS_TRANSITIONAL` | parser | sourceFile/removalPhase |

layout elements/suggestions 映射到 code-specific details，禁止只保留第一项。
对外 diagnostic 只使用逻辑 artifact id、generation id 和相对名称；绝对 staging/final 路径、底层命令和原始异常仅进入受控内部审计。

## 8. Stable / experimental / private / transitional

### 8.1 类型级

- stable：真实接线的 SnapshotLog、V1 Manifest/StageIR 子集、ComponentDefinition/Registry、LayoutResult、RenderResult 已生产字段；
- experimental：SpaceAdapter、GeometrySpec/GeoShape、RenderBackend/Frame、DataAssertion、Program/Export/Capability 草案；
- private：LayoutProblem/Plan/Evaluation、RenderPlan、PlannedCanvasFrame；
- transitional：RWOp 与 ops.json fallback，绑定 P6。

### 8.2 字段/variant 级

| 当前 surface | V1 处理 |
|---|---|
| `WatchConfig.assertions` | 不进入 WatchConfigV1；experimental |
| `SamplingStrategy` 三个未实现值、`debounce_ms` | legacy-only 输入；V1 unsupported |
| `SpaceNode.adapter="geometry2d"` | V1 experimental/capability unsupported |
| dormant Diagnostic 值 | 不进入 DiagnosticCodeV1，除非有 producer |
| `RenderResult.pngSequence` | 无 producer，移出 stable V1 |
| `PlannedCanvasFrame` | 从 renderer public index 收回为 private |
| `RWOp` | transitional；不得升级为 V1 stable |

package exports 显式声明根入口与 `./experimental`，禁止未声明深路径。D-STAB-003 若接受，不提供无 consumer dormant 类型的 deprecated alias，只在 migration note 说明。

## 9. Capability、emit 与逐格式失败

### 9.1 Ownership

- backend/legacy adapter 生产 capability facts；
- orchestrator executor 在任何执行/I/O 前聚合请求所需能力；
- CLI 只呈现结果，不重算能力；
- inventory 首批：`emit.execution`、`space.geometry2d`、`lottie.path.simple`、`lottie.path.general`、`export.mp4`。

当前 emit、geometry2d、general path 为 unsupported。

### 9.2 Security exit gate

D-SEC-002 要求未来 sandbox policy 至少规定：

- 清空 ambient env/secrets/credentials，只给 allowlist；
- 禁止或限制文件系统、网络、子进程、系统调用和继承 handles；
- IPC 输入/输出 schema、大小和速率限制；
- CPU、memory、wall-clock、process count 限制；
- timeout/违规时终止整个进程树；
- 低权限 OS identity、临时目录生命周期与审计；
- sandbox policy 版本；
- Windows 与目标部署平台的逃逸、DoS、数据泄漏测试。

### 9.3 Error/report 与 runtime failure

- capability 缺失和 capability 宣称支持后的 runtime backend failure 都产生逐格式状态；
- error：任何 requested format 非 produced，整体 `ok:false`，不发布 staging，上一完整 final 保持不变；
- report：有 produced 才可发布，返回 `ok:true + partial`；failed/unsupported 格式不创建名义成功 artifact；
- zero produced：始终 `ok:false`。

## 10. Export/timing/publish

### 10.1 Resolver context

D-EXP-001 的纯上下文：

```ts
interface ExportResolutionContextV1 {
  snapshotCount: number;
  canvas: { width: number; height: number };
}
```

resolver 不接收文件路径、registry、renderer 实例、layout result 或环境变量。preflight 使用无 macro-switch 跳帧时的帧数上界校验 limits；layout 后 executor 再用实际 switch 数计算最终帧数，该值只能小于等于 preflight 上界。

PROG-1 精确数值谓词：`raster.scale` 为 positive finite number；`timing.frameRate` 为 positive safe integer；`timing.interpolationFrames`、`timing.durationMs`、`context.snapshotCount` 为 non-negative safe integer；三个 limits 与 `context.canvas.width/height` 为 positive safe integer。`timing.durationMs=0` 合法，limits 不允许 0。所有乘加先做安全算术检查；若 `pngFrameCount` 或 default policy 的动态 `durationMs` 不能精确表示为 safe integer，返回 `AV1_EXPORT_VALUE_INVALID`、constraint=`derived-safe-integer`，path 指向 `snapshotCount`，不得产生 Infinity、截断值或不精确的 `actual`。

explicit 的逻辑时长就是其必填 `timing.durationMs`；default balanced 的逻辑时长才由 `snapshotCount * 500` 生成。`maxDurationMs` 与 resolved `timing.durationMs` 比较。`maxFrames` 始终与共享插值 timeline 的无跳帧 `pngFrameCount` 上界比较；它不因 formats subset 改成 Lottie 的 30fps frame index、各格式求和或跳过检查。`lottieFrameCount`/`mp4DurationMs` 只冻结当前 dual-clock 元数据与后续 consumer differential，不是 PROG-1 limit 的另一套口径。

三阶段 limit gate：

1. resolver preflight：按无跳帧上界检查 maxFrames/maxDuration；
2. post-layout/pre-encode：按实际 macro switches 检查 actual frames/duration；
3. post-encode/pre-staging：把所有 `status:"produced"` artifact 的实际 `byteLength` 求和，检查 maxOutputBytes。

任一 limit 超出均为 job-level error，ExecutionResult `ok:false`、publish `not_attempted`，不因 report 模式丢弃某些格式来“凑”限额；分别返回 `AV1_EXPORT_MAX_FRAMES_EXCEEDED`、`AV1_EXPORT_MAX_DURATION_EXCEEDED`、`AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED`。

### 10.2 Policy/codec

- D-EXP-002 若接受，当前 supported policy union 只有 `balanced-v1`；已识别但未实现的 fast-preview/quality 返回 `AV1_EXPORT_POLICY_UNSUPPORTED` 并绑定后续基线任务，未识别字符串返回 `AV1_EXPORT_POLICY_UNKNOWN` 与三项 `knownPolicies`；policy rejection 不伪造 backend capabilityId 或 format；
- D-EXP-003 若接受，MP4 config 使用 codec discriminated union：`{codec:"mpeg4",pixelFormat:"yuv420p",quality:{mode:"encoder-default"}}` 或 `{codec:"h264",pixelFormat:"yuv420p",quality:{mode:"crf",crf:23}}`；balanced-v1 推荐前者，h264 另开行为变更与部署 golden；
- fast-preview-v1/quality-v1 的关闭路线为 AV1-P4-EXPORT-POLICIES，unsupported code 为 `AV1_EXPORT_POLICY_UNSUPPORTED`，关闭测试为 EXP-027..034。
- default formats override 与 explicit formats 都必须是非空、无重复数组，并保持请求中的首次出现顺序；不得排序、去重或为空数组补默认值（EXP-043/044）。
- parser 对 default 缺失 policy/formats 不物化默认；resolver 将缺失 policy 解释为 `balanced-v1`。known-but-unsupported policy 可以通过 shape parser，只在 resolver 返回 `AV1_EXPORT_POLICY_UNSUPPORTED`；unknown policy 在 parser 返回 `AV1_EXPORT_POLICY_UNKNOWN`。完整 canonical plan（包括 formats 值与顺序）与当前 context 下 balanced 表深度相等时才带 `policyId:"balanced-v1"`；default subset/reorder override 同样省略 id。

D-EXP-001..004 的行为保持候选：

| 字段 | balanced-v1 Proposed value | 基线理由 |
|---|---|---|
| raster.scale/format | `1 / png` | 当前 Canvas 原尺寸 PNG |
| timing.frameRate | `12` | 当前 CLI 默认 |
| timing.interpolationFrames | `4` | 当前 CLI 默认 |
| timing.durationMs | `snapshotCount * 500` | 当前 Lottie logical duration |
| default formats | `png-sequence,lottie,keyframes,mp4` | 当前 CLI 默认写 PNG/Lottie/keyframes，并默认尝试 MP4 |
| unsupported | `report` | 最接近当前“其他产物继续、记录 mp4/path 缺失”的可观察行为，但新结果会显式 partial |
| limits.maxFrames | `25_000` | 覆盖 emit maxSnapshots=5000；对最高 100,000 step 的 trace 是显式 hardening 变化 |
| limits.maxDurationMs | `2_500_000` | 覆盖 emit 5000×500ms；对更长 trace 是显式 hardening 变化 |
| limits.maxOutputBytes | `1_073_741_824` | 新资源上限；属于显式 hardening 变化 |
| lottie.version/fr | `5.12.2 / 30` | 当前 renderer |
| mp4 codec/pixelFormat | `mpeg4 / yuv420p` | 当前 ffmpeg 参数 |
| mp4 quality | `encoder-default` | 当前未显式传 quality/crf |

精确帧公式：

```text
transitionCount = max(0, snapshotCount - 1)
pngFrameCount =
  snapshotCount == 0
    ? 0
    : 1 + transitionCount * (interpolationFrames + 1)
      - macroLayoutSwitches * interpolationFrames
lottieFrameCount = snapshotCount * 15
logicalDurationMs = snapshotCount * 500
mp4DurationMs = pngFrameCount / frameRate * 1000
```

该候选刻意记录当前 dual-clock 行为：`durationMs` 是逻辑/Lottie duration，而 MP4 duration 来自帧数/fps。它最符合“架构重构不改变输出”，但不满足长期单时钟目标；D-CLK-001 若被接受，应标为 behavior-debt Deferred，roadmap=`AV1-P4-UNIFIED-CLOCK`，关闭测试 EXP-035..042，不要求 unsupported code。互斥选项是本次直接统一到 30fps/500ms cadence，这会改变 PNG/MP4 frame count，必须作为独立行为变更重建 golden；实现代理不得自行选择。

D-EXP-003 的互斥选项：保持上表 `mpeg4/encoder-default`，或改为目标 `h264/yuv420p/crf=23`。推荐当前切片保持 mpeg4；选择 h264 必须新增部署探针和 MP4 golden。

### 10.3 Publish protocol

- `EncodedArtifactV1.suggestedRelativeName` 使用 `/` 分隔；禁止绝对路径、盘符、UNC、空段、`.`、`..`、NUL、Windows 设备名和规范化后重名；resolve 后必须仍位于 staging root；
- 在 final 同卷 sibling staging 目录生成，记录 generation id 与 artifact manifest；
- 全部 requested/allowed formats 校验后才进入 commit；
- error 或 commit 失败保留上一完整 final；
- Windows 目录替换不宣称天然原子：实现必须用 final->backup、staging->final、失败 rollback，并定义启动时 recovery；
- 成功后清理 backup；崩溃恢复根据 generation manifest 只选择一套完整版本；
- 禁止旧 PNG 尾帧进入新 generation。

## 11. Descriptor

D-DESC-001 的最小候选：

```ts
type DrawCapabilityIdV1 =
  | "draw.rect"
  | "draw.line"
  | "draw.text"
  | "draw.path.simple"
  | "draw.path.general";

interface ComponentDescriptorV1 {
  id: string;
  summary: string;
  concepts: string[];
  input:
    | { kind: "cells"; dimensions: 1 | 2 }
    | { kind: "scalar" }
    | { kind: "point" }
    | { kind: "points" }
    | { kind: "static-text" };
  capabilities: DrawCapabilityIdV1[];
  verbs: Verb[];
  anchorContract:
    | { kind: "static"; names: string[] }
    | { kind: "indexed"; prefix: string; index: "non-negative-integer" };
  defaultStyle: Record<string, unknown>;
  measure?: ComponentDefinition["measure"];
  anchors: ComponentDefinition["anchors"];
  render: ComponentDefinition["render"];
  examples: string[];
}
```

descriptor producer 属 components。registry 消费 id/input/defaultStyle/verbs/measure/anchors/render；orchestrator context 投影消费 id/summary/concepts/input/capabilities/examples。第一切片先在 components private/experimental 建立 registry consumer，禁止同时修改 orchestrator context；双 consumer 接线并有 differential tests 后才讨论 stable。

`anchorContract.kind="indexed"` 的 grammar 精确为 `prefix + base10(index)`，index 无符号、无前导正号、范围 `0..Number.MAX_SAFE_INTEGER`；不使用 regex/glob/自由文本。descriptor 的 capability IDs 只能来自上述首批 union，新增值必须先扩 capability registry。

## 12. 执行 DAG

```text
CF-1 decision integrator（docs only，最多 4 个明确文档）
  -> API/security reviewers（read-only）
  -> 用户接受
  -> Checkpoint CF-A
  -> CF-2 stable/experimental exports（唯一 contracts owner，3-5 files）
  -> CF-3 diagnostic/capability experimental skeleton
       （depends CF-2；同一 contracts owner；3-5 files）
  -> Checkpoint CF-B
  -> CF-B targeted amendment（export policy diagnostic；contracts owner）
  -> Sampling experimental contract（contracts owner）
  -> Anchor experimental contract（contracts owner；不宣称 stable/consumer 已接线）
  -> WatchConfigV1 deep-schema experimental parser（contracts owner）
  -> ManifestV1 deep-schema experimental parser（contracts owner）
  -> deep-schema checkpoint（含 native-evolution/module/projection review）
  -> PROG-1 contracts experimental artifact/parser/resolver（contracts owner，<=4 files）
  -> PROG-2 orchestrator executor + legacy-ops port（orchestrator owner，<=4 files）
  -> PROG-3 CLI legacy-directory adapter producer（CLI owner，2 files）
  -> { Layout private compatibility skeleton || Renderer timeline inventory }
  -> Checkpoint P0.3-Skeleton
  -> Descriptor registry slice
  -> Skeleton integration test
```

CF-1 允许文件精确为：本文件、`TARGET_ARCHITECTURE.md`、`MIGRATION_PLAN.md`、`TEST_STRATEGY.md`，最多 4 个文档。CF-3 的主要文件候选为 contracts experimental diagnostic/capability 模块、同一 exports 文件和专属 contract test；不得与 CF-2 并行。

Checkpoint CF-B 只证明 CF-3 experimental contract、Result/Diagnostic 不变量、首批 capability ID、unsupported 元数据要求和 stable/experimental 隔离成立；不得宣称 production facts 已接线。D-CAP-001 的首个真实 runtime consumer 是 CF-B 后的 PROG-2 orchestrator executor，facts 仍由后续 backend/adapter producer 提供，CLI 只呈现。contracts test 调用 helper 不计作 production consumer，contracts 也不得硬编码当前环境的 capability facts。

Sampling/Anchor 先只建立 experimental 边界 contract，避免 legacy `WatchConfig`、string anchor 或 `geometry2d` 泄漏进 ProgramArtifact。Anchor 的真实 manifest/layout producer-consumer 接线仍留在 Wave 2，并只消费 PROG-3 转换后的结构化 ref；这两个阶段不再互相作为前置，消除原 DAG 环。

PROG-1 文件候选：`contracts/src/experimental/program-v1.ts`、`contracts/src/experimental/export-v1.ts`、专属 parser/resolver test、experimental barrel。PROG-1 的启动条件增加：`ManifestV1`/`WatchConfigV1` 深层字段表和 parser、export 数值边界、format 重复/顺序规则、MP4 union 与 ART/EXP 测试归属全部冻结。Deep schema 的 exact shape、模块扩展、custom check 与 projection ownership 以 `DEEP_SCHEMA_EXTENSION_DECISIONS.md` 为准；文档级运行时 port 不算已实现 API。PROG-2 文件候选：`orchestrator/src/execute.ts`、`legacy-ops.ts`、`execute.test.ts`、`orchestrator/src/index.ts`；它先定义真实 Program consumer、`LegacyOpsExecutionRequest` 和 `executeLegacyOpsRequest`。PROG-3 文件候选：`cli/src/legacy-directory-v1.ts` 及其 test，同时把 legacy anchor/ops 解析放在该 adapter。三个 stacked slices 串行；PROG-1 保持 experimental，PROG-2 提供真实 consumer，PROG-3 提供真实 CLI producer。stable promotion 留到 Wave 2，且必须以 PROG-1/2/3 全部通过为前置。

Checkpoint CF-B PASS 后先执行上述 targeted amendment 与 Sampling/Anchor experimental prerequisites；Program deep-schema checkpoint PASS 后才能启动 ProgramArtifact vertical slice。只有 ProgramArtifact slice 合并后，Layout private compatibility skeleton 与 Renderer timeline inventory 才可按包并行；本波不创建 dormant RenderPlan，完整 RenderPlan 在 P4 由 producer/两个 backend consumer 同切片接线。

Checkpoint P0.3-Skeleton 要求：layout/renderer 定向差分、unsupported contract tests、全量 test/build、stable producer/consumer 表和独立 review 均通过。

## 13. Review prompts 的阶段语义

- CF-1 API/security reviewer 只核验契约、测试计划和停止条件是否要求“不调用 traceEmit/不写最终产物”；不要求当前 legacy 生产代码已经满足；
- CF-B security reviewer 先核验 CF-3 contract 模块无 emitter/renderer/I/O 依赖；PROG-2 接入 V1 executor 后，再通过 spy/滥用测试核验 unsupported 路径未调用 emitter、没有新 final 产物且旧 final 未污染；
- reviewer verdict 统一为 `PASS | Request changes`。
