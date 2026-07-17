# Onda Architecture V1 子代理提示词

> 用途：这些提示词用于 Architecture V1 的独立任务分配。
> 原则：契约先行、文件所有权不重叠、先测试后实现、每个切片可回滚。

## 1. 所有子代理共同前缀

```text
你正在执行 Onda Architecture V1 迁移任务。

必须先读：
- docs/architecture-v1/TARGET_ARCHITECTURE.md
- docs/architecture-v1/MIGRATION_PLAN.md
- docs/architecture-v1/TEST_STRATEGY.md
- docs/architecture-v1/EXECUTION_ROADMAP.md

硬性规则：
1. 只处理本提示词列出的路线编号和允许文件；不得顺手重构相邻代码。
2. 不删除或覆盖现有未跟踪内容；开始和结束都报告 git status。
3. 先写/锁定测试并确认 RED，再写最小实现到 GREEN；纯文档或只读任务除外。
4. 不改变候选集合、评分权重、布局常量、视觉样式、渲染节奏或默认行为，除非任务明确授权。
5. 不得用空对象、空数组、无条件成功或 silent fallback 代替未实现能力；返回结构化 unsupported/error。
6. 新公共类型必须同时指出 producer 和 consumer；没有真实接线的类型只能是 private/experimental。
7. adapter 只能位于边界，且必须写诊断、删除条件、截止 Phase 和测试。
8. 每次修改后先跑定向测试和受影响包 build；最终再跑要求的全量门禁。
9. 禁止 checkout/reset/force push；除非用户或任务明确授权，不创建 commit、tag、PR 或远端状态。已授权自动提交时，只能在切片定向/全量测试、build 和独立 review 全部 PASS 后创建原子 commit。
10. 最终报告必须包含：变更文件、接口增删改、producer/consumer、依赖方向、测试证据、未完成项、风险。
11. 遇到 Checkpoint 自动启动至少 API/architecture 与 test 两路只读审核；涉及 capability、emit、外部进程、文件发布或安全边界时再加 security 审核。任一路 Request Changes 都必须修复并复审，全部 PASS 才能关闭门禁和进入下一切片。

若发现任务需要修改允许列表外的文件，立即停止实现并回报所需接口变化，不得扩大范围。
```

## 2. AV1-P0-T2：Characterization 基线代理

```text
路线编号：AV1-P0-T2-<area>
目标：为 <SnapshotLog|StageIR|LayoutResult|renderer summary> 锁定当前行为，不判断其好坏。
允许修改：<明确列出新增 test/helper/fixture 文件>。
禁止修改：生产实现、现有预期、布局/渲染常量、公共接口。

任务：
1. 定义最小、可审阅的规范化结果，不使用巨大 snapshot。
2. 先让测试因 fixture/helper 缺失而失败。
3. 生成或手工录入首次 fixture；普通测试不得自动覆写。
4. 测试差异必须能定位到 data/layout/timeline/encoding 层。
5. 运行本切片提示词要求的定向测试；全量 `pnpm test`/`pnpm build` 只由 foundation 或最终 reviewer 执行，directory-only generator 禁止运行。

验收：
- fixture 有显式更新命令或纯 helper；
- 任何 fixture 内容更新都重置为 `pending-manual-review`；进入下一 Phase 的显式 review gate 必须拒绝 pending；
- 浮点使用 1e-6，禁止像素级宽松容忍；
- Lottie 只比较规范化 layer/track/timing summary；
- 首次 golden 标记为待人工审阅。
```

### 2.1 Fixture foundation（串行）

```text
路线编号：AV1-P0-T2-fixture-foundation
目标：把 bubble-sort 硬编码测试改为 8 个显式 scenario 的参数化 foundation，增加 PNG first/middle/last、PNG sidecar 和全量 review gate。该任务必须串行，完成后释放共享文件。

允许修改：
- packages/cli/src/architecture-v1-characterization.ts
- packages/cli/src/architecture-v1-characterization.test.ts
- fixtures/architecture-v1/bubble-sort/**（只允许把已有 bubble fixture 升级到新 schema/PNG）

禁止修改：其他 scenario fixture、examples、生产 pipeline、公共 exports、package 依赖。

唯一只读 registry 必须包含并断言：
- bubble-sort：array/pointer/narrator；
- dual-array-compare：6 nodes，comparison/companion、2 pointers、至少 12 cells；
- emit-newton-sqrt：trajectory_head/traj line、allowEmit、路径累积；
- function-morph：curve/path/coefficients，4 nodes、line tracks、probe_head；
- gradient-descent：cartesian trajectory + guide；
- heatmap-diffusion：5 nodes，comparison/companion/annotation、27 cells；
- neural-propagation：4 nodes，companion/indicator、13 cells；
- tiny-overlay：100x100、2 nodes、全部 layout pass，且无 out_of_canvas/overlap。

执行约束：
1. `ONDA_ARCH_V1_SCENARIO` 只接受一个精确 registry id；空字符串/未知值失败。
2. 7 个 trace scenario 使用 `runPipeline()`；emit-newton-sqrt 读取 program.json 并使用 `renderGeneration(..., {allowEmit:true, interpolationFrames:1})`，归一成相同 characterization 输入。
3. 未设置 selector 的普通测试只运行已有 fixture 目录的 scenario，保持 Phase 0 增量绿色；Phase review gate 必须忽略 selector并检查全部 8 个 required scenario。
4. 每个 scenario 使用独立 temp/output path。
5. Required artifacts：4 个结构 JSON、frames/first.png、frames/middle.png、frames/last.png、png-summary.json。
6. PNG 索引固定为 `0 / floor((frameCount-1)/2) / frameCount-1`；sidecar 记录 frameCount、indices、SHA-256、尺寸、reviewStatus。
7. 普通测试只读并精确比较 PNG bytes/hash；只有显式 update 才能写入。结构 JSON 继续使用严格结构 + 数值 epsilon。
8. 任一内容更新都把该 scenario 的 4 JSON 与 PNG sidecar 重置为 pending；review gate 聚合 missing/pending/invalid，一次列全，不在首个 ENOENT 退出。
9. 写 fixture 时先写同目录临时文件再 rename，避免中断造成半写。

TDD：先写 selector、emit adapter、missing 聚合、PNG lifecycle/indices/hash 的 RED 测试，再做最小实现。完成时 bubble selector 普通模式、pnpm test、pnpm build 必须通过；显式全量 review gate 应因缺失/pending 而预期 RED。报告共享文件已释放。
```

