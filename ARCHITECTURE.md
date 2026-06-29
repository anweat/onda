# Onda — 架构与端口设计

> 配套 `DESIGN.md`。DESIGN 管"为什么这么设计"，本文件管"模块边界 + 跨边界类型契约 + 实现思路 + 进度"。
> 所有跨模块的数据都只走本文件定义的**端口契约**，模块内部实现可自由替换。
> 契约的权威来源是 `packages/contracts/src/index.ts`；本文件与之保持一致，标注以代码为准。
> 状态标注：✅ 已实现 / 🟡 部分实现 / 🔶 未实现或 dormant。
> 当前提交基线：Round2 收口后的 8 组件垂直闭环；Round3 以 `IMPLEMENTATION_STATUS_AUDIT.md`、`ROUND3_SOLVER_DEVELOPMENT_PLAN.md` 和 `ROUND3_LAYOUT_SOLVER_CONTRACT.md` 为执行依据。

---

## 一、模块责任边界

每个模块只认端口契约，不认别人的内部实现。"绝不做"那一列是硬约束——违反即破坏能力隔离。

| 模块 | 输入端口 | 输出端口 | 职责 | 绝不做 |
|------|---------|---------|------|--------|
| **interpreter** | `string`(代码) + `WatchConfig` | `SnapshotLog` | JS-Interpreter 插桩执行、身份追踪、事件提升、标量配对成点/轨迹累积、采样 | 不碰渲染、不知道组件/坐标 |
| **manifest** | `Manifest` | `StageIR` | 清单 → 节点图 + 时间轴 + 空间，版式编译、引用校验 | 不算坐标、不读快照数据 |
| **components** | （被调用）| `ComponentDefinition[]` | 注册组件：消费类型/锚点/动词/渲染/空间投影 | 不决定自己放哪、不管时序 |
| **layout** | `StageIR` + `Registry` + `Snapshot` | `LayoutResult` | 规则排布、锚点吸附、冲突诊断（逐帧） | 不读快照值做渲染、不画东西 |
| **renderer** | `SnapshotLog` + `StageIR` + `LayoutResult[]` | `RenderResult` / PNG 帧 | cell FLIP、布局插值、beat 时钟、旁白、逐帧绘制、导出 | 不改布局规则、不重算数据 |
| **orchestrator** | 用户目标 / 模型生成对象 | JSON schema、组件卡片、golden examples、结构化诊断 | 约束 LLM 输出、选择注入上下文、校验 `algorithm.js + watch + manifest` | 不直接渲染、不修改底层数据 |
| **cli** | 输入目录 | 产物目录 | 编排全链路、可选 mp4 编码 | 不含业务逻辑 |

数据流（实线＝已打通；几何为 🔶）：
```
用户目标 ─orchestrator─▶ algorithm.js + watch + manifest

代码+watch ─interpreter─▶ SnapshotLog ─┐
                                        ├─▶ renderer ─┬─▶ Lottie (DrawOp 子集 JSON)
Manifest ─manifest─▶ StageIR ─layout─▶ LayoutResult[]─┘            └─▶ PNG 帧 ─(cli, 可选)─▶ mp4
                        ▲                  ▲
                        └─ components (Registry) ─┘
geometry.js ┄geometry┄▶ GeometrySpec ┄┄(作为一种 space 进 layout)   🔶
```

关键解耦点：**renderer 同时吃三份输入但它们彼此独立产出**——`SnapshotLog`（数据何时变成什么）、`StageIR`（谁绑哪个通道、何时动、在哪个空间）、`LayoutResult[]`（每帧每个元素的矩形）。三者用稳定 ID 对齐（`node.id` / `channel` / `cell.id`），所以三个上游模块可并行开发、各自单测。

---

## 二、端口契约（跨模块类型）

> 每个 `interface` 都是一道模块边界，改它需要同步所有相关模块。以 `packages/contracts/src/index.ts` 为准。

### 2.1 WatchConfig — interpreter 的输入 ✅

