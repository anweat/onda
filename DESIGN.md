# Onda — 设计文档

> **状态声明（2026-06-28）**：本文是 Onda 的远期设计愿景，不是当前实现清单。
> 当前事实基线以 `ARCHITECTURE.md`、`IMPLEMENTATION_STATUS_AUDIT.md`、Round 开发文档和代码为准。
> 不应直接从本文抽取实现任务；任何进入开发的内容必须先落到执行级计划和接口契约。

> **Onda**：意大利语"波浪"。一个代码追踪驱动的动画素材生成器。
> 输入算法代码 + 极简内容清单，输出关键帧素材包，交给专业工具做后期。

---

## 当前实现状态速览

状态标记：✅ 已实现 / 🟡 部分实现 / 🔶 远期愿景或未实现。

| 章节 | 设计内容 | 当前状态 |
|------|----------|----------|
| §1 项目定位 | 代码追踪 + 清单驱动的动画素材生成器 | 🟡 trace/emit + manifest/layout/renderer 已成闭环；几何沙箱、逐步构建仍未实现 |
| §2 管线总览 | interpreter / geometry / manifest / layout / renderer 全管线 | 🟡 interpreter、manifest、layout、renderer 已实现；geometry 为 🔶 |
| §3.1 代码插桩引擎 | cell ID、swap/compare、采样、事件 | 🟡 cell ID 与 swap/compare 已实现；5 种采样中仅 `on_write` / `every_nth` 有独立行为 |
| §3.2 几何构造引擎 | 构造式几何、约束求解、退化检查 | 🔶 未实现，当前没有 `packages/geometry/` |
| §3.3 内容清单层 | Manifest、At/On、整批与逐步 tool | 🟡 Manifest 与 At/On 已实现；逐步 tool 通道未实现 |
| §3.4 布局求解器与 SpaceAdapter | measure/arrange、SpaceAdapter、冲突求解 | 🟡 当前是规则布局；`SpaceAdapter` 契约 dormant，无实现/调用 |
| §3.5 组件库 | 15+/19 个组件、自描述包、card.md 检索 | 🟡 当前 8 个内联组件，其中 4 个端到端验证、4 个仅单测覆盖；自描述包未实现 |
| §3.6 素材渲染器 | Canvas、Lottie、FLIP、easing、多格式导出 | 🟡 Canvas 与 Lottie DrawOp 子集已实现；完整 Lottie/path morph/关键帧包仍未完成 |
| §4 预览与迭代 | 预览服务、增量重渲染、逐步构建反馈 | 🔶 产品级预览服务和增量重渲染未实现；CLI 可输出中间产物 |
| §5 断言与验证 | 数据/结构/布局/运动验证 | 🟡 部分结构校验与 layout 诊断已实现；MoVer 式运动验证未实现 |
| §6-§9 覆盖矩阵、技术选型、目录、路线图 | 长期路线与初稿结构 | 🔶 作为愿景参考，当前目录和能力以代码为准 |

## 一、项目定位

Onda 是一个**轻量的动画素材生成器**，服务于 AI Agent（或人类作者）快速生成数学、物理、计算机、化学生物等领域的算法/原理演示素材。它不等同于视频编辑器或渲染引擎，而是**计算与视觉之间的胶水层**。

### 不是什么

- **不是**一个完整视频生成器——不替代 After Effects / Blender / Manim
- **不是**通用动画语言——没有图灵完备的动画编程能力
- **不是**所见即所得的编辑工具——没有 GUI
- **不是**音频/旁白成片工具——TTS、配音、转场节奏在后期完成；Onda 只输出带时间锚的视觉素材和节拍标记

### 是什么

- **是**一个代码插桩执行器，监控变量变化并将其映射为视觉组件参数
- **是**一个构造式几何作图器，模型只写几何关系、坐标由约束求解器算
- **是**一个内容清单编译器，模型只声明"这一幕有哪些信息项、谁是主体、谁注释谁"，节点图与坐标是确定性编译产物
- **是**一个素材包生成器，产出 Lottie JSON / PNG 序列 / 关键帧参数包
- **是** Agent 可调用的工具，支持整批提交与逐步构建两种交互

### 核心哲学

> **自由度放在计算层（代码 + 几何关系），确定性和结构性放在视觉层（组件 + 布局求解器 + 清单编译器）。**
> LLM 写它最擅长的东西（算法代码、几何关系、内容清单），系统做它最擅长的事情（确定性渲染、布局、取景）。

### 模型只写四样东西（其余全是系统产物）

| 模型产出 | 沙箱/形态 | 对应验证器 |
|---------|----------|-----------|
| 逻辑代码 `algorithm.js` + `watch.json` | 逻辑沙箱（无任何绘图能力） | watch 声明 vs 实际轨迹一致性 |
| 几何构造 `geometry.js` | 几何沙箱（只有关系算子，无自由计算/无坐标） | 约束可解性 + 退化检查 + 截图回喂 |
| 内容清单 `manifest`（整批或逐步 tool 调用） | 清单层（无坐标、无帧号、无时长） | schema 校验 + 引用检查（通道/事件/锚点是否存在） |
| 旁白文本（挂在清单的 narrator/Say 上） | 文本 | TTS 时长 vs 节拍间距可行性（后期阶段校验） |