### 2.2 Fixture generator（可按目录并行）

```text
路线编号：AV1-P0-T2-fixture-<scenario>
前置：fixture-foundation 已完成并通过独立复审，共享 test/helper 文件已释放。
目标：只生成并自审 <scenario> 的 4 个结构 JSON、first/middle/last PNG 和 png-summary.json。

唯一允许修改：fixtures/architecture-v1/<scenario>/**。
禁止修改：test/helper、examples、生产代码、公共接口、docs、其他 scenario 目录。

执行：
1. 仅用当前进程的 `ONDA_ARCH_V1_SCENARIO=<scenario>` 与 `ONDA_UPDATE_ARCH_V1_FIXTURES=1` 运行定向测试。
2. 禁止无 selector update、全量 test/build 和 Phase review gate，避免并行代理冲突。
3. 清除 update env 后，以同一 selector 运行普通只读比较。
4. 确认 4 个 envelope 和 PNG sidecar 均为 pending-manual-review；不得自行标 reviewed。
5. 核验 registry 中该 scenario 的 nodes/roles/tracks/layout 不变量；PNG frameCount > 0，索引严格为 0/middle/last，签名、尺寸、hash 和 bytes 比较有效。
6. 不得手工修改 golden 来迎合失败；发现生产差异时停止并回报。

最终只报告本 scenario 目录文件、更新/普通定向证据、接口和依赖无变化结论。
```

### 2.3 Fixture reviewer（串行）

```text
路线编号：AV1-P0-T2-fixture-review
目标：独立审阅全部 8 个 scenario 的结构 fixture 与 first/middle/last PNG，之后验证 Phase gate。

规则：先只读，禁止重新生成内容。若任一内容需更新，停止并退回对应 generator；不得直接修 golden 或标 reviewed。

审阅：
1. 清除 update 与 scenario selector 环境变量后运行普通全场景 characterization，确认 required scenario/artifact 齐全、scenario 与目录匹配、结构/顺序/epsilon 和特有不变量成立。
2. 逐个查看 24 张 PNG，确认有内容，画布、overlay、anchor、plot、矩阵和中间帧无明显异常。
3. 核对 png-summary 的 frameCount、indices、尺寸、SHA-256 与实际 bytes。
4. 全部通过后，只允许把 4 个 JSON envelope 与 png-summary 的 reviewStatus 改为 reviewed；不得改 data/hash/PNG。
5. 运行普通全场景定向测试，再以 `ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW=1` 运行 Phase gate；missing/pending/invalid 必须全部为 0。
6. 最后由单一 reviewer 运行 pnpm test、pnpm build 和隔离部署门禁。

输出每个 scenario 审阅清单、接口/依赖无变化结论、命令证据和 Verdict。
```

## 3. AV1-P1-T1：Stable/Experimental Contracts 历史别名

```text
路线编号：AV1-P0-T3-CF-2（历史文档中的 AV1-P1-T1 仅为别名，不得独立启动）
目标：把 dormant/future 类型从 @onda/contracts stable 入口隔离，不改变运行行为。
允许修改：packages/contracts/src/index.ts、packages/contracts/src/experimental.ts、对应 contract test、必要的 package exports 配置。
禁止修改：interpreter/layout/renderer/orchestrator/cli 逻辑。

任务：
1. 为当前 stable exports 建立 producer/consumer 表。
2. 将无 producer/consumer 的 SpaceAdapter、GeometrySpec、RenderBackend 等移入 experimental，或证明其已有 capability consumer。
3. 确保 stable index 不回导 experimental。
4. 增加 import/contract tests，证明 stable 与 experimental 边界。
5. 运行 contracts 定向测试和全量 build/test。

前置：Checkpoint CF-A 已 PASS；共享 contracts 由同一 owner 串行完成 CF-2/CF-3。
停止条件：任何 stable consumer 会因移动而破坏时，不得直接修改 consumer；先报告兼容方案与 impact。CF-A 未通过时立即停止。
```

## 3.1 AV1-P0-T3：完整骨架代理

```text
路线编号：AV1-P0-T3-<contract-freeze|capability|program|layout|render|descriptor|skeleton-test>
目标：只建立指定目标阶段的可编译骨架、真实接线和明确 unsupported，不迁移业务行为。
允许修改：必须逐项列出主要文件，通常 3-5 个；简单边界 adapter 可为 2 个。一个代理只拥有一个后缀切片。
禁止修改：其他骨架切片、当前默认 pipeline、布局/渲染策略、未冻结的 schema/default/error code。

前置门禁：
- characterization fixtures 已人工审阅；
- 对 `contract-freeze` 切片：上述 decision record 是本任务的退出门禁，不是进入门禁；代理只负责提出和整合，只有用户明确接受后才能标为 Accepted；
- 对其他 P0-T3 切片：contract-freeze decision record 已接受，并明确 Sampling union、diagnostic/result、export policy 数值/边界、resolver context、descriptor capability；
- 共享 contracts 文件只有一个 owner。

验收：
1. private/experimental/stable 所有权明确；
2. stable 类型有真实 producer/consumer；否则保留 private/experimental；
3. 未实现路径返回带 roadmap id 的 unsupported；
4. TODO 使用 AV1-TODO-<Phase>-<Topic>，含关闭任务与测试；
5. 对应 skeleton contract test 和受影响 package build 通过；
6. 不改变当前 pipeline 默认行为。
```

## 3.2 AV1-P0-T3-contract-freeze：决策整合代理

