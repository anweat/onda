# CLI 开发文档

> ⚠️ **MVP 历史规格**：本文记录早期 CLI 目标；当前 CLI 已包含 `onda run`、`onda generate`、OpenAI Responses adapter、emit 显式开关和 example smoke 回归。
> 当前事实请以 `../ARCHITECTURE.md` 和 `../IMPLEMENTATION_STATUS_AUDIT.md` 为准。

## MVP 范围

实现最小命令：

```bash
onda run examples/bubble-sort --out runs/bubble-sort
onda generate "讲冒泡排序" --out runs/generated-bubble
```

## 输入文件

- `algorithm.js`：优先输入；使用 JS-Interpreter 追踪 watched 变量。
- `ops.json`：回退输入；没有 `algorithm.js` 时使用手写 `RWOp[]`。
- `watch.json`：`WatchConfig`。
- `manifest.json`：`Manifest`。

## 输出文件

- `algorithm.js` / `watch.json` / `manifest.json`：`generate` 命令会先写出模型生成的可复现输入。
- `generation_attempts.json`：`generate` 命令写出选中的上下文、失败诊断与重试记录。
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

## LLM generate

`onda generate` 使用 CLI 侧 OpenAI Responses API adapter：

- 读取 `OPENAI_API_KEY` 或 `ONDA_OPENAI_API_KEY`。
- 默认模型可用 `ONDA_OPENAI_MODEL` 或 `--model` 覆盖。
- 默认 reasoning effort 可用 `ONDA_OPENAI_REASONING` 或 `--reasoning-effort` 覆盖。
- `--max-retries <n>` 控制校验失败后的诊断回喂重试次数，默认 2。
- `--no-mp4` 跳过 ffmpeg 编码，只输出 JSON/Lottie/PNG。