**能力隔离是物理强制的，不是编码规范**：逻辑沙箱里根本不存在绘图/旁白 API，清单层里根本不存在自由计算能力。模型想把两类逻辑混写都没有入口。

---

## 二、管线总览

```
                        ┌──────────────────────────────────────┐
                        │              LLM / 人类                │
                        │  逻辑沙箱: algorithm.js + watch.json   │
                        │  几何沙箱: geometry.js (可选)          │
                        │  清单层:   manifest (整批 或 逐步调用)  │
                        │  旁白:     narration text              │
                        └───────┬───────────┬───────────┬───────┘
                                │           │           │
            ┌───────────────────┘           │           └───────────────────┐
            ▼                               ▼                               ▼
  ┌───────────────────┐          ┌────────────────────┐         ┌────────────────────┐
  │ 1. 代码插桩引擎     │          │ 2. 几何构造引擎     │         │ 3. 清单编译器       │
  │ JS-Interpreter     │          │ 构造算子 + 约束求解 │         │ manifest → stage IR │
  │ + Proxy 身份追踪    │          │ + 退化检查回喂      │         │ 角色→版式 编译规则  │
  │ + 事件提升          │          │                    │         │ 整批 / 增量两通道   │
  └────────┬──────────┘          └─────────┬──────────┘         └─────────┬──────────┘
           │                               │                              │
           ▼                               ▼                              ▼
  ┌───────────────────┐          ┌────────────────────┐         ┌────────────────────┐
  │ snapshot_log.jsonl │          │ geometry_spec.json │         │ stage_ir.json       │
  │ 每行: {step, line, │          │ 受约束的点/线/面    │         │ node-graph +        │
  │   cells[], events} │          │ + 锚点 + 自由参数   │         │ At/On 时间轴        │
  └────────┬──────────┘          └─────────┬──────────┘         └─────────┬──────────┘
           │                               │                              │
           └───────────────┬───────────────┴──────────────┬───────────────┘
                           │                               │
                           ▼                               ▼
                 ┌────────────────────┐         ┌────────────────────┐
                 │ 4. 组件注册表       │         │ 5. 布局求解器       │
                 │ 类型-渲染器映射     │────────▶│ SpaceAdapter        │
                 │ 锚点 / 参数 / 动词  │         │ measure→arrange     │
                 └────────────────────┘         │ 冲突检测 + 诊断     │
                                                └─────────┬──────────┘
                                                          │
                                                          ▼
                                                ┌────────────────────┐
                                                │ 6. 素材渲染器       │
                                                │ 快照 diff(按 cell)  │
                                                │ FLIP 过渡           │
                                                │ 导出多格式          │
                                                └─────────┬──────────┘
                                                          │
                                          ┌───────────────┼───────────────┐
                                          ▼               ▼               ▼
                                    Lottie JSON      PNG 序列      关键帧参数包
                                          │               │               │
                                          └───────────────┼───────────────┘
                                                          ▼
                                            After Effects / Blender
                                            Rive / Motion Canvas
                                            （专业后期精修）
```

---

## 三、核心模块设计

### 3.1 代码插桩引擎

**职责**：加载 algorithm.js + watch.json，逐步执行代码，产出**带身份**的变量快照日志和**语义事件**。

**技术选型**：JS-Interpreter（纯 JS 实现的 JS 解释器）
- 天然支持逐步执行（`step()` 循环）
- 每一步可捕获完整作用域状态
- 沙箱安全（无 DOM / 无 Node API / 无任何绘图旁白 API）
- 比原生慢 100-500×，但对算法演示的规模（几百步、小数据集）完全足够

**输入示例**：
```js
// algorithm.js
function partition(arr, lo, hi) {
  const pivot = arr[hi];
  let i = lo - 1;
  for (let j = lo; j < hi; j++) {
    if (arr[j] <= pivot) {
      i++;
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }
  [arr[i + 1], arr[hi]] = [arr[hi], arr[i + 1]];
  return i + 1;
}

function quicksort(arr, lo = 0, hi = arr.length - 1) {
  if (lo < hi) {
    const p = partition(arr, lo, hi);
    quicksort(arr, lo, p - 1);
    quicksort(arr, p + 1, hi);
  }
}

const data = [5, 3, 7, 1, 8, 2, 9, 4, 6];
quicksort(data);
```

```json
// watch.json
{
  "variables": {
    "arr":  { "component": "Array1D", "role": "subject", "identity": "by_value" },
    "i":    { "component": "Pointer", "into": "arr", "label": "i" },
    "j":    { "component": "Pointer", "into": "arr", "label": "j" },
    "pivot":{ "component": "Scalar", "highlight_on": "arr" }
  },
  "sampling": {
    "strategy": "on_write",
    "targets": ["arr", "i", "j"],
    "debounce_ms": 50
  },
  "scope": { "entry": "quicksort" }
}
```

#### 身份追踪（cell ID）—— FLIP 的地基

这是整套"移动而非重画"卖点的前提。Proxy 包装被追踪的容器时，**给每个值一个稳定的 cell ID，ID 跟着值走，不跟着下标走**。

