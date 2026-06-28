# Onda MVP 开发文档索引

> ⚠️ **MVP 历史规格**：本目录记录早期垂直切片的执行计划，部分内容已被当前代码超越或替代。
> 当前事实请以 `../ARCHITECTURE.md`、`../IMPLEMENTATION_STATUS_AUDIT.md` 和 `../ROUND3_LAYOUT_SOLVER_CONTRACT.md` 为准。
> 本目录暂不作为新增开发任务来源；需要实现的内容必须先进入当前 Round 计划。

这些文档把 `ARCHITECTURE.md` 的端口契约拆成可实现、可测试的模块任务。MVP 的唯一垂直目标是：

`冒泡排序 RWOp/SnapshotLog + Manifest + Array1D/Pointer/CodeListing + Layout + Lottie Renderer + CLI`

## 模块顺序

1. `interpreter.md`：读写流到 `SnapshotLog`，负责 cell 身份和事件提升。
2. `manifest.md`：`Manifest` 编译成 `StageIR`，负责角色、绑定和时间轴解析。
3. `components.md`：内置组件注册表，负责纯函数渲染和锚点暴露。
4. `layout.md`：像素空间布局，负责矩形分配、指针吸附和诊断。
5. `renderer.md`：按 cell id diff，生成 FLIP keyframes 和最小 Lottie JSON。
6. `cli.md`：把示例输入串成一次端到端运行。

## 开发约束

- 跨模块类型只从 `@onda/contracts` 导入。
- 模块之间只能通过端口契约通信，不能读取彼此内部状态。
- 每个模块必须有能独立运行的单测；端到端测试只验证串联，不替代模块测试。
- MVP 不实现 `On(event)` 的事件解析执行、几何、PNG 序列、逐步构建 tool 或真实 JS 解释器。
