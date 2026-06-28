# Onda 第二轮开发计划

> 本文基于当前代码实现、`DESIGN.md` / `ARCHITECTURE.md`，以及外部批判性评价逐项核验后整理。
> 目标不是复述远期愿景，而是给下一轮开发一个可执行的优先级、任务边界和验收标准。

## 1. 当前基线

Onda 当前已经不是纯原型，而是一个约 v0.3 的确定性动画素材引擎垂直切片：

- trace 前端：`algorithm.js + watch` 通过 js-interpreter 追踪，产出 `SnapshotLog`。
- emit 前端：`emitJs` 通过 `viz` API 显式产出同一个 `SnapshotLog`，但默认禁用，必须显式 `allowEmit` / CLI `--allow-emit`。
- 清单编译：`Manifest -> StageIR`，支持 role、space、timeline `At` / `On`。
- 渲染：Canvas PNG 帧支持 cell FLIP、布局插值、Narrator、beat 映射；Lottie 目前仍是 cell-only 预览。
- 编排：`@onda/orchestrator` 有 schema、组件卡片、golden example、诊断回喂、可注入 LLM client。
- CLI：`onda run` 和 `onda generate` 可产出 `snapshot_log.json`、`stage_ir.json`、`layout_result.json`、`animation.lottie.json`、PNG frames、可选 mp4。

这说明第一轮的核心赌注已经成立：不同数据前端可以统一到 `SnapshotLog`，下游 manifest/layout/renderer 不需要关心数据来源。

## 2. 批判报告核验结果

### 2.1 确认属实的核心缺口

**Lottie 后端过薄。**
`packages/renderer/src/lottie.ts` 当前只收集带 `cellId` 的 `rect` 中心点，生成固定 `36x80` 矩形 layer。它不保留实际柱高、颜色、文字、旁白、指针、曲线、轨迹 path，也不消费逐帧 `LayoutResult[]`。所以 Lottie 不是“完整成片后端”，只是 cell 位置关键帧预览。

**Layout 是硬编码规则，不是求解器。**
`packages/layout/src/layout.ts` 只覆盖 subject / companion / overlay / indicator 的简单布局。`comparison` 没有并排等大规则，多 subject 也没有明确语义。`measure()` 虽然部分组件实现了，但 layout 没调用。

**SpaceAdapter 未落地。**
`SpaceAdapter` 仍只存在于契约描述，cartesian 投影由组件内部 `mapCartesianPoint` 读取 `SpaceNode.config` 实现。短期够用，但组件数量增加后会复制投影、取景、锚点逻辑。

**Canvas 动画质量还有上限。**
Canvas 已支持 cell FLIP 和 anchored layout 插值，但 easing 仍是线性；`line` / `path` op 没有几何补间，plot/Curve 和 Trajectory 的路径增长/变化仍偏跳变。

**上下文检索仍是启发式。**
`selectOrchestrationContext` 已有中英文别名和概念共现展开，不是完全裸关键词；但它仍是硬编码规则，不是 card.md / embedding / 语义检索。

**DESIGN.md 与实现差距大。**
`DESIGN.md` 仍混合了现实、近期待办和远期愿景。`ARCHITECTURE.md` 更接近真实实现，但第二轮开始前应把“事实文档”和“愿景文档”边界写清楚。

### 2.2 已被当前实现修正或需要校正的批判点

**Array1D 的 `maxValue === 0` 风险已缓解。**
当前 `array1DComponent.render()` 使用 `Math.max(1, ...values)`，不会除以 0。

**Narrator 首条 say 前空泡已处理。**
`narratorComponent.render()` 对空字符串返回空 `ops`，不会画空气泡。

**emit 安全风险已被默认门槛收住。**
`validateGeneration()` 默认拒绝 emit，`generateProgram()` 和 CLI 需要显式 `allowEmit` / `--allow-emit`。但这不是完整沙箱，只是避免默认执行不可信模型代码。真正安全执行仍需要子进程或 worker 隔离。

**组件 measure 不是完全不存在。**
`Array1D`、`Array2D` 已有 `measure()`，但 layout 没消费，所以问题应表述为“measure 协议未进入布局算法”。

**On(event) 的最终时间解析在 renderer。**
`compileTimeline()` 对 `on` step 的 `beatStart = index` 只是 fallback 字段；Canvas renderer 会用 `resolveTimeline()` 查事件出现的快照并映射到 beat。问题仍存在于语义不够干净，但不是完全没落地。