- `identity: "by_value"`：交换 `[a[i],a[j]]=[a[j],a[i]]` 后，两个 cell 的 ID 不变、所在下标变 → 渲染器能判定这是一次"位移"。
- `identity: "by_index"`：身份绑定到下标（适合"格子本身"是主体的场景，如热力图单元格原地变色）。

快照里 `arr` 不再是裸值数组，而是 cell 列表：

```jsonl
{"step":0, "line":3, "cells":{"arr":[{id:"c0",v:5},{id:"c1",v:3},{id:"c2",v:7},{id:"c3",v:1},{id:"c4",v:8},{id:"c5",v:2},{id:"c6",v:9},{id:"c7",v:4},{id:"c8",v:6}]}, "i":-1,"j":0,"pivot":6,"scope":"partition"}
{"step":3, "line":7, "cells":{"arr":[{id:"c0",v:5},{id:"c3",v:1},{id:"c2",v:7},{id:"c1",v:3},...]}, "i":1,"j":3,"pivot":6, "events":[{"type":"swap","cells":["c1","c3"]}]}
```

相邻快照对 cell ID 做 diff，得到 `enter / exit / move / update` 四类变更（D3 data-join 语义），过渡动画由引擎自动生成，模型一个字都不写。

#### 事件提升（event lifting）—— 裸读写不是事件

直接监控所有变量变化会得到一条"垃圾河"。动画需要的是"发生了一次交换"而不是"arr[3] 写入了 7"。事件提升分两层：

**第一层 内置识别器（自动）**：从 Proxy 捕获的读写流里匹配常见模式，自动产出语义事件——
| 识别器 | 匹配模式 | 产出事件 |
|--------|---------|---------|
| `swap` | 同一语句内两个下标交换写入、值守恒 | `{type:"swap", cells:[...]}` |
| `compare` | 同一语句内对两个元素的读 | `{type:"compare", cells:[...]}` |
| `push/pop` | 数组尾部增长/收缩 | `{type:"push"|"pop", cell}` |
| `recolor` | 节点/单元格的标记属性变化 | `{type:"recolor", id, from, to}` |
| `row_op` | 矩阵整行的线性变换 | `{type:"row_op", row}` |

**第二层 显式打点（长尾）**：复杂算法用一行 `viz.event(name, payload)` 在代码里标注叙事关键点，是对逻辑代码最小的侵入（`viz` 是逻辑沙箱里唯一允许的"非纯"接口，且只能写事件名+数据，不能画任何东西）：
```js
const p = partition(arr, lo, hi);
viz.event('partition_done', { lo, hi, pivot_index: p });
```

事件是清单层 `On(event)` 时间轴的唯一挂点（见 3.3），保证讲解永远和计算同步。

**采样策略**（5 个，与 §九 MVP 列表保持一致）：
| 策略 | 触发条件 | 适用场景 |
|------|---------|---------|
| `on_write` | 被监听的变量发生写入 | 排序、交换类算法 |
| `every_nth` | 每 N 个外层循环迭代 | 梯度下降等迭代法 |
| `on_external_loop` | 外层循环每完成一轮 | 嵌套循环、分阶段算法 |
| `on_event` | 命中内置识别器或 `viz.event` | 需要自定义节拍的复杂算法 |
| `adaptive`（默认） | 值变化超阈值的帧 + 极值点 | 自动模式，代码无需标注 |

**默认行为（无 watch.json）**：对所有顶层变量做全量追踪（`identity: by_value`），后处理时用 `adaptive` 启发式去重 + 保留极值点。全量轨迹缓存，供改采样参数时复用。

---

### 3.2 几何构造引擎

**职责**：覆盖 trace 范式够不着的"纯几何/结构直觉"内容（如"为什么 SVD 是旋转-缩放-旋转"、中垂线性质、向量平行四边形）。模型**只写几何关系，不写坐标**。

**设计范本**：GeoGebra 的构造式作图 + Penrose 的约束求解。几何 API 不提供 `circle(x,y,r)` 这种坐标接口，只提供**构造算子**：

```js
// geometry.js —— 几何沙箱，只有构造算子，无自由计算、无坐标字面量
const A = point(), B = point();              // 自由点，坐标由求解器定
const M = midpoint(A, B);                    // 派生点，永远正确
const l = perpendicular(M, segment(A, B));   // 中垂线，定义即约束
const C = on(l);                             // 受约束的自由点
assert(distance(C, A).equals(distance(C, B))); // 可机检的几何断言
```

**为什么这样能"不让模型猜结构"**：
- 模型写的每一行都是**关系**，坐标全部由数值求解器（Penrose 那套约束优化 / Cassowary）算出 → "猜错几何结构"被语言排除，模型最多构造出一个"不是它想要的图形"。
- 后者被**反馈环**兜住：每段几何代码提交后，系统低成本渲一帧 + 跑**退化检查**（重合点、零长线段、视口外元素、过近标签），把截图 + 检查报告回喂给模型，像 REPL 一样迭代两三轮。几何是静态或缓变的，这个反馈环很便宜。

**预制件库**：常用构型（单位圆、坐标系、单纯形、向量平行四边形、单位向量基）做成预制件，模型从预制件出发做**增量构造**，进一步压缩猜测空间。

