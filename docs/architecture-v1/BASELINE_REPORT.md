# Onda Architecture V1 本地行为基线报告

> 路线：AV1-P0-T1
> 日期：2026-07-15
> 状态：Local baseline captured；仓库外 Node 22 / pnpm 9.12 隔离部署验证已通过。2026-07-15 后续决定不再以前置 Linux CI 阻断。

## 1. Git 基线

- 分支：`codex/round5-layout-solver`
- HEAD：`e5a6c713cc049e77688299482b4887847fec7c0e`
- HEAD 与 Architecture V1 目标基线完全一致，divergence 为 `0/0`。
- 当前提交没有 tag。
- 当前仓库没有 remote，无法证明 baseline 已远端固化。

现有未跟踪内容：

- `.understand-anything/`
- `LAYOUT_AUDIT_AND_IMPROVEMENT_PLAN.md`
- `docs/`

Architecture V1 文档本身尚未进入 baseline commit。后续任务必须保留这些内容，不得用 reset、checkout 或清理命令覆盖。

## 2. 环境基线

| 项目 | 文档阻断要求 | 本地实际 | 结论 |
|---|---|---|---|
| OS | Ubuntu Linux | Windows 10.0.26200 | 仅本地预检查 |
| Node | 22 | 24.14.0 | 不满足阻断环境 |
| pnpm | 9.12 | 9.15.9 | 不满足精确版本 |
| packageManager | pnpm@9.12.0 | manifest 已声明 | 运行时未遵循精确版本 |

### 2.1 后续隔离部署终验

首次宿主基线的版本差异已经由仓库外隔离终验关闭：

- Node `22.23.1`、pnpm `9.12.0`；
- 清洁临时副本与独立空 pnpm store；
- frozen install 下载/安装 54/54，lockfile SHA-256 前后不变；
- 18/18 测试文件、190/190 测试、9/9 包构建通过；
- `@napi-rs/canvas` 加载和有效 PNG 生成通过。

因此“可在独立受控环境安装、测试、构建和原生渲染”已经验证；Linux/远端 CI 仍按决定延后到收口或发布准备阶段。

## 3. 测试基线

执行：

```powershell
pnpm test
```

结果：

- 退出码：0
- 测试文件：17/17 通过
- 测试：175/175 通过
- Vitest duration：9.60s
- 命令墙钟：10.931s

## 4. 构建基线

执行：

```powershell
pnpm build
```

结果：

- 退出码：0
- `pnpm -r build` 执行 9 个 package 的 `tsc -b`
- 错误/警告：无
- 命令墙钟：约 2.43s（增量构建，不代表干净环境耗时）

实际构建拓扑：

```text
contracts
  -> components / interpreter / manifest
  -> layout / renderer
  -> orchestrator
  -> llm-claude
  -> cli
```

## 5. 示例基线

仓库有 8 个已跟踪示例，`packages/cli/src/examples.test.ts` 有对应的 8 个 smoke case，定向执行 8/8 通过：

- bubble-sort
- dual-array-compare
- emit-newton-sqrt
- function-morph
- gradient-descent
- heatmap-diffusion
- neural-propagation
- tiny-overlay

当前 smoke test 使用临时目录并在结束后删除产物。它能证明示例运行成功，但不能提供可审阅、可版本化的结构差分基线。

## 6. Characterization 状态

当前已建立 `fixtures/architecture-v1/`、CLI 包内 fixture helper、显式 selector/update/review gate，并为全部 8 个示例生成以下产物：

- `snapshot-summary.json`
- `stage-ir.json`
- `layout-results.json`
- `lottie-summary.json`
- `frames/first.png`
- `frames/middle.png`
- `frames/last.png`

每个场景均有 5 个 JSON 和 3 个 PNG，共 64 个文件；自动完整性、哈希、字节回读与视觉审查已完成。40 个 JSON metadata 当前仍为 `pending-manual-review`，因此 Phase 1 公共接口迁移前必须先由人工接受或退回首次 golden。

## 7. 当前允许与禁止事项

允许：

- 新增 characterization helper/tests/fixtures；
- 只读依赖、接口和 impact 审计；
- 完善 Architecture V1 文档和 CI 方案。

禁止：

- 删除 legacy runtime 路径；
- 覆写或放宽基线预期；
- 把公共 V1 接口设为默认入口；
- 创建/推送 tag 或远端分支（未获得相关授权且当前没有 remote）；
- 将本地 Windows 结果宣称为 Architecture V1 阻断门禁通过。

## 8. AV1-P0-T1 剩余关闭条件

- 仓库外隔离 Node 22 + pnpm 9.12 frozen install、`pnpm test && pnpm build`：已完成；
- 决定 `.understand-anything/` 和 `LAYOUT_AUDIT_AND_IMPROVEMENT_PLAN.md` 的跟踪策略；
- 将 Architecture V1 文档纳入版本控制；
- 建立不可移动 baseline tag；
- 配置私有 remote 并推送 baseline branch/tag；
- 远端 CI 证据延后到 Architecture V1 收口/发布准备阶段。
