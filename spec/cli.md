# CLI 开发文档

## MVP 范围

实现最小命令：

```bash
onda run examples/bubble-sort --out runs/bubble-sort
```

## 输入文件

- `algorithm.js`：优先输入；使用 JS-Interpreter 追踪 watched 变量。
- `ops.json`：回退输入；没有 `algorithm.js` 时使用手写 `RWOp[]`。
- `watch.json`：`WatchConfig`。
- `manifest.json`：`Manifest`。

## 输出文件

- `snapshot_log.json`
- `stage_ir.json`
- `layout_result.json`
- `animation.lottie.json`
- `frames/frame_0000.png ...`
- `animation.mp4`：CLI 命令默认尝试生成；程序化 `runPipeline()` 默认不编码 MP4，避免单测/CI 依赖系统 `ffmpeg`。

## 约束

- CLI 只编排各模块，不在 CLI 中实现业务逻辑。
- 输入校验失败应输出清晰错误并非零退出。
- MVP 不做文件监听、不做预览服务。
- MP4 封装依赖本机 `ffmpeg` 命令；缺失时记录诊断，不影响 JSON/PNG/Lottie 产物生成。