**与 trace 的接通——参数化几何**：构造图天然参数化，所有自由点动一下整张图保持约束跟着动。于是几何节点可以把自由参数**绑定到 trace 通道**：
```json
{ "bind": { "param": "A.x", "to": "trace.theta" } }
```
逻辑程序算到第 k 步，几何图就连续形变到第 k 步的构型——"几何直觉"和"过程演化"用同一套机制接通。

**输出 `geometry_spec.json`**：求解后的点/线/面坐标 + 暴露的语义锚点（`A`, `segment_AB.midpoint`, `circle_O.center` 等）+ 仍可被绑定的自由参数。它作为一种 space（`geometry_2d` adapter）参与布局。

---

### 3.3 内容清单层

**职责**：模型对一幕的全部视觉输出，就是一份**内容清单**——这一幕有哪些信息项、各自什么角色、谁注释谁、强调谁。节点图（stage IR）与坐标是清单的**确定性编译产物，模型永远看不见**。这从源头切断了 TheoremExplainAgent 式的"布局失控"，也把模型的学习成本压到最低（它从不需要学舞台坐标系统）。

#### 清单 schema

```yaml
beat: 3
items:
  - id: sortviz   kind: trace/Array1D      role: subject
  - id: code      kind: source-listing     role: companion(sortviz)
  - id: ptr_i     kind: trace/Pointer      role: indicator(sortviz)   bind: snapshot.i
  - id: formula   kind: latex              role: annotation(sortviz.pivot)
  - id: guide     kind: narrator           role: overlay
emphasis: sortviz
```

**角色词汇表（5 个，模型可见的全部空间语义）**：
| 角色 | 含义 | 编译后的版式行为 |
|------|------|----------------|
| `subject` | 主体 | 占据中央最大区域 |
| `companion(X)` | 伴随 X（如代码伴随可视化） | 与 X 左右双栏 |
| `comparison(X)` | 与 X 对比 | 与 X 并排同尺寸 |
| `annotation(X.anchor)` | 注释 X 的某锚点 | 吸附到该锚点，优先就近留白侧 |
| `indicator(X)` | 指向 X 的游标 | 吸附锚点，不参与宏观空间划分 |
| `overlay` | 浮层（讲述者/字幕） | 浮动，不受布局挤压 |

**确定性编译规则（清单 → stage IR）**，思路同 PowerPoint 母版版式，但版式由清单结构推出、不靠模型：
- `subject + companion` → 左右双栏
- `subject + comparison` → 并排等大
- `annotation` → 吸附目标锚点
- `emphasis: X` → 映射到 X 所在 space 的**取景策略**（fit-all / follow(X) / zoom-to(X)），模型没有自由镜头参数可写

#### 双时钟时间轴（At / On）

stage IR 的时间轴只有两种对齐原语，舞台自己不掌握时钟，只能"订阅"逻辑程序的节奏：

```yaml
script:
  - at: 0                              # At(beat)：锚定叙事节拍
    do:
      - say: { by: guide, bubble: "我们先随便选一个基准值" }
      - focus: pivot_intuition
  - on: quicksort.partition_done       # On(event)：锚定 3.1 提升出的语义事件
    do:
      - say: { by: guide, text: "注意，比它小的全到了左边" }
      - highlight: { target: "sortviz.range(lo,hi)" }
```

`On(event)` 是 DESIGN 旧版缺失的关键——没有它，旁白会说到 swap 而画面还没换。动作动词仍控制在 6 个以内：`appear / disappear / move / morph / highlight / wait`（外加时间轴上的 `say / focus`）。

#### 两种交互通道（整批 + 逐步）

同一份清单 IR，两种产出方式，模型按场景复杂度自选——简单的别啰嗦，复杂的可分解：

**A. 整批提交**（适合简单场景，省往返）：
```
submit_manifest(full_manifest_json)  →  一次性编译 + 布局 + 渲染
```

**B. 逐步构建**（适合复杂场景，降低分解难度；每步立即返回中间结果供模型决定下一步）：
```
add_item({id, kind, role, target?, bind?})
   → 返回 { available_anchors, layout_preview(bbox), diagnostics }
set_emphasis(id)
   → 返回 { framing_strategy, layout_preview }
add_scene({at?|on?, do:[...]})
   → 返回 { timeline_preview, unresolved_refs }
commit()
   → 触发完整渲染
```
逐步通道里每个 tool 调用都立即编译局部、返回**可用锚点 + 当前布局预览 + 即时诊断**，模型据此增量推进，无需脑补全局。两条通道操作的都是同一份清单 IR，且**都不接触坐标/帧号/时长**。

**伪装成 function calling**：每个组件类型（`add_trace_view` / `add_geometry` / `add_narrator` …）注册成一个 tool schema，模型用的是它训练分布里最熟练的"工具调用"肌肉，约束解码免费保证结构合法，无需学任何自定义 DSL。整批通道的 `submit_manifest` 也只是把这些 tool 的参数打包成一次 JSON 提交。

---

### 3.4 布局求解器与 SpaceAdapter

**职责**：接收 stage IR 的语义声明，计算每个元素精确坐标，检测冲突并生成可操作诊断。

#### SpaceAdapter —— 异质空间统一接口

