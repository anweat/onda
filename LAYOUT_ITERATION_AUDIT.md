# Onda Layout 迭代审计

> 日期：2026-06-28，2026-06-29 根据 Round4 实现进展校正
> 范围：仅 `packages/layout` 及其上下游（manifest 编译、orchestrator 调用、renderer 布局插值、components `measure`）。几何部分本轮不动，仅在结尾给出一句接驳约束。
> 目的：为"再迭代几轮 layout + 做实验"提供方向、优先级和可执行建议，并坐实实现中的 bug / 不足 / 文档偏差。
> 验证基线：`pnpm test` 15 文件 / 136 用例全绿（2026-06-29 复核）。

---

## 0. 审计方法

- 用 codegraph 定位符号与调用链，对 `layout.ts` / `compiler.ts` / `validation.ts` / `canvas.ts`（插值段）做逐行复核。
- 所有"bug / 不足"条目均给出 `文件:行号` 与可复现路径，未在代码中验证的不写入。
- 与 `IMPLEMENTATION_STATUS_AUDIT.md` 交叉比对，**只记录该文档未点明或点明但需更新的条目**，避免重复。

---

## 1. 现状定性：候选式 solver 已成形，但主路径仍需更多真竞品

`layoutStageSequence` + `buildLayoutProblem` + `generateCandidates` + `scoreCandidate` + `selectBestCandidate` + `placeAnchoredNodes` 的 pipeline 骨架完整，逐帧 `previous` 状态已串联（orchestrator 已切到 `layoutStageSequence`，不再是逐帧独立）。这是相对上一轮审计 §3.1 的实质进步，应记入事实文档。

Round4 后续实现已经补入了 `single-subject-centered`、`subject-with-companion-right/top`、`comparison-column` 等主路径备选，因此"候选选择完全空转"这个判断已经过时。但候选集合仍偏薄，距离通用求解器还很远：

- `generateCandidates` 已能在 single / companion / comparison / multi-subject 场景生成备选，但每类候选仍是少量手写 topology。
- 评分函数 7 项惩罚已经能影响部分复杂场景的最终 rect；但权重仍是经验值，缺少敏感性实验和稳定性说明。
- 主路径仍可能退化为"带权重的 if-else"，Round4 收口时需要复盘候选-评分框架是否值得继续扩。

**结论**：当前 layout 是"候选式规则 solver skeleton"，不是通用约束求解器。后续第一战场不是再堆框架，而是证明候选确实改善复杂场景，或及时回退到更简单的"规则 + measure 协商"模型。

---

## 2. 已坐实的 Bug 与设计缺口

### BUG-1（已修复）：comparison/companion 的 `target` 曾在编译阶段被丢弃

- **当前事实**：`StageNode.target?: string` 已进入 contracts；`compileItem()` 会把 companion/comparison target 写入 StageIR；layout 内部 `TargetGroup` 已按 target 收集 subject、comparison 与 companion。
- **剩余风险**：分组后的布局仍是手写区域切分，复杂多组场景还需要更多 smoke / visual fixture 证明；文档和历史审计必须避免继续把此项描述为未实现。
- **严重度**：已从阻塞降为防回归项。

### BUG-2（已修复第一版）：anchored 放置曾在候选评分之后，评分对 anchored 不可见

- **当前事实**：`scoreCandidate()` 已调用 `placeAnchoredNodes()`，anchored 的越界/overlap/距离惩罚已进入候选评分。
- **剩余风险**：`solveLayoutProblemWithState()` 仍会在选中后重跑 anchored 放置和公共 diagnoser，存在双遍遍历与维护风险；可在后续清理为"评分诊断复用 + 选中后只补必要公共诊断"。

### BUG-3（部分修复）：anchored 逐帧方向翻面 → renderer 插值穿心

