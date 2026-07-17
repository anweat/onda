# Onda Architecture V1 测试与验收说明

> 状态：Proposed，等待人工审阅。
>
> 本文只定义迁移测试，不改变现有产品功能和视觉预期。

## 1. 测试目标

Architecture V1 测试需要回答三个问题：

1. 新接口是否表达了正确且可验证的语义？
2. producer/consumer 迁移是否保持现有行为？
3. legacy 删除后是否仍有完整端到端主线？
4. 完整骨架中的未实现细节是否通过明确 unsupported/TODO 语义封闭？
5. 默认策略导出与全参数导出是否解析到同一条确定性执行主线？

迁移不是通过“测试仍然是绿色”来证明，而是通过迁移前后对同一输入的结构化结果比较来证明。

## 2. 基线命令

当前必跑门禁：

```powershell
pnpm test
pnpm build
```

定向测试示例：

```powershell
pnpm vitest run packages/contracts packages/manifest
pnpm vitest run packages/layout/src/layout.test.ts
pnpm vitest run packages/renderer/src/canvas.test.ts packages/renderer/src/lottie.test.ts
pnpm vitest run packages/cli/src/pipeline.test.ts packages/cli/src/examples.test.ts
```

Architecture V1 当前的阻断环境收敛为仓库外独立环境中的 Node 22、pnpm 9.12，不要求前置 Ubuntu Linux。隔离环境必须从临时干净副本执行 frozen install、`pnpm test` 与 `pnpm build`，不得复用工作区 `node_modules` 或全局 pnpm。项目目前没有 lint、coverage 和正式 visual regression 命令；若引入，应作为独立 tooling PR，不与接口迁移混合。远端 Linux CI 延后到收口/发布准备阶段。

## 3. 测试层次

### 3.1 Contract tests

验证版本、discriminated union、合法值、错误和兼容 adapter。

适用：contracts、ProgramArtifact、Sampling、Anchor、ExportRequest、ComponentDescriptor、capability/unsupported 状态。

### 3.2 Characterization tests

固定当前实现的真实结果，不判断当前策略是否完美。

适用：SnapshotLog、StageIR、LayoutResult、timeline、renderer tracks。

### 3.3 Differential tests

同一输入同时走 legacy 和 V1 路径，比较规范化结果。

适用：ProgramArtifact adapter、LayoutCandidate -> LayoutPlan 迁移、旧/new renderer pipeline。

### 3.4 Integration tests

验证包之间的主线边界和错误传播。

适用：orchestrator -> validation -> interpreter/manifest/layout -> renderer -> CLI。

### 3.5 Visual regression

验证布局和渲染迁移没有产生非预期视觉变化。

建议同时保存：

- PNG 感知哈希或固定平台 golden；
- LayoutResult 规范化 JSON；
- Lottie layer/track 摘要，而不是整个 JSON 大 snapshot。

### 3.6 Skeleton tests

验证完整骨架不是空壳：

- 每个目标阶段可以被 import；
- 输入/输出/错误类型可以组成完整管线；
- 未实现 capability 返回 `unsupported`，不返回空成功结果；
- 每个 TODO 编号能映射到迁移任务和关闭测试；
- default/explicit export 都能解析成 ResolvedExportPlan。

## 4. 基线 Fixture 集

至少锁定以下场景：

| Fixture | 主要能力 | 必须保护的结果 |
|---|---|---|
| bubble-sort | trace、cell identity、swap/compare、Array1D、Pointer | Snapshot 事件、cell id 移动、基础布局、FLIP |
| gradient-descent | scalar/point、every_nth、Trajectory | 采样点、轨迹累积、Cartesian 投影 |
| emit-newton-sqrt | emit、viz API | maxSnapshots、显式 step、生成验证 |
| dual-array-compare | comparison group | target 分组、candidate kind、诊断 |
| tiny-overlay | overlay/tiny canvas | fallback、density、越界、overlay stack |
| neural-propagation | 多组件/复杂绑定 | component descriptor、layout sequence |
| function-morph | path/Lottie | simple path、unsupported path、track timing |
| heatmap-diffusion | Array2D | grid measure/render、跨帧数据 |

## 5. 全局不变量断言

### INV-001 Snapshot identity

同一 trace/emit 输入在迁移前后：

- Snapshot 数量相同；
- `cells` 的 id/value 关系相同；
- swap/compare/event 相同；
- `line/scope/scalars/points` 相同。

### INV-002 Manifest compilation

规范化后 StageIR 的 canvas、clock、spaces、nodes、timeline 相同。Legacy anchor 可以通过 adapter 转换，但 compiler 输出必须一致。

### INV-003 Layout behavior

同一 StageIR/Snapshot/registry：

- candidate kind 相同；
- rect key 集合相同；
- rect 数值在约定 epsilon 内相同；
- diagnostics type/severity/elements 相同；
- `pass` 相同；
- previous-frame 稳定选择相同。

建议 epsilon：`1e-6`，如果现有算法产生更大浮点差异，必须逐例解释，不得放宽为像素级容忍来掩盖逻辑变化。

### INV-004 Renderer semantics

- snapshot beat 相同；
- timeline activation 相同；
- node data binding 相同；
- Canvas planned frame 数量相同；
- Lottie layer 类型、track id 和关键时间相同；
- unsupported capability 不能丢失。

### INV-005 Failure behavior

无效 artifact、Sampling、anchor、component、channel、space 和 backend capability 必须产生可定位的错误/诊断，不得静默使用另一语义。

## 6. Contract 测试用例

### ProgramArtifactV1

| ID | 场景 | 预期 |
|---|---|---|
| ART-001 | 合法 trace artifact | 解析成功，保留 algorithm/watch/manifest |
| ART-002 | 合法 emit artifact | 解析成功，不要求 watch |
| ART-003 | trace 同时包含 emitJs | 失败，指出 source union 冲突 |
| ART-004 | emit 同时包含 algorithmJs/watch | `AV1_ART_SOURCE_CONFLICT`，不忽略、不规范化；own undefined 同样冲突 |
| ART-005 | 缺少 version | 失败，不猜测版本 |
| ART-006 | 未知 version | `AV1_ART_VERSION_UNKNOWN`，details 同时包含 expected 与 `supportedVersions:["1"]` |
| ART-007 | legacy directory -> V1 | 转换结果与旧 pipeline 等价 |
| ART-008 | legacy ops.json | 迁移期成功但产生 deprecation；删除期失败 |
| ART-009 | 未知顶层字段 | parser 失败并以 segment path 指向该字段 |
| ART-010 | 未知 source 字段 | parser 失败，不把 trace/emit 扩展当作兼容输入 |
| ART-011 | 未知 export 字段 | parser 对 export 及其 nested object 做严格校验 |
| ART-012 | Manifest item.style 扩展 | 仅显式 style extension dictionary 原样保留，不能放宽其他字段 |