"舞台不一定是画布，可能是坐标系、几何作图区或 3D 场景"。这种异质性用 GUI 框架四十年的标准解法收口：**测量-排布两遍协议**。每个节点无论内部是什么，对外只回答三个问题：

```ts
interface SpaceAdapter {
  measure(content, constraint): SizeRequest;   // 固有宽高比、最小尺寸、伸展优先级
  frame(rect, content): void;                  // 拿到分配矩形后，自己解决内部取景
  anchor(semanticRef): ScreenPoint;            // 语义锚点 → 屏幕坐标，供跨空间标注
}
```

- 像素画布 `PixelCanvas`、笛卡尔坐标系 `Cartesian2D`、几何作图区 `Geometry2D` 各实现一次；3D 场景 `Scene3D` 后续版本接入。
- 关键在 `frame`：坐标系适配器拿到矩形后自己定 axis limits 和留白；几何适配器自己做视口适配；3D 适配器自己做 camera-fit。**外层布局永远只管矩形，取景问题锁在适配器内部**——这就是"支持一种新空间"的全部工程边界：实现三个方法，不侵入布局逻辑。
- 跨空间标注（旁白气泡指向 3D 场景里某点）也通畅，因为 `anchor` 统一换算到屏幕系。
- 取景再死一点：每个适配器内置有限取景策略（`fit-all` / `follow(target)` / `zoom-to(region)`），清单 `emphasis` 映射过去，模型无自由镜头参数。

#### 三阶段流水线

```
阶段1: 空间划分（宏观，measure → arrange）
  输入：stage IR 节点 + 角色 + 画布尺寸
  各节点 measure 出 SizeRequest，容器 arrange 出每个节点的包围盒矩形
  规则：companion → 左右双栏；comparison → 并排等分；subject → 中央；
        overlay/indicator → 不参与宏观划分，阶段2处理
  （排布器用现成 flexbox 求解器 Yoga / CSS Grid，不自研布局引擎）

阶段2: 锚点吸附（微观）
  输入：indicator/annotation 声明 + 目标 adapter.anchor() 坐标
  输出：吸附后精确位置

阶段3: 冲突检测
  - 元素包围盒重叠 > 30% → error
  - 元素超出画布 → error
  - annotation 距目标 > 画布对角线 15% → warning
  - 画布空白率 < 20% → warning（信息太挤）
  - 最小字号可行性 → warning
```

**诊断输出**（失败时回喂）：
```json
{
  "pass": false,
  "layout": { "code": {"x":0,"y":0,"w":400,"h":1080}, "sortviz": {"x":440,"y":0,"w":1440,"h":800} },
  "diagnostics": [
    {
      "type": "overlap", "severity": "warning",
      "elements": ["ptr_i", "ptr_j"], "overlap_ratio": 0.85,
      "suggestions": ["减少同时展示的指针数量", "将 ptr_j 拆入下一个 beat 展示"]
    }
  ]
}
```

**当诊断失败时**：报告回喂给 LLM，LLM 改的是**清单语义层**（拆幕、换角色、增减信息项），而不是坐标。求解器重新计算。拆幕本身就是个很好的自动逃生通道——内容太挤说明本来就该分镜。

---

### 3.5 组件库

**职责**：注册所有可用视觉组件，每个组件定义消费的数据类型、渲染方式、暴露的锚点、支持的动画动词，并实现对应 SpaceAdapter 钩子。

**组件注册接口**：
```ts
interface ComponentDefinition {
  id: string;
  label: string;
  description: string;                 // 一句话语义描述（供检索 + 注入上下文）
  consumes: string;                    // 消费的 artifact 类型
  anchors: (data: any) => Anchor[];    // 暴露的语义锚点
  verbs: AnimationVerb[];              // 支持的动画动词
  defaultStyle: StyleSpec;
  render: (data, style, rect) => Drawable;
}
```

**节点自描述包（一次注册、四处生效，规避 ComfyUI 式扩展之重）**：
```
nodes/matrix-heatmap/
  ├─ schema.json     # 参数 schema → 自动生成 tool 定义 + 校验器
  ├─ adapter.ts      # SpaceAdapter 实现 + 渲染
  ├─ card.md         # 语义描述：适合展示什么（供检索）
  ├─ examples/       # 3-5 个黄金范例（清单片段 + 截图，兼作回归基准）
  └─ tests/          # 冒烟：合成数据渲一帧，包围盒不越界
```
规划时按清单 `kind` + 概念描述对 `card.md` 做检索，只把命中节点的 schema + examples 动态注入上下文——**上下文成本与学习成本都不随库规模增长**。检索对象是结构化卡片而非杂乱代码，信噪比远高于 TheoremExplainAgent 的代码 RAG。

**内置组件规划**：