## 3. 第二轮开发主线

第二轮不建议立刻做几何引擎或大规模组件扩张。当前最大瓶颈是“已有闭环的输出质量和可扩展性”。推荐主线：

1. 先补齐 Lottie / keyframe 输出，让核心产物从预览变成可用素材。
2. 再提升运动质量，让 Canvas/mp4 的观感达到可观看级别。
3. 然后重构 layout 与 SpaceAdapter，支撑更多场景和组件。
4. 最后补 golden regression，把 example 变成长期回归基线。

## 4. 阶段计划

### Phase 0: 文档和基线冻结

**目标：** 让新对话进入开发时有稳定事实基线。

**任务：**
- 明确 `DESIGN.md` 是远期愿景，`ARCHITECTURE.md` 是当前事实文档。
- 在 `ARCHITECTURE.md` 中补充第二轮状态标记：Lottie cell-only、layout hardcoded、SpaceAdapter not implemented。
- 确认当前未提交改动范围，先提交一个“第一轮收口” commit。

**验收：**
- `pnpm test` 通过。
- `CI=1 pnpm build` 通过。
- 新读者不会误以为几何引擎、Yoga、完整 Lottie 已实现。

### Phase 1: Lottie 后端从 cell-only 预览升级为素材输出

**目标：** Lottie 至少能表达 Canvas 当前能画出的核心 2D 内容，而不是只输出固定矩形位置。

**建议范围：**
- 让 `renderLottie` 接收 `LayoutResult | LayoutResult[]`，和 Canvas 后端对齐。
- 把 `DrawOp` 序列化为 Lottie primitives：
  - `rect` -> shape rect，支持 `x/y/w/h/fill/stroke/cellId`。
  - `text` -> text layer，支持位置、文本内容、颜色、字号。
  - `line` -> shape path。
  - `path` -> 后续可先保留为 keyframe params，或实现基础 shape path。
- 对带 `cellId` 的图元输出位置/尺寸/颜色关键帧，而不再固定 `36x80`。
- 让 narrator、Pointer、Array1D 文本、plot head 至少进入 Lottie。

**非目标：**
- 不做 AE 级完整 Lottie 覆盖。
- 不做复杂 path morph，除非基础 shape 序列已经稳定。

**验收：**
- bubble-sort Lottie 中有 array bar、数字文本、pointer/narrator 相关 layer。
- gradient-descent Lottie 中有 trajectory head 或 plot 相关 layer。
- `lottie.test.ts` 断言不再只检查 cell 位置，还检查尺寸/文本/颜色关键帧。

### Phase 2: 运动质量提升

**目标：** Canvas/mp4 从“线性补间”提升到基本可观看动画。

**任务：**
- 给 renderer 增加 easing 函数，默认 `easeOutCubic` 或 `easeInOutCubic`。
- `interpolationFrames` 使用 eased t，但 beat 仍使用线性 t，避免叙事触发偏移。
- 给 `path` / `line` 设计最小补间策略：
  - Trajectory path 可按 path-so-far 渐进显示。
  - Curve morph 可先不做，但要明确不支持并测试固定行为。
- 将 easing 选择暴露为 renderer option，CLI 可暂时不暴露。

**验收：**
- `canvas.test.ts` 覆盖 easing 后中间帧位置不等于线性中点。
- 指针和 cell 使用同一 eased t，不出现指针领先/滞后。
- 旧 example PNG/mp4 仍可生成。

### Phase 3: Layout 从硬编码版式扩到可组合规则

**目标：** 支持多 subject、comparison 并排、measure 协议进入布局。

**任务：**
- 定义宏观 layout 规则表：
  - `subject` 单个：主区。
  - `subject + companion`：左右双栏。
  - `subject + comparison(subject)`：并排等大。
  - 多 subject：默认 grid 或诊断要求拆幕。
- 调用组件 `measure()` 参与区域分配，至少用于最小尺寸和宽高比。
- 增加 overlap / dense 诊断，不只做 out-of-canvas。
- 对 `indicator` 锚点缺失的 fallback 改成 warning + 隐藏或贴近目标，而不是固定左上。

**验收：**
- `layout.test.ts` 覆盖 comparison 并排。
- 多 subject 行为有测试：要么合理排布，要么结构化诊断。
- 指针越界/锚点缺失不会静默落到误导性位置。

### Phase 4: SpaceAdapter 收口