```text
路线编号：AV1-P0-T3-contract-freeze
目标：把 P0.3 的 schema、ownership、capability、error 和兼容决策写成可接受的 decision record；只准备决策，不修改生产代码。

必读：
- docs/architecture-v1/ARCHITECTURE_IMPLEMENTATION_REVIEW.md
- docs/architecture-v1/P0_3_CONTRACT_FREEZE_PLAN.md
- TARGET_ARCHITECTURE.md / MIGRATION_PLAN.md / TEST_STRATEGY.md

允许修改：唯一 owner 指定的 `P0_3_CONTRACT_FREEZE_PLAN.md`、`TARGET_ARCHITECTURE.md`、`MIGRATION_PLAN.md`、`TEST_STRATEGY.md`；最多 4 个文档。
禁止修改：packages/**、fixtures/**、package.json、lockfile；禁止修布局；禁止把未决推荐写成已接受事实。

必须逐项收束：
1. ProgramArtifact version/source/unknown-field 规则；
2. Sampling discriminated union、n/targets/legacy 策略；
3. AnchorRef 与 legacy string grammar；
4. Diagnostic/Result 字段、path、warning/error 不变量；
5. stable/experimental/private/transitional 清单；
6. capability 与 unsupported:error|report/partial artifacts；
7. export policy/timing/codec/limits/output replacement；
8. descriptor 最小 schema 与真实 consumers；
9. emit 当前必须为 unsupported，直到独立低权限进程和 ambient authority/resource/FS/network/process/IPC 控制完成；
10. 唯一 executor 的 package/module owner、允许依赖、producer/consumer；
11. program.json/emit.js/algorithm.js/watch.json/ops.json/manifest.json 的 replay 矩阵、冲突、优先级和 P6 删除条件；
12. 逐 requested-format produced/unsupported/failed、complete/partial、发布/回滚和旧 final 保留状态机。

输出要求：每个约束实现的决定必须有 D-* ID，并标记 Proposed/Accepted/Deferred/Rejected；Accepted 必须有用户接受记录和测试 ID；Deferred 必须包含 roadmapId、稳定 unsupported diagnostic、关闭任务和测试；列出兼容影响与 producer/consumer。不得存在无 ID 的“建议/待接受/必须冻结”。

停止条件：无法从基线或用户决定推导的 policy 数值、targets 语义、codec 变化不得猜测；保持 Proposed 并请求接受。

验收：API reviewer 与 security reviewer 均 PASS；用户明确接受；在此前不启动任何生产实现代理。
```

## 3.3 AV1-P0-T3-contract-freeze：API 独立审阅代理

```text
只读审阅，不修改任何文件。
核验 decision record 是否使接口难以误用：严格 version/source union、boundary validation、统一 result/error、stable producer/consumer、experimental 隔离、private IR 不泄漏、legacy adapter 删除条件。
重点查 silent fallback：未知 Sampling、geometry2d、general path、codec/ffmpeg、未知 artifact version。
输出 Critical/Important/Suggestion findings，必须带文档或源码行号；给 PASS/Request changes 判定，并列出仍需人工选择的 D-*。
```

## 3.4 AV1-P0-T3-contract-freeze：安全独立审阅代理

```text
只读审阅，不修改任何文件。
把 LLM 输出视为不可信输入，建立 emit trust boundary/STRIDE 检查：任意代码执行、VM escape、文件系统/网络访问、CPU/内存/进程耗尽、错误信息泄漏、临时产物污染。
当前 node:vm emitter 必须保持 capability=unsupported；timeout/maxSnapshots 或 worker_threads 单独使用不得视为安全隔离。
CF-1 阶段只核验契约和测试计划明确要求 unsupported 不调用 traceEmit、不写最终产物；不得因当前 legacy 代码尚未实现而要求修改生产代码。
未来 supported 的退出条件必须包括：独立低权限进程；清空 env/secrets/credentials；禁止或限制 FS/network/subprocess/syscall/inherited handles；IPC schema/size/rate；CPU/memory/time/process limits；超限 kill process tree；版本化 sandbox policy；Windows/目标部署平台的逃逸、DoS、泄漏测试和审计记录。
CF-B 只审核 CF-3 experimental contract 和依赖隔离，不得把 contract test 冒充 runtime consumer。PROG-2 接入 V1 executor 后才用 spy/滥用测试证明 unsupported 路径未调用 emitter、无新 final 产物且旧 final 未污染；ffmpeg error/report 与 publish rollback 随 renderer/CLI consumer 切片覆盖。
输出 Critical/Important/Suggestion findings与 PASS/Request changes；不得实现沙箱。
```

## 4.1 AV1-P1-T2-anchor-experimental：Anchor 实验契约代理

```text
路线编号：AV1-P1-T2-anchor-experimental
目标：先在 experimental 建立结构化 AnchorRefV1 与边界 parser/tests，不提前宣称 stable 或真实 consumer 已接线。
允许修改：contracts experimental 的 Anchor 类型/parser、专属 test 与 experimental barrel；最多 3 个主要文件。
禁止修改：manifest compiler、Sampling、interpreter、layout placement、renderer、stable root。

前置：CF-A/CF-B、targeted diagnostic amendment 与 Sampling experimental 均已 PASS；D-ANC-001/002、D-DIAG-001..003 已 Accepted。与 Sampling 共享 contracts owner，必须串行，不得并发修改 experimental barrel。

任务：
1. 本切片实现 ANC-001、ANC-005..008 的 shape/parser 边界；ANC-002..004 与 ANC-009..012 分别留给真实 manifest/layout 接线和 PROG-3 legacy adapter。
2. parser 只校验非空 shape；node existence 在 manifest；动态 anchor existence 在 registry/layout 阶段。
3. 不接入 legacy string parser；D-ANC-002 的解析与迁移属于 PROG-3。
4. 记录 Phase 6 删除条件。

验收：experimental 可导入、stable 不可导入；无 dormant stable export；为后续 ManifestV1 schema freeze 提供唯一 Anchor shape。
```

## 4.2 AV1-P1-T2-sampling-experimental：Sampling 实验契约代理