```ts
interface WatchConfig {
  variables: Record<string, VarBinding>;
  sampling: SamplingSpec;
  scope?: { entry?: string };           // 只追踪某函数内的执行
  assertions?: DataAssertion[];         // 🔶 数据级断言（契约已留，未消费）
}

interface VarBinding {
  component: string;                    // 期望的组件类型（"trace/Array1D" | "plot/Trajectory" | ...）
  identity?: "by_value" | "by_index";  // 默认 by_value：cell id 跟值走；by_index：cell id 绑槽位
  into?: string;                        // Pointer 专用：指向哪个变量
  x?: string; y?: string;              // ✅ 点配对：把两个标量通道配成一个 Point 序列（数值原型用）
  label?: string;
  highlight_on?: string;
}

interface SamplingSpec {
  // ✅ on_write（写入/标量变化即采）、every_nth；🔶 on_external_loop / on_event / adaptive
  strategy: "on_write" | "every_nth" | "on_external_loop" | "on_event" | "adaptive";
  targets?: string[];
  n?: number;                          // every_nth 用
  debounce_ms?: number;
}
```

### 2.2 SnapshotLog — interpreter → renderer ✅

每帧携带 **cell 身份**、**标量**、**点序列**和**语义事件**。这是 FLIP / On(event) / 数值轨迹的唯一数据源。

```ts
type SnapshotLog = Snapshot[];

interface Snapshot {
  step: number;                        // 执行步序号（单调递增）
  line: number;                        // 源码行号（供代码同步高亮）
  scope: string;                       // 当前函数名
  cells: Record<string, Cell[]>;       // 容器变量 → 有身份的单元序列
  scalars: Record<string, number>;     // 标量变量（i, j, pivot…）
  points?: Record<string, Point[]>;    // ✅ 点序列通道（path-so-far，逐帧累积）
  events: VizEvent[];                  // 本步提升出的语义事件
}

interface Cell { id: string; v: number | string; flags?: Record<string, unknown>; }
interface VizEvent { type: string; cells?: string[]; payload?: Record<string, unknown>; }
```

### 2.3 Manifest — 模型输出 → manifest 输入 ✅

模型可见的全部接口。无坐标、无帧号、无时长。

```ts
interface Manifest {
  beat?: number;                       // 叙事总节拍数（→ StageIR.clock.durationBeats）
  spaces?: SpaceNode[];                // ✅ 声明坐标系/画布等空间
  items: ManifestItem[];
  script?: ScriptStep[];
  emphasis?: string;                   // 🔶 item id → 取景策略（契约留，未消费）
  canvas?: { width: number; height: number; background?: string };
}

interface ManifestItem {
  id: string;
  kind: string;                        // 组件 id："trace/Array1D" | "plot/Trajectory" | "narrator" | ...
  role: Role;
  space?: string;                      // ✅ 所属 space id（默认 stage/pixel）
  target?: string;
  bind?: string;                       // 数据通道：snapshot.<channel>
  style?: Record<string, unknown>;
}

type Role = "subject" | { companion: string } | { comparison: string }
          | { annotation: string } | { indicator: string } | "overlay";

interface ScriptStep {
  at?: number;                         // ✅ At(beat)
  on?: string;                         // ✅ On(event)，形如 "<scope>.<eventType>" 或 "<eventType>"
  do: Action[];                        // at / on 互斥（compiler 校验）
}

interface Action {
  verb: "appear" | "disappear" | "move" | "morph" | "highlight" | "wait" | "say" | "focus";
  target?: string;
  duration?: number | "auto";
  args?: Record<string, unknown>;      // say 用 args.text / args.bubble
}
```

### 2.4 StageIR — manifest → layout & renderer ✅

清单编译产物。模型看不见，但是 layout 和 renderer 的共同输入。

```ts
interface StageIR {
  canvas: { width: number; height: number; background: string };
  clock?: { durationBeats: number };   // ✅ beat→快照的归一化基准（见 §3.5）
  spaces: SpaceNode[];
  nodes: StageNode[];
  timeline: TimelineEntry[];
}

interface SpaceNode {
  id: string;
  adapter: "pixel" | "cartesian2d" | "geometry2d";  // ✅ pixel/cartesian2d；🔶 geometry2d
  config?: Record<string, unknown>;    // cartesian2d 的 xRange/yRange（组件直接读，见 §2.6 注）
}

interface StageNode {
  id: string;
  component: string;
  space: string;
  channel?: string;                    // 绑定的快照通道（renderer 据此取 points/cells/scalars）
  layoutRole: "subject" | "companion" | "comparison" | "annotation" | "indicator" | "overlay";
  anchorTo?: { node: string; anchor: string };
  style: Record<string, unknown>;
}

interface TimelineEntry {
  beatStart: number;
  trigger: { kind: "at"; beat: number } | { kind: "on"; event: string };  // ✅ 两种都消费
  actions: Action[];
}
```

