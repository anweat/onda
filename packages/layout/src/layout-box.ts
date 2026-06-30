import type { Diagnostic, Rect, SizeConstraint } from "@onda/contracts";
import type { BoxAlign, NormalizedSizeRequest } from "./size-request.js";

export type BoxKind = "leaf" | "row" | "column" | "grid" | "overlay" | "group";

export interface AllocationResult {
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}

export interface LayoutBox {
  kind: BoxKind;
  measure(constraint: SizeConstraint): NormalizedSizeRequest;
  allocate(rect: Rect): AllocationResult;
  leafIds(): string[];
}

interface LeafOptions {
  alignX?: BoxAlign;
  alignY?: BoxAlign;
}

interface FlexOptions {
  gap?: number;
}

interface GridOptions {
  gap?: number;
  columns?: number;
}

type Axis = "x" | "y";
const MIN_DENSE_SIZE = 0.001;

export function leafBox(id: string, request: NormalizedSizeRequest, options: LeafOptions = {}): LayoutBox {
  const measured = { ...request, alignX: options.alignX ?? request.alignX, alignY: options.alignY ?? request.alignY };
  return {
    kind: "leaf",
    measure: () => measured,
    allocate: (rect) => {
      const fitted = fitLeafRect(rect, measured);
      return {
        rects: { [id]: fitted },
        diagnostics: fitted.w + 0.0001 < measured.minW || fitted.h + 0.0001 < measured.minH ? [denseDiagnostic([id])] : [],
      };
    },
    leafIds: () => [id],
  };
}

export function rowBox(children: LayoutBox[], options: FlexOptions = {}): LayoutBox {
  return flexBox("row", children, options);
}

export function columnBox(children: LayoutBox[], options: FlexOptions = {}): LayoutBox {
  return flexBox("column", children, options);
}

export function gridBox(children: LayoutBox[], options: GridOptions = {}): LayoutBox {
  const gap = options.gap ?? 0;
  return {
    kind: "grid",
    measure: (constraint) => measureGrid(children, gap, gridColumns(children.length, options.columns), constraint),
    allocate: (rect) => allocateGrid(children, gap, gridColumns(children.length, options.columns), rect),
    leafIds: () => children.flatMap((child) => child.leafIds()),
  };
}

function flexBox(kind: "row" | "column", children: LayoutBox[], options: FlexOptions): LayoutBox {
  const axis: Axis = kind === "row" ? "x" : "y";
  const gap = options.gap ?? 0;
  return {
    kind,
    measure: (constraint) => measureFlex(axis, children, gap, constraint),
    allocate: (rect) => allocateFlex(axis, children, gap, rect),
    leafIds: () => children.flatMap((child) => child.leafIds()),
  };
}

function measureFlex(axis: Axis, children: LayoutBox[], gap: number, constraint: SizeConstraint): NormalizedSizeRequest {
  const measured = children.map((child) => child.measure(constraint));
  const gapTotal = gap * Math.max(0, children.length - 1);
  const mainPreferred = sum(measured.map((item) => mainPreferredSize(axis, item))) + gapTotal;
  const crossPreferred = max(measured.map((item) => crossPreferredSize(axis, item)));
  const mainMin = sum(measured.map((item) => mainMinSize(axis, item))) + gapTotal;
  const crossMin = max(measured.map((item) => crossMinSize(axis, item)));
  const mainGrow = sum(measured.map((item) => mainGrowSize(axis, item)));
  const crossGrow = max(measured.map((item) => crossGrowSize(axis, item)));
  return {
    preferredW: axis === "x" ? mainPreferred : crossPreferred,
    preferredH: axis === "x" ? crossPreferred : mainPreferred,
    minW: axis === "x" ? mainMin : crossMin,
    minH: axis === "x" ? crossMin : mainMin,
    growX: axis === "x" ? mainGrow : crossGrow,
    growY: axis === "x" ? crossGrow : mainGrow,
    policyX: "preferred",
    policyY: "preferred",
    alignX: "stretch",
    alignY: "stretch",
    hasMeasure: measured.some((item) => item.hasMeasure),
  };
}