PROG-1 唯一 experimental API 为 `parseProgramArtifactV1(input,context?: ProgramParseContextV1)`、`parseExportRequestV1(input,context?: ExportParseContextV1)` 与 `resolveExportRequestV1(request,context)`；两个 parse context 的唯一 shape 均为 `{readonly path?: DiagnosticPathV1}`。前两者接收 `unknown` 并返回 `ResultV1`，resolver 接收已解析的 `ExportRequestV1` 和精确 `ExportResolutionContextV1`，仍对 context 做运行时校验。Program parser 不调用 resolver。MP4 只额外导出一个 `Mp4ExportConfigV1` union；两个 variant 不另起 public name，compile guard 使用 `Extract<Mp4ExportConfigV1,{codec:...}>`。

Program 固定首错顺序：root=`record -> version/source/manifest/export required -> unknown -> version -> source -> manifest -> export`；version 缺失使用 `AV1_ART_VERSION_REQUIRED`，其他 root 缺字段使用 `AV1_ART_FIELD_REQUIRED`。source=`record -> mode required -> known mode -> cross-field conflict -> variant required -> variant unknown -> variant values/Watch child`；mode 缺失使用 `AV1_ART_SOURCE_MISSING`、source 根 path、`requiredFields:["mode"]`。trace 冲突 fields 固定为 `["emitJs"]`；emit 冲突按 canonical `["algorithmJs","watch"]` 过滤实际出现字段；冲突 path 是 source 根。多个 unknown 取 `Object.keys` 第一项。artifact/source/export 所有 unknown own field（包括 export nested object）统一使用 `AV1_ART_FIELD_UNKNOWN` 与所在 variant 的 allowedFields；export required/invalid 仍分别使用 `AV1_EXPORT_FIELD_REQUIRED`/`AV1_EXPORT_VALUE_INVALID`。unknown path 指向具体字段。

ART path/actual 精确映射：root 非 record 的 `AV1_ART_VALUE_INVALID` 指向 artifact context 根；`AV1_ART_VERSION_REQUIRED` 与 `AV1_ART_VERSION_UNKNOWN` 指向 `<artifact>/version`；其他 root required 指向对应 missing leaf；source 非 record 指向 `<artifact>/source`；source mode invalid 指向 `<artifact>/source/mode`；algorithmJs/emitJs invalid 指向其 leaf。unknown version 的 `actual` 仅在可 JSON-safe normalization 时存在，`undefined/function/symbol/bigint` 等仍返回 VERSION_UNKNOWN 但省略 actual，不抛异常。

source 的 `algorithmJs`/`emitJs` 为非空、非纯空白 string，不 trim；继承字段不算 required、unknown 或 conflict。trace 的 Watch path 为 `<artifact path>/source/watch`，Manifest 为 `<artifact path>/manifest`，ExportRequest 为 `<artifact path>/export`；child failure Result 原样透传，不重映射 code/path/details/roadmap。成功 diagnostics 按 Watch、Manifest、Export 顺序汇总，所有对象/数组产生 fresh output，重复调用确定且不修改输入。ART-012 的合法 style 由 MFT 原样保留，其他 item 字段仍由 MFT diagnostic 原样失败。

### Sampling

| ID | 场景 | 预期 |
|---|---|---|
| SMP-001 | on_write | parser 成功且 targets 保持缺失 |
| SMP-002 | on_write + 已声明 targets | 成功并保持请求顺序 |
| SMP-003 | every_nth + n=1 | parser 成功；运行采样留给 consumer slice |
| SMP-004 | every_nth + n=Number.MAX_SAFE_INTEGER | parser 成功 |
| SMP-005 | every_nth 缺 n | `AV1_SMP_N_REQUIRED`，不补默认值 |
| SMP-006 | n 非正/非有限/非整数/非 number/超 safe integer | `AV1_SMP_N_INVALID` |
| SMP-007 | on_write 出现 n；任一策略出现 debounce_ms | `AV1_SMP_FIELD_FORBIDDEN` |
| SMP-008 | 合法策略 targets 缺失 | 成功且保持缺失，语义为所有 declared channels |
| SMP-009 | targets 非数组或空数组 | `AV1_SMP_VALUE_INVALID` |
| SMP-010 | target 非字符串或空字符串 | `AV1_SMP_VALUE_INVALID`，path 指向索引 |
| SMP-011 | targets 全部合法 | 成功并保持输入顺序 |
| SMP-012 | target 重复 | `AV1_SMP_TARGET_DUPLICATE`，不去重 |
| SMP-013 | target 未声明 | `AV1_SMP_TARGET_UNKNOWN`，path 指向索引 |
| SMP-014 | on_external_loop | `AV1_SMP_UNSUPPORTED_STRATEGY` + roadmap |
| SMP-015 | on_event | `AV1_SMP_UNSUPPORTED_STRATEGY` + roadmap |
| SMP-016 | adaptive | `AV1_SMP_UNSUPPORTED_STRATEGY` + roadmap |
| SMP-017 | 任意未知 strategy 字符串 | `AV1_SMP_UNSUPPORTED_STRATEGY` + roadmap |

本矩阵只验 `parseSamplingSpecV1(input, {declaredChannels,path?})` 的纯 contracts 边界；`declaredChannels` 是必填 readonly、非空字符串且无重复的可信 manifest context，`path` 是可选 sampling 根路径。parser 不展开缺失 targets、不排序、不去重、不修改输入；显式 `[]` 拒绝。根值非 object、缺失/非字符串 strategy、未知字段作为 SMP-001..017 的附加 shape 参数化用例，分别映射 `AV1_SMP_VALUE_INVALID`、`AV1_SMP_FIELD_REQUIRED`、`AV1_SMP_VALUE_INVALID`、`AV1_SMP_FIELD_UNKNOWN`。所有预期输入错误返回 `ResultV1` 而非抛裸异常，不得把 parser 成功冒充 interpreter 已消费 V1 Sampling。

### Anchor