### 2.5 ComponentDefinition — components 注册 ✅

```ts
interface ComponentDefinition {
  id: string;
  consumes: string;                    // artifact 类型（"Cell[]" | "number" | "string" | "Point[]" | "Point"）
  defaultStyle: Record<string, unknown>;
  verbs: Verb[];
  anchors(data, rect: Rect, space?: SpaceNode): Anchor[];          // ✅ 多一个 space 参（投影用）
  render(data, style, rect: Rect, space?: SpaceNode): Drawable;    // 纯函数：同输入同输出
  measure?(data, constraint: SizeConstraint): SizeRequest;        // 🟡 多数组件未实现，layout 走固定规则
}

interface Drawable { ops: DrawOp[]; bbox: Rect; }
type DrawOp =
  | { op: "rect"; x; y; w; h; fill?; stroke?; cellId? }
  | { op: "line"; x1; y1; x2; y2; stroke? }
  | { op: "text"; x; y; text; size?; fill?; cellId?; align?; baseline? }   // ✅ cellId/align/baseline
  | { op: "path"; d; stroke?; fill? };
```

`cellId` 标在 rect/text 上：renderer 据此把相邻帧的同一身份图元对齐做 FLIP。
**已注册组件**：`trace/Array1D`、`trace/Array2D`、`trace/Pointer`、`source-listing`、`narrator`、`plot/Curve`、`plot/Trajectory`、`plot/Point`。

**实战覆盖分层**：这 8 个组件是当前稳定产品面，但覆盖强度不同。

| 覆盖层级 | 组件 | 当前含义 |
|----------|------|----------|
| 端到端 example + 单测 | `trace/Array1D`、`trace/Pointer`、`narrator`、`plot/Trajectory` | 已被 `examples/bubble-sort`、`examples/gradient-descent`、`examples/emit-newton-sqrt` 路径真实验证 |
| 仅单测/组件测试 | `source-listing`、`trace/Array2D`、`plot/Curve`、`plot/Point` | 已注册且可渲染，但尚无 manifest example 覆盖 |
| 远期愿景 | DESIGN 中的 Matrix、Graph、Formula、VectorField、GeometryView 等 | 不属于当前已交付范围 |

### 2.6 SpaceAdapter — 🔶 dormant（当前由组件自持投影）

> **现状**：`SpaceAdapter`（measure/frame/anchor）接口仍在契约里，但**无人实现、无人调用**。
> cartesian2d 的数据→像素投影目前**写在各 plot 组件内部**，通过传入的 `SpaceNode.config.xRange/yRange` 完成。
> 这对 2D 够用；待引入 3D / camera-fit / 跨空间标注时再重新设计并正式落地 adapter，或届时删除本接口。当前接口不视为冻结 API。

```ts
interface SpaceAdapter {
  measure(content: StageNode[], constraint: SizeConstraint): SizeRequest;
  frame(rect: Rect, content: StageNode[]): void;
  anchor(ref: string): Point;
}
```

### 2.7 LayoutResult — layout → renderer ✅

```ts
interface LayoutResult {
  pass: boolean;
  rects: Record<string, Rect>;          // node id → 屏幕矩形
  diagnostics: Diagnostic[];
}
interface Diagnostic {
  type: "overlap" | "out_of_canvas" | "annotation_far" | "too_dense" | "font_too_small";
  severity: "error" | "warning";
  elements: string[];
  suggestions: string[];                // 回喂语义层的修改建议（永不含坐标指令）
}
```
> renderer 逐帧用 `LayoutResult[]`（每快照一份），并在补间帧对相邻两份做 `interpolateLayout` 线性插值，使 anchored 节点（指针等）平滑移动。

### 2.8 RenderResult — renderer 输出 ✅；RenderBackend 🔶 dormant