function allocateFlex(axis: Axis, children: LayoutBox[], gap: number, rect: Rect): AllocationResult {
  const measured = children.map((child) => child.measure({ maxW: rect.w, maxH: rect.h }));
  const actualGap = fitGap(mainRectSize(axis, rect), children.length, gap);
  const gapTotal = actualGap * Math.max(0, children.length - 1);
  const available = Math.max(MIN_DENSE_SIZE, mainRectSize(axis, rect) - gapTotal);
  const sizes = allocateMainSizes(axis, measured, available);
  const diagnostics = sizes.dense ? [denseDiagnostic(flattenLeafIds(children))] : [];
  const rects: Record<string, Rect> = {};
  let cursor = axis === "x" ? rect.x : rect.y;
  children.forEach((child, index) => {
    const slot =
      axis === "x"
        ? { x: cursor, y: rect.y, w: sizes.values[index], h: rect.h }
        : { x: rect.x, y: cursor, w: rect.w, h: sizes.values[index] };
    const allocated = child.allocate(slot);
    Object.assign(rects, allocated.rects);
    if (!sizes.dense) diagnostics.push(...allocated.diagnostics);
    cursor += sizes.values[index] + actualGap;
  });
  return { rects, diagnostics };
}

function measureGrid(children: LayoutBox[], gap: number, columns: number, constraint: SizeConstraint): NormalizedSizeRequest {
  const measured = children.map((child) => child.measure(constraint));
  const rows = gridRows(children.length, columns);
  const columnRequests = gridTrackRequests("x", measured, columns);
  const rowRequests = gridTrackRequests("y", measured, rows, columns);
  const gapW = gap * Math.max(0, columns - 1);
  const gapH = gap * Math.max(0, rows - 1);
  return {
    preferredW: sum(columnRequests.map((item) => item.preferredW)) + gapW,
    preferredH: sum(rowRequests.map((item) => item.preferredH)) + gapH,
    minW: sum(columnRequests.map((item) => item.minW)) + gapW,
    minH: sum(rowRequests.map((item) => item.minH)) + gapH,
    growX: sum(columnRequests.map((item) => item.growX)),
    growY: sum(rowRequests.map((item) => item.growY)),
    policyX: "preferred",
    policyY: "preferred",
    alignX: "stretch",
    alignY: "stretch",
    hasMeasure: measured.some((item) => item.hasMeasure),
  };
}

function allocateGrid(children: LayoutBox[], gap: number, columns: number, rect: Rect): AllocationResult {
  if (children.length === 0) return { rects: {}, diagnostics: [] };
  const measured = children.map((child) => child.measure({ maxW: rect.w, maxH: rect.h }));
  const rows = gridRows(children.length, columns);
  const gapX = fitGap(rect.w, columns, gap);
  const gapY = fitGap(rect.h, rows, gap);
  const gapW = gapX * Math.max(0, columns - 1);
  const gapH = gapY * Math.max(0, rows - 1);
  const columnRequests = gridTrackRequests("x", measured, columns);
  const rowRequests = gridTrackRequests("y", measured, rows, columns);
  const widths = allocateMainSizes("x", columnRequests, Math.max(1, rect.w - gapW));
  const heights = allocateMainSizes("y", rowRequests, Math.max(1, rect.h - gapH));
  const diagnostics = widths.dense || heights.dense ? [denseDiagnostic(flattenLeafIds(children))] : [];
  const rects: Record<string, Rect> = {};
  children.forEach((child, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const slot = {
      x: rect.x + sum(widths.values.slice(0, col)) + gapX * col,
      y: rect.y + sum(heights.values.slice(0, row)) + gapY * row,
      w: widths.values[col],
      h: heights.values[row],
    };
    const allocated = child.allocate(slot);
    Object.assign(rects, allocated.rects);
    if (!widths.dense && !heights.dense) diagnostics.push(...allocated.diagnostics);
  });
  return { rects, diagnostics };
}

