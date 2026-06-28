import { Path2D, createCanvas } from "@napi-rs/canvas";
import type {
  Action,
  ComponentRegistry,
  Diagnostic,
  Drawable,
  DrawOp,
  LayoutResult,
  Rect,
  Snapshot,
  SnapshotLog,
  StageIR,
  StageNode,
  TimelineEntry,
} from "@onda/contracts";

const DEFAULT_EASING: EasingName = "easeOutCubic";
const MAX_MORPH_CENTER_DELTA_RATIO = 0.45;
const MAX_MORPH_SIZE_DELTA_RATIO = 0.75;

export interface CanvasRenderOptions {
  scale?: number;
  interpolationFrames?: number;
  easing?: EasingName | ((t: number) => number);
}

export type EasingName = "linear" | "easeOutCubic" | "easeInOutCubic";

export interface PlannedCanvasFrame {
  snapshotIndex: number;
  t: number;
  beat: number;
  drawables: Record<string, Drawable>;
  cellPositions: Record<string, { x: number; y: number }>;
}

interface ResolvedTimelineEntry {
  activationBeat: number;
  actions: Action[];
  order: number;
}

export function renderPngFrames(
  snapshots: SnapshotLog,
  stage: StageIR,
  layout: LayoutResult | LayoutResult[],
  registry: ComponentRegistry,
  options: CanvasRenderOptions = {},
): Buffer[] {
  const scale = options.scale ?? 1;
  return planCanvasFrames(snapshots, stage, layout, registry, options).map((frame) => renderPlannedFrame(frame, stage, scale));
}

export function planCanvasFrames(
  snapshots: SnapshotLog,
  stage: StageIR,
  layout: LayoutResult | LayoutResult[],
  registry: ComponentRegistry,
  options: CanvasRenderOptions = {},
): PlannedCanvasFrame[] {
  const interpolationFrames = options.interpolationFrames ?? 0;
  const ease = resolveEasing(options.easing ?? DEFAULT_EASING);
  const snapshotBeats = snapshotBeatsFor(stage, snapshots.length);
  const timeline = resolveTimeline(stage.timeline, snapshots, snapshotBeats);
  const keyframes = snapshots.map((snapshot, index) =>
    buildFrame(snapshot, snapshot, index, 0, snapshotBeats[index], stage, layoutForFrame(layout, index), registry, timeline),
  );
  if (keyframes.length <= 1 || interpolationFrames <= 0) return keyframes;

  const frames: PlannedCanvasFrame[] = [];
  for (let i = 0; i < keyframes.length - 1; i++) {
    const from = keyframes[i];
    const to = keyframes[i + 1];
    const fromLayout = layoutForFrame(layout, i);
    const toLayout = layoutForFrame(layout, i + 1);
    frames.push(from);
    // Macro layout switches cut directly to the next keyframe; only local, stable morphs get tween frames.
    if (!canMorphLayout(fromLayout, toLayout, stage)) continue;
    for (let step = 1; step <= interpolationFrames; step++) {
      const linearT = step / (interpolationFrames + 1);
      const visualT = ease(linearT);
      const beat = lerp(from.beat, to.beat, linearT);
      const frameLayout = interpolateLayout(fromLayout, toLayout, visualT);
      // Keep frame.t on the logical timeline; visualT only affects spatial interpolation.
      const base = buildFrame(snapshots[i + 1], snapshots[i], i, linearT, beat, stage, frameLayout, registry, timeline);
      frames.push(applyFlip(base, from, to, visualT));
    }
  }
  frames.push(keyframes[keyframes.length - 1]);
  return frames;
}

