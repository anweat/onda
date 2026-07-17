# Onda Architecture V1 目标架构规格

> 状态：Proposed，等待人工审阅。
>
> 行为基线：`e5a6c713cc049e77688299482b4887847fec7c0e`。
>
> 本文定义迁移目标，不授权实现。实施顺序见 `MIGRATION_PLAN.md`，验证要求见 `TEST_STRATEGY.md`。

## 1. 目标

Architecture V1 的目标不是扩充功能，而是先搭建完整、可长期演进的结构骨架，再把当前已经跑通的 Onda 垂直闭环迁入这条具有明确输入、内部中间表示、失败语义和后端边界的稳定主线。V1 完成后，新增能力应主要补充局部算法和扩展实现，不再要求重写底层数据流或包边界。

迁移完成后，应满足：

1. 同一种能力只有一个权威契约，不再由历史目录协议、隐式默认值和 dormant interface 共同表达。
2. 新输入统一进入版本化 `ProgramArtifactV1`，旧输入只通过显式 legacy adapter 接入。
3. Layout 只使用一套内部主线：`LayoutProblem -> LayoutPlan -> LayoutEvaluation -> LayoutResult`。
4. Canvas 与 Lottie 共享数据绑定和时间轴解释，不各自解释业务语义。
5. 每个公共类型都有真实 producer 和 consumer；未来能力进入 `experimental`，不做稳定兼容承诺。
6. 每个兼容层都有使用者、诊断、测试和删除条件。
7. 目标数据流中的所有阶段均有明确模块、输入、输出、能力状态和测试入口；尚未完成的细节可以保留受控 TODO，但不能静默成功。
8. 导出提供“默认策略”和“全参数严格模式”两条输入通道，并在进入渲染主线前解析成同一个确定性 ExportPlan。

## 2. 本轮范围

### 2.1 包含

- 稳定 contracts 与 experimental contracts 的边界整理。
- `ProgramArtifactV1` 与旧目录输入 adapter。
- Sampling 稳定子集和结构化 anchor 语义。
- Layout 内部 IR 收口，不改变布局策略结果。
- Renderer 共享 `RenderPlan`/timeline/data binding。
- 完整主线骨架和 capability/unsupported 语义，即使部分细节实现暂留 TODO。
- 默认策略导出与全参数严格导出的双模式契约。
- 组件 descriptor、measure、render 与 LLM context 的单一事实源。
- legacy adapter 的分阶段删除。
- characterization、contract、integration、visual regression 测试。

### 2.2 不包含

- Geometry engine、约束求解或 `GeometrySpec` 的细节实现；但 V1 可以建立不影响主线的扩展端口和明确 unsupported 状态。
- 新组件、新布局候选或新动画效果。
- 预览服务、增量重渲染和 GUI。
- 增量 Manifest tool（`add_item`、`commit` 等）。
- Provider 能力扩展。
- 为迁移顺便修改布局评分权重、视觉样式或渲染节奏。

这些能力可以在 Architecture V1 稳定后继续补充逻辑，但其接入位置、输入输出和能力状态应在骨架阶段确定。不得为了预留未来能力增加无人引用的空接口；扩展端口必须至少被 capability registry 或明确的 unsupported adapter 消费。

## 3. 架构原则

### 3.1 结构完整优先，细节 TODO 必须受控

Architecture V1 先完成结构，再逐步补足算法细节。一个阶段被视为“骨架完成”必须同时满足：

- 模块及其依赖方向已经确定；
- 输入、输出和错误类型已经确定；
- 至少有一个 producer 和一个 consumer，或被 capability registry 明确标记为 unsupported；
- 有最小可执行路径或显式 `UnsupportedCapability` 结果；
- 有 contract test；
- TODO 带有路线编号、目标 Phase、验收测试和删除条件。

不允许使用空实现、无条件成功、返回空对象或静默 fallback 来冒充结构完成。

### 3.2 稳定边界只包含已落地或已接线语义

`@onda/contracts` 只导出跨包实际使用或已经接入 capability negotiation 的结构。满足以下任一条件的类型不得进入稳定入口：

- 没有 producer；
- 没有 consumer；
- 语义仍可能在实现时重写；
- 只用于单个包内部算法。