| 组件 | 消费类型 | 锚点 | 动词 | 适用领域 |
|------|---------|------|------|---------|
| `Array1D` | cell[] | element_{i}, range_{lo}_{hi} | move, morph, highlight | 排序、搜索 |
| `Pointer` | 无（指向其他组件）| — | appear, move, highlight | 所有领域 |
| `Matrix` | number[][] | cell_{r}_{c}, row_{i}, col_{j} | morph, highlight, split | 线性代数、ML |
| `Curve` | {x:[], y:[]} | peak, valley, inflection, point_{i} | morph, trace, highlight | 数学、物理 |
| `BarMeter` | number[] | bar_{i}, max, min | morph, highlight | 统计、化学 |
| `Graph` | {nodes, edges} | node_{id}, edge_{id} | morph, highlight, grow | 算法、网络 |
| `VectorField` | {x,y,u,v} | source, sink, saddle | morph, trace | 物理、数学 |
| `Formula` | LaTeX string | term_{i}, numerator, denominator | morph, highlight, split | 数学、物理 |
| `CodeListing` | string | line_{n}, token_{x}_{y} | highlight, scroll | 所有领域 |
| `TextBox` | string | — | appear, morph | 旁白、标注 |
| `Narrator` | string + style | bubble_anchor | appear, move, say | 讲述、叙事 |
| `GeometryView` | geometry_spec | 构造锚点（点/线/交点） | morph, highlight | 几何、线代直觉 |
| `Particle` | {x,y,vx,vy} | — | move, trace | 物理 |
| `Oscillator` | {t:[], x:[]} | peak, trough, zero_cross | morph, trace | 物理 |
| `NumberLine` | number[] | tick_{val}, range_{a}_{b} | morph, highlight | 数学 |
| `ScatterPlot` | {x:[], y:[]} | point_{i}, cluster | morph, highlight | 统计、ML |
| `Heatmap` | number[][] | cell_{r}_{c}, max_region | morph, highlight | ML、物理 |
| `Spring` | {fixed, mass, k} | fixed_end, mass_end | morph, move | 物理 |
| `ReactionPath` | {reactants, products, energy} | ts, intermediate, peak | morph, highlight | 化学 |

`Narrator`、气泡、字幕就是普通组件，走和其他节点完全一样的 Morph 过渡与布局求解，不需要特殊机制。

---

### 3.6 素材渲染器

**职责**：读取 snapshot_log + geometry_spec + stage_ir + layout_result，逐帧调用组件渲染，套用过渡，输出素材包。

**处理流程**：
```
快照归一化 & diff 计算
  ├─ 相邻快照按 cell ID 做 diff（不是按值/下标）
  ├─ 识别 enter / exit / move / update 四类变更
  └─ 为每个变更分配过渡类型
  │
  ▼
逐快照渲染（并行化，快照间无依赖）
  └─ for each snapshot: for each element:
       读取绑定值 → component.render(data, style, layout_rect) → drawable
  │
  ▼
FLIP 过渡生成（快照 N → N+1）
  ├─ 按 cell ID 记录 N 的屏幕位置（First）
  ├─ 记录 N+1 的屏幕位置（Last）
  ├─ 同一身份位移做反向偏移 → 正向补间（Invert → Play）
  └─ 插值帧数由缓动参数决定
  │
  ▼
输出多格式 (Lottie JSON / PNG 序列 / 关键帧参数 JSON)
```

**FLIP 的核心价值**：因为快照携带 cell ID（3.1），引擎能确知"同一个柱子从下标 i 移到了下标 j"，于是数组交换是两根柱子平滑换位，而非瞬间替换。

**缓动预设**：
| 预设 | 适用场景 |
|------|---------|
| `ease-out` | 默认，元素出现/移动 |
| `ease-in-out` | 形态变化（morph） |
| `linear` | 连续轨迹追迹（trace） |
| `anticipate` | 强调动作（交换、弹跳） |

**导出格式对照**：

| 格式 | 适用工具 | 优势 | 劣势 |
|------|---------|------|------|
| Lottie JSON | AE (Bodymovin), Rive, Web | 跨平台、矢量、体积小 | 复杂 3D 不支持 |
| PNG 序列 | 任何视频编辑软件 | 通用性最强 | 文件大、无图层 |
| 关键帧参数 JSON | AE (脚本导入), Blender (Python) | 保留图层信息、可逐层编辑 | 需对接脚本 |

**副产品（几乎免费）**：①代码同步高亮——轨迹每条记录带源码位置，"左代码逐行高亮、右数据结构同步起舞"的 Python Tutor 式画面直接可得；②可交互回放——本质是调试器，产物天然支持暂停/回退/拖进度条/改输入重跑，视频只是其一种导出。

---

## 四、预览与迭代交互模型

### 4.1 设计目标

Onda 产出的不是成品视频，而是**可迭代的初始素材**。预览系统需要：快速验证（低分辨率）、暴露中间产物、支持人类与 Agent、增量重渲染。

### 4.2 Agent 调用接口

整批通道：
```
generate_material({
  topic: "快速排序",
  algorithm: "function quicksort(arr)...",
  watch:   { variables: {...}, sampling: {...} },
  geometry: "..."(可选),
  manifest: { items: [...], script: [...] }
})
```
逐步通道：见 3.3（add_item / set_emphasis / add_scene / commit，每步返回中间结果）。

系统返回：
```json
{
  "run_id": "run_20260627_001",
  "preview": { "url": "http://localhost:3100/preview/run_20260627_001.webp", "format": "animated_webp", "duration_ms": 4500, "frame_count": 90 },
  "stage_ir": { "...": "实际编译的节点图 + At/On 时间轴 + 布局结果" },
  "snapshot_summary": { "total_steps": 156, "keyframes": 45, "events": ["partition_done"], "variables": ["arr","i","j","pivot"] },
  "layout_diagnostics": [],
  "geometry_diagnostics": [],
  "outputs": { "lottie": "run_..._json", "keyframe_params": "run_..._params.json" }
}
```