| ID | 场景 | 预期 |
|---|---|---|
| ANC-001 | own `{node,anchor}` | 本切片 parser 成功，返回新对象且原值不规范化 |
| ANC-002 | ManifestV1 ref -> StageIR | 后续 manifest vertical slice 原样透传 |
| ANC-003 | node 不存在 | 后续 manifest 返回 `AV1_ANC_NODE_UNKNOWN` |
| ANC-004 | anchor 在相关 snapshot 不存在 | 后续 registry/layout 返回 `AV1_ANC_ANCHOR_UNKNOWN` |
| ANC-005 | null/数组/primitive 根值 | 本切片返回 `AV1_ANC_VALUE_INVALID`，path 指向 ref 根 |
| ANC-006 | node/anchor 缺失 | 本切片返回 `AV1_ANC_FIELD_REQUIRED` |
| ANC-007 | node/anchor 非字符串或空白 | 非字符串返回 `AV1_ANC_VALUE_INVALID`；空/纯空白返回 `AV1_ANC_REF_INVALID`；不 trim/强转 |
| ANC-008 | unknown/inherited field 与纯度 | unknown own field 失败；继承字段不算存在；输入不变、结果确定、无别名、stable 不导出 |
| ANC-009 | legacy `node.anchor` | PROG-3 按首个点转为结构化 ref |
| ANC-010 | legacy `node` | PROG-3 失败；缺少点分隔后 anchor 视为空段，不补 default |
| ANC-011 | legacy `node.anchor.with.dots` | PROG-3 只按首个点分隔，其余点保留在 anchor |
| ANC-012 | legacy 空串/空段 | PROG-3 失败、不猜测，并绑定 P6 删除条件 |

本切片只公开 `parseAnchorRefV1(input,{path?})`，只验证严格 own-object shape 和非空字符串。它不接收 declared nodes/registry/snapshot context，不验证存在性，不接受 string shorthand，不拆点、不补默认 anchor、不 trim 或修改标识符，也不接入现有 manifest `parseAnchorRef`。

### WatchConfigV1

| ID | 场景 | 预期 |
|---|---|---|
| WAT-001 | 最小 variables + on_write | 成功；channel 顺序不变，identity/targets 默认不物化 |
| WAT-002 | null/数组/primitive root | `AV1_WATCH_VALUE_INVALID`，path 指向 watch 根 |
| WAT-003 | variables/sampling 缺失 | `AV1_WATCH_FIELD_REQUIRED`，固定先 variables 后 sampling |
| WAT-004 | variables 非对象/空对象 | `AV1_WATCH_VALUE_INVALID`；不得补默认 channel |
| WAT-005 | channel 空/纯空白/顺序 | invalid 使用 `AV1_WATCH_CHANNEL_INVALID`；合法值原样保序、不 trim |
| WAT-006 | binding 非 object/数组/null | `AV1_WATCH_VALUE_INVALID`，path 指向 channel |
| WAT-007 | watch/binding/scope unknown own field | `AV1_WATCH_FIELD_UNKNOWN`，覆盖 legacy 字段并列出对应 allowedFields |
| WAT-008 | inherited required/unknown/binding 字段 | 不算 own、不进入 declaredChannels 或结果 |
| WAT-009 | identity 缺失/by_value/by_index/非法 | 合法值原样；缺失不物化；非法 value-invalid，不降级 |
| WAT-010 | 只有 x 或只有 y | `AV1_WATCH_FIELD_REQUIRED` + `requiredWith`，不忽略 point binding |
| WAT-011 | x/y 非字符串/空/纯空白 | `AV1_WATCH_VALUE_INVALID`，path 指向具体 field |
| WAT-012 | x/y 引用未声明 channel | `AV1_WATCH_BINDING_REF_UNKNOWN`，path 指向具体 field |
| WAT-013 | 合法 point binding | 原样保留、fresh output；不擅自禁止 self-reference 或 x===y |
| WAT-014 | scope 缺失/合法 entry | 缺失成功且不物化 global；合法 entry 原样保留 |
| WAT-015 | scope shape/entry/unknown | 非对象、缺 entry、invalid entry、unknown 分别产生精确诊断 |
| WAT-016 | sampling target 命中 channel | variables 先解析；合法引用成功且 channel 不排序 |
| WAT-017 | sampling invalid/duplicate/unsupported | 原样透传 SMP code/path/details/roadmap，不重映射 |
| WAT-018 | 多错误、纯度、确定性 | 固定解析顺序/首错；冻结输入不修改；所有输出为新引用 |
| WAT-019 | experimental/stable/type surface | stable 负向 import；excess-field guard 拒绝 legacy 字段 |
| WAT-020 | extension/module/import/check/validator 字段 | 当前均 unknown；不得把未来预留误当已实现能力 |

`parseWatchConfigV1(input,{path?})` 只建立 experimental 数据边界；它不调用 interpreter，不注册模块映射，不实现 extension/projection，也不把 `identity`/global 默认值写回结果。诊断映射固定为 `AV1_WATCH_FIELD_REQUIRED`、`AV1_WATCH_FIELD_UNKNOWN`、`AV1_WATCH_VALUE_INVALID`、`AV1_WATCH_CHANNEL_INVALID`、`AV1_WATCH_BINDING_REF_UNKNOWN`；Sampling 子树继续使用 SMP code，禁止包装后丢失 path/details/roadmap。后续 runtime consumer slice 必须增加 V1 adapter -> 当前 trace 的 by_value/by_index、point、scope/global、on_write/every_nth 差分测试；纯 contracts test 不得冒充已接线。

### Deep-schema 演进与模块边界

| ID | 场景 | 预期 |
|---|---|---|
| EVO-001 | 旧 V1 输入在新增 optional field 后重解析 | 规范结果深度等价 |
| EVO-002 | 新原生 union variant | 有 producer/consumer/diagnostic；旧 variant 语义不变 |
| EVO-003 | 改变默认/必填/既有含义或新增 blocking error 收窄旧合法输入 | 必须使用新 version/policy，不原地修改 validator |
| EVO-004 | CodeGraph impact | 所有直接/间接 consumer 均列入验证矩阵 |
| EVO-005 | stable promotion | compile guard 证明无 dormant export |
| EVO-006 | fixture/default output 变化 | 自动停止并回到人工 checkpoint |
| MOD-001..008 | 首个 module envelope/import/check/map | 模块自有 mapping；core 分发；unknown/version/check 错误显式；无 silent fallback |
| PRJ-001..008 | 首个 3D/多维 projection | 模块自有 config/check/project；viewport/camera/FOV/view 明确；输出 x/y；裁剪/unsupported 可诊断 |

MOD/PRJ 目前是未来 vertical slice 的验收占位，不得用纯类型、空 registry 或全 unsupported 实现宣称通过。

### ManifestV1