```ts
interface RenderResult {
  frameCount: number;
  durationMs: number;
  lottie?: object;                      // ✅ Lottie JSON（DrawOp 子集：rect/text/line/simple path）
  pngSequence?: Uint8Array[];           // canvas 后端逐帧 PNG
  keyframeParams?: object;
}
```
> 当前 renderer 使用直接函数：`renderLottie()`（DrawOp 子集序列化，支持 rect/text/line/simple path）与 `renderPngFrames()`（@napi-rs/canvas 栅格化出 PNG，支持 `interpolationFrames` 补间）。两者已支持 `LayoutResult | LayoutResult[]`，逐帧布局用于 indicator/annotation 平滑跟随。contracts 中的 `RenderBackend` 仍是 dormant 后端抽象占位，没有实现者或调用者。cli 默认两条实际路径都产，mp4 由 ffmpeg 可选编码（缺 ffmpeg 不报错、记 `mp4Error`）。

### 2.9 GeometrySpec — geometry → layout 🔶 dormant

```ts
interface GeometrySpec {
  points: Record<string, Point>;
  shapes: GeoShape[];
  anchors: Record<string, string>;
  freeParams: string[];
}
```
> 当前没有 geometry 生产者或消费者。该接口是远期占位，不是已冻结的跨模块契约。

### 2.10 Orchestrator — LLM 输出边界 ✅

`packages/orchestrator` 不绑定具体模型 SDK，只固化模型输出、校验回喂和内存渲染边界：

- `ondaGenerationSchema` / `ondaGenerationTool`：约束模型通过 `generate_onda_program` tool 一次性产出 `algorithmJs + watch + manifest` 或 `emitJs + manifest`。
- `componentCards` / `goldenExamples` / `selectOrchestrationContext(goal)`：按概念选择 8/8 组件卡片和现有 golden example，供 prompt 或检索注入使用。
- `validateGeneration(input)`：形状检查 → `traceCode` → `compileManifest` → registry/channel 校验 → layout 诊断；失败统一返回 `GenerationDiagnostic[]`。
- `generateProgram(goal, llmClient, {maxRetries})`：调用可注入 LLM client，失败时把上一轮结构化诊断回喂重试。
- `renderValidatedGeneration(validation)` / `renderGeneration(input)`：把已验证产物转成内存里的 Lottie JSON 与 PNG frame buffers。

它只负责**约束、选择上下文、调用抽象模型接口、校验、内存产物生成**，不持有 provider 凭据、不做文件系统写入、不编码 mp4。

CLI 侧提供 OpenAI Responses API adapter：`onda generate <goal>` 读取环境变量 API key，调用 `generateProgram()`，把 `algorithm.js/watch.json/manifest.json/generation_attempts.json` 写入输出目录，再复用 `runPipeline()` 生成 Lottie/PNG/可选 mp4。

---

## 三、各模块实现思路（现状）

### 3.1 interpreter ✅（两个数据前端，同一 `SnapshotLog` 契约）
- **emit 前端**（`emit.ts`，escape hatch）：模型写**原生 JS**（`emitJs`，full ES、可用纯计算库），在 `node:vm` 隔离上下文里运行，通过注入的 `viz` API 显式吐数据：`viz.array/swap/set/scalar/point/event/step`。绕开 js-interpreter 的 ES5/库天花板；身份/采样由模型显式控制（`viz.swap` 显式、`viz.step()` 落帧）。timeout + maxSnapshots 兜底。**注意：vm 非安全沙箱**，跑不可信代码需换 worker/子进程隔离。
- **trace 前端**（下述）：`new Interpreter(code)` + `step()` 循环；重写 `setValueToScope`/`getProperty`/`setProperty` 捕获被 watch 变量的读/写/标量。产出低层 `RWOp[]`（`instrument.ts`），再由 `trace.ts` 提升成 `SnapshotLog`。适合"展示算法逐步执行"（自动推断身份/事件），代价是 ES5 + js-interpreter 支持范围。
- **身份追踪**：容器 init 时分配 `c0,c1,…`；`by_value` 下 swap 交换 cell id（id 随值走），`by_index` 下只换值。
- **swap 跨语句桥接**：`instrument.ts` 用 `pendingWrite` 把 temp 变量交换（`t=a;a=b;b=t`）归并到同一 stmt，使 `trace.ts` 的语句级 swap 识别生效。
- **事件提升**：内置 `swap`（两写互换值）、`compare`（两读不同下标）；同语句已识别 swap 时抑制 compare。
- **点配对/轨迹累积**：watch 里带 `x`/`y` 的通道，在 `y` 标量变化时把 `(x,y)` 追加进该通道 `points`（去重相邻重复），逐帧导出 path-so-far。
- **采样**：`on_write`（写入/标量变化/有事件即采）+ `every_nth`（每 n 个采样步落一帧，末帧必出；丢帧不丢点）。