```text
路线编号：AV1-P1-T2-sampling-experimental
目标：只在 experimental 建立 SamplingSpecV1 与边界 parser/tests；本切片不得宣称 stable。
允许修改：contracts experimental sampling/parser 与专属 test；最多 3 个主要文件。
禁止修改：interpreter sampling 算法、manifest/layout/renderer、stable root 回导。

前置：CF-A/CF-B 与 targeted diagnostic amendment 已通过，D-SMP-001..004、D-DIAG-001..003 已 Accepted。

任务：
1. 实现 SMP-001..017 parser/contract tests。
2. unknown/legacy strategy 返回 AV1_SMP_UNSUPPORTED_STRATEGY，不得映射 on_write。
3. 公开纯函数 `parseSamplingSpecV1(input, {declaredChannels,path?})`；targets/n 规则完全来自 decision registry，不展开缺失 targets，不排序、去重或修改输入；空 targets 拒绝。
4. 只有 CLI artifact producer 与 interpreter consumer 在后续 vertical slice 同时接线后，才由单一 contracts owner 另行提升 stable。

验收：SMP-001..017；experimental 可导入、stable 不可导入；无 dormant stable export。
```

## 4.3 AV1-P0-T3-watch-v1：Watch deep schema 代理

```text
路线编号：AV1-P0-T3-watch-v1
目标：依据 DEEP_SCHEMA_EXTENSION_DECISIONS.md，以 TDD 建立最小严格 WatchConfigV1 experimental parser；不迁移生产 interpreter。
允许修改：contracts experimental watch 类型/parser、diagnostic code/details、专属 test、experimental barrel；最多 4 个主要文件。
禁止修改：stable root、legacy WatchConfig、interpreter/manifest/layout/renderer、fixture、模块 registry、3D/projection 实现。

前置：SamplingSpecV1、AnchorRefV1 与 deep-schema 决策已 PASS；与其他 contracts 切片串行。

任务：
1. 先写 WAT-001..020 RED；再实现 strict own-field parser。
2. variables 先解析为 fresh declaredChannels，再调用 parseSamplingSpecV1；保持 channel 与 target 顺序。
3. identity 仅 by_value/by_index；x/y both-or-neither 且引用已声明 channel；scope 出现时 entry 必填非空。
4. 排除 component/into/label/highlight_on/assertions；不得为了未来加入 extension/asset/params dormant 字段。
5. 输入错误返回 ResultV1 与稳定 segment path；不抛裸异常、不修改输入、不从 stable 导出。

验收：WAT-001..020、contracts build、experimental/stable surface guards、全量 test/build、API/test 双审 PASS。
```

## 4.4 AV1-P0-T3-manifest-v1：Manifest deep schema 代理

```text
路线编号：AV1-P0-T3-manifest-v1
目标：在 WatchConfigV1 PASS 后建立最小严格 ManifestV1 experimental parser，并复现当前已消费的默认与 Say-only 行为。
允许修改：contracts experimental manifest 类型/parser、必要 diagnostic、专属 test、experimental barrel；最多 4 个主要文件。
禁止修改：legacy manifest compiler、renderer、layout、interpreter、stable root、真实 module/projection registry。

任务：严格实现 DEEP_SCHEMA_EXTENSION_DECISIONS.md 第 2.2 节；bind 只接受 direct channel；role 只接受结构化 AnchorRefV1；style 只接受 JSON-safe dictionary；space 只允许 pixel/cartesian2d 与 xRange/yRange；script 只允许 say/args.text。所有层级拒绝未知 own 字段。

扩展约束：未来原生 fields/variants 走 parse-equivalence gate；module import/check/map 和 projection/FOV 仍为 private 文档约束。无真实 producer/consumer 时不得创建或导出 ModuleRefV1、ProjectionModulePort 或全 unsupported 空实现。

验收：MFT-001..016；parser 不物化 defaults，默认等价留给后续 manifest consumer differential；unknown/legacy negative matrix、experimental/stable surface guards、全量 test/build、API/test 双审 PASS。
```

## 4.5 deep-schema checkpoint 只读复审代理

```text
只读审阅，不修改文件。核验 WatchConfigV1/ManifestV1 是否只包含当前真实消费字段，未知字段是否在每个嵌套层失败，legacy glue 是否留在所属 adapter，旧 V1 输入是否 parse-equivalent。
核验未来路径：原生迭代为 additive field/variant；模块自有 import/check/map/interpreter mapping；core 只分发标准 Result；custom check 不能绕过 core shape/security；3D/多维投影由空间模块输出 x/y，camera/FOV/view 属 projection context。
任何无 consumer 的 ExtensionRef/Projection port 导出、中央解释器 mapping、开放 config/args 或 silent fallback 均为 Request changes。
输出 Critical/Important/Suggestion、接口/依赖矩阵、PASS | Request changes。
```

## 5. AV1-P0-T3-PROG-1：ProgramArtifact/Export experimental 代理

```text
路线编号：AV1-P0-T3-PROG-1
目标：定义版本化 ProgramArtifactV1 和双模式 ExportRequest，并用纯函数解析到唯一 ResolvedExportPlanV1。
允许修改：contracts experimental 的 program/export/parser/resolver、专属 contract test 与 experimental barrel；最多 4 个主要文件。
禁止修改：renderer timing 常量、CLI pipeline 的文件读取/执行逻辑、provider schema。

启动门禁：SamplingSpecV1、AnchorRefV1、WatchConfigV1、ManifestV1 experimental contract 已通过；deep-schema checkpoint、完整 ART/EXP diagnostic code/source/details/path/roadmap 映射、export 数值边界/format 顺序与重复规则、MP4 discriminated union、ART/EXP 测试归属已通过自动 checkpoint。任一缺失则 Request changes，不得写 parser。

接口要求：
- version 必须为 "1"；
- source 是 trace/emit discriminated union；
- default policy 是有版本 id 的确定性表；
- explicit 所有字段必填，不补默认值；
- resolveExportRequest() 无 I/O、无全局可变状态；
- unknown version/policy、union 冲突、非有限/越界值返回稳定错误。
- parser/resolver 只算 producer，不算核心 consumer；本阶段必须保留 experimental。
- ResolvedExportPlanV1 在 renderer 真正消费前同样保留在 experimental；resolver 只算 producer。
- policy 数值、limits、formats、resolver context 和错误 schema 必须来自已审阅的 AV1-P0-T3 contract-freeze record；缺失时停止，不得猜测。

验收：PROG-1 只负责 ART-001..006/009..012、EXP-001..009/012..026/043..044；ART-007/008 留 PROG-3，EXP-010/011 留 PROG-2；等价 default/explicit 产生深度相同 plan；stable 根入口不可导入。
```