- **当前事实**：`LayoutSolveState.anchoredDirections` 已串联上一帧方向，anchored scoring 已有方向粘滞项。
- **剩余风险**：粘滞不能禁止所有翻面；当翻面确实发生时，renderer 仍可能对两个 anchored rect 直接 lerp，造成视觉穿心。下一步应让 renderer 在 anchored 方向变化时 cut/fade，或让 layout 输出 transition hint。
- **严重度**：中-高，仍是观感层风险。

### BUG-4：评分与公共诊断对同一批 diagnoser 双重遍历且部分丢弃

- **位置**：`layout.ts:115-141`（`scoreCandidate` 调 6 个 diagnoser 算 `total`，并存入 `candidate.score.diagnostics`）+ `layout.ts:168-173`（选中后再调一遍同样 6 个 diagnoser 写入公共 `diagnostics`）。
- **事实**：`ScoredLayoutCandidate.score.diagnostics`（评分阶段产出的诊断）最终**未被使用**——`solveLayoutProblemWithState` 只取 `selected.rects`，公共诊断由第二次遍历重算。同一个 `diagnoseComparison` / `diagnoseOverlaps` 等对选中候选跑两遍。
- **后果**：纯冗余计算 + 维护风险（改一处 diagnoser 要记得两处行为是否一致）。`candidate.score.diagnostics` 是死字段。
- **严重度**：低（不影响正确性），但属于明显代码异味，迭代中应顺手清理。
- **修复方向**：评分阶段产出诊断直接复用为选中候选的公共诊断，删掉第二次遍历。

### GAP-1（已部分解决）：comparison 兼容校验的分组前提

- `StageNode.target` 与 `TargetGroup` 已补上分组前提；`diagnoseComparison` 已可基于现有 group 语义输出 consumes/space/数量/尺寸类诊断。
- 剩余问题是诊断粒度与文案仍偏粗，复杂多组 comparison 的兼容性需要更多 fixtures 固化。

### GAP-2：`grid_cell_too_small` / `annotation_far` 是 reserved-but-no-producer

- `contracts/index.ts:276, 264`：`grid_cell_too_small` 标 `🔶 R3 planned: currently no producer`，`annotation_far` 标 `🔶 dormant`。
- 即 schema/类型层面承诺了这些诊断，但 layout 从不产出。`ROUND3_PLAN §9.1` 说 comparison 列宽低于请求尺寸输出 `too_dense`（已实现），但 grid 单元过小没有独立诊断。
- **严重度**：低。建议要么本轮补 `grid_cell_too_small` producer，要么从 contract 降级为"未实现"避免误导。

---

## 3. 文档偏差（需在迭代中同步修正）

### DOC-1：`IMPLEMENTATION_STATUS_AUDIT §3.1` 与现状不符

- 审计写"逐帧 layout 独立计算，缺少候选稳定性"——**已过时**。`layoutStageSequence` 已串联 `previous`，orchestrator 已切换调用。
- 审计写"anchored placement 不是小型求解器，只是单点/简单 fallback"——**已过时**。已实现四方向 + 二级偏移贪心 + 越界/overlap/距离/方向粘滞评分。
- **建议**：审计 §3.1 应更新为"候选骨架 + target 分组 + 多路径备选 + anchored 小型求解已实现；仍缺更强候选覆盖、measure 分配、renderer 翻面过渡"。

### DOC-2：Round4 契约已补 `StageNode.target`，历史 Round3 契约仅作背景

- `ROUND4_LAYOUT_SOLVER_CONTRACT.md` 已定义 `StageNode.target?: string`，且明确不导出 `comparisonGroupId`。
- 历史 Round3 契约不再作为实现依据；后续只需在事实文档中标注其历史性质。

### DOC-3：`DESIGN §3.3` 角色词汇表需标注当前实现边界

- DESIGN 写 `comparison(X)` "与 X 并排同尺寸"；当前 target 已透传且已分组，但"同尺寸/同构"仍是诊断和评分约束，不是强约束求解。
- 应在 DESIGN 状态表或脚注标注"comparison 关联目标已进入 StageIR，但布局仍是候选式近似，不是强约束 solver"。