function allocateMainSizes(axis: Axis, measured: NormalizedSizeRequest[], available: number): { values: number[]; dense: boolean } {
  const preferred = measured.map((item) => mainPreferredSize(axis, item));
  const mins = measured.map((item) => mainMinSize(axis, item));
  const maxes = measured.map((item) => mainMaxSize(axis, item));
  const preferredTotal = sum(preferred);
  const minTotal = sum(mins);
  if (available >= preferredTotal) return { values: distributeSurplus(axis, measured, preferred, maxes, available - preferredTotal), dense: false };
  if (available >= minTotal) return { values: shrinkToFit(preferred, mins, preferredTotal - available), dense: false };
  if (minTotal <= 0) return { values: measured.map(() => available / Math.max(1, measured.length)), dense: true };
  return { values: mins.map((min) => (min / minTotal) * available), dense: true };
}

function gridTrackRequests(axis: Axis, measured: NormalizedSizeRequest[], trackCount: number, columns = trackCount): NormalizedSizeRequest[] {
  return Array.from({ length: trackCount }, (_, track) => {
    const items = measured.filter((_, index) => (axis === "x" ? index % columns === track : Math.floor(index / columns) === track));
    return trackRequest(axis, items);
  });
}

function trackRequest(axis: Axis, items: NormalizedSizeRequest[]): NormalizedSizeRequest {
  const preferred = max(items.map((item) => mainPreferredSize(axis, item)));
  const min = max(items.map((item) => mainMinSize(axis, item)));
  const finiteMaxes = items.map((item) => mainMaxSize(axis, item)).filter((value): value is number => value !== undefined);
  const grow = max(items.map((item) => mainGrowSize(axis, item)));
  return {
    preferredW: axis === "x" ? preferred : 1,
    preferredH: axis === "x" ? 1 : preferred,
    minW: axis === "x" ? min : 1,
    minH: axis === "x" ? 1 : min,
    maxW: axis === "x" && finiteMaxes.length === items.length ? max(finiteMaxes) : undefined,
    maxH: axis === "y" && finiteMaxes.length === items.length ? max(finiteMaxes) : undefined,
    growX: axis === "x" ? grow : 0,
    growY: axis === "x" ? 0 : grow,
    policyX: "preferred",
    policyY: "preferred",
    alignX: "stretch",
    alignY: "stretch",
    hasMeasure: items.some((item) => item.hasMeasure),
  };
}

function gridColumns(count: number, requested: number | undefined): number {
  if (count <= 0) return 1;
  return Math.max(1, Math.min(count, Math.floor(requested ?? Math.ceil(Math.sqrt(count)))));
}

function gridRows(count: number, columns: number): number {
  return Math.max(1, Math.ceil(count / Math.max(1, columns)));
}

function distributeSurplus(
  axis: Axis,
  measured: NormalizedSizeRequest[],
  preferred: number[],
  maxes: Array<number | undefined>,
  surplus: number,
): number[] {
  const sizes = [...preferred];
  let remaining = surplus;
  const active = new Set(measured.map((_, index) => index).filter((index) => mainGrowSize(axis, measured[index]) > 0));
  while (remaining > 0.0001 && active.size > 0) {
    const growTotal = sum([...active].map((index) => mainGrowSize(axis, measured[index])));
    let distributed = 0;
    for (const index of [...active]) {
      const share = remaining * (mainGrowSize(axis, measured[index]) / growTotal);
      const max = maxes[index];
      const next = max === undefined ? sizes[index] + share : Math.min(max, sizes[index] + share);
      distributed += next - sizes[index];
      sizes[index] = next;
      if (max !== undefined && sizes[index] >= max) active.delete(index);
    }
    if (distributed <= 0.0001) break;
    remaining -= distributed;
  }
  return sizes;
}

