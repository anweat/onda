import type { DrawOp, Point, Rect, SpaceNode } from "@onda/contracts";

export function projectPoint(space: SpaceNode | undefined, rect: Rect, point: Point, style: Record<string, unknown> = {}): Point {
  const xRange = rangeStyle(space?.config?.xRange ?? style.xRange, [-1, 1]);
  const yRange = rangeStyle(space?.config?.yRange ?? style.yRange, [-1, 1]);
  return {
    x: mapRange(point.x, xRange, [rect.x, rect.x + rect.w]),
    y: mapRange(point.y, yRange, [rect.y + rect.h, rect.y]),
  };
}

export function axisOps(space: SpaceNode | undefined, rect: Rect, style: Record<string, unknown> = {}): DrawOp[] {
  const xRange = rangeStyle(space?.config?.xRange ?? style.xRange, [-1, 1]);
  const yRange = rangeStyle(space?.config?.yRange ?? style.yRange, [-1, 1]);
  const ops: DrawOp[] = [];
  if (xRange[0] <= 0 && xRange[1] >= 0) {
    const x = mapRange(0, xRange, [rect.x, rect.x + rect.w]);
    ops.push({ op: "line", x1: x, y1: rect.y, x2: x, y2: rect.y + rect.h, stroke: String(style.axis ?? "#334155") });
  }
  if (yRange[0] <= 0 && yRange[1] >= 0) {
    const y = mapRange(0, yRange, [rect.y + rect.h, rect.y]);
    ops.push({ op: "line", x1: rect.x, y1: y, x2: rect.x + rect.w, y2: y, stroke: String(style.axis ?? "#334155") });
  }
  return ops;
}

export function rangeStyle(value: unknown, fallback: [number, number]): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return fallback;
  const [min, max] = value;
  return typeof min === "number" && typeof max === "number" && Number.isFinite(min) && Number.isFinite(max) ? [min, max] : fallback;
}

function mapRange(value: number, from: [number, number], to: [number, number]): number {
  const span = from[1] - from[0];
  if (span === 0) return to[0];
  return to[0] + ((value - from[0]) / span) * (to[1] - to[0]);
}