`SpaceAdapter`、`GeometrySpec`、`RenderBackend` 以及没有 producer 的 diagnostic 类型应移动到明确的 experimental 入口，或由骨架任务补齐 capability consumer；不得维持“仅导出类型但无人引用”的状态。

### 3.3 包内 IR 不升级为公共 API

以下类型默认只存在于实现包内部：

- `LayoutProblem`、`LayoutPlan`、`LayoutEvaluation`、候选评分细节；
- `RenderPlan`、后端轨道、中间关键帧；
- interpreter 的 `RWOp`；
- orchestrator 的检索评分和重试状态。

公共 API 只表达调用者真正需要的输入和结果。

### 3.4 迁移必须是可加法、可回滚的

每项迁移遵循：

```text
新增 V1 契约
  -> 增加 legacy adapter
  -> 迁移 producer
  -> 迁移 consumer
  -> 将 V1 设为默认
  -> 删除 legacy adapter
```

禁止在一个提交中同时删除旧接口并重写所有消费者。

### 3.5 不允许静默降级

以下情况必须返回结构化错误或 warning，不能悄悄按另一种语义运行：

- 使用未实现的 Sampling strategy；
- legacy anchor 字符串解析失败；
- Lottie 遇到不支持的 path；
- Layout fallback 被使用；
- Renderer/backend 不支持某种 DrawOp；
- artifact version 未知。

## 4. 目标数据流

```text
LLM / Human
    |
    v
ProgramArtifactV1
    |-- TraceSource ------> interpreter ------> SnapshotLog
    |-- EmitSource -------> isolated emitter -> SnapshotLog
    `-- Manifest ---------> compiler ---------> StageIR
                                                |
SnapshotLog + StageIR + ComponentDescriptors   |
    |                                           |
    `---------------> layout -------------------'
                       |
                       v
                 LayoutResult[]
                       |
SnapshotLog + StageIR + LayoutResult[] + ResolvedExportPlan
                       |
                       v
                   RenderPlan
                    /      \
                   v        v
              Canvas       Lottie
                 \           /
                  v         v
              Export Artifacts
```

`RenderConfig` 在 V1 中由 `ExportRequestV1` 解析得到的 `ResolvedExportPlanV1` 取代。Geometry 是未来可选数据前端，不是 V1 主线的必选环节，但其接入端口和 unsupported 状态应在骨架中存在。

## 5. 顶层输入契约

### 5.1 `ProgramArtifactV1`

建议契约：

```ts
export interface ProgramArtifactV1 {
  version: "1";
  source: TraceSourceV1 | EmitSourceV1;
  manifest: ManifestV1;
  export: ExportRequestV1;
}

export interface TraceSourceV1 {
  mode: "trace";
  algorithmJs: string;
  watch: WatchConfigV1;
  emitJs?: never;
}

export interface EmitSourceV1 {
  mode: "emit";
  emitJs: string;
  algorithmJs?: never;
  watch?: never;
}

```

约束：

- `version` 必填；未知版本必须失败。
- source 使用 discriminated union，不允许同时提供 trace/emit 字段。
- `algorithmJs`/`emitJs` 必须是非空、非纯空白字符串，parser 不 trim；即使 cross-field 的值为 own `undefined`，也按 union 冲突拒绝。
- `export` 必填，但低能力模型可以使用最小的 default 模式。
- export 只包含跨后端稳定配置，不暴露 Layout 内部细节。
- CLI 目录输入由 adapter 转成该对象，核心 pipeline 不再读取隐式文件组合。

### 5.2 双模式导出契约

导出输入必须同时支持简洁、稳健的默认策略和严格、可复现的全参数模式：