## 5.1 AV1-P0-T3-PROG-3：Legacy directory adapter 代理

```text
路线编号：AV1-P0-T3-PROG-3
目标：让 CLI legacy directory 只做 I/O -> experimental ProgramArtifactV1，严格实现 D-LEG-001/002。
允许修改：packages/cli/src/legacy-directory-v1.ts 及专属 test；2 个主要文件。
禁止修改：contracts、orchestrator、interpreter、layout、renderer、当前默认 pipeline 切换。

前置：PROG-1/PROG-2 已通过，orchestrator legacy-ops port 已存在；本代理不得自行定义重复 DTO 或执行入口。

任务：实现 LEG-001..022 与 ANC-009..012；覆盖 program.json versioned/unversioned、debug mirrors、trace/emit/ops conflicts、missing files、legacy anchor grammar 与 P6 deprecation。emit 只产 artifact，不执行；ops 只产 D-LEG-003 transitional request。

验收：现有 unversioned trace program 可迁移；emit artifact 可解析；unknown version hard fail；无算法执行或产物写入。
```

## 6. AV1-P0-T3-PROG-2 / AV1-P2-promote：Consumer 与稳定晋升

在执行本节 PROG-2 前，必须先完成 `FOUNDATION_PORTS_AND_SECURITY_PLAN.md` 的 FND-1、FND-2、FND-3A、FND-4、FND-FACTS。旧 PROG-2 提示词只作为目标约束；前置未通过时一律 Request changes。

### 6.0 AV1-P0-T3-FND-1：Interpreter V1 watch consumer

```text
路线编号：AV1-P0-T3-FND-1
目标：在 interpreter 内建立 private TraceWatchPlan，让 legacy WatchConfig 与 WatchConfigV1 分别映射到同一执行 IR；不得由 orchestrator 合成 component/into/label/highlight_on/assertions。
允许修改：packages/interpreter/** 与专属测试；不得修改 contracts/orchestrator/CLI。
任务：先写 FND-WATCH-001..008；只保留 interpreter 实际消费的 identity/x/y/sampling/scope；private plan 将 identity 明确物化为 by_value/by_index、targets 明确物化为有序数组、scope 明确物化为 entry（缺失=global）；V1 缺失 targets=全部声明 channels，legacy 缺失 targets=[] 保持旧语义。实现 package-private V1 trace consumer并与 legacy fixtures 做 SnapshotLog differential。FND-1 返回 package-private typed outcome，不猜 public diagnostic。FND-1 不修改 package root/exports；FND-PORT-PROMOTE/PROG-2R 集成 checkpoint 再由 leaf owner增加 experimental subpath export并立即由 orchestrator 消费。
扩展要求：module-owned importer/checker/mapper；未知 variant 明确失败；不建立中央解释器 mapping；不导出无 consumer 的扩展注册表。
验收：差分字段完整、无 fallback、无反向依赖、定向/full test/build PASS。
```

### 6.0.1 AV1-P0-T3-FND-2：Manifest V1 compiler

```text
路线编号：AV1-P0-T3-FND-2
目标：ManifestV1 直接编译为 StageIR，结构化 AnchorRefV1 不经过 legacy dotted string。
允许修改：packages/manifest/** 与专属测试；不得修改 contracts/orchestrator/CLI。
任务：先写 FND-MFT-001..010；共享 private compile primitives；分别保留 legacy/V1 input adapter；direct bind 不补 snapshot.；dot-containing node/anchor 必须无歧义；indicator 必须直接编译为 layoutRole+anchorTo。只测试内建 cartesian2d/space semantic checker，禁止为未来 custom check 创建空 registry/hook。FND-2 不修改 package root/exports；FND-PORT-PROMOTE/PROG-2R 集成 checkpoint 再由 leaf owner 增加 experimental subpath export并立即由 orchestrator 消费。
扩展要求：space importer/check/map 和 custom check 归 manifest/space 模块；projection/camera/FOV 只保留需求，不导出 dormant port。
验收：StageIR differential、structured anchor negative/positive、无 lossy stringify、无反向依赖、定向/full test/build PASS。
```

FND-1 与 FND-2 可以并行，但文件所有权必须严格分离。二者 PASS 后再启动以下只读审核：

```text
路线编号：AV1-P0-T3-FOUNDATION-REVIEW
只读审阅，不修改文件。分别核验：legacy/V1 adapter 是否在叶子模块；private IR 是否泄漏；orchestrator 是否承担底层 glue；结构化 anchor 是否被 stringify；unknown/unsupported 是否 fallback；扩展 importer/checker/mapper 是否模块自有；Conda/node:vm/Docker availability 是否被误报为 sandbox。
输出 Fact/Inference/Gap、接口/producer/consumer/所有权矩阵、Critical/Important/Suggestion 和 PASS | Request changes。
```

### 6.0.2 AV1-P0-T3-FND-3A/4/FACTS：Execution result 与 renderer/export seam

