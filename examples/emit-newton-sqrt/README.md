# emit-newton-sqrt

牛顿法求 √9 的演示，**emit 模式**样例（`mode:"emit"`）。

与 trace 模式（js-interpreter 逐步追踪 `algorithm.js`）不同，这里模型写原生 JS（`emitJs`），
自己用 `viz` API 显式驱动每一帧：

- `viz.scalar("x", x)` —— 当前迭代值；
- `viz.point("path", x, f)` —— 把 `(x, f(x))` 追加进轨迹通道（path-so-far 逐帧累积）；
- `viz.step({line})` —— 提交一帧。

`f(x)=x²−N` 的迭代点 `(9,72)→(5,16)→(3.4,2.56)→…` 沿曲线收敛到 `(3,0)`，即 `x=√9=3`。

## 为什么用 emit
- 不受 js-interpreter 的 ES5 / 库 天花板限制（这里直接用了 `Math.abs`，复杂场景可用任意纯计算）。
- 模型显式控制"每帧画什么、何时落帧"，身份/采样不再依赖自动推断。
- 产出的仍是同一个 `SnapshotLog` 契约，manifest/layout/renderer 零改动。

## 用法
这是一个完整的「已生成程序」对象（`mode + emitJs + manifest`），对应 orchestrator 的
`GeneratedOndaProgram`。可直接喂给 `validateGeneration` / `renderGeneration` 校验与渲染，
也可作为 emit 模式的 few-shot 范例注入上下文。