### 3.2 manifest ✅
- 纯函数 `compileManifest(Manifest) → StageIR`：角色→`layoutRole`，`target` 拆 `anchorTo`，`bind:"snapshot.x"`→`channel`，`spaces`/`space` 透传，`beat`→`clock.durationBeats`。
- 时间轴：`at`→`{kind:"at"}`，`on`→`{kind:"on"}`。
- 校验：重复 id、emphasis/role target/action target 引用存在性、`space` 存在性、at/on 互斥、空 on、at 越界。失败抛 `ManifestCompileError`（结构化诊断，供回喂）。

### 3.3 orchestrator ✅
- **结构化输出**：JSON schema/tool descriptor 限定生成形态。`mode:"trace"` 走 `algorithmJs`+`WatchConfig`；`mode:"emit"` 走 `emitJs`（无 watch，身份/帧由 viz API 显式控制）。两模式共用 `Manifest`。
- **上下文选择**：组件卡片描述 artifact、watch 字段、manifest 用法；golden examples 指向 `examples/bubble-sort`、`examples/gradient-descent`、`examples/emit-newton-sqrt`（emit 范例）。`expandConcepts` 做概念共现召回；命中概念时裁剪 cards/examples，无命中时回退全量上下文。
- **校验回喂**：`validateGeneration()` 按 mode 选 `traceCode`/`traceEmit` 产出快照，再把 trace/manifest/registry/channel/layout 的失败汇总成统一诊断；`generateProgram()` 注入式 `OndaLlmClient` + 失败诊断回喂重试；`renderGeneration()` 把已验证 program 直出 lottie/png。

### 3.4 components ✅（内联注册，🔶 card.md 检索）
- Array1D（柱）、Array2D（网格/热力）、Pointer（吸附三角）、CodeListing（源码+逐行）、Narrator（气泡，空文本时隐藏）、plot/Curve·Trajectory·Point（cartesian 投影，`mapCartesianPoint` 读 `space.config`/`style` 的 xRange/yRange）。
- 带 `cellId` 的 op 参与 FLIP；`plot/Trajectory` 末点有稳定 `cellId`，可用 `style.cellId` 区分多条轨迹。

### 3.5 layout 🟡（候选式 solver skeleton；仍非通用约束求解器）
- `layoutStage()` 内部已拆成 `buildLayoutProblem()` → `generateCandidates()` → `scoreCandidate()` → `selectBestCandidate()` → anchored placement → diagnostics；`layoutStageSequence()` 供 CLI/orchestrator 串联上一帧状态。
- 已有候选：`single-subject`、`single-subject-centered`、`subject-with-companion`、`subject-with-companion-right/top`、`comparison-row`、`comparison-column`、`multi-subject-grid`，以及多 subject 的 `multi-subject-row` / `multi-subject-stack` 备选。
- `measure()` 已进入候选评分和 `too_dense` 诊断；overlay/tiny canvas 已有自适应带区，但多数区域分配仍是手写规则，measure 尚未系统性参与 companion/grid 分配。
- `comparison(X)` / `companion(X)` 的 target 已透传到 `StageNode.target`，layout 已按 target 构建 subject/comparison/companion 组；但分组内空间分配仍较粗，主路径候选还不够丰富。
- anchored（indicator/annotation）已有 top/right/bottom/left + 第二圈候选，按越界、重叠、距离与上一帧方向粘滞评分；但 renderer 对 anchored 翻面仍缺少 cut/fade 过渡策略。
- `layout_switch` warning/penalty 已用于相邻帧宏观候选稳定性；renderer 仍会对可 morph 的版式做线性布局插值，切换过大时后续需要硬切或淡入淡出策略。