### DOC-4：`ROUND3_PLAN §7.2` 候选清单与实现现状有差

- PLAN 列首批候选为 `single-subject` / `subject-with-companion` / `comparison-row`（"只生成这三个"），实现里这三个**都生成了但都没有 alternative 竞品**——PLAN 语气暗示会"生成候选并选择"，实际是"生成 1 个候选 + 贴标签"。建议 PLAN 补一句"首批各候选的 alternative 竞品在 Phase 1 仅 multi-subject 路径实现，其余路径待补"。

---

## 4. 迭代方向与建议实现（按优先级）

> 用户计划"再迭代几轮 + 做实验"。下面把方向排成可独立验收的迭代单元，每轮目标单一、可回退。

### 方向 A：让候选"真选择"（最高优先级，对应 §1）

当前主路径只有 1 个候选，评分白跑。迭代目标：给每个主路径至少 1 个**真竞品**，让 `scoreCandidate` 的分数真正决定 rect。

**建议实现**：
- `single-subject`：追加 `single-subject-centered`（居中留白）vs `single-subject-fullbleed`（铺满 contentArea）两个候选，按 measure 的 aspect 与画布 aspect 匹配度选择。实验点：aspect mismatch 时留白 vs 拉伸的视觉取舍。
- `subject-with-companion`：追加"companion 左栏 30%" vs "companion 右栏" vs "companion 顶栏"（窄高画布时）候选。实验点：companion 宽度比例不应硬编码 0.3（`layout.ts:237`），应由 companion 的 `measure` 推。
- `comparison-row`：追加 `comparison-column`（窄高画布更优）候选。这是 `ROUND3_PLAN §7.2` 第二批内容，可提前到本轮。
- **验收**：单测断言"小画布时 comparison-column 击败 comparison-row"，证明选择发生。

**实验价值**：高。这把 layout 从"规则"真正推到"求解器"，且不改外部契约。

### 方向 B：强化 comparison 分组（BUG-1 + GAP-1 已完成第一版）

**建议实现顺序**：
1. 保留 `StageNode.target?: string` 防回归测试。
2. 增加更多 `A + comparison(A) + B + comparison(B)` 的 renderer/example fixtures。
3. 把 per-group 诊断文案拆得更明确：组内 comparison 互兼容、comparison 与 subject 配对兼容分开。
4. 分组后的空间分配从简单 grid/columns 继续演进到 measure-weighted 分配。

**验收**：构造 `A + comparison(A) + B + comparison(B)` manifest，断言 layout 产出两组并排而非四连排；且两组各自做兼容性诊断。

### 方向 C：anchored 逐帧粘滞与 renderer 翻面策略（BUG-3，直接影响观感）

**建议实现**：
- layout 侧方向粘滞已实现；下一步重点是 renderer 侧在方向变化时禁止直接 rect lerp。
- 可选方案：`canMorphLayout()` 检测 anchored 相对目标方向变化后返回 false，走 hard cut；或引入 fade policy。
- **验收**：构造相邻帧锚点翻面的 fixture，断言 renderer 不生成穿过目标中心的插值帧。

**实验价值**：高。这是"看得见的回归"，bubble-sort pointer 抖动可直接肉眼验证。

### 方向 D：清理 anchored 候选评分与最终诊断的双遍逻辑

anchored 已进入候选评分；现在的债务是评分阶段与选中后公共诊断阶段重复执行。可把 `scoreCandidate` 的 selected diagnostics 复用为公共诊断，只在必要时补充选中后状态。

**验收**：保留 anchored 越界候选选择测试，同时断言公共 diagnostics 与 selected score diagnostics 一致。

### 方向 E：companion 宽度由 measure 推（去硬编码）

- `layout.ts:237` `companionW = contentArea.w * 0.3` 硬编码。应改用 companion 的 `measure().w`（含 aspect 约束），与 subject 的 measure 协商分配。
- 这是 `ROUND3_PLAN Phase 2`（measure 进入评分）的延伸，但当前只进了诊断（`diagnoseMeasure`），没进分配。
- **验收**：source-listing 作 companion 时宽度按其内容行数 measure，而非固定 30%。