### 4.3 迭代流程

诊断回喂后，作者修改的对象**永远是语义层**：清单（拆幕/换角色/增减项）、watch.json（采样粒度）、geometry.js（修构造）、algorithm.js（修 bug）。**永远不改：坐标、帧号、时长。**

### 4.4 增量重渲染

| 只改动了 | 可复用 | 需重跑 |
|---------|--------|--------|
| 清单（样式/角色/编排） | snapshot_log + geometry_spec | 清单编译 → 布局 → 渲染 |
| 采样参数 | 已缓存全量轨迹 | 重新采样 → 渲染 |
| 几何构造 | snapshot_log | 几何求解 → 布局 → 渲染 |

---

## 五、断言与验证

### 5.1 数据级断言（执行时自动）
- 指针不越界、数组长度守恒、值守恒（交换/排序）、无 NaN/Infinity
- watch 声明与实际轨迹一致性（如声称 `i` 指向 `arr`，则运行时检查 `0 ≤ i < arr.length` 恒成立，声明错了被轨迹当场证伪）

### 5.2 结构级断言（快照产出后）
- 至少有起始/中间/结束三个关键帧
- 所有变量维度跨帧一致
- 关键帧数量在合理范围（>300 warning，动画冗长）

### 5.3 几何退化检查（几何构造后，3.2）
- 无重合点 / 零长线段 / 视口外元素 / 过近标签
- 约束可解性（过约束则报告并回喂）

### 5.4 布局断言（布局求解后）
- 无可见重叠、元素在画布内、标注距离合理、空白率健康

### 5.5 运动验证（v2 规划，MoVer 式）
形式化的时空运动断言（"小球应沿轨迹向最低点移动且始终在曲面上方"），渲染后逐帧机检，比视觉模型批评便宜且确定。本轮不实现，预留接口。

---

## 六、领域覆盖矩阵

| 领域 | 典型场景 | 所需组件 | 覆盖度 |
|------|---------|---------|--------|
| **数学** | 函数图像、极限、导数、积分、特征值、几何证明 | Curve, Formula, NumberLine, Cartesian2D, Matrix, GeometryView | ✅ |
| **物理** | 简谐振动、波动、抛体、电磁场、热传导 | Oscillator, Wave, Particle, VectorField, Spring | ✅ |
| **计算机** | 排序、图遍历、DP、树操作、网络流 | Array1D, Pointer, Graph, CodeListing, CallStack | ✅ |
| **ML/DL** | 梯度下降、反向传播、注意力、卷积、SVD 直觉 | Matrix, Heatmap, Curve, ScatterPlot, GeometryView | ✅ |
| **化学** | 反应速率、化学平衡、分子结构 | BarMeter, Curve, ReactionPath, Molecule(v2) | ⚠️ 基础覆盖 |
| **生物** | 种群增长、神经传导、酶动力学 | Curve, Graph, ScatterPlot, Compartment(v2) | ⚠️ 基础覆盖 |
| **几何/结构直觉** | 中垂线、相似、向量分解、旋转-缩放-旋转 | GeometryView（构造式） | ✅（本轮新增） |
| **对比/并排** | 参数对比、算法对比、前后对比 | 所有组件 + comparison 角色 | ✅ |

---

## 七、技术选型

| 层 | 技术 | 理由 |
|----|------|------|
| 代码插桩 | JS-Interpreter + Proxy | 纯 JS 沙箱、逐步执行、cell ID 身份追踪 |
| 几何约束求解 | kiwi.js (Cassowary) / 自研数值优化 | Penrose 同款约束优化，解构造图坐标 |
| 布局排布 | Yoga (flexbox) / CSS Grid | 现成两遍布局，不自研 |
| 渲染后端 | Canvas / OffscreenCanvas | Web 标准，Node 端 node-canvas / napi-skia |
| 清单编译 | 自研规则引擎 | 清单 → stage IR 的确定性映射 |
| Lottie 生成 | lottie-web / 手写序列化 | 格式公开且简单 |
| 数学计算 | 可选 Math.js / NumJS | 可选增强，不在核心管线 |
| 运行时 / 包管理 | Node.js / pnpm | 统一前后端、monorepo 友好 |

---

## 八、项目结构（初稿）