**目标：** 把 cartesian2d 投影、取景、锚点从组件里抽到空间适配层。

**建议设计：**
- 新增 `packages/layout` 或 `packages/components` 内部的 `space.ts`：
  - `projectPoint(space, rect, point, style?)`
  - `axisOps(space, rect, style?)`
  - `anchor(space, ref, data, rect)`
- 先不做完整 `measure/frame/anchor` 类接口，采用小函数收口，降低改造风险。
- plot/Curve、plot/Trajectory、plot/Point 全部改用共享投影。

**验收：**
- `mapCartesianPoint` 不再在组件内部私有复制。
- xRange/yRange 的 fallback、反向 y 轴、零跨度处理有单测。
- plot 组件新增刻度/网格线能力时只改 adapter，不改每个组件。

### Phase 5: Golden 回归与人工验收

**目标：** 防止第二轮输出质量在重构中退化。

**任务：**
- 为 `examples/bubble-sort`、`examples/gradient-descent`、`examples/emit-newton-sqrt` 增加固定输出基线。
- Snapshot 不建议直接存 PNG 二进制全量，可先存：
  - `snapshot_log` 结构摘要。
  - `stage_ir`。
  - `layout_result`。
  - `render_result`。
  - Lottie layer 摘要。
- 对 PNG 做轻量 sanity check：
  - frame count。
  - 非空像素比例。
  - 关键颜色/文本存在性。

**验收：**
- `pnpm test` 能覆盖三个 example 的端到端 smoke。
- `pnpm build` 和 test 都进入 CI 文档要求。

## 5. 暂缓事项

这些不是不重要，而是不适合第二轮一开始做：

- 几何构造引擎：设计大、依赖复杂，应等 SpaceAdapter 和 layout 稳定后再动。
- 逐步构建 tool 通道：有价值，但先把一次性 program 的输出质量做好。
- embedding/card.md 检索：上下文选择会需要它，但可以在 golden example 和 component cards 稳定后再引入。
- 3D / Three.js / Scene3D：需要完全不同的验收体系，暂不进入第二轮主线。

## 6. 风险与应对

| 风险 | 影响 | 应对 |
|------|------|------|
| Lottie 实现过度扩张 | 容易陷入格式细节 | 只覆盖当前 `DrawOp` 子集，先做到和 Canvas 输出语义一致 |
| layout 重构破坏现有示例 | 冒泡排序/梯度下降退化 | Phase 5 golden smoke 先落，再做大重构 |
| SpaceAdapter 一步抽太大 | 影响所有 plot 组件 | 先做共享投影函数，再升级成完整 adapter |
| emit 安全边界被误用 | 执行不可信 JS | 保持默认禁用，文档明确“非安全沙箱”；真正开放前做进程隔离 |
| DESIGN.md 误导开发范围 | 第二轮目标膨胀 | 新对话以本文和 `ARCHITECTURE.md` 为短期依据 |

## 7. 第二轮第一批建议任务

建议新对话从下面三个小任务开始，依次完成：

### Task 1: Lottie 接收逐帧 layout 并保留真实 rect 尺寸

**验收：**
- `renderLottie` 接收 `LayoutResult | LayoutResult[]`。
- cell rect 的 `x/y/w/h` 进入关键帧，不再固定 `36x80`。
- 现有 `lottie.test.ts` 更新并通过。

### Task 2: Lottie 输出 text layer

**验收：**
- Array1D 数字文本进入 Lottie。
- Narrator 的 say 文本至少在 keyframe params 或 text layer 中可见。
- bubble-sort 生成的 Lottie layer 摘要测试覆盖文本。

### Task 3: Renderer easing

**验收：**
- Canvas FLIP 使用 easing。
- 测试确认中间帧不是线性位置。
- CLI 默认行为不需要新参数，内部默认即可。

完成这三项后，再进入 layout / SpaceAdapter 重构。

## 8. 新对话启动提示

可在新对话中直接使用：

```text
我们进入 Onda 第二轮开发。请先阅读 ARCHITECTURE.md 和 ROUND2_DEVELOPMENT_PLAN.md，以 ROUND2_DEVELOPMENT_PLAN.md 的 Phase 1 为当前目标。先不要做几何引擎或大规模组件扩张。第一步从 Lottie 后端补齐开始：让 renderLottie 接收逐帧 LayoutResult[]，输出真实 rect 尺寸关键帧，并补充测试。实现前先检查当前 git 状态，避免覆盖未提交改动。
```

