import vm from "node:vm";
import type { Cell, Point, Snapshot, SnapshotLog, VizEvent } from "@onda/contracts";

/**
 * emit 前端 —— interpreter 的第二个 SnapshotLog 产出方式。
 *
 * 与 trace（js-interpreter 逐步追踪、自动推断身份）不同，emit 让模型写**原生 JS**
 * （full ES、可用任何不依赖宿主的纯计算），在关键点显式调用类型化的 `viz` API 吐数据：
 *   viz.array / viz.swap / viz.set / viz.scalar / viz.point / viz.event / viz.step
 * 这些调用直接拼出 `SnapshotLog`（与 trace 完全相同的契约），所以 manifest/layout/renderer 零改动。
 *
 * 取舍：放弃自动身份推断（swap 要显式 `viz.swap`），换取没有任何语言/库天花板。
 * 仍然是"描述数据，不是描述像素"——可控性红线不变。
 *
 * 安全：`node:vm` 隔离了全局，但**不是安全沙箱**（vm 可被逃逸）。当前面向本地数学可视化够用；
 * 真要跑不可信代码应换 worker_threads/子进程隔离 + 资源限制。这里用 timeout + maxSnapshots 兜底。
 */

export interface EmitOptions {
  scope?: string;
  maxSnapshots?: number;
  timeoutMs?: number;
}

/** 暴露给沙箱内代码的 API 表面。 */
export interface VizEmitApi {
  /** 声明/重置一个数组通道；不传 ids 时自动分配稳定 cell id。 */
  array(channel: string, values: ReadonlyArray<number | string>, opts?: { ids?: string[] }): void;
  /** 交换两个槽位的值与 cell id（身份随值移动），并提升一个 swap 事件。 */
  swap(channel: string, i: number, j: number): void;
  /** 更新单个槽位的值，cell id 不变。 */
  set(channel: string, index: number, value: number | string): void;
  /** 设置标量通道。 */
  scalar(name: string, value: number): void;
  /** 向点序列通道追加一个点（path-so-far 逐帧累积）。 */
  point(channel: string, x: number, y: number): void;
  /** 提升一个语义事件（compare / 自定义…）。 */
  event(type: string, detail?: { cells?: string[]; payload?: Record<string, unknown> }): void;
  /** 设置当前源码行号（供代码同步高亮）。 */
  line(n: number): void;
  /** 提交一帧快照：固化当前所有通道 + 累积事件，并清空待提交事件。 */
  step(opts?: { line?: number }): void;
}

interface Container {
  ids: string[];
  values: (number | string)[];
}

class EmitBuilder {
  private readonly containers = new Map<string, Container>();
  private readonly scalars = new Map<string, number>();
  private readonly pointSeries = new Map<string, Point[]>();
  private pending: VizEvent[] = [];
  readonly snapshots: Snapshot[] = [];
  private cellCounter = 0;
  private stepCounter = 0;
  private currentLine = 0;

  constructor(
    private readonly scope: string,
    private readonly maxSnapshots: number,
  ) {}

  private nextId(): string {
    return `c${this.cellCounter++}`;
  }

  private require(channel: string): Container {
    const container = this.containers.get(channel);
    if (!container) throw new Error(`emit: array channel '${channel}' was not declared via viz.array().`);
    return container;
  }

  private checkIndex(container: Container, index: number, channel: string): void {
    if (!Number.isInteger(index) || index < 0 || index >= container.values.length) {
      throw new Error(`emit: index ${index} out of range for channel '${channel}' (length ${container.values.length}).`);
    }
  }

  api(): VizEmitApi {
    return {
      array: (channel, values, opts) => {
        const ids = opts?.ids ?? values.map(() => this.nextId());
        if (ids.length !== values.length) {
          throw new Error(`emit: ids length (${ids.length}) must match values length (${values.length}).`);
        }
        this.containers.set(channel, { ids: [...ids], values: [...values] });
      },
      swap: (channel, i, j) => {
        const container = this.require(channel);
        this.checkIndex(container, i, channel);
        this.checkIndex(container, j, channel);
        [container.ids[i], container.ids[j]] = [container.ids[j], container.ids[i]];
        [container.values[i], container.values[j]] = [container.values[j], container.values[i]];
        this.pending.push({ type: "swap", cells: [container.ids[i], container.ids[j]] });
      },
      set: (channel, index, value) => {
        const container = this.require(channel);
        this.checkIndex(container, index, channel);
        container.values[index] = value;
      },
      scalar: (name, value) => {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw new Error(`emit: scalar '${name}' must be a finite number.`);
        }
        this.scalars.set(name, value);
      },
      point: (channel, x, y) => {
        if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) {
          throw new Error(`emit: point on '${channel}' must have finite numeric x/y.`);
        }
        const series = this.pointSeries.get(channel) ?? [];
        series.push({ x, y });
        this.pointSeries.set(channel, series);
      },
      event: (type, detail) => {
        this.pending.push({ type, cells: detail?.cells, payload: detail?.payload });
      },
      line: (n) => {
        if (typeof n === "number" && Number.isFinite(n)) this.currentLine = n;
      },
      step: (opts) => {
        if (typeof opts?.line === "number") this.currentLine = opts.line;
        if (this.snapshots.length >= this.maxSnapshots) {
          throw new Error(`emit: exceeded maxSnapshots (${this.maxSnapshots}).`);
        }
        this.snapshots.push({
          step: this.stepCounter++,
          line: this.currentLine,
          scope: this.scope,
          cells: this.snapshotCells(),
          scalars: Object.fromEntries(this.scalars),
          points: this.snapshotPoints(),
          events: this.pending,
        });
        this.pending = [];
      },
    };
  }

  private snapshotCells(): Record<string, Cell[]> {
    const out: Record<string, Cell[]> = {};
    for (const [name, container] of this.containers) {
      out[name] = container.ids.map((id, i) => ({ id, v: container.values[i] }));
    }
    return out;
  }

  private snapshotPoints(): Record<string, Point[]> | undefined {
    if (this.pointSeries.size === 0) return undefined;
    return Object.fromEntries([...this.pointSeries].map(([channel, points]) => [channel, points.map((p) => ({ ...p }))]));
  }
}

/**
 * 在隔离的 vm 上下文里运行 emit 脚本，返回它通过 `viz` 累积出的 SnapshotLog。
 * 脚本以顶层代码形式运行，全局可见 `viz`（及标准内置：Math/Array/JSON…）。
 */
export function traceEmit(emitJs: string, options: EmitOptions = {}): SnapshotLog {
  const builder = new EmitBuilder(options.scope ?? "main", options.maxSnapshots ?? 5000);
  const sandbox: Record<string, unknown> = {
    viz: builder.api(),
    console: { log: () => {}, warn: () => {}, error: () => {} },
  };

  try {
    vm.runInNewContext(emitJs, sandbox, { timeout: options.timeoutMs ?? 2000 });
  } catch (error) {
    throw new Error(`emit script failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  return builder.snapshots;
}