| ID | 场景 | 预期 |
|---|---|---|
| MFT-001 | 最小 manifest | strict parse 成功、fresh；optional defaults 不物化 |
| MFT-002 | root/items/unknown | root shape；own items required；emphasis/extensions unknown；required 先于 unknown |
| MFT-003 | beat | 缺失保留；有限非负 number 原样；负值/nonfinite/非 number invalid |
| MFT-004 | canvas | width/height required、unknown、positive safe integer；background non-empty string；不补默认 |
| MFT-005 | spaces/pixel | spaces array；entry required/unknown；pixel 禁 config；顺序与 prototype-like id 保持 |
| MFT-006 | cartesian2d | config exact；range 二元有限；相等/反向原样；全部嵌套 fresh |
| MFT-007 | space unsupported/unknown | geometry2d + `AV1-P3-GEOMETRY`；unknown/module/projection invalid；无 fallback |
| MFT-008 | items/item shape | items non-empty；entry record；id/kind/role required；target/params/assets/extensions unknown |
| MFT-009 | item strings/bind | id/kind/space/direct bind 均 non-empty-non-whitespace、不 trim；`snapshot.*` invalid、不 strip；不查 existence |
| MFT-010 | style | plain JSON-safe DFS/deep clone；prototype keys；nonfinite/undefined/function/symbol/bigint/cycle/exotic invalid |
| MFT-011 | core roles | subject/overlay/companion/comparison；exact one role key；payload non-empty-non-whitespace、不 trim；不查 target existence |
| MFT-012 | anchor roles | annotation/indicator 只接受 AnchorRefV1；ANC Result 原样透传；string anchor 失败 |
| MFT-013 | script trigger | absent/[]；at/on XOR exact diagnostic；at finite nonnegative、on non-empty-non-whitespace、不 trim；空 do 允许 |
| MFT-014 | Say/unsupported action | exact verb/target/args.text；target non-empty-non-whitespace、不 trim，text 任意 string；bubble/duration unknown；7 个 legacy verb roadmap unsupported；unknown verb invalid |
| MFT-015 | 固定顺序/纯度 | A-H 多错误首错；own/inherited；重复调用确定；所有数组/object/range/style/anchor/action fresh |
| MFT-016 | API/type surface/default owner | experimental 正向/stable 负向；XOR/legacy excess type guards；无 module/projection export；默认差分留 consumer |

固定 A-H 顺序：A root=`record -> items required -> unknown -> beat -> spaces -> items -> script -> canvas`；B canvas=`record -> width/height required -> unknown -> width -> height -> background`；C space=`record -> id/adapter required -> discriminant type -> unsupported/known -> variant unknown -> id/config/ranges`；D item=`record -> id/kind/role required -> unknown -> id -> kind -> role -> space -> bind -> style`；E role=`container/known discriminant -> unknown/multi-key -> payload -> Anchor parser`；F style=Object.keys/array index DFS；G step=`record -> do required -> trigger cardinality -> variant unknown -> trigger value -> do array`；H action=`record -> verb/target/args required -> verb type/unsupported/known -> variant unknown -> target -> args record/text required/unknown/text value`。多个 unknown 取 Object.keys 第一项，类别顺序不受字段插入位置影响。

Trigger XOR exact mapping：missing both -> `AV1_MFT_FIELD_REQUIRED`、step root path、`{field:"trigger",oneOf:["at","on"]}`；both present -> `AV1_MFT_VALUE_INVALID`、step root path、`{field:"trigger",constraint:"exactly-one-trigger",receivedType:"object"}`，无 actual。

parser 只负责 shape/局部 union。duplicate id、item.space、kind/channel、role/anchor/action target existence、`at > beat` 和默认 canvas/stage/item.space/style/beat 推导由后续 manifest consumer 及 differential tests 拥有；本切片不得以 contracts test 冒充接线。

### ExportRequest 与 ResolvedExportPlan

| ID | 场景 | 预期 |
|---|---|---|
| EXP-001 | default 无 policy | parser 保持 policy 缺失；resolver 选择 balanced-v1 并生成 canonical policy id |
| EXP-002 | default balanced-v1 | 复现 baseline timing/limits/formats |
| EXP-003 | default fast-preview-v1 | parser shape 成功；resolver 返回 `AV1_EXPORT_POLICY_UNSUPPORTED` 与关闭 roadmap |
| EXP-004 | default quality-v1 | parser shape 成功；resolver 返回 `AV1_EXPORT_POLICY_UNSUPPORTED` 与关闭 roadmap |
| EXP-005 | explicit 字段完整 | 严格解析成功，不补默认值 |
| EXP-006 | explicit 缺字段 | 验证失败 |
| EXP-007 | explicit 数值越界/非有限 | scale=positive finite；frameRate=positive safe；interpolationFrames/durationMs=non-negative safe；limits=positive safe，否则精确失败 |
| EXP-008 | default 与等价 explicit | ResolvedExportPlan 深度相等 |
| EXP-009 | 未知 policy id | 返回 `AV1_EXPORT_POLICY_UNKNOWN` 并列出三项 `knownPolicies` |
| EXP-010 | unsupported=error | backend 不支持时整体失败 |
| EXP-011 | unsupported=report | 生成受支持产物并记录缺失能力 |
| EXP-012 | policy 实现变更 | 必须使用新 policy id，旧 fixture 保持不变 |
| EXP-013 | balanced MP4 | 精确解析为 mpeg4/yuv420p/encoder-default |
| EXP-014 | explicit mpeg4 | 合法 codec/quality union 解析成功 |
| EXP-015 | explicit h264 | 只接受已冻结的 crf=23；不代表 runtime supported |
| EXP-016 | codec/quality 错配 | mpeg4+crf 或 h264+encoder-default 失败 |
| EXP-017 | balanced limits | 精确冻结 maxFrames/maxDurationMs/maxOutputBytes |
| EXP-018 | snapshotCount=0 | preflight frame/duration 上界为 0 |
| EXP-019 | snapshotCount=1 | 按冻结公式得到唯一初始 PNG frame |
| EXP-020 | snapshotCount=n/derived overflow | 无 macro-switch 上界按安全算术计算；不可表示为 safe integer 时 `derived-safe-integer` |
| EXP-021 | maxFrames 等于上界 | resolver 通过 |
| EXP-022 | maxFrames 小于上界 | resolver 返回 max-frames diagnostic |
| EXP-023 | maxDurationMs 等于 logical 上界 | resolver 通过 |
| EXP-024 | maxDurationMs 小于 logical 上界 | resolver 返回 max-duration diagnostic |
| EXP-025 | context 非有限/非 safe integer/负值 | resolver 返回结构化 invalid-value diagnostic |
| EXP-026 | maxOutputBytes 输入 | 只验证并保留正 safe integer；actual bytes 留给 execution/export 的 post-encode/pre-staging gate |
| EXP-043 | formats 顺序 | default override 与 explicit 都保留首次请求顺序，不按后端或字母重排 |
| EXP-044 | formats 空/重复 | 空数组或重复 format 失败，不静默去重或补 default |