```
onda/
├── packages/
│   ├── core/
│   │   ├── interpreter/        # JS-Interpreter 封装 + Proxy 身份追踪
│   │   ├── events/             # 事件提升：内置识别器 + viz.event
│   │   ├── snapshot/           # 采样策略 + 带 cell ID 的快照日志
│   │   └── assertion/          # 断言引擎
│   │
│   ├── geometry/               # 几何构造引擎
│   │   ├── operators/          # 构造算子（point/midpoint/perpendicular/on…）
│   │   ├── solver/             # 约束求解（kiwi.js 封装）
│   │   ├── degeneracy/         # 退化检查 + 截图回喂
│   │   └── prefab/             # 预制件库
│   │
│   ├── manifest/               # 内容清单层
│   │   ├── schema.ts           # 清单 schema + 角色词汇表
│   │   ├── compiler.ts         # 清单 → stage IR（版式编译规则）
│   │   ├── timeline.ts         # At/On 双时钟
│   │   └── tools.ts            # 逐步通道 tool schema（add_item…）
│   │
│   ├── layout/                 # 布局求解器
│   │   ├── adapter/            # SpaceAdapter: PixelCanvas / Cartesian2D / Geometry2D
│   │   ├── arrange/            # measure→arrange（Yoga 封装）
│   │   └── diagnose/           # 冲突检测 + 诊断报告
│   │
│   ├── components/             # 组件库
│   │   ├── base/               # 组件接口 + SpaceAdapter 钩子
│   │   ├── builtin/            # 内置组件（自描述包目录结构）
│   │   └── registry.ts         # 注册表 + card.md 检索
│   │
│   ├── renderer/
│   │   ├── diff/               # 按 cell ID 的快照 diff
│   │   ├── flip/               # FLIP 过渡
│   │   ├── draw/               # Canvas 绘制调度
│   │   └── export/             # lottie / png-sequence / keyframe-params
│   │
│   └── cli/
│
├── spec/                       # 各模块详细规格（开发文档落点）
│   ├── manifest-schema.md
│   ├── watch-schema.md
│   ├── geometry-operators.md
│   ├── component-interface.md
│   ├── space-adapter.md
│   └── layout-solver.md
│
├── examples/
│   ├── quicksort/
│   ├── gradient-descent/
│   ├── harmonic-oscillator/
│   ├── perpendicular-bisector/   # 几何构造范例
│   └── reaction-rate/
│
├── DESIGN.md
├── ROADMAP.md
└── package.json
```

---

## 九、当前缺口与后续规划

### MVP（v0.1）必须覆盖
- [ ] JS-Interpreter 追踪封装 + Proxy **cell ID 身份捕获**
- [ ] 事件提升：swap/compare 两个内置识别器 + `viz.event` API
- [ ] 5 个采样策略（on_write / every_nth / on_external_loop / on_event / adaptive 默认）
- [ ] 5 个核心组件：Array1D, Pointer, CodeListing, Narrator, Curve
- [ ] 笛卡尔坐标系 space（Cartesian2D adapter）+ PixelCanvas adapter
- [ ] **内容清单层**：schema + 编译规则（subject/companion/annotation/indicator/overlay）
- [ ] **双时钟时间轴 At/On**
- [ ] 双交互通道：submit_manifest（整批）+ add_item/commit（逐步）
- [ ] 布局求解器（measure→arrange + 锚点吸附 + 冲突检测）
- [ ] FLIP 过渡（按 cell ID）+ 4 种缓动
- [ ] Lottie JSON 输出
- [ ] watch.json schema + 默认行为

### v0.2
- [ ] **几何构造引擎**：核心算子 + kiwi.js 求解 + 退化检查回喂 + 预制件
- [ ] GeometryView 组件 + Geometry2D adapter
- [ ] 公式组件（LaTeX + 子表达式锚点）、Matrix、Graph（dagre 布局）
- [ ] PNG 序列 / 关键帧参数 JSON 输出
- [ ] 对比/并排渲染（comparison 角色）
- [ ] 节点自描述包 + card.md 检索注入

### v0.3
- [ ] 预览接口（WebP/GIF 低分辨率）
- [ ] 增量重渲染
- [ ] 更多物理/化学组件（Oscillator, Spring, ReactionPath）
- [ ] 几何自由参数 ↔ trace 通道绑定

### v1.0+
- [ ] 组件开发套件（自定义组件注册 + 冒烟测试 + forge 工作流）
- [ ] MoVer 式运动验证（5.5）
- [ ] VS Code 插件（清单语法高亮 + schema 校验）
- [ ] 3D 坐标轴空间（Scene3D adapter, Three.js）
- [ ] Alembic (.abc) 3D 几何动画导出

### 明确越界（本项目不做）
- 旁白 TTS 合成、配音、音视频混流——属后期工具职责；Onda 只输出带节拍标记的视觉素材
- 自由帧编程 / 图灵完备动画语言
- 成片渲染与转场审美决策

---

## 十、设计原则回顾

1. **LLM 不写坐标** —— 所有空间决策由布局求解器、组件锚点、清单编译器承担
2. **能力隔离物理强制** —— 逻辑沙箱无绘图 API，清单层无自由计算，几何沙箱无坐标字面量；模型想犯错没有入口
3. **代码即描述** —— 数值计算由算法 JS 完成，变量变化（带身份）即动画数据
4. **关系即几何** —— 几何用构造算子声明关系，坐标由约束求解器算，猜错被语言排除
5. **清单即接口** —— 模型只交内容清单，节点图与版式是确定性编译产物，模型看不见
6. **类型即契约** —— 每种 artifact 类型对应确定的渲染器和动画动词
7. **素材非成品** —— 产出关键帧包，后期在专业工具里精修
8. **诊断可操作** —— 所有验证失败都附带修改建议，回喂到语义层（永不改坐标）
9. **先跑通再扩展** —— MVP 只做冒泡排序 → Lottie 的最短垂直切片
```