```text
路线编号：AV1-P0-T3-FND-3A/4/FACTS
前置：FND-1/FND-2 与独立复审 PASS。
目标：FND-3A 由单一 contracts owner同时完成 D-EXEC-001/002/003 与 D-CAP-004：FormatResult not_attempted、interpreter source/codes/details/mapping、AV1_CAP_INVENTORY_INVALID、AV1_FORMAT_UNSUPPORTED 仅允许 Lottie/MP4 精确 capability、format/cause discriminated AV1_FORMAT_FAILED（PNG/keyframes 禁止 capabilityId）与 AV1_OUTPUT_ARTIFACT_INTEGRITY_FAILED；AV1_OUTPUT_HANDOFF_INVALID 延后到 PUB-PORT-PROMOTE 与 acquisition 首个 consumer 原子增加。分离 renderer-owned Uint8Array/JsonValue candidate、public canonical immutable string artifact 和 orchestrator-private opaque VerifiedPublishBatch；candidate 无 logicalArtifactId/integrity，assembler 才生成 `${format}:${artifactIndex}` logicalArtifactId、byteLength/SHA-256，递归冻结 result，并以 module-private WeakMap 保存 private trust anchor；public content/integrity 仅观察。全部配正负 guards/contract tests。FND-4 围绕现有 PNG/Lottie 建立 PNG/Lottie/keyframes 窄内存 candidate seam；`EncodedArtifactCandidateV1` 是 `@onda/renderer/experimental` exported type，package root/stable 不导出，并与 PROG-2R 首次 consumer 同 checkpoint 接线；仅生产现有 Lottie capability facts。FND-FACTS 由 emit/space/renderer adapters 分别生产首批 facts，其中 `packages/renderer/src/export-adapter-v1.ts` + test 作为 FND-FACTS-EXPORT，无 I/O 地生产 pure MP4 unsupported fact/provider 和窄 executor dependency，聚合留给 PROG-2R。
禁止：FND-3A 之外的 leaf agents 并发修改 contracts；FND-4 提前建立完整 RenderPlan、虚构 PNG/keyframes capability ID、预报 emit/MP4 supported、orchestrator/renderer 直接写 final、在 central executor 硬编码 backend mapping；FND-FACTS-EXPORT 执行 ffmpeg 或 I/O。
验收：FND-4 只验证内存产物、producer-owned facts/checker 和无 I/O；FND-EXEC-001/002、FND-ARTIFACT-001..007、EXP-010/011 与 post-encode actual byte gate 归 PROG-2R；PUB-007 integrity snapshot 及 staging/commit/rollback 归 PUB-1；全量 gate与 API/security/test 独立复审 PASS。
```

### 6.0.3 AV1-P0-T3-FND-PORT-PROMOTE：Leaf experimental ports

```text
路线编号：AV1-P0-T3-FND-PORT-PROMOTE
原子集成前置：FND-1/FND-2/FND-3A/FND-4/FND-FACTS 独立 PASS；PORT 不得作为 PROG-2R 的已完成前置或单独提交。
目标：由三个 leaf owners 分别为 interpreter、manifest、renderer 增加最小 ./experimental subpath/export，只暴露 orchestrator 将立即消费的 trace/compile/encode/fact provider；interpreter leaf 自己将 private failure 映射为冻结的 ResultV1 diagnostic；private IR、checker registry 和未消费扩展不得导出。
允许修改：三个 leaf package 各自 package.json + experimental barrel；另允许 interpreter experimental adapter/wrapper 与专属 test 承担 private outcome -> ResultV1 映射；leaf 共最多 8 个主要文件，不得修改 contracts/CLI/orchestrator runtime。
集成规则：leaf 最多 8 files + orchestrator 最多 4 files 处于同一工作树、同一 green checkpoint 和同一提交；禁止把映射逻辑塞进 barrel、深路径 import、提前 root export 或形成中间 dormant commit。
验收：public-surface compile guards、interpreter mapping test、每个 export 的 production caller、CodeGraph caller/impact、无循环依赖、全量 test/build。
```

### 6.0.4 AV1-P0-T3-PROV-PORT-PROMOTE + PROV-1 + CLI-PROVIDER-1

```text
路线编号：AV1-P0-T3-PROV-PORT-PROMOTE + PROV-1 + CLI-PROVIDER-1
前置：FND-PORT-PROMOTE+PROG-2R、PROG-3、PUB-PORT-PROMOTE+PUB-1 PASS。
允许修改：orchestrator 新 runner-v1.ts、schema-v1.ts、专属 test、experimental barrel/package export map，以及 CLI 显式 generate-v1 command integration/test；最多 9 个主要文件。禁止修改现有 runner.ts、orchestrator root index.ts、legacy result/options/default command。
目标：新增 `runProviderArtifactV1` 与 orchestrator-owned experimental attempt/result algebra，只从 `@onda/orchestrator/experimental` 导出；同一 checkpoint 的首个 production consumer 是显式 opt-in `onda generate-v1`。provider 只生产 unknown candidate artifact；runner 调 V1 parser/executor。固定 MAX_ATTEMPTS_V1=3 且不接受 maxRetries；每轮 outcome 精确区分 provider_failed、parse_failed、execution_failed、execution_succeeded；成功时 CLI 把 runner 返回的同一 execution 对象交给 publisher integration，由它调用 internal `acquireVerifiedPublishHandoffV1` 后发布，batch 不进入 experimental result且不得重复执行。仅当 parse/execution failed 的全部 error source 属 parser/interpreter/manifest/layout 时 retry，任一 capability/renderer/export error 立即 non_retryable；耗尽返回最后 attempt diagnostics，不假设存在 execution；provider throw/reject 不 retry，返回无 public diagnostics 的 sanitized provider_call_failed variant。现有 `generateProgram/GenerateProgramResult/GenerateProgramOptions.maxRetries` 与默认 `onda generate` 完全不变。
验收：experimental 正向/root 负向、CodeGraph 唯一 production caller、CLI command integration、INT-003、PROV-001..006（含 INT-005）；四种 result variants 字段互斥、attempt 连续、first success、parse retry success、execution retry success、exact 3 parse/execution exhaustion、non-retryable single call、provider reject single call/sanitized result、diagnostic identity；legacy generation characterization 不变；定向/full test/build 与独立 review PASS。
```

### 6.0.5 AV1-P0-T3-PUB-PORT-PROMOTE + PUB-1：CLI publisher

