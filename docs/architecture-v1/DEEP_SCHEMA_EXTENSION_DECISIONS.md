# Architecture V1 deep schema 与模块扩展决策

> 状态：Accepted，2026-07-17
> 作用域：`ManifestV1`、`WatchConfigV1`、模块扩展、校验所有权与二维投影边界
> 非目标：本文件不把尚无真实 consumer 的扩展运行时端口提升为 stable API

## 1. 决策摘要

V1 冻结最小、严格且已有行为依据的数据字段。未来原生迭代采用可加式版本演进；模块扩展采用显式命名空间和模块自有的 import/check/map/project 实现。核心只解析、分发并汇总统一 `ResultV1`/`DiagnosticV1`，不保存中央解释器映射表，也不接收任意未知字段。

这同时满足两条约束：

- 当前 V1 输入可机械检查，新增原生能力不会要求批量改写既有 artifact；
- 组件参数、样式、资源索引、几何和多维投影可以沿模块边界增加，而不是扩张成万能顶层对象。

## 2. 最小 deep schema

以下为 PROG-1 parser 的 experimental 输入形状；在 PROG-1/2/3 形成真实 producer/consumer 前不得从 stable 根入口导出。

```ts
interface WatchConfigV1 {
  variables: Record<string, WatchVariableBindingV1>;
  sampling: SamplingSpecV1;
  scope?: { entry: string };
}

type WatchVariableBindingV1 =
  | { identity?: "by_value" | "by_index"; x?: never; y?: never }
  | { identity?: "by_value" | "by_index"; x: string; y: string };

interface ManifestV1 {
  beat?: number;
  spaces?: SpaceNodeV1[];
  items: ManifestItemV1[];
  script?: ScriptStepV1[];
  canvas?: { width: number; height: number; background?: string };
}

interface ManifestItemV1 {
  id: string;
  kind: string;
  role: RoleV1;
  space?: string;
  bind?: string;
  style?: Record<string, JsonValueV1>;
}

type RoleV1 =
  | "subject"
  | "overlay"
  | { companion: string; comparison?: never; annotation?: never; indicator?: never }
  | { comparison: string; companion?: never; annotation?: never; indicator?: never }
  | { annotation: AnchorRefV1; companion?: never; comparison?: never; indicator?: never }
  | { indicator: AnchorRefV1; companion?: never; comparison?: never; annotation?: never };

type SpaceNodeV1 =
  | { id: string; adapter: "pixel"; config?: never }
  | {
      id: string;
      adapter: "cartesian2d";
      config?: { xRange?: [number, number]; yRange?: [number, number] };
    };

type ScriptStepV1 =
  | { at: number; on?: never; do: SayActionV1[] }
  | { on: string; at?: never; do: SayActionV1[] };

interface SayActionV1 {
  verb: "say";
  target: string;
  args: { text: string };
}
```

### 2.1 Watch 规则

- `variables` 必填且至少一个 own channel；channel 必须为非空、非纯空白字符串，保持 `Object.keys` 顺序且不 trim。
- binding 只接收 own `identity/x/y`；`identity` 缺失保持缺失，由当前 consumer 解释为 `by_value`。
- `x`、`y` 必须同时出现或同时缺失；出现时为非空、非纯空白字符串，并引用 `variables` 中已声明的 channel；不额外禁止 self-reference 或 `x === y`。
- `scope` 可缺失且语义为 global；一旦出现，`entry` 必填且为非空、非纯空白字符串，parser 不物化 global 默认。
- 先解析 variables，生成 fresh readonly `declaredChannels`，再调用 `parseSamplingSpecV1`；不继承属性、不排序、不去重、不修改输入。
- `component/into/label/highlight_on/assertions` 不进入 V1；legacy adapter 若需要兼容，只能在所属模块内部做显式胶水转换。

Watch parser 的 category 优先级固定，不随对象字段插入位置改变：

1. root record shape；
2. required root fields，固定先 `variables` 后 `sampling`；
3. root unknown own field，多个时取 `Object.keys` 第一项；
4. variables record shape 与 non-empty；
5. 按 channel 的 `Object.keys` 顺序逐项检查：channel key、binding record、binding unknown own field、identity、x value、y value、pair presence、x ref、y ref；
6. scope 若存在：record、entry required、unknown own field、entry value；
7. 最后调用 `parseSamplingSpecV1`，原样返回其 code/path/details/roadmap。

所有 Watch code 均为 `severity:"error"`、`source:"parser"`：