Export parser 固定顺序：root=`record -> mode required -> known mode -> variant required -> variant unknown -> variant children`。default children=`policy -> formats`；explicit required/children 顺序=`raster -> timing -> formats -> limits -> lottie -> mp4 -> unsupported`。每个 nested object 均为 `record -> required fields（声明顺序）-> unknown -> values（声明顺序）`；MP4 为 `codec -> pixelFormat -> quality`，quality 再按 codec 的 exact union 校验。唯一例外是 quality 的完整 shape 精确匹配另一 codec variant 时，先在 mp4 根返回 `codec-quality-match`；不完整或带额外字段的 shape 仍按所选 codec 执行 required -> unknown -> values。多个 unknown 取 `Object.keys` 第一项。default allowedFields=`["mode","policy","formats"]`；explicit allowedFields=`["mode","raster","timing","formats","limits","lottie","mp4","unsupported"]`。

数值/path/constraint 精确映射：scale 非 positive finite -> `positive-finite-number`；frameRate 与 limits/context canvas 非 positive safe -> `positive-safe-integer`；interpolationFrames、durationMs、snapshotCount 非 non-negative safe -> `non-negative-safe-integer`。所有 `AV1_EXPORT_FIELD_REQUIRED` 指向对应 missing leaf；所有 `AV1_EXPORT_VALUE_INVALID` path 指向具体 leaf；derived overflow path 固定为 `["snapshotCount"]`、constraint=`derived-safe-integer` 且省略不精确 derived actual。resolution context 是 exact own shape：root 只允许 `snapshotCount/canvas`，canvas 只允许 `width/height`；继承字段不算 required，unknown 使用 `AV1_ART_FIELD_UNKNOWN`。context canvas 根非 object 指向 `["canvas"]`/`object`，width/height 指向各 leaf。resolver 首错=`request policy support -> context record -> snapshotCount/canvas required -> context unknown -> snapshotCount value -> canvas record -> width/height required -> canvas unknown -> width -> height -> derived duration -> derived frames -> maxFrames -> maxDurationMs`。frame exceed path 固定 `["limits","maxFrames"]`，duration exceed path 固定 `["limits","maxDurationMs"]`。

formats 非数组或空数组在 formats 根使用 `non-empty-array`；非法成员在索引 path 使用 `known-literal`；重复在第二次出现的索引 path 使用 `non-empty-unique-array` 并保留 duplicate actual。合法顺序原样 deep-copy。unknown policy 在 policy path 返回 `AV1_EXPORT_POLICY_UNKNOWN`，`knownPolicies` 固定 `["balanced-v1","fast-preview-v1","quality-v1"]`；known unsupported 的 path 同为 policy，source=`export`、roadmap=`AV1-P4-EXPORT-POLICIES`。MP4 错配在 mp4 根使用 `codec-quality-match`；literal mismatch 指向具体 leaf 并使用 `known-literal`。所有 actual 必须 JSON-safe，不能安全表示时省略。

Resolver 的 explicit `timing.durationMs` 是逻辑时长；default balanced 才计算 `snapshotCount*500`。maxDuration 比较 resolved duration；maxFrames 始终比较共享插值 timeline 的 `pngFrameCount` 上界，与 formats subset 无关。equal 通过、strictly greater 才返回 exceed diagnostic。maxOutputBytes 在 PROG-1 只做 parser positive-safe validation/preserve。canonical policy 比较包含 formats 顺序：default/explicit exact match 带 `balanced-v1`；subset、reorder 或任一字段不同均省略。

Compile guards 必须覆盖 experimental 正向且 stable 根负向的 `ProgramArtifactV1`、Trace/Emit、ExportRequest/default/explicit、`Mp4ExportConfigV1`、Resolved plan、`ProgramParseContextV1`、`ExportParseContextV1`、resolution context、三个函数；并冻结 trace/emit cross-field `never`、default/explicit excess-field、codec/quality XOR、format literal、所有 nested excess-field，以及 Resolved `policyId` 只允许当前 canonical `balanced-v1`。这些 guards 只证明 surface，不算 producer/consumer。

归属约束：PROG-1 负责 ART-001..006/009..012 与 EXP-001..009/012..026/043..044 的 parser/resolver 语义；ART-007/008 属 PROG-3 legacy adapter，EXP-010/011 与 actual output bytes gate 属 PROG-2R execution；staging/commit/rollback 属 PUB-1。任何切片不得用纯 contract 测试冒充尚未接线的 runtime 行为。

### 6.1 骨架与 TODO 测试用例

| ID | 场景 | 预期 |
|---|---|---|
| SKL-001 | 目标模块入口 import | 全部可加载且无循环依赖 |
| SKL-002 | 最小 default artifact | 贯穿骨架并进入现有 pipeline |
| SKL-003 | 请求未实现 Geometry capability | 返回明确 unsupported 与 TODO/roadmap id |
| SKL-004 | 请求未实现 backend capability | 按 ExportRequest policy error/report |
| SKL-005 | TODO inventory | 每个 TODO 有 owner Phase、测试和关闭条件 |
| SKL-006 | capability registry | 已实现/未实现状态与真实 producer/consumer 一致 |

### 6.2 PROG-2 前置底层端口测试

`FOUNDATION_PORTS_AND_SECURITY_PLAN.md` 的 FND-1、FND-2、FND-3A、FND-4、FND-FACTS 是 INT-002/003 和 PROG-2 的前置，不得以 legacy orchestrator 成功替代。