function renderPlannedFrame(frame: PlannedCanvasFrame, stage: StageIR, scale: number): Buffer {
  const canvas = createCanvas(stage.canvas.width * scale, stage.canvas.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = stage.canvas.background;
  ctx.fillRect(0, 0, stage.canvas.width, stage.canvas.height);

  for (const node of stage.nodes) {
    const drawable = frame.drawables[node.id];
    if (!drawable) continue;
    for (const op of drawable.ops) drawOp(ctx, op);
  }

  return canvas.toBuffer("image/png");
}

function buildFrame(
  visualSnapshot: Snapshot,
  dataSnapshot: Snapshot,
  snapshotIndex: number,
  t: number,
  beat: number,
  stage: StageIR,
  layout: LayoutResult,
  registry: ComponentRegistry,
  timeline: ResolvedTimelineEntry[],
): PlannedCanvasFrame {
  const drawables: Record<string, Drawable> = {};
  const cellPositions: Record<string, { x: number; y: number }> = {};
  for (const node of stage.nodes) {
    const component = registry.get(node.component);
    const rect = layout.rects[node.id];
    if (!component || !rect) continue;
    const space = stage.spaces.find((item) => item.id === node.space);
    const drawable = component.render(readNodeData(node, visualSnapshot, dataSnapshot, timeline, beat), node.style, rect, space);
    drawables[node.id] = drawable;
    for (const op of drawable.ops) {
      const cellId = "cellId" in op ? op.cellId : undefined;
      if (!cellId) continue;
      const center = opCenter(op);
      if (center) cellPositions[cellId] = center;
    }
  }
  return { snapshotIndex, t, beat, drawables, cellPositions };
}

function applyFlip(base: PlannedCanvasFrame, from: PlannedCanvasFrame, to: PlannedCanvasFrame, t: number): PlannedCanvasFrame {
  const drawables: Record<string, Drawable> = {};
  const cellPositions: Record<string, { x: number; y: number }> = {};
  for (const [nodeId, drawable] of Object.entries(base.drawables)) {
    drawables[nodeId] = {
      bbox: drawable.bbox,
      ops: drawable.ops.map((op) => interpolateOp(op, from.cellPositions, to.cellPositions, t)),
    };
  }

  for (const [cellId, toPoint] of Object.entries(to.cellPositions)) {
    const fromPoint = from.cellPositions[cellId] ?? toPoint;
    cellPositions[cellId] = lerpPoint(fromPoint, toPoint, t);
  }
  return { ...base, drawables, cellPositions };
}

function interpolateOp(
  op: DrawOp,
  fromPositions: Record<string, { x: number; y: number }>,
  toPositions: Record<string, { x: number; y: number }>,
  t: number,
): DrawOp {
  const cellId = "cellId" in op ? op.cellId : undefined;
  if (!cellId) return op;
  const fromPoint = fromPositions[cellId];
  const toPoint = toPositions[cellId];
  if (!fromPoint || !toPoint) return op;
  const delta = {
    x: fromPoint.x + (toPoint.x - fromPoint.x) * t - toPoint.x,
    y: fromPoint.y + (toPoint.y - fromPoint.y) * t - toPoint.y,
  };

  if (op.op === "rect") return { ...op, x: op.x + delta.x, y: op.y + delta.y };
  if (op.op === "text") return { ...op, x: op.x + delta.x, y: op.y + delta.y };
  return op;
}

function drawOp(ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>, op: DrawOp): void {
  if (op.op === "rect") {
    if (op.fill) {
      ctx.fillStyle = op.fill;
      ctx.fillRect(op.x, op.y, op.w, op.h);
    }
    if (op.stroke) {
      ctx.strokeStyle = op.stroke;
      ctx.strokeRect(op.x, op.y, op.w, op.h);
    }
    return;
  }

  if (op.op === "line") {
    ctx.beginPath();
    ctx.moveTo(op.x1, op.y1);
    ctx.lineTo(op.x2, op.y2);
    ctx.strokeStyle = op.stroke ?? "#ffffff";
    ctx.stroke();
    return;
  }

  if (op.op === "text") {
    ctx.fillStyle = op.fill ?? "#ffffff";
    ctx.font = `${op.size ?? 16}px sans-serif`;
    ctx.textAlign = op.align ?? "center";
    ctx.textBaseline = op.baseline ?? "middle";
    ctx.fillText(op.text, op.x, op.y);
    return;
  }

  const path = new Path2D(op.d);
  if (op.fill) {
    ctx.fillStyle = op.fill;
    ctx.fill(path);
  }
  if (op.stroke) {
    ctx.strokeStyle = op.stroke;
    ctx.stroke(path);
  }
}

function readNodeData(
  node: StageNode,
  visualSnapshot: Snapshot,
  dataSnapshot: Snapshot,
  timeline: ResolvedTimelineEntry[],
  beat: number,
): unknown {
  const timelineText = narratorTextFor(node.id, timeline, beat);
  if (timelineText !== undefined) return timelineText;
  if (!node.channel) return undefined;
  return visualSnapshot.points?.[node.channel] ?? visualSnapshot.cells[node.channel] ?? dataSnapshot.scalars[node.channel] ?? visualSnapshot.scalars[node.channel];
}

function layoutForFrame(layout: LayoutResult | LayoutResult[], index: number): LayoutResult {
  return Array.isArray(layout) ? layout[Math.min(index, layout.length - 1)] : layout;
}

function opCenter(op: DrawOp): { x: number; y: number } | undefined {
  if (op.op === "rect") return { x: op.x + op.w / 2, y: op.y + op.h / 2 };
  return undefined;
}

function interpolateLayout(from: LayoutResult, to: LayoutResult, t: number): LayoutResult {
  const rects: Record<string, Rect> = {};
  const nodeIds = new Set([...Object.keys(from.rects), ...Object.keys(to.rects)]);
  for (const nodeId of nodeIds) {
    const fromRect = from.rects[nodeId];
    const toRect = to.rects[nodeId];
    if (fromRect && toRect) {
      rects[nodeId] = {
        x: lerp(fromRect.x, toRect.x, t),
        y: lerp(fromRect.y, toRect.y, t),
        w: lerp(fromRect.w, toRect.w, t),
        h: lerp(fromRect.h, toRect.h, t),
      };
      continue;
    }
    rects[nodeId] = toRect ?? fromRect;
  }
  return { pass: from.pass && to.pass, rects, diagnostics: mergeDiagnostics(from.diagnostics, to.diagnostics) };
}

function canMorphLayout(from: LayoutResult, to: LayoutResult, stage: StageIR): boolean {
  const fromIds = Object.keys(from.rects).sort();
  const toIds = Object.keys(to.rects).sort();
  if (fromIds.length !== toIds.length || fromIds.some((id, index) => id !== toIds[index])) return false;

  const diagonal = Math.max(1, Math.hypot(stage.canvas.width, stage.canvas.height));
  for (const id of fromIds) {
    const fromRect = from.rects[id];
    const toRect = to.rects[id];
    const centerDelta = Math.hypot(rectCenterX(toRect) - rectCenterX(fromRect), rectCenterY(toRect) - rectCenterY(fromRect)) / diagonal;
    const sizeDelta = Math.max(Math.abs(toRect.w - fromRect.w) / Math.max(1, fromRect.w), Math.abs(toRect.h - fromRect.h) / Math.max(1, fromRect.h));
    if (centerDelta > MAX_MORPH_CENTER_DELTA_RATIO || sizeDelta > MAX_MORPH_SIZE_DELTA_RATIO) return false;
  }
  return true;
}

function rectCenterX(rect: Rect): number {
  return rect.x + rect.w / 2;
}

function rectCenterY(rect: Rect): number {
  return rect.y + rect.h / 2;
}

function mergeDiagnostics(from: Diagnostic[], to: Diagnostic[]): Diagnostic[] {
  const seen = new Set<string>();
  const merged: Diagnostic[] = [];
  for (const diagnostic of [...from, ...to]) {
    const key = JSON.stringify(diagnostic);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(diagnostic);
  }
  return merged;
}

function snapshotBeatsFor(stage: StageIR, snapshotCount: number): number[] {
  const durationBeats = Math.max(0, stage.clock?.durationBeats ?? Math.max(0, snapshotCount - 1));
  if (snapshotCount <= 1) return [0];
  return Array.from({ length: snapshotCount }, (_, index) => (durationBeats * index) / (snapshotCount - 1));
}

function resolveTimeline(
  entries: TimelineEntry[],
  snapshots: SnapshotLog,
  snapshotBeats: number[],
): ResolvedTimelineEntry[] {
  return entries
    .flatMap((entry, order): ResolvedTimelineEntry[] => {
      if (entry.trigger.kind === "at") {
        return [{ activationBeat: entry.trigger.beat, actions: entry.actions, order }];
      }

      const triggerEvent = entry.trigger.event;
      const snapshotIndex = snapshots.findIndex((snapshot) => snapshot.events.some((event) => eventMatches(triggerEvent, snapshot, event.type)));
      if (snapshotIndex === -1) return [];
      return [{ activationBeat: snapshotBeats[snapshotIndex] ?? 0, actions: entry.actions, order }];
    })
    .sort((a, b) => a.activationBeat - b.activationBeat || a.order - b.order);
}

function eventMatches(trigger: string, snapshot: Snapshot, eventType: string): boolean {
  return trigger === eventType || trigger === `${snapshot.scope}.${eventType}`;
}

function lerpPoint(from: { x: number; y: number }, to: { x: number; y: number }, t: number): { x: number; y: number } {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function resolveEasing(easing: EasingName | ((t: number) => number)): (t: number) => number {
  if (typeof easing === "function") return (t) => clamp01(easing(clamp01(t)));
  if (easing === "linear") return (t) => clamp01(t);
  if (easing === "easeInOutCubic") {
    return (t) => {
      const clamped = clamp01(t);
      return clamped < 0.5 ? 4 * clamped * clamped * clamped : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
    };
  }
  if (easing === "easeOutCubic") return (t) => 1 - Math.pow(1 - clamp01(t), 3);
  throw new Error(`Unknown easing: ${String(easing)}`);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function narratorTextFor(nodeId: string, timeline: ResolvedTimelineEntry[], beat: number): string | undefined {
  let text: string | undefined;
  for (const entry of timeline) {
    if (entry.activationBeat > beat + 1e-9) continue;
    for (const action of entry.actions) {
      if (action.verb !== "say" || action.target !== nodeId) continue;
      text = actionText(action);
    }
  }
  return text;
}

function actionText(action: Action): string {
  const value = action.args?.text ?? action.args?.bubble ?? "";
  return typeof value === "string" ? value : String(value);
}