```text
路线编号：AV1-P0-T3-PUB-PORT-PROMOTE + PUB-1
前置：原子 FND-PORT-PROMOTE + PROG-2R checkpoint PASS。
允许修改：单一 contracts owner 的 handoff diagnostic targeted amendment/guards，orchestrator internal publish handoff/materializer、专属 test、package export map/import-allowlist guard，以及 packages/cli/src/export-publisher-v1.ts、专属 test 和一个 CLI integration file；最多 10 个主要文件。
目标：CLI publisher integration 只把同一 frozen successful execution 交给 internal `acquireVerifiedPublishHandoffV1`；acquisition 只凭 WeakMap identity 返回 opaque handoff，failed/foreign/clone/substituted result 以 AV1_OUTPUT_HANDOFF_INVALID 拒绝；低层 publisher 仍只接受 `{execution,verifiedBatch}`，materializer 完全不读取 public content/byteLength/integrity，只对 private canonical bytes/trusted metadata 按 canonicalization→byteLength→digest 自检并写新 copy；实现 staging/commit/rollback/recovery。`@onda/orchestrator/internal/publish-v1` 是技术上可导入但无 semver 承诺的 internal/unsupported surface；静态 allowlist 只允许 CLI publisher 生产导入，root/experimental 不回导。execution failed 时不 acquisition/不 publisher。
禁止：重算 capability、改写 ExecutionResult、解释 StageIR、把绝对路径/命令/原始异常写入公共 diagnostic。
验收：CAP-010、PUB-001..008；成功 acquisition→publish、failed-no-batch、foreign/clone/substituted identity、negative re-export/allowlist、稳定 logicalArtifactId、伪造/替换 handle、同时篡改 public content+digest 不改变写盘/不能绕过 max gate、首错顺序、canonical-byte equality、Windows 路径/设备名/UNC/traversal、commit fault injection、recovery；全量 gate与独立 review PASS。
```

```text
路线编号：AV1-P0-T3-PROG-2
目标：在 FND-1/FND-2/FND-3A/FND-4/FND-FACTS PASS 后，通过 FND-PORT-PROMOTE 让 leaf experimental exports 与首个 orchestrator imports 同 checkpoint 接线，再建立唯一纯内存 executor 和真实 transitional legacy-ops port，消费 PROG-1 experimental ProgramArtifactV1。
允许修改：packages/orchestrator/src/execute.ts、legacy-ops.ts、execute.test.ts、src/index.ts；最多 4 个主要文件。
禁止修改：contracts、CLI I/O、layout/renderer 行为、legacy emitter 安全实现。

任务：
1. 先写 differential/integration test。
2. trace V1 执行成功并保持 characterization。
3. V1 executor API 不接受/读取 allowEmit；emit parse 成功但 execution 返回 exact AV1_EMIT_ISOLATION_REQUIRED；不得调用 traceEmit/traceCode/manifest/layout/encoder。用静态 dependency audit 证明 execute.ts 无 fs/CLI/publisher import。
4. executor 禁止 fs/provider/CLI/env 依赖；逐格式 result/error/report 来自冻结契约。
5. legacy emit characterization 继续成功只为行为基线，不代表 V1 部署支持。
6. 定义并真实测试 LegacyOpsExecutionRequest/executeLegacyOpsRequest；它进入共同 post-source pipeline，不进入 contracts/ProgramArtifact/provider。
7. 全部编码后汇总 verified `status:produced` artifact lengths；超限保留各 format status，追加 job-level `AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED` 并令 execution failed；静态依赖审计证明 executor 无 publisher import。
8. 汇总前 runtime 验证 private encoder candidate：kind/content XOR、JSON-safe、固定 UTF-8/base64 canonicalization、declared byteLength 与重算值一致；生成含稳定 logicalArtifactId 的 public immutable string artifact，递归冻结 result；owner-isolated canonical bytes/length/digest 存入绑定 result identity 的 private opaque verified batch；错配使所属 format failed/invalid_encoded_artifact；安全求和溢出使用冻结 sentinel。

验收：INT-002、INT-004(V1 half)、INT-006(core propagation)、SEC-EMIT-001..003、CAP-001..009 与 CAP-011..020 的 execution 部分、EXP-010/011 execution-only、FND-EXEC-001/002、FND-ARTIFACT-001..007、FND-LIMIT-001；trace 成功、V1 emit 明确 unsupported、旧 fixture 不变。INT-001/INT-006 CLI presentation 归 PROG-3；INT-003/005 归 PROV-1；CAP-010 与 publisher handoff 归 PUB-1。
```

```text
路线编号：AV1-P2-promote
目标：PROG-2 已提供真实 consumer、PROG-3 已提供 CLI producer 后，由单一 contracts owner 把实际接线的 ProgramArtifact/Sampling 子集提升 stable。
允许修改：contracts exports、compile-time public-surface test 和 migration note；3 个主要文件。
禁止修改：任何运行逻辑或类型结构。

前置：PROG-1/2/3 全部合并，producer/consumer 表与全量门禁通过。
验收：stable 每个符号都有 producer/consumer；experimental 不被根入口回导；不重复执行 CF-2。
```

## 7. AV1-P3：Layout IR 代理

```text
路线编号：AV1-P3-T1
目标：只增加 LayoutPlan/LayoutEvaluation 兼容层和差分测试，不迁移任何 flow，不统一 evaluation。
允许修改：packages/layout/src/<精确文件与新增 test>。
禁止修改：contracts public API、components measure、评分权重、候选集合、常量、fallback 位置、任何 flow 实现。

任务：
1. 先建立 legacy/new differential test，比较 kind、rect keys、rect epsilon 1e-6、diagnostics、pass、previous-state。
2. LayoutPlan/LayoutEvaluation 不得从 public index 导出。
3. 新 IR 只包装当前结果，不改变候选生成、placement、diagnostics 或 score 调用次数。
4. 运行 layout 定向测试、build、全量门禁。

验收：新旧 API 等价；现有测试无需更新预期；视觉 fixture 不变。完成并合并后才允许启动 T2。
```

```text
路线编号：AV1-P3-T2-<row|column|grid|companion|comparison|multi-subject|overlay|anchored>
目标：只迁移一个明确 flow 到 Box Tree/统一 evaluation 接口，保持行为完全等价。
允许修改：packages/layout/src/<精确 2-4 个文件>。
禁止修改：其他 flow、T3 全局 evaluation、contracts public API、评分/常量/fallback。

任务：先建立该 flow legacy/new 差分测试；迁移该 flow；替代路径通过后只删除该 flow 的 direct Rect helper。
验收：对应 LAY-*；rect epsilon 1e-6、diagnostics/kind/pass/previous-state 等价。必须按路线规定顺序执行，前一 flow 合并后才启动后一 flow。
```