| Code | details | path / constraint |
|---|---|---|
| `AV1_WATCH_FIELD_REQUIRED` | `{field, requiredWith?}` | missing 字段 path；x/y 缺对时 `requiredWith` 指向已存在的另一字段 |
| `AV1_WATCH_FIELD_UNKNOWN` | `{field, allowedFields}` | unknown own field path；allowedFields 分别为 root/binding/scope 的固定表 |
| `AV1_WATCH_VALUE_INVALID` | `{field,constraint,receivedType,actual?}` | constraint 只用 `object/non-empty-object/known-identity/non-empty-string`；path 指失败值 |
| `AV1_WATCH_CHANNEL_INVALID` | `{channel,constraint:"non-empty-non-whitespace-string"}` | `variables/<channel>` |
| `AV1_WATCH_BINDING_REF_UNKNOWN` | `{field,reference}` | binding 的 x/y field path |

`actual` 只接收 JSON-safe 值；NaN/Infinity/-Infinity 分别规范化为同名字符串，object/function/symbol 等不可安全表达的值省略。root allowed fields 固定为 `variables/sampling/scope`，binding 为 `identity/x/y`，scope 为 `entry`。

### 2.2 Manifest 规则

- 所有层级拒绝未知 own 字段；`style` 是唯一当前开放的 JSON-safe 字典，但它不能放宽 item 其他字段。
- `bind` 只接受直接 channel 名；`snapshot.*` 只由 legacy adapter 转换。
- 当前原生 action 只有 `say`，且 renderer 已消费的参数规范化为 `args.text`；`bubble` 只属 legacy glue。
- `Manifest.emphasis`、`ManifestItem.target`、任意 action args、开放式 space config 和 string anchor 均排除。
- `parseManifestV1` 不物化缺失的 beat/spaces/script/canvas/item.space/style。canvas `1280x720/#111827`、缺少 stage 时前置 `{id:"stage",adapter:"pixel"}`、item 默认 stage、style `{}` 与 beat 推导属于后续 manifest consumer；必须用 compiler differential 复现，纯 parser test 不得宣称已接线。
- cartesian range 接受有限的二元 number tuple；相等或反向 range 保持当前行为，不静默重排。

### 2.3 Manifest parser exact rules

- `beat` 与 `step.at` 接受有限且 `>= 0` 的 number，允许小数；跨字段 `at > beat` 留给 manifest consumer。
- canvas 一旦出现，width/height 均必填且为 positive safe integer；background 可缺失，出现时为非空、非纯空白 string。
- spaces/script/do 可以显式为空并原样保留；items 必须为非空数组。parser 只检查 shape/局部 union，不检查 duplicate id、kind/channel/item/space/role/action target existence；这些属于 manifest compiler/registry。
- pixel 禁止 config；cartesian2d config 只允许 xRange/yRange；range 为两个有限 number。`geometry2d` 返回 capability unsupported + roadmap `AV1-P3-GEOMETRY`；未知/module/projection adapter 为 invalid。
- space/item id、item kind、item.space、companion/comparison payload、Say target、script on、canvas background 与 bind 均必须为非空、非纯空白 string，并原样保留、不 trim。bind 还必须是 direct channel；`snapshot.*` 失败而不 strip。`args.text` 接受任意 string，包括空/纯空白；bubble/duration/open args 均失败。
- legacy `appear/disappear/move/morph/highlight/wait/focus` 返回 capability unsupported + roadmap `AV1-P4-RENDER-ACTIONS`；任意未知 verb 为 invalid。
- style 必须为 plain own JSON object；递归允许 null/boolean/string/finite number/array/plain object，拒绝 nonfinite、undefined、bigint、symbol、function、cycle 和 exotic prototype。按 Object.keys/array index DFS，返回 deep fresh copy，prototype-like key 必须保持 own data。
- annotation/indicator 调用 `parseAnchorRefV1`；ANC failure Result 原样透传，不重映射或丢失 path/details/source。

Manifest category 首错顺序固定为：root record -> items required -> root unknown -> beat -> spaces -> items -> script -> canvas。嵌套统一先 container shape，再按 schema 顺序 required、discriminant、variant unknown、字段值；数组按 index；role/action/space 的已知 unsupported 在 discriminant type 之后、variant 字段之前返回。具体 A-H 对抗顺序由 `TEST_STRATEGY.md` MFT-015 锁定。

Script trigger XOR 的诊断固定为：at/on 均缺失时 `AV1_MFT_FIELD_REQUIRED`，step-root path，details `{field:"trigger",oneOf:["at","on"]}`；at/on 同时存在时 `AV1_MFT_VALUE_INVALID`，step-root path，details `{field:"trigger",constraint:"exactly-one-trigger",receivedType:"object"}`，不携带 actual。

Manifest 新增五类 diagnostic：前三项 `severity:error/source:parser`；后两项 `severity:error/source:capability` 且 roadmap 必填。