```ts
export type ExportRequestV1 = DefaultExportRequestV1 | ExplicitExportRequestV1;

export interface ProgramParseContextV1 { readonly path?: DiagnosticPathV1 }
export interface ExportParseContextV1 { readonly path?: DiagnosticPathV1 }

export interface DefaultExportRequestV1 {
  mode: "default";
  policy?: "balanced-v1" | "fast-preview-v1" | "quality-v1";
  formats?: Array<"png-sequence" | "lottie" | "mp4" | "keyframes">;
}

export type Mp4ExportConfigV1 =
  | {
      codec: "mpeg4";
      pixelFormat: "yuv420p";
      quality: { mode: "encoder-default" };
    }
  | {
      codec: "h264";
      pixelFormat: "yuv420p";
      quality: { mode: "crf"; crf: 23 };
    };

export interface ExplicitExportRequestV1 {
  mode: "explicit";
  raster: {
    scale: number;
    format: "png";
  };
  timing: {
    frameRate: number;
    interpolationFrames: number;
    durationMs: number;
  };
  formats: Array<"png-sequence" | "lottie" | "mp4" | "keyframes">;
  limits: {
    maxFrames: number;
    maxDurationMs: number;
    maxOutputBytes: number;
  };
  lottie: {
    version: "5.12.2";
    frameRate: 30;
  };
  mp4: Mp4ExportConfigV1;
  unsupported: "error" | "report";
}

interface ResolvedExportPlanV1 {
  /** Present when the canonical plan exactly matches a frozen policy table. */
  policyId?: "balanced-v1";
  raster: ExplicitExportRequestV1["raster"];
  timing: ExplicitExportRequestV1["timing"];
  formats: ExplicitExportRequestV1["formats"];
  limits: ExplicitExportRequestV1["limits"];
  lottie: ExplicitExportRequestV1["lottie"];
  mp4: ExplicitExportRequestV1["mp4"];
  unsupported: ExplicitExportRequestV1["unsupported"];
}
```

规则：

- 默认模式面向参数控制能力较弱的模型，只要求选择用途和格式；默认值由带版本的 policy 决定。
- 当前只有 `balanced-v1` 有冻结行为；已识别但未实现的 `fast-preview-v1`、`quality-v1` 返回 `AV1_EXPORT_POLICY_UNSUPPORTED`，未识别字符串返回 `AV1_EXPORT_POLICY_UNKNOWN`；两者都不得伪造 backend capability/format。
- 全参数模式面向能够可靠产生完整结构化参数的模型；字段缺失、冲突或越界必须失败，不能补默认值。
- Stage canvas 的 width/height/background 仍由 Manifest 唯一控制；export 只描述编码、时间、资源限制和后端参数，避免双重事实源。
- explicit 中与未选择格式无关的后端字段仍需通过 schema 给出；resolver 只启用 `formats` 声明的后端，并验证交叉字段一致性。
- 两种模式必须经过纯函数 `resolveExportRequest()` 转成同一个 `ResolvedExportPlanV1`，核心 layout/renderer/backend 不感知调用者使用了哪种模式。
- `policyId` 由 canonical resolved value 决定：比较范围包含 raster、timing、formats 的内容与顺序、limits、lottie、mp4、unsupported；default balanced 与当前 resolver context 下逐字段等价的 explicit 都得到 `balanced-v1`，其他合法 plan 省略。default 的 formats override 只有与 policy 默认顺序和值完全相同时才保留 id，subset/reorder 均省略。
- 默认 policy 的任何行为变化都必须使用新的 policy id，例如 `balanced-v2`，不能原地修改 `balanced-v1`。
- `ResolvedExportPlanV1` 是内部执行对象，不直接由模型生成。

### 5.3 Sampling 稳定子集

V1 稳定入口只接受当前有独立行为的策略：

```ts
type SamplingStrategyV1 = "on_write" | "every_nth";
```

`on_external_loop`、`on_event`、`adaptive` 在真正实现前不得作为可接受但等同 `on_write` 的值存在。旧 artifact 使用这些值时，legacy adapter 必须返回明确诊断。

### 5.4 结构化 Anchor

Manifest/StageIR 使用：

```ts
interface AnchorRefV1 {
  node: string;
  anchor: string;
}
```

旧的字符串形式只在 legacy adapter 中解析。Compiler 不再自行猜测字符串分隔语义。

## 6. Layout 内部架构

### 6.1 目标 IR

```ts
interface LayoutPlan {
  kind: LayoutPlanKind;
  root: LayoutBox;
  anchoredNodes: LayoutProblemNode[];
  reason: string;
}

interface LayoutEvaluation {
  plan: LayoutPlan;
  rects: Record<string, Rect>;
  anchoredDirections: Record<string, AnchorDirection>;
  diagnostics: Diagnostic[];
  score: number;
}
```

主线固定为：

```text
buildLayoutProblem
  -> generatePlans
  -> evaluatePlan
  -> selectEvaluation
  -> LayoutResult
```

### 6.2 必须消除的混合路径