| ID | 场景 | 预期 |
|---|---|---|
| FND-WATCH-001..008 | WatchConfigV1 -> interpreter private plan -> SnapshotLog | identity/targets/scope 在 private plan 显式物化；V1 缺失 targets=全部声明 channels，scope 缺失=global；与 legacy 可表达子集逐字段差分；无 fallback |
| FND-MFT-001..010 | ManifestV1 -> StageIR | 结构化 anchor/direct bind 无损；含 `.` id 无歧义；indicator 直接编译；unknown adapter 明确失败 |
| FND-EXEC-001（PROG-2R） | source failed | manifest/layout/全部格式为 `not_attempted`，exact requested order/cardinality 不变 |
| FND-EXEC-002（PROG-2R） | V1 emit 未隔离 | exact `AV1_EMIT_ISOLATION_REQUIRED`；source/downstream spies 为 0；静态证明无 publisher dependency |
| FND-ARTIFACT-001 | candidate/public discriminator | `@onda/renderer/experimental` candidate 无 logicalArtifactId/integrity，root 不导出；bytes 只接受 Uint8Array、json 只接受 JsonValueV1；public artifact 只接受 canonical string + exact contentEncoding + assembler metadata；错配编译失败 |
| FND-ARTIFACT-002 | bytes runtime length/canonicalization | 忽略 producer 信任，重算 Uint8Array.byteLength 并要求 declared non-negative safe/equal；public content 是含 padding的 RFC 4648 base64 |
| FND-ARTIFACT-003 | JSON runtime encoding | 严格 JSON-safe；public content 固定无空白 JSON.stringify UTF-8 string，byteLength 与 private canonical bytes 一致 |
| FND-ARTIFACT-004 | declared length mismatch | 所属 format=failed、causeCode=invalid_encoded_artifact，无 artifacts |
| FND-ARTIFACT-005 | unsafe JSON runtime | cycle/accessor/symbol/sparse/extra-key/non-plain/undefined/function/bigint/non-finite 全部 failed |
| FND-ARTIFACT-006 | aggregate safe sum | 只汇总 verified lengths；safe-integer overflow 使用 actualBytes sentinel，无截断 |
| FND-ARTIFACT-007 | identity/freeze/private backing | logicalArtifactId 固定为 format:index；result 递归冻结；producer 原值突变不影响 public result/private backing；expected length/digest 不可由调用方读取后同步改写 |
| FND-EXP-001（FND-4） | renderer seam/facts | PNG/Lottie/keyframes 内存 producer；只产生已有 Lottie capability facts |
| EXP-010（PROG-2R） | unsupported=error | unsupported 项保留，其他格式 not_attempted；无 encoder 调用；只断言 execution |
| EXP-011（PROG-2R） | unsupported=report | 完整 formats 顺序/数量；non-produced 项无 artifacts；只断言 execution |
| FND-LIMIT-001（PROG-2R） | 实际 bytes 超限 | 保留已经执行的 format statuses；追加 job-level error，execution failed；只断言 execution |
| FND-DEPLOY-001 | Conda/独立 Node 清洁环境 | frozen install、test、build、PNG 可重建；不宣称 sandbox |
| FND-SEC-001 | sandbox policy/abuse tests 缺失 | emit capability 必须保持 unsupported |

PUB-1 canonical matrix：

| ID | 场景 | 预期 |
|---|---|---|
| PUB-001 | execution complete/partial | 只转交 status=produced 的 artifacts，保持 requested format/内部 artifact 顺序 |
| PUB-002 | execution failed | verified batch 不生成，publisher 不调用，publish=not_attempted；伪造 handle 不能通过 membership gate |
| PUB-003 | suggested relative name | 拒绝绝对路径、盘符、UNC、空段、`.`/`..`、NUL、Windows 设备名、规范化重名和 staging-root escape |
| PUB-004 | clean commit | 同卷 sibling staging + generation manifest 成功替换 final |
| PUB-005 | commit failure | final->backup/staging->final 失败时 rollback，报告精确 recovery state |
| PUB-006 | restart recovery | 按 manifest 恢复 clean/backup_restored/manual_recovery_required，不误删上一完整 final |
| PUB-007 | opaque canonical handoff integrity | 拒绝裸 result/伪造或替换 batch/result identity；materializer 不读 public content/length/digest；test-only private-record fault injection 锁定 canonicalization→length→digest 首错与 logicalArtifactId；同时篡改/替换 public content+digest 不能改变写盘或绕过 max gate；只写新 private copy |
| PUB-008 | handoff acquisition/visibility | exact frozen ok-result identity acquire 成功并交低层 publisher；failed 不调用 acquire、foreign/clone/substituted identity 返回 `AV1_OUTPUT_HANDOFF_INVALID` 且无 staging；internal subpath 仅 CLI publisher allowlist，root/experimental negative |

## 7. Layout 迁移测试

### 7.1 LayoutPlan 兼容测试

每个现有 candidate kind 建立参数化用例：

- `single-subject`；
- `single-subject-centered`；
- `subject-with-companion-left/right/top`；
- `comparison-row/column`；
- `multi-subject-grid/row/stack`。

对每个用例同时运行 legacy candidate 和 LayoutPlan，比较 INV-003。

### 7.2 Flow 迁移测试

| ID | 场景 | 保护重点 |
|---|---|---|
| LAY-001 | row measured/unmeasured | track 分配与 fallback |
| LAY-002 | column measured/unmeasured | min/preferred 与 gap |
| LAY-003 | grid 1–9 nodes | 列数、rect 顺序、density |
| LAY-004 | companion measured/unmeasured | extent 与 30% legacy fallback |
| LAY-005 | comparison target groups | 分组、channel/space diagnostics |
| LAY-006 | multiple subjects | candidate 集合和选择 |
| LAY-007 | multiple overlays | stack 高度、tiny canvas |
| LAY-008 | anchored target missing | fallback rect 与 diagnostic |
| LAY-009 | anchored direction continuity | previous direction 粘滞 |
| LAY-010 | macro layout switch | warning 和稳定候选选择 |

### 7.3 单次 Evaluation 测试

需要用 spy/counter 或纯函数边界证明：

- anchored placement 每个 candidate 只执行一次；
- diagnostics 每个 candidate 只生成一次；
- 被选择的 rects 直接来自 LayoutEvaluation；
- diagnostic 顺序确定；
- 空 candidate 集合具有明确失败结果。

## 8. Renderer 迁移测试

### 8.1 共享 timeline

| ID | 场景 | 预期 |
|---|---|---|
| REN-001 | At beat | Canvas/Lottie activation 一致 |
| REN-002 | On event 首次命中 | 两后端使用同一 activation beat |
| REN-003 | On event 未命中 | 明确 inactive/diagnostic 语义 |
| REN-004 | 单 Snapshot | clock 不除零，时间确定 |
| REN-005 | Narrator action | 文本激活区间一致 |

### 8.2 数据绑定

- Array cell 数据；
- scalar；
- point/trajectory；
- CodeListing 当前行；
- Narrator timeline 文本；
- 缺失 channel。

共享 `readNodeData` 后，Canvas 和 Lottie 针对同一 node/frame 必须得到同一逻辑值。

### 8.3 Backend capability

| ID | 场景 | 预期 |
|---|---|---|
| REN-CAP-001 | rect/text/line/simple path | 两后端成功 |
| REN-CAP-002 | unsupported complex path | Lottie 返回 capability diagnostic，不静默丢弃 |
| REN-CAP-003 | macro layout change | 共享 RenderPlan 标记 cut/morph |
| REN-CAP-004 | local layout change | 允许稳定插值 |

### 8.4 Canonical capability execution matrix