| Code | details |
|---|---|
| `AV1_MFT_FIELD_REQUIRED` | `{field, oneOf?:["at","on"]}` |
| `AV1_MFT_FIELD_UNKNOWN` | `{field,allowedFields}` |
| `AV1_MFT_VALUE_INVALID` | `{field,constraint,receivedType,actual?}`；constraint 仅为 `object/array/non-empty-array/string/non-empty-string/finite-non-negative-number/positive-safe-integer/known-role/known-adapter/known-verb/exactly-one-trigger/finite-number-pair/json-object/json-value/direct-channel` |
| `AV1_MFT_SPACE_UNSUPPORTED` | `{adapter:"geometry2d",supportedAdapters:["pixel","cartesian2d"]}` |
| `AV1_MFT_ACTION_UNSUPPORTED` | `{verb,supportedVerbs:["say"]}`；verb 只含 7 个 legacy 值 |

`actual` 使用 Watch 相同 JSON-safe 规范化；NaN/±Infinity 变为字符串，不能安全表达的值省略。

## 3. 无阻塞、无破坏的原生迭代规则

原生能力不是“扩展模块”的同义词。被核心正式采用的能力按以下顺序进入：

1. 先提供真实 producer、consumer、诊断与 characterization/differential test；
2. 以新 optional 字段或新 discriminated-union variant 增加，不改变既有字段含义、默认值、排序、规范化和诊断码；
3. parser 对旧 V1 输入产生与变更前深度等价的规范结果；
4. 若需要改变语义、必填性、默认值、已有 variant，或以 blocking error 收窄既有合法输入，则使用新 policy/version/variant，不原地重解释；新增 warning 仍需稳定 code/path 和测试；
5. CodeGraph impact、编译期负向 guard、全量 fixture/test/build 和独立 review 全部通过后才能晋升 stable。

因此，未来 `asset/index/params` 可以作为有真实消费证据的原生字段加入；在此之前不得把它们作为 dormant stable 字段预埋。

## 4. 模块自有扩展端口

### 4.1 序列化边界

扩展数据只能使用显式 envelope，不接受散落的未知字段：

```ts
interface ModuleRefV1 {
  moduleId: string;
  schemaVersion: string;
  config: JsonObjectV1;
}
```

`ModuleRefV1` 只有在至少一个真实模块 producer/consumer 同切片接线后才进入 experimental artifact；不得因本决策文档存在而导出 dormant 类型。`moduleId` 为大小写敏感、非空且不自动规范化的命名空间 ID；`schemaVersion` 精确匹配而不接受版本范围。旧版本迁移由模块 importer 拥有。声明模块即表示 required：unknown module、unsupported version、导入或检查失败都必须结构化失败，不允许 optional skip。

包络必须通过 binding/action/space 等位置明确的 discriminated variant 接入；module variant 与 native 字段互斥。禁止全局 `extensions: Record<string,unknown>`、未注册 opaque config 透传，以及 native/module 同时存在但无冲突诊断。扩展失败保留 core path；未来所需 `MODULE_UNKNOWN/VERSION_UNSUPPORTED/IMPORT_FAILED/VALIDATION_FAILED/RESULT_INVALID` core 诊断只有在首个 producer 出现时才加入 `DiagnosticCodeV1`，模块 code 放在 details，不能把 core code union 放宽为 string。

### 4.2 运行时所有权

模块实现拥有自己的导入、检查和映射；核心没有统一的大型解释器表：

```ts
interface ExtensionModulePort<TImported> {
  readonly moduleId: string;
  readonly supportedSchemaVersions: readonly string[];
  import(ref: ModuleRefV1, context: ExtensionImportContext): ResultV1<TImported>;
  check?(value: TImported, context: ExtensionCheckContext): readonly DiagnosticV1[];
  map(value: TImported, context: ExtensionMapContext): ResultV1<CoreArtifactDeltaV1>;
}
```

- port 目前只是一项 private/experimental 设计约束，不进入 artifact，也不从 stable 根导出。
- 模块内部可以包含兼容 glue；glue 不得反向污染 core schema。
- composition root 显式 import 模块，并为每次 execution 构造 immutable registry snapshot；core registry 只按 module id/version 分发并合并标准结果。允许中央 registry 实例，但禁止中央映射定义、`switch(moduleId)`、副作用式全局注册、全局可变 registry 和依赖加载顺序。具体字段解释、资源索引解析、action/component 映射保存在模块内；interpreter 只消费模块产出的规范化 binding plan，不读取模块 config。
- `import` 必须完成模块 shape/version 检查；模块可增加可选自定义 `check`，缺失只表示没有额外语义检查，不能跳过 core 的 shape、版本、JSON-safe、路径和资源限制检查。
- 无模块、版本不支持或模块检查失败必须显式 unsupported/invalid；不得降级到另一模块或 core 默认语义。
- import/check/map/project 必须纯、确定、无 I/O、无输入修改和 ambient global state；hook 抛异常、返回非法 Result/Diagnostic/plan、或投影产生非有限 x/y/depth 时，由 core 归一化为稳定失败，不泄漏原始异常。
- 组件参数、样式 schema 与资源索引由 descriptor/模块拥有；artifact 资源引用只能是逻辑 asset id，不允许本地绝对路径。