```text
路线编号：AV1-P3-T3
目标：在全部 T2 flow 合并后，只统一 evaluation，使 placement/diagnostics/score 每候选各执行一次。
禁止修改：候选集合、flow 布局、评分权重、常量和公共 LayoutResult。
验收：单次调用计数测试、diagnostic 顺序测试、selected rects 直接来自 LayoutEvaluation；完整 INV-003 通过。
```

## 8. AV1-P4：RenderPlan 代理

```text
路线编号：AV1-P4-T1
目标：只抽取共享 timeline 与 readNodeData，保持 Canvas/Lottie 行为等价。
允许修改：packages/renderer/src/<精确文件与新增 tests>。
禁止修改：contracts public API（除非上游契约任务已合并）、components render、layout、CLI 默认值。

任务：抽取共享 resolveTimeline/readNodeData，证明两 backend 逻辑输入相同；删除且只删除对应重复实现。
验收：REN-001..005、相关 characterization 不变。完成并合并后才允许 T2。
```

```text
路线编号：AV1-P4-T2
目标：只建立 private RenderPlan 并让 backend 编码 plan；保持当前 FRAME_STEP/duration/default 行为。
禁止修改：export policy、CLI defaults、components/layout。
验收：macro/local layout decision 单一来源；unsupported DrawOp 产生 capability diagnostic；CAP-001..004 与 INV-004 通过。完成并合并后才允许 T3。
```

```text
路线编号：AV1-P4-T3
目标：只接入已冻结的 ResolvedExportPlanV1，使 default/explicit 进入同一 RenderPlan。
前置：AV1-P0-T3 contract-freeze 已接受完整 policy 表、limits、resolver context 和 error/report 语义。
禁止修改：既有 policy 数值、layout/components、backend 业务解释。只允许在 renderer consumer 接线测试通过后修改 contracts stable export，把 ResolvedExportPlanV1 从 experimental 提升为执行边界契约，不得改变其结构。
验收：default 与等价 explicit plan 相同；缺字段/越界失败；policy id 进入元数据；跨 backend 时钟测试通过。
```

## 9. AV1-P5：Component Descriptor 代理

```text
路线编号：AV1-P5-T1-foundation
目标：串行冻结 descriptor contract、registry 派生机制和参数化测试，不迁移 orchestrator context。
允许修改：共享 descriptor/registry/contract 测试的精确 3-5 个文件。
禁止修改：built-in 视觉实现、orchestrator context、layout/renderer。

验收：descriptor schema 来自已接受的 contract-freeze；registry 可从 descriptor 创建；共享文件所有权释放后才能启动 component 切片。
```

```text
路线编号：AV1-P5-T1-<component>
目标：只迁移一个 built-in descriptor。
允许修改：该 component 定义文件和该组件专属 test；不得修改共享 registry/context。
禁止修改：其他组件、视觉样式、布局策略、renderer 编码。

任务：
1. descriptor 提供 id/summary/concepts/input/defaultStyle/measure/anchors/render/examples。
2. render 只产生声明的 capability；非法 anchor/measure 失败。

验收：descriptor id 唯一、可发现、至少关联一个现有 test/example；context differential 保持等价。
```

```text
路线编号：AV1-P5-T2
目标：在 8 个 component 切片全部合并后，串行切换 orchestrator context cards 从 descriptors 派生。
允许修改：orchestrator context 与专属 differential test；不得修改 descriptor/registry/组件实现。
验收：手写重复字段删除；context selection/snapshot 等价；8 个 descriptor 都有真实 consumer。
```

## 10. AV1-P6：Legacy 删除代理

```text
路线编号：AV1-P6-T<legacy-name>
目标：删除一个已经没有生产调用者的 legacy adapter/helper/type。
允许修改：精确列出的 1-3 个文件和迁移文档。
禁止修改：任何替代实现行为、其他 legacy 项、fixture 预期。

删除前证据（缺一即停止）：
1. 结构化 caller/impact 分析显示生产调用者为 0；
2. 替代路径 unit/contract/integration test 存在且通过；
3. 输入迁移说明存在；
4. pnpm test、pnpm build、相关 examples 通过；
5. 明确列出取消的兼容承诺。

任务：只删除该项及死导出；不做顺手清理。最终再次扫描生产调用者。
```

## 11. 独立审阅代理提示词

```text
你是 Architecture V1 的独立审阅代理，只审阅当前 diff，不修改文件。

按优先级检查：
1. 是否改变了规格禁止改变的运行/视觉行为；
2. 新接口是否有真实 producer/consumer，是否错误进入 stable；
3. adapter 是否越过边界或缺少删除条件；
4. unsupported/invalid 是否被静默成功；
5. 依赖方向是否反转或产生循环；
6. differential/contract tests 是否测试结果而非实现细节；
7. 允许文件、3-5 文件范围、路线编号是否符合；
8. 测试/build 证据是否足够。

输出格式：
- Findings：按 P0/P1/P2/P3，包含文件与行号；没有则写 None。
- Interface audit：新增/变更/删除、producer/consumer、稳定性。
- Decoupling audit：依赖方向与 adapter 边界。
- Verification gaps：缺失命令或环境。
- Verdict：pass / needs changes / blocked。
```

## 12. 子代理最终回报模板

```markdown
Roadmap: AV1-Px-Ty[-slice]
Status: complete | blocked

Files changed:
- ...

Interfaces added/changed/removed:
- ...

Producer / Consumer:
- ...

Dependency direction:
- ...

Legacy / TODO:
- id、diagnostic、删除条件、关闭 Phase

Tests:
- RED: 命令与失败原因
- GREEN: 命令与通过数量
- Build: 命令与结果

Behavior equivalence:
- characterization/differential 证据

Risks / follow-ups:
- ...
```