以下 CAP-001..020 专属于 capability inventory 和逐格式 execution，不与 renderer 的 REN-CAP 编号复用：

| ID | 场景 | 预期 |
|---|---|---|
| CAP-001 | 首批 inventory completeness | 五个已冻结 ID 恰好各一项 |
| CAP-002 | producer identity | emit/space/renderer/export-adapter 与类型映射一致 |
| CAP-003 | consumer ownership | orchestrator 聚合 renderer-owned export-adapter fact provider；CLI 只呈现 execution/publish 结果，不注入或重算 capability |
| CAP-004 | missing/duplicate fact | 聚合失败，不猜测默认 support |
| CAP-005 | supported fact | 有真实 production producer，且不带 closure |
| CAP-006 | unsupported fact | roadmap/todo/owner/closing task/tests 完整 |
| CAP-007 | error capability preflight | execution failed，不调用 encoder；publisher 行为归 PUB-002 |
| CAP-008 | error format cardinality | unsupported 项保留，其他项 not_attempted，顺序不变 |
| CAP-009 | error unrelated format | 不因其他 backend 可用而静默改写 requested formats |
| CAP-010（PUB-1） | error publish | publish=not_attempted，上一 final 不变 |
| CAP-011 | report supported format | produced artifacts 正常保留 |
| CAP-012 | report unsupported format | unsupported 项仍在原索引，不从列表删除 |
| CAP-013 | supported 后 runtime failure | 对应 format=status failed，保留 cause diagnostic |
| CAP-014 | report runtime partial | 至少一项 produced 才 ok:true/partial |
| CAP-015 | error runtime failure | 任一非 produced 使 execution failed |
| CAP-016 | zero produced | error/report 均 execution failed |
| CAP-017 | diagnostic flatten order | job-level 后按 requested format 顺序展开 |
| CAP-018 | exact one result per format | 无缺项、重复项、重排或隐式新增 |
| CAP-019 | non-produced artifacts | unsupported/failed/not_attempted 均无名义 artifact |
| CAP-020 | legacy mp4Error shape | 不得出现 complete + mp4Error；映射为逐格式 failed |

Canonical diagnostic mapping：

- inventory missing/duplicate：`AV1_CAP_INVENTORY_INVALID`，source=capability、severity=error、path absent、details=`{capabilityId,constraint:"missing"|"duplicate"}`；
- unsupported fact preflight：一般使用 `AV1_CAP_UNSUPPORTED`，emit 唯一例外使用 `AV1_EMIT_ISOLATION_REQUIRED`；error policy 为 error，report policy 为 warning；
- encoder 接受后发现已建模内容能力不支持：`AV1_FORMAT_UNSUPPORTED` 只允许 Lottie 的精确 path capability 或 MP4/export.mp4；PNG/keyframes 禁止该 code；severity 随 policy；
- supported 后 runtime failure：`AV1_FORMAT_FAILED` 使用 format/cause discriminated details；PNG/keyframes 禁止 capabilityId；Lottie 只允许 Lottie capability；MP4 只允许 export.mp4；legacy_mp4_encode_failed 只允许 MP4；severity 随 policy；
- CAP-020 的 legacy `mp4Error` 精确映射 `causeCode="legacy_mp4_encode_failed"`，原始命令/异常不得进入公共 diagnostic。

## 9. Component Descriptor 测试

每个 built-in 组件必须通过统一参数化测试：

- descriptor id 唯一；
- registry 可发现；
- summary/concepts/input/defaultStyle 完整；
- measure（存在时）返回合法请求；
- anchors 不包含非有限坐标；
- render 只产生已声明 capability；
- orchestrator card 从 descriptor 派生；
- 至少关联一个 test/example。

对迁移前后的 context selection 做 snapshot/differential test，确保概念检索结果没有无意变化。

## 10. Integration 测试

### INT-001 Legacy directory pipeline

旧示例目录经 adapter 转换到 V1，完整生成 SnapshotLog、StageIR、LayoutResult、PNG/Lottie。

### INT-002 V1 artifact pipeline

不依赖目录推断，直接运行 ProgramArtifactV1。

分别覆盖：

- 低能力模型产生最小 `export: {mode:"default"}`；
- 高能力模型产生完整 `export: {mode:"explicit", ...}`；
- 两者进入同一 ResolvedExportPlan/RenderPlan 主线。

### INT-003 Orchestrator trace generation

PROV-1 owner：mock Provider 返回 trace candidate artifact；runner 调 V1 parser/executor，validation 与 render 成功。provider 本身不执行 source 或生产 ExecutionResult。

### INT-004 Orchestrator emit generation

拆分为两条互不替代的断言：

- legacy trusted-local characterization：`allowEmit=false` 时拒绝；显式 true 保持当前行为，仅作兼容基线；
- V1 deployment execution：V1 API 不接受 legacy `allowEmit`；在 SEC-EMIT gate 完成前返回 `AV1_EMIT_ISOLATION_REQUIRED`，且不得调用 `traceEmit`。只有独立低权限进程、ambient authority/IPC/resource/process-tree 控制和 abuse tests 全部通过后，才允许增加 V1 success 用例。

Canonical SEC-EMIT matrix：

| ID | 场景 | 当前/退出预期 |
|---|---|---|
| SEC-EMIT-001 | V1 emit parser | 识别成功，不代表 execution supported |
| SEC-EMIT-002 | V1 emit executor 当前门禁 | exact `AV1_EMIT_ISOLATION_REQUIRED`：error/capability、path absent、`sandboxPolicyRequired:true`、roadmap from fact |
| SEC-EMIT-003 | no-execution spies | `traceEmit/traceCode/manifest/layout/encoder` 全部 0 次；静态 dependency audit 证明 executor 无 publisher import |
| SEC-EMIT-004 | legacy allowEmit | 仅 trusted-local transitional；V1 API 不接受该 flag |
| SEC-EMIT-010 | OS boundary | 独立低权限进程/identity，不与宿主共享权限边界 |
| SEC-EMIT-011 | versioned policy | policy artifact 可重建、可审计、版本绑定 result |
| SEC-EMIT-012 | ambient authority | env/secrets/credentials 默认清空，只给 allowlist |
| SEC-EMIT-013 | external authority | FS/network/subprocess/syscall/inherited handles 默认禁止或严格限制 |
| SEC-EMIT-014 | IPC | schema、message bytes/count/rate 全部有限制 |
| SEC-EMIT-015 | resources | CPU/memory/wall-clock/snapshot/process count 全部有限制 |
| SEC-EMIT-016 | violation cleanup | timeout/违规终止完整 process tree |
| SEC-EMIT-017 | temp workspace | 最小权限、生命周期、异常清理/恢复可证明 |
| SEC-EMIT-018 | security audit | 记录 policy/violation/recovery，且不泄漏 secrets/敏感绝对路径 |
| SEC-EMIT-019 | platform abuse suite | Windows 与每个实际声明支持的部署平台分别通过 escape/DoS/data-leak matrix |

