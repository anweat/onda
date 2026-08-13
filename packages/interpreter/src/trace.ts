import type { Cell, Point, Snapshot, SnapshotLog, VizEvent, WatchConfig } from "@onda/contracts";
import type { RWOp } from "./rwop.js";
import { importLegacyTraceWatchPlan, type TraceWatchPlan } from "./watch-plan.js";

/** 每个容器的当前状态：cell id 与值一一对应、随槽位维护。 */
interface ContainerState {
  ids: string[];
  values: number[];
}

/**
 * 把低层读写事件流提升为带身份的快照日志。
 *
 * 身份规则（by_value）：
 *  - init 时每个槽分配一个稳定 cell id（c0, c1, …）。
 *  - 检测到 swap（同一语句内两个槽互换值、值守恒）时，交换两槽的 cell id —— id 随值移动。
 *  - 其余写入视为 update：值变、cell id 不变（MVP 不处理"已存在值搬运到新槽"的一般情况）。
 *
 * 身份规则（by_index）：
 *  - cell id 绑定下标/槽位；swap 只交换值，不交换 cell id。
 *
 * 事件提升（MVP 两个内置识别器）：
 *  - swap：同一语句两个写入互换值 → {type:"swap", cells:[idA,idB]}
 *  - compare：同一语句对同一容器两个不同下标的读 → {type:"compare", cells:[idA,idB]}
 *
 * 采样（on_write）：某条语句写入了被监听容器、或改变了标量 → 落一帧快照。
 */
export function trace(ops: RWOp[], watch: WatchConfig): SnapshotLog {
  return traceWithPlan(ops, importLegacyTraceWatchPlan(watch));
}

export function traceWithPlan(ops: RWOp[], plan: TraceWatchPlan): SnapshotLog {
  const containers = new Map<string, ContainerState>();
  const scalars = new Map<string, number>();
  const pointSeries = new Map<string, Point[]>();
  const snapshots: Snapshot[] = [];
  let step = 0;
  let cellCounter = 0;
  let sampledStatements = 0;

  const watchedContainers = new Set(plan.sampling.targets);
  const identityModes = new Map(
    Object.entries(plan.variables).map(([name, binding]) => [name, binding.identity] as const),
  );
  const pointBindings: { channel: string; x: string; y: string }[] = [];
  for (const [channel, binding] of Object.entries(plan.variables)) {
    if (binding.point) {
      pointBindings.push({ channel, x: binding.point.x, y: binding.point.y });
    }
  }
  const newId = (): string => `c${cellCounter++}`;

  const snapshotCells = (): Record<string, Cell[]> => {
    const out: Record<string, Cell[]> = {};
    for (const [name, st] of containers) {
      out[name] = st.ids.map((id, i) => ({ id, v: st.values[i] }));
    }
    return out;
  };

  const emit = (line: number, scope: string, events: VizEvent[]): void => {
    snapshots.push({
      step: step++,
      line,
      scope,
      cells: snapshotCells(),
      scalars: Object.fromEntries(scalars),
      points: snapshotPoints(pointSeries),
      events,
    });
  };

  // 把同一 stmt 的读/写/标量分组处理；init 立即生效并落初始帧。
  let i = 0;
  while (i < ops.length) {
    const op = ops[i];

    if (op.kind === "init") {
      const line = op.line;
      const scope = op.scope;
      while (i < ops.length && ops[i].kind === "init") {
        const init = ops[i] as Extract<RWOp, { kind: "init" }>;
        if (init.scope !== scope) break;
        containers.set(init.container, {
          ids: init.values.map(() => newId()),
          values: [...init.values],
        });
        i++;
      }
      // 初始帧：连续声明的 watched containers 一起出现，避免首帧缺少 comparison/companion 数据。
      emit(line, scope, []);
      continue;
    }

    // 收集当前语句的所有 op
    const stmt = op.kind === "read" || op.kind === "write" || op.kind === "scalar" ? op.stmt : -1;
    const group: RWOp[] = [];
    while (
      i < ops.length &&
      ops[i].kind !== "init" &&
      (ops[i] as Exclude<RWOp, { kind: "init" }>).stmt === stmt
    ) {
      group.push(ops[i]);
      i++;
    }

    const { line, scope, events, changedScalars, touchedWatched } = processStatement(
      group,
      containers,
      scalars,
      watchedContainers,
      identityModes,
    );

    const touchedPoints = appendPointSamples(pointBindings, pointSeries, scalars, changedScalars, watchedContainers);
    const shouldSample = touchedWatched || touchedPoints;
    if (shouldSample) {
      sampledStatements++;
      if (shouldEmitSample(plan, sampledStatements, i >= ops.length)) emit(line, scope, events);
    }
  }

  return snapshots;
}

