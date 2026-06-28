# Manifest 开发文档

> ⚠️ **MVP 历史规格**：本文记录早期 manifest 编译计划；当前代码已支持 `spaces`、`cartesian2d`、`script.on` 和更完整的引用校验。
> 当前事实请以 `../ARCHITECTURE.md` 和 `../IMPLEMENTATION_STATUS_AUDIT.md` 为准。

## MVP 范围

实现纯函数 `compileManifest(manifest): StageIR`。输入是模型可写的语义清单，输出是 layout 和 renderer 共用的 `StageIR`。

## 编译规则

- 默认画布：`1280 x 720`，背景 `#111827`。
- MVP 只创建一个 `pixel` space，id 为 `stage`。
- `kind` 直接映射为 `StageNode.component`。
- `bind: "snapshot.arr"` 映射为 `channel: "arr"`；非 `snapshot.` 绑定原样保留。
- `role: "subject" | "overlay"` 直接映射到 `layoutRole`。
- `{ companion: "x" }`、`{ comparison: "x" }` 只映射布局角色，目标用于引用校验。
- `{ indicator: "x.anchor" }`、`{ annotation: "x.anchor" }` 映射为 `anchorTo`。
- `script[].at` 编译为 `TimelineEntry.trigger.kind = "at"`。

## 校验

- `items` 不能为空。
- `item.id` 必须唯一。
- `emphasis` 必须引用存在的 item。
- role/target 中引用的 node 必须存在。
- MVP 允许 anchor 名字先不验证，因为 anchor 来自组件运行时数据。

## MVP 验收

- subject 数组、companion 代码、indicator 指针能编译成 3 个 StageNode。
- `snapshot.arr` 绑定能解析为 `arr` channel。
- `ptr_i` 指向 `array.element_0` 能生成 `anchorTo`。
- 非法引用抛出结构化 `ManifestCompileError`。