- 候选直接生成 Rect 与 LayoutBox allocation 并存。
- `scoreCandidate()` 放置 anchored 并诊断一次，选中后再次执行。
- `layoutColumns()`、`layoutRows()`、`layoutGrid()` 绕开 Box Tree。
- 组件未测量时不带诊断地使用固定比例。

### 6.3 行为边界

本轮迁移不得：

- 改变候选集合；
- 修改评分权重；
- 修改布局常量；
- 改变 fallback 位置；
- 修改 LayoutResult 的公共结构。

行为改进必须在结构迁移完成后单独立项。

## 7. Renderer 内部架构

### 7.1 共享 `RenderPlan`

`RenderPlan` 由 `ResolvedExportPlanV1` 驱动，并负责统一解释：

- snapshot beat；
- Manifest timeline；
- node data binding；
- 每帧 LayoutResult；
- layout switch/morph 决策；
- DrawOp capability diagnostics。

Canvas/Lottie backend 只将 RenderPlan 编码为目标格式，不再分别实现 `readNodeData()` 和 `resolveTimeline()`。

### 7.2 时间配置

`FRAME_STEP = 15`、`durationMs = snapshots.length * 500` 等固定值最终由 `ResolvedExportPlanV1` 和共享 clock 推导。迁移期默认使用 `balanced-v1` 复现旧结果；全参数模式必须严格使用显式值。

## 8. Component Descriptor

每个组件最终应由单一 descriptor 提供：

```ts
interface ComponentDescriptor {
  id: string;
  summary: string;
  concepts: string[];
  input: ComponentInputDescriptor;
  defaultStyle: Record<string, unknown>;
  measure?: ComponentDefinition["measure"];
  anchors: ComponentDefinition["anchors"];
  render: ComponentDefinition["render"];
  examples?: string[];
}
```

Registry、orchestrator component cards 和文档从 descriptor 派生，避免三份事实漂移。V1 迁移只收敛现有 8 个组件，不增加组件。

## 9. 包边界

```text
contracts      无运行依赖；稳定跨包契约
interpreter    source -> SnapshotLog
manifest       ManifestV1 -> StageIR
components     descriptor/measure/anchors/render
layout         StageIR + Snapshot -> LayoutResult[]
renderer       RenderPlan -> encoded artifacts
orchestrator   generation + validation + retry
llm-*          provider adapter
cli            文件/命令行 adapter 与顶层编排
```

依赖必须保持单向。CLI 可以依赖所有包，底层包不得依赖 CLI/orchestrator/provider。

## 10. 全局不变量

迁移期间始终成立：

1. 当前示例继续成功生成。
2. SnapshotLog 的 cell identity、事件和采样结果不因接口迁移改变。
3. Manifest 编译出的 StageIR 语义不变。
4. LayoutResult 与现有候选选择不因结构重排改变。
5. Canvas/Lottie 的时间轴和数据绑定语义不变。
6. `pnpm test`、`pnpm build` 在每个合并点通过。
7. legacy adapter 不进入新核心主线；只允许存在于边界包。
8. 不新增 dormant public interface。
9. default/explicit 两种 export 输入解析后遵循同一执行主线。
10. 未完成细节必须返回明确 unsupported/TODO diagnostic，不能伪造成功产物。

## 11. 待审阅决策

1. `ProgramArtifactV1` 放在 `@onda/contracts`，还是新建轻量 `@onda/program` 包？本文默认先放 contracts，避免过早新增包。
2. experimental 类型是否使用 `@onda/contracts/experimental` 子路径，还是暂时完全删除？
3. Legacy 目录输入需要保留几个发布周期？本文默认仅保留本轮迁移期。
4. RenderPlan 是否只作为 renderer 私有结构？本文默认是。
5. Component descriptor 是否在本轮完成，还是推迟到主线迁移之后？本文将其安排在后段，可单独延期。
6. Policy 决策已由 D-EXP-002 冻结：输入识别 `balanced-v1`、`fast-preview-v1`、`quality-v1`，当前只支持 `balanced-v1`；另两项返回 `AV1_EXPORT_POLICY_UNSUPPORTED`。
7. explicit 模式的 `durationMs` 是否必填，还是允许使用显式 beat policy 推导？本文暂定必填，以保持严格模式无隐式默认。