### INT-005 Diagnostic retry

PROV-1 owner：第一次返回无效 artifact，runner 将 V1 diagnostics 用于有界 retry，第二次修复；diagnostics 必须保留 V1 path/field/details/roadmap。

接线门禁：`runProviderArtifactV1` 与 attempt/result algebra 仅从 `@onda/orchestrator/experimental` 导出，显式 `onda generate-v1` 是同 checkpoint 首个 production consumer；成功 execution 原对象经 CLI publisher integration 调 internal acquisition seam 取得 handoff，不把 batch 加入 experimental result、不重复执行。root `generateProgram/maxRetries` 和默认 `onda generate` characterization 不变。CodeGraph 必须证明 experimental runner 只有该 CLI production caller与专属测试。

PROV-1 canonical matrix（固定 `MAX_ATTEMPTS_V1=3`，本切片无可配置 maxRetries）：

| ID | 场景 | 预期 |
|---|---|---|
| PROV-001 | first candidate success | provider 1 次；attempts=[execution_succeeded]；success.execution 为真实同一对象 |
| PROV-002 / INT-005 | retryable failure then success | parse_failed 与 execution_failed 各一例；全部 error source 属 parser/interpreter/manifest/layout；provider 2 次；第二次收到首轮 readonly/frozen 完整 diagnostics，改写尝试失败；最后 outcome=execution_succeeded |
| PROV-003 | retry exhaustion | 分别覆盖三次均 parse_failed、三次均 execution_failed 及混合；provider 精确 3 次；reason=retry_exhausted；diagnostics 与第三次 outcome 同一有序列表，parse 路径无 execution |
| PROV-004 | non-retryable error | 任一 capability/renderer/export error 时 provider 仅 1 次；reason=non_retryable |
| PROV-005 | provider throw/reject | 不 retry；最后 outcome=provider_failed；reason=provider_call_failed、attempt/maxAttempts；无 public diagnostics，原始异常不进公共 result |
| PROV-006 | boundary/dependency | provider 只产 unknown candidate，不 import/call interpreter/manifest/renderer，不产 ExecutionResult |

### INT-006 Unknown component/channel/space

错误能够从底层传到 orchestrator/CLI，不被 adapter 吞掉。

### INT-007 Backend partial support

不支持的 DrawOp 使目标 backend 明确失败或降级，并写入结果诊断。

## 11. Visual Regression

### 11.1 建议产物

对每个重点示例保存：

```text
fixtures/architecture-v1/<example>/
  snapshot-summary.json
  stage-ir.json
  layout-results.json
  lottie-summary.json
  png-summary.json
  frames/
    first.png
    middle.png
    last.png
```

不建议默认提交全部 PNG 序列或完整 Lottie JSON，以免 review 噪声过大。

`png-summary.json` 必须记录 frameCount、选择索引 `0 / floor((n-1)/2) / n-1`、画布尺寸、三个 PNG 的 SHA-256 和 reviewStatus。PNG 或任一结构内容更新后，对应 reviewStatus 必须重置为 pending；Phase 1 前全量 gate 必须覆盖 8 个示例的 4 个结构 JSON、PNG sidecar 和 24 张 PNG。

### 11.2 比较策略

- Snapshot/StageIR：结构精确比较。
- Layout：key 精确、浮点 epsilon 比较。
- Lottie：layer/track/timing 摘要精确比较。
- PNG：在记录了 OS、Node、pnpm 和 canvas native 依赖版本的同一隔离环境中生成和比较；切换环境必须人工审阅差异。

### 11.3 Golden 更新规则

只有以下情况可更新：

1. 行为变更有独立规格和 PR；
2. PR 展示更新前后差异；
3. 人工确认变化符合目标；
4. 迁移 PR 不得以“新架构结果不同”为理由直接覆盖 golden。

## 12. CI 门禁

### 每个提交/Agent checkpoint

- 定向 unit/contract tests；
- 受影响 package build。

### 每个 PR

- `pnpm test`；
- `pnpm build`；
- 受影响 examples；
- differential tests。
- PR 描述包含 Roadmap、接口引用/新增、Legacy/TODO、Tests 字段。

### 每个 Phase checkpoint

- 全部 unit/contract/integration tests；
- 所有 examples smoke；
- visual regression；
- legacy usage scan；
- 人工架构审阅。
- 实验分支已经形成采用/拒绝结论并完成清理。

## 13. Legacy 删除验证

删除每个 legacy 前必须满足：

```text
生产调用者数量 = 0
替代路径测试 = 存在
旧输入迁移说明 = 存在
完整 CI = 通过
```

建议扫描项：

```powershell
rg -n "ops.json|toLegacySizeRequest|LayoutCandidate|ScoredLayoutCandidate|SpaceAdapter|GeometrySpec|RenderBackend" packages examples
```

扫描结果中允许测试或迁移文档保留历史名称，但不得有运行时生产调用者。

## 14. 完成定义

- [ ] 所有全局不变量通过。
- [ ] ProgramArtifactV1 是核心 pipeline 唯一输入。
- [ ] Layout 只有 Plan/Evaluation 主线。
- [ ] Canvas/Lottie 使用共享 RenderPlan 语义。
- [ ] Component descriptor 是 registry/context 的单一事实源，或经审阅明确延期。
- [ ] 所有计划删除的 legacy 已删除。
- [ ] stable contracts 无 dormant API。
- [ ] CI、examples 和 visual regression 全绿。
- [ ] 人工审阅 Architecture V1 最终产物。
- [ ] 默认/全参数导出均通过 contract、integration 和等价性测试。
- [ ] 所有保留 TODO 都有明确 unsupported 行为和关闭路线。

## 15. 待审阅测试决策

1. 当前接受锁定隔离环境的像素级 PNG golden；未来切换 Linux/CI 时必须重新审阅。
2. 是否在迁移前引入 coverage provider 和最低阈值？
3. Layout rect epsilon 是否采用 `1e-6`？
4. Lottie 比较完整 JSON，还是只比较规范化摘要？本文建议摘要。
5. 是否把 provider live test 纳入手动发布门禁，而非普通 CI？本文建议手动执行。
6. Policy 测试按 D-EXP-002：三档输入均被识别，只有 `balanced-v1` 成功；fast-preview/quality 返回专用 unsupported diagnostic。
7. explicit 模式是否要求 `durationMs` 必填？本文建议必填。
