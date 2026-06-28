# Interpreter 开发文档

> ⚠️ **MVP 历史规格**：本文记录早期 trace 垂直切片，不完整描述当前 emit 前端、点轨迹、Round2 行为和未实现采样策略状态。
> 当前事实请以 `../ARCHITECTURE.md` 和 `../IMPLEMENTATION_STATUS_AUDIT.md` 为准。

## MVP 范围

输入 `algorithm.js` + `WatchConfig`，输出 `SnapshotLog`。内部先用 JS-Interpreter 执行 ES5 代码并拦截 watched 变量的读写，转换为低层 `RWOp[]`，再复用 `trace(RWOp[], watch)` 做身份追踪与事件提升。

## 责任

- 初始化被 watch 的数组容器，为每个槽分配稳定 `cell.id`。
- 识别同一语句内的 `compare` 和 `swap`。
- 识别常见临时变量交换：
  `tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;`
- 交换时让 `cell.id` 随值移动，而不是随下标固定。
- 在 `on_write` 采样下输出初始帧、比较帧和写入帧。

## 不负责

- 不编译或解析 manifest。
- 不生成坐标、Drawable、Lottie。
- 不决定视觉组件或布局。

## MVP 验收

- 冒泡排序 `[3, 1, 2]` 输出初始帧和所有比较/交换帧。
- 最终数组为 `[1, 2, 3]`。
- 值 `3` 的 `cell.id` 全程稳定，并最终移动到下标 2。
- 事件日志包含 2 个 `swap` 和 3 个 `compare`。

## 当前限制

- MVP 只覆盖 JS-Interpreter 支持的 ES5 风格代码；示例应使用 `var` 和普通函数。
- watched 数组当前只支持 number 元素。
- 默认不开放 Node、DOM、绘图或文件 API。