function snapshotPoints(pointSeries: Map<string, Point[]>): Record<string, Point[]> | undefined {
  if (pointSeries.size === 0) return undefined;
  return Object.fromEntries([...pointSeries].map(([channel, points]) => [channel, points.map((point) => ({ ...point }))]));
}

function appendPointSamples(
  bindings: { channel: string; x: string; y: string }[],
  pointSeries: Map<string, Point[]>,
  scalars: Map<string, number>,
  changedScalars: Set<string>,
  watchedContainers: Set<string>,
): boolean {
  let touched = false;
  for (const binding of bindings) {
    if (!changedScalars.has(binding.y)) continue;
    const x = scalars.get(binding.x);
    const y = scalars.get(binding.y);
    if (x === undefined || y === undefined) continue;
    const points = pointSeries.get(binding.channel) ?? [];
    const last = points[points.length - 1];
    if (!last || last.x !== x || last.y !== y) {
      points.push({ x, y });
      pointSeries.set(binding.channel, points);
      if (watchedContainers.has(binding.channel)) touched = true;
    }
  }
  return touched;
}

function shouldEmitSample(plan: TraceWatchPlan, sampledStatements: number, isLastStatement: boolean): boolean {
  if (plan.sampling.kind !== "every_nth") return true;
  const n = plan.sampling.n;
  return sampledStatements % n === 0 || isLastStatement;
}

interface StatementResult {
  line: number;
  scope: string;
  events: VizEvent[];
  changedScalars: Set<string>;
  touchedWatched: boolean;
}

function processStatement(
  group: RWOp[],
  containers: Map<string, ContainerState>,
  scalars: Map<string, number>,
  watchedContainers: Set<string>,
  identityModes: Map<string, "by_value" | "by_index">,
): StatementResult {
  const events: VizEvent[] = [];
  let line = 0;
  let scope = "";
  let touchedWatched = false;
  const changedScalars = new Set<string>();

  const writes = group.filter((o): o is Extract<RWOp, { kind: "write" }> => o.kind === "write");
  const reads = group.filter((o): o is Extract<RWOp, { kind: "read" }> => o.kind === "read");
  const scalarOps = group.filter((o): o is Extract<RWOp, { kind: "scalar" }> => o.kind === "scalar");

  if (group.length > 0) {
    line = group[group.length - 1].line;
    const last = group[group.length - 1];
    if ("scope" in last && last.scope) scope = last.scope;
  }

  // ── swap 识别：同容器两个写入互换值 ──
  const swapHandled = new Set<Extract<RWOp, { kind: "write" }>>();
  if (writes.length === 2 && writes[0].container === writes[1].container && writes[0].index !== writes[1].index) {
    const st = containers.get(writes[0].container);
    if (st) {
      const [wa, wb] = writes;
      const oldA = st.values[wa.index];
      const oldB = st.values[wb.index];
      if (wa.value === oldB && wb.value === oldA) {
        const identity = identityModes.get(wa.container) ?? "by_value";
        if (identity === "by_value") {
          [st.ids[wa.index], st.ids[wb.index]] = [st.ids[wb.index], st.ids[wa.index]];
        }
        st.values[wa.index] = wa.value;
        st.values[wb.index] = wb.value;
        events.push({ type: "swap", cells: [st.ids[wa.index], st.ids[wb.index]] });
        swapHandled.add(wa);
        swapHandled.add(wb);
        if (watchedContainers.has(wa.container)) touchedWatched = true;
      }
    }
  }

  // ── 其余写入：update（值变、id 不变）──
  for (const w of writes) {
    if (swapHandled.has(w)) continue;
    const st = containers.get(w.container);
    if (!st) continue;
    st.values[w.index] = w.value;
    if (watchedContainers.has(w.container)) touchedWatched = true;
  }

  // ── compare 识别：同容器两个不同下标的读 ──
  if (swapHandled.size === 0 && reads.length >= 2) {
    const byContainer = new Map<string, number[]>();
    for (const r of reads) {
      const arr = byContainer.get(r.container) ?? [];
      arr.push(r.index);
      byContainer.set(r.container, arr);
    }
    for (const [container, idxs] of byContainer) {
      const uniq = [...new Set(idxs)];
      if (uniq.length === 2) {
        const st = containers.get(container);
        if (st) {
          events.push({ type: "compare", cells: [st.ids[uniq[0]], st.ids[uniq[1]]] });
        }
      }
    }
  }

  // ── 标量更新 ──
  for (const s of scalarOps) {
    const prev = scalars.get(s.name);
    scalars.set(s.name, s.value);
    if (prev !== s.value) {
      changedScalars.add(s.name);
      if (watchedContainers.has(s.name)) touchedWatched = true;
    }
    line = s.line;
    scope = s.scope;
  }

  // 任何被提升出的语义事件（swap / compare）都值得单独成帧，
  // 否则 on_write 下纯比较语句会丢失。
  if (events.length > 0) touchedWatched = true;

  return { line, scope, events, changedScalars, touchedWatched };
}