function shrinkToFit(preferred: number[], mins: number[], shortage: number): number[] {
  const sizes = [...preferred];
  let remaining = shortage;
  const active = new Set(preferred.map((_, index) => index).filter((index) => preferred[index] > mins[index]));
  while (remaining > 0.0001 && active.size > 0) {
    const capacityTotal = sum([...active].map((index) => sizes[index] - mins[index]));
    let reduced = 0;
    for (const index of [...active]) {
      const capacity = sizes[index] - mins[index];
      const share = remaining * (capacity / capacityTotal);
      const next = Math.max(mins[index], sizes[index] - share);
      reduced += sizes[index] - next;
      sizes[index] = next;
      if (sizes[index] <= mins[index]) active.delete(index);
    }
    if (reduced <= 0.0001) break;
    remaining -= reduced;
  }
  return sizes;
}

function fitLeafRect(slot: Rect, request: NormalizedSizeRequest): Rect {
  const w = fitAxis(slot.w, request.preferredW, request.minW, request.maxW, request.policyX, request.alignX);
  const h = fitAxis(slot.h, request.preferredH, request.minH, request.maxH, request.policyY, request.alignY);
  return {
    x: alignOffset(slot.x, slot.w, w, request.alignX),
    y: alignOffset(slot.y, slot.h, h, request.alignY),
    w,
    h,
  };
}

function fitAxis(slotSize: number, preferred: number, min: number, max: number | undefined, policy: string, align: BoxAlign): number {
  if (align === "stretch" && policy !== "fixed") return Math.max(0, Math.min(max ?? slotSize, slotSize));
  if (policy === "fixed") return Math.min(slotSize, preferred);
  return Math.max(1, Math.min(slotSize, Math.max(min, Math.min(max ?? preferred, preferred))));
}

function alignOffset(start: number, slotSize: number, size: number, align: BoxAlign): number {
  if (align === "center") return start + (slotSize - size) / 2;
  if (align === "end") return start + slotSize - size;
  return start;
}

function denseDiagnostic(elements: string[]): Diagnostic {
  return {
    type: "too_dense",
    severity: "warning",
    elements,
    suggestions: ["减少同屏元素数量", "将该组件拆到单独 beat 或增大画布"],
  };
}

function flattenLeafIds(children: LayoutBox[]): string[] {
  return children.flatMap((child) => child.leafIds());
}

function fitGap(mainSize: number, count: number, requestedGap: number): number {
  if (count <= 1 || requestedGap <= 0) return 0;
  const maxGap = Math.max(0, (mainSize - MIN_DENSE_SIZE * count) / (count - 1));
  return Math.min(requestedGap, maxGap);
}

function mainRectSize(axis: Axis, rect: Rect): number {
  return axis === "x" ? rect.w : rect.h;
}

function mainPreferredSize(axis: Axis, item: NormalizedSizeRequest): number {
  return axis === "x" ? item.preferredW : item.preferredH;
}

function crossPreferredSize(axis: Axis, item: NormalizedSizeRequest): number {
  return axis === "x" ? item.preferredH : item.preferredW;
}

function mainMinSize(axis: Axis, item: NormalizedSizeRequest): number {
  return axis === "x" ? item.minW : item.minH;
}

function crossMinSize(axis: Axis, item: NormalizedSizeRequest): number {
  return axis === "x" ? item.minH : item.minW;
}

function mainMaxSize(axis: Axis, item: NormalizedSizeRequest): number | undefined {
  return axis === "x" ? item.maxW : item.maxH;
}

function mainGrowSize(axis: Axis, item: NormalizedSizeRequest): number {
  return axis === "x" ? item.growX : item.growY;
}

function crossGrowSize(axis: Axis, item: NormalizedSizeRequest): number {
  return axis === "x" ? item.growY : item.growX;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function max(values: number[]): number {
  return values.length === 0 ? 1 : Math.max(...values);
}