### 方向 F：清理评分/诊断双重遍历（BUG-4，低风险顺手做）

`scoreCandidate` 产出的 `score.diagnostics` 直接作为选中候选的诊断来源，删除 `solveLayoutProblemWithState` 里的第二次 diagnoser 遍历。注意 anchored 是选中后才放置，anchored 相关诊断仍需在放置后追加。

---

## 5. 推荐迭代节奏

| 轮次 | 主目标 | 对应方向 | 是否动契约 | 风险 |
|------|--------|---------|-----------|------|
| L1 | comparison 分组语义防回归与复杂 fixture | B | 否（target 已落地） | 低 |
| L2 | 候选真选择（主路径竞品） | A | 否 | 低，外部契约不变 |
| L3 | renderer anchored 翻面策略 | C | 否 | 中，影响 example 观感 |
| L4 | measure 进分配 + 清理双重遍历 | E+F | 否 | 低 |

建议 L1 作为防回归和复杂 fixture 补强，不再作为契约改动。L3 是观感收益最明显的，可与 renderer easing / enter-exit 一起排下一轮。

---

## 6. 实验建议（与迭代配合）

用户提到"做实验"，以下实验可在不动主线代码前用 fixture 快速验证假设：

1. **候选权重敏感性实验**：固定 manifest，遍历 `scoreCandidate` 各惩罚权重（`layout.ts:131-137` 的 1000/200/120/90/80/60/40），观察最终候选是否翻转。当前权重"拍脑袋"（`ROUND3_PLAN §15` 自认），实验可给出权重稳定性边界。
2. **anchored 翻面复现实验**：构造锚点在相邻帧上下摆动的 pointer fixture，渲染出帧序列，肉眼确认 BUG-3 穿心，作为 L3 修复前后的对比基线。
3. **comparison 多组布局实验**：构造 `A+cmp(A)+B+cmp(B)` fixture，渲染当前（四连排）vs L1 修复后（两组），验证语义正确性。
4. **measure 覆盖缺口实验**：临时给 `source-listing` / `narrator` 加 `measure()`，观察 layout 选择是否变化——验证"6/8 组件无 measure 导致候选不可区分"这一假设的真实影响。

---

## 7. 几何接驳约束（本轮不动，仅留一句）

后续几何轮若产出 `GeometrySpec`，其渲染出口必须在 layout 不变的前提下接到现有 `DrawOp`。当前 `DrawOp.path` 仅支持 `M/L/Z`（AUDIT §3.5），几何若需 circle/polygon，要么扩展 DrawOp、要么几何自带渲染器——这个决策会在几何轮阻塞 layout 的 `geometry2d` adapter 消费路径。本轮 layout 迭代不触及，但建议方向 D（anchored 下沉进候选）的内部结构按"候选可携带任意子放置结果"设计，为未来 geometry2d 节点的内部取景预留空间。

---

## 8. 完成定义（本轮 layout 迭代收口时）

- [x] BUG-1 已修复且有单测。
- [x] BUG-2 已修复第一版：anchored 已进入候选评分。
- [ ] BUG-3 剩余 renderer 翻面过渡策略。
- [ ] BUG-4 评分/诊断双遍清理。
- [ ] 主路径（single/companion/comparison）至少各自 1 个真竞品候选，`scoreCandidate` 分数能改变最终 rect。
- [x] comparison 支持按 `target` 分组。
- [ ] 多组 comparison 场景需要更多 renderer/example fixture 固化。
- [ ] anchored 小位移方向稳定；翻面时 renderer 不穿心。
- [ ] `pnpm test` 全绿，三个 example smoke 不退化。
- [ ] DOC-1 ~ DOC-4 同步修正（审计 §3.1、契约 `target`、DESIGN 角色表、PLAN 候选现状）。
- [ ] 实验记录（§6）至少留下权重敏感性与 anchored 翻面两组对比数据。