## 5. 几何与投影预留

V1 stable 只承诺 `pixel` 与当前 `cartesian2d` 行为。`geometry2d`、3D 或多维空间保持 unsupported/experimental，直到真实 adapter 接线。

未来投影端口由空间模块拥有，统一输出二维 stage 坐标：

```ts
type CameraV1 =
  | {
      kind: "orthographic";
      position: readonly [number, number, number];
      target: readonly [number, number, number];
      up: readonly [number, number, number];
      scale: number;
    }
  | {
      kind: "perspective";
      position: readonly [number, number, number];
      target: readonly [number, number, number];
      up: readonly [number, number, number];
      verticalFovDegrees: number;
      near: number;
      far: number;
    };

interface ProjectionContextV1 {
  viewport: { width: number; height: number };
  camera?: CameraV1;
}

interface ProjectedPointV1 {
  x: number;
  y: number;
  depth?: number;
  visible: boolean;
}

interface ProjectionModulePort<TPoint, TConfig> {
  importConfig(input: JsonValueV1): ResultV1<TConfig>;
  check(point: TPoint, config: TConfig, context: ProjectionContextV1): readonly DiagnosticV1[];
  project(point: TPoint, config: TConfig, context: ProjectionContextV1): ResultV1<ProjectedPointV1>;
}
```

camera、视场和视角是投影上下文，不进入所有 `SpaceNodeV1` 的万能 config。`ProjectedPointV1.x/y` 表示明确版本化的 normalized projection plane/NDC，再由现有 viewport/space mapper 映射到 item rect，而不是直接耦合 canvas pixel。具体维度、坐标系、裁剪和透视规则由模块版本拥有；N-D 非相机投影使用模块 config，不向 camera 增加万能字段。

首个实现切片必须检查：所有数值有限、viewport 为正尺寸、`verticalFovDegrees` 单位为 degrees 且在 `(0,180)`、`near > 0`、`far > near`、position 不等于 target、up 非零且不与视线平行；并以逐点 differential test 证明现有 2D `projectPoint` 结果不变。port 在首个 3D/多维 adapter 与 layout consumer 同切片出现前保持文档级 private 约束。

## 6. 校验所有权与非破坏性连锁检查

| 层级 | Owner | 必须检查 | 不得做 |
|---|---|---|---|
| core parser | contracts | own-field shape、version、JSON-safe、引用语法、稳定 path/code | 猜模块语义、静默默认扩展 |
| module import/check | 具体模块 | 模块 config、资源索引、参数组合、投影参数 | 修改 core 输入、隐藏 diagnostic |
| manifest compiler | manifest | item/space/channel/node 引用存在性 | 解析 legacy shorthand |
| interpreter adapter | 具体 frontend 模块 | 模块映射、watch 数据产生 | 维护跨模块中央映射表 |
| registry/layout | components/layout | capability、anchor、每 snapshot 几何/投影结果 | 把 unsupported 当 pixel |
| orchestrator | orchestrator | capability 聚合、执行次序、结果合并 | 生产模块事实、执行未知模块 |

每次 native 或 extension 变更均需自动运行：CodeGraph impact、旧 V1 parse-equivalence、模块 import/check/map 定向测试、unknown/unsupported 负向测试、64 个架构 fixture、全量 test/build 和两路只读 review。任何已有 fixture 或默认输出变化都升级为人工 checkpoint。

## 7. 当前落地边界

- 下一实现切片只建立 `WatchConfigV1` experimental parser/tests；不同时实现模块 registry、3D、asset index 或 stable promotion。
- Watch 通过后再冻结/实现 `ManifestV1`，随后重新运行 PROG-1 preflight。
- 首个扩展模块出现时，按 `experimental data -> unsupported/capability -> module runtime consumer -> producer/legacy adapter -> differential tests -> stable promotion` 单独建立 vertical slice；首个 3D/多维 adapter 出现时，单独建立 projection vertical slice。
- 任一文档级 port 若没有真实 consumer，不得以空实现、全返回 unsupported 或类型导出的方式“完成”。