### 3.6 renderer ✅
- **cell FLIP**：相邻帧按 `cellId` 求位移，补间帧把 `to` 图元按 t 拉回 `from`。
- **布局插值**：`interpolateLayout` 对相邻两份布局线性插值 → anchored 节点平滑移动。
- **beat 时钟**：`snapshotBeatsFor` 把 `clock.durationBeats` 均匀铺到所有快照（beat=duration·i/(n-1)），`resolveTimeline` 把 `at` 用字面 beat、`on` 查首个命中事件的快照换算成 beat → 旁白按 beat 激活，与快照数解耦。
- **双快照**：补间帧区分 `visualSnapshot`（FLIP 视觉）/`dataSnapshot`（标签取值）。
- **绘制/导出**：`@napi-rs/canvas` 出 PNG；`lottie.ts` 出 DrawOp 子集关键帧 JSON（rect/text/line/simple path）。Lottie 当前使用硬编码 `FRAME_STEP = 15`，节奏配置化属于后续 renderer polish。

---

## 四、进度与里程碑

**v0.1 MVP（冒泡排序垂直切片）✅ 全部完成**

| # | 交付 | 状态 |
|---|------|------|
| M1 | interpreter：cell id + swap/compare 事件 | ✅ |
| M2 | manifest 编译器 + 校验 | ✅ |
| M3 | Array1D + Pointer + CodeListing + layout | ✅ |
| M4 | renderer：cell FLIP + canvas 出帧 | ✅ |
| M5 | Lottie/PNG 导出 + CLI 全链路（+可选 mp4） | ✅ |

**v0.2（叙事 + 数值原型）✅ 已完成**
- 补间（cell FLIP + 布局插值）、Narrator + timeline `At`/`On` + beat 时钟、Array2D、`by_index` 身份。
- 数值原型：cartesian2d 空间、plot/Curve·Trajectory·Point、Trajectory 末点稳定 `cellId`、点配对+轨迹累积、`every_nth` 采样、梯度下降 example。
- 两个端到端 example：`examples/bubble-sort`、`examples/gradient-descent`。

**v0.3（LLM 编排层第一切片 + Round2 巩固）✅ 已完成当前切片**
- `@onda/orchestrator`：structured-output schema / function-calling tool descriptor。
- 8/8 组件卡片 + golden example 元数据 + `selectOrchestrationContext(goal)`，包含排序/数值等基础共现召回。
- `validateGeneration(input)`：模型产物 → trace/compile/layout 校验 → 结构化诊断。
- `generateProgram()`：可注入 LLM client + 诊断回喂重试。
- `renderGeneration()`：已验证 program → Lottie + PNG frame buffers。
- `onda generate`：OpenAI Responses API adapter + 文件落盘 + 复用 pipeline 出片。
- Round2 巩固：Lottie 扩展到 DrawOp 子集、renderer easing、layout comparison/grid/measure warning、cartesian helper、example smoke 回归。
- CI：`pnpm test` + `pnpm build`，确保 vitest 与 `tsc -b` 都跑。

**待办（巩固轮 + 后续）**
- 🟡 **坐标轴刻度/网格/标签**：cartesian 目前只有零轴。
- 🔶 **SpaceAdapter 收口**：落地或删除（见 §2.6）。
- 🟡 **layout solver**：当前仍是规则布局，Round3 第一重点是候选式 solver、measure 评分和 comparison 诊断。
- 🟡 **Lottie timing**：`FRAME_STEP = 15` 与 `durationMs` 仍硬编码，后续 renderer polish 配置化。
- 🔶 **更多 LLM provider adapter**：当前 CLI 有 OpenAI Responses adapter；后续可加本地模型/其他 provider。
- 🔶 几何构造层、card.md 检索、`viz.event()` 显式打点、MoVer 式运动验证。

---

## 五、目录与依赖

依赖方向严格单向（无环）：`contracts` 被所有人依赖；`components` 被 `layout`/`renderer`/`orchestrator` 依赖；`interpreter`/`manifest` 互不依赖；`orchestrator` 做模型产物校验；`cli` 顶层编排。

```
packages/
  contracts     →  (无依赖，纯类型)
  interpreter   →  contracts (+ js-interpreter)
  manifest      →  contracts
  components    →  contracts（提供 Registry）
  layout        →  contracts, components
  renderer      →  contracts, components (+ @napi-rs/canvas)
  orchestrator  →  contracts, interpreter, manifest, components, layout
  cli           →  编排以上全部
```

测试：vitest（tsx/esbuild，**不做类型检查**——类型正确性靠 `pnpm build`/`tsc -b` 保证，CI 应两者都跑）。
