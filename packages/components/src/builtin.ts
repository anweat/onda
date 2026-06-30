import type { Anchor, Cell, ComponentDefinition, Drawable, Point, Rect, SizeConstraint, SizeRequest, SpaceNode } from "@onda/contracts";
import { axisOps, projectPoint } from "./space.js";

const DEFAULT_ARRAY_STYLE = {
  fill: "#38bdf8",
  stroke: "#0f172a",
  text: "#e5e7eb",
  padding: 16,
  gap: 8,
};

const DEFAULT_ARRAY2D_STYLE = {
  fill: "#22c55e",
  stroke: "#052e16",
  text: "#f8fafc",
  padding: 16,
  gap: 6,
  columns: 3,
};

const DEFAULT_PLOT_STYLE: Record<string, unknown> = {
  stroke: "#38bdf8",
  fill: "#f59e0b",
  axis: "#334155",
  pointSize: 8,
  xRange: [-1, 1],
  yRange: [-1, 1],
};

export const array1DComponent: ComponentDefinition = {
  id: "trace/Array1D",
  consumes: "Cell[]",
  defaultStyle: DEFAULT_ARRAY_STYLE,
  verbs: ["appear", "move", "morph", "highlight"],
  measure(data: unknown, constraint: SizeConstraint): SizeRequest {
    const cells = asCells(data);
    return { w: Math.min(constraint.maxW, Math.max(240, cells.length * 56)), h: Math.min(220, constraint.maxH) };
  },
  anchors(data: unknown, rect: Rect, _space?: SpaceNode, style: Record<string, unknown> = {}): Anchor[] {
    const cells = asCells(data);
    return cellRects(cells, rect, { ...DEFAULT_ARRAY_STYLE, ...style }).map((cellRect, index) => ({
      name: `element_${index}`,
      point: { x: cellRect.x + cellRect.w / 2, y: cellRect.y },
    }));
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect): Drawable {
    const cells = asCells(data);
    const merged = { ...DEFAULT_ARRAY_STYLE, ...style };
    const rects = cellRects(cells, rect, merged);
    const maxValue = Math.max(1, ...cells.map((cell) => (typeof cell.v === "number" ? cell.v : 1)));
    const ops = rects.flatMap((cellRect, index) => {
      const cell = cells[index];
      const value = typeof cell.v === "number" ? cell.v : 1;
      const h = Math.max(18, (cellRect.h * value) / maxValue);
      const y = cellRect.y + cellRect.h - h;
      return [
        {
          op: "rect" as const,
          x: cellRect.x,
          y,
          w: cellRect.w,
          h,
          fill: String(merged.fill),
          stroke: String(merged.stroke),
          cellId: cell.id,
        },
        {
          op: "text" as const,
          x: cellRect.x + cellRect.w / 2,
          y: cellRect.y + cellRect.h - 6,
          text: String(cell.v),
          size: 14,
          fill: String(merged.text),
          cellId: cell.id,
          baseline: "bottom" as const,
        },
      ];
    });
    return { ops, bbox: rect };
  },
};

export const pointerComponent: ComponentDefinition = {
  id: "trace/Pointer",
  consumes: "number",
  defaultStyle: { fill: "#f59e0b", text: "#f8fafc", label: "" },
  verbs: ["appear", "move", "highlight"],
  measure(): SizeRequest {
    return { w: 56, h: 44, minW: 56, minH: 44, policyX: "fixed", policyY: "fixed" };
  },
  anchors(): Anchor[] {
    return [];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect): Drawable {
    const label = String(style.label ?? (typeof data === "number" ? data : ""));
    return {
      bbox: rect,
      ops: [
        {
          op: "path",
          d: `M ${rect.x + rect.w / 2} ${rect.y + rect.h} L ${rect.x + 8} ${rect.y + 10} L ${rect.x + rect.w - 8} ${rect.y + 10} Z`,
          fill: String(style.fill ?? "#f59e0b"),
        },
        {
          op: "text",
          x: rect.x + rect.w / 2,
          y: rect.y + 8,
          text: label,
          size: 14,
          fill: String(style.text ?? "#f8fafc"),
        },
      ],
    };
  },
};

export const array2DComponent: ComponentDefinition = {
  id: "trace/Array2D",
  consumes: "Cell[]",
  defaultStyle: DEFAULT_ARRAY2D_STYLE,
  verbs: ["appear", "move", "morph", "highlight"],
  measure(data: unknown, constraint: SizeConstraint): SizeRequest {
    const cells = asCells(data);
    const columns = gridColumns(DEFAULT_ARRAY2D_STYLE.columns, cells.length);
    const rows = Math.max(1, Math.ceil(cells.length / columns));
    return {
      w: Math.min(constraint.maxW, Math.max(220, columns * 58)),
      h: Math.min(constraint.maxH, Math.max(160, rows * 50)),
    };
  },
  anchors(data: unknown, rect: Rect, _space?: SpaceNode, style: Record<string, unknown> = {}): Anchor[] {
    const cells = asCells(data);
    const merged = { ...DEFAULT_ARRAY2D_STYLE, ...style };
    const rects = gridCellRects(cells, rect, merged);
    const columns = gridColumns(merged.columns, cells.length);
    return rects.flatMap((cellRect, index) => {
      const row = Math.floor(index / columns);
      const col = index % columns;
      const point = { x: cellRect.x + cellRect.w / 2, y: cellRect.y + cellRect.h / 2 };
      return [
        { name: `element_${index}`, point },
        { name: `cell_${row}_${col}`, point },
      ];
    });
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect): Drawable {
    const cells = asCells(data);
    const merged = { ...DEFAULT_ARRAY2D_STYLE, ...style };
    const rects = gridCellRects(cells, rect, merged);
    return {
      bbox: rect,
      ops: rects.flatMap((cellRect, index) => {
        const cell = cells[index];
        return [
          {
            op: "rect" as const,
            x: cellRect.x,
            y: cellRect.y,
            w: cellRect.w,
            h: cellRect.h,
            fill: String(merged.fill),
            stroke: String(merged.stroke),
            cellId: cell.id,
          },
          {
            op: "text" as const,
            x: cellRect.x + cellRect.w / 2,
            y: cellRect.y + cellRect.h / 2,
            text: String(cell.v),
            size: 14,
            fill: String(merged.text),
            cellId: cell.id,
          },
        ];
      }),
    };
  },
};

export const codeListingComponent: ComponentDefinition = {
  id: "source-listing",
  consumes: "string",
  defaultStyle: { text: "#d1d5db", background: "#020617", padding: 16, lineHeight: 22 },
  verbs: ["appear", "highlight"],
  measure(data: unknown, constraint: SizeConstraint): SizeRequest {
    const source = typeof data === "string" ? data : "";
    const lines = source.length > 0 ? source.split(/\r?\n/) : [""];
    const maxLineLength = Math.max(1, ...lines.map((line) => line.length));
    const padding = 16;
    const lineHeight = 22;
    const preferredW = padding * 2 + maxLineLength * 8.5;
    const preferredH = padding * 2 + lines.length * lineHeight;
    return {
      w: Math.min(constraint.maxW, Math.max(180, preferredW)),
      h: Math.min(constraint.maxH, Math.max(72, preferredH)),
      minW: Math.min(constraint.maxW, Math.max(120, Math.min(preferredW, 280))),
      minH: Math.min(constraint.maxH, Math.max(54, Math.min(preferredH, 180))),
      policyX: "preferred",
      policyY: "preferred",
    };
  },
  anchors(): Anchor[] {
    return [];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect): Drawable {
    const source = typeof data === "string" ? data : "";
    const padding = numberStyle(style.padding, 16);
    const lineHeight = numberStyle(style.lineHeight, 22);
    const lines = source.split(/\r?\n/);
    return {
      bbox: rect,
      ops: [
        { op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: String(style.background ?? "#020617") },
        ...lines.map((line, index) => ({
          op: "text" as const,
          x: rect.x + padding,
          y: rect.y + padding + index * lineHeight,
          text: line,
          size: 14,
          fill: String(style.text ?? "#d1d5db"),
          align: "left" as const,
          baseline: "top" as const,
        })),
      ],
    };
  },
};

export const curveComponent: ComponentDefinition = {
  id: "plot/Curve",
  consumes: "Point[]",
  defaultStyle: DEFAULT_PLOT_STYLE,
  verbs: ["appear", "highlight", "morph"],
  measure(_data: unknown, constraint: SizeConstraint): SizeRequest {
    return plotMeasure(constraint);
  },
  anchors(): Anchor[] {
    return [];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable {
    const merged = { ...DEFAULT_PLOT_STYLE, ...style };
    const points = asPoints(data);
    return {
      bbox: rect,
      ops: [...axisOps(space, rect, merged), ...polylineOps(points, rect, merged, space, String(merged.stroke))],
    };
  },
};

export const trajectoryComponent: ComponentDefinition = {
  id: "plot/Trajectory",
  consumes: "Point[]",
  defaultStyle: { ...DEFAULT_PLOT_STYLE, stroke: "#a78bfa", fill: "#f59e0b" },
  verbs: ["appear", "move", "highlight"],
  measure(_data: unknown, constraint: SizeConstraint): SizeRequest {
    return plotMeasure(constraint);
  },
  anchors(data: unknown, rect: Rect, space?: SpaceNode): Anchor[] {
    const points = asPoints(data);
    if (points.length === 0) return [];
    const last = projectPoint(space, rect, points[points.length - 1], DEFAULT_PLOT_STYLE);
    return [{ name: "latest", point: last }];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable {
    const merged: Record<string, unknown> = { ...DEFAULT_PLOT_STYLE, stroke: "#a78bfa", fill: "#f59e0b", ...style };
    const points = asPoints(data);
    const last = points.length > 0 ? projectPoint(space, rect, points[points.length - 1], merged) : undefined;
    return {
      bbox: rect,
      ops: [
        ...polylineOps(points, rect, merged, space, String(merged.stroke)),
        ...(last
          ? [
              {
                op: "rect" as const,
                x: last.x - numberStyle(merged.pointSize, 8) / 2,
                y: last.y - numberStyle(merged.pointSize, 8) / 2,
                w: numberStyle(merged.pointSize, 8),
                h: numberStyle(merged.pointSize, 8),
                fill: String(merged.fill),
                // 稳定 cellId：末点跨帧保持同一身份 → renderer 据此走 FLIP，
                // 末点沿曲线平滑滑动而非逐帧跳变。多条轨迹用 style.cellId 区分。
                cellId: String(merged.cellId ?? "trajectory_head"),
              },
            ]
          : []),
      ],
    };
  },
};

export const pointComponent: ComponentDefinition = {
  id: "plot/Point",
  consumes: "Point",
  defaultStyle: DEFAULT_PLOT_STYLE,
  verbs: ["appear", "move", "highlight"],
  measure(_data: unknown, constraint: SizeConstraint): SizeRequest {
    const size = Math.min(constraint.maxW, constraint.maxH, 160);
    return {
      w: Math.max(48, size),
      h: Math.max(48, size),
      minW: 48,
      minH: 48,
      aspect: 1,
      policyX: "minimum",
      policyY: "minimum",
    };
  },
  anchors(data: unknown, rect: Rect, space?: SpaceNode): Anchor[] {
    const point = asPoint(data);
    return point ? [{ name: "center", point: projectPoint(space, rect, point, DEFAULT_PLOT_STYLE) }] : [];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable {
    const merged = { ...DEFAULT_PLOT_STYLE, ...style };
    const point = asPoint(data);
    if (!point) return { bbox: rect, ops: [] };
    const mapped = projectPoint(space, rect, point, merged);
    const size = numberStyle(merged.pointSize, 8);
    return {
      bbox: rect,
      ops: [{ op: "rect", x: mapped.x - size / 2, y: mapped.y - size / 2, w: size, h: size, fill: String(merged.fill) }],
    };
  },
};

export const narratorComponent: ComponentDefinition = {
  id: "narrator",
  consumes: "string",
  defaultStyle: { fill: "#0f172a", stroke: "#38bdf8", text: "#f8fafc", padding: 18 },
  verbs: ["appear", "say", "highlight"],
  measure(data: unknown, constraint: SizeConstraint): SizeRequest {
    const text = typeof data === "string" ? data : "";
    const padding = 18;
    const fontSize = 18;
    const lineHeight = 26;
    const readableW = Math.min(constraint.maxW, Math.max(240, Math.min(760, text.length * fontSize * 0.55 + padding * 2)));
    const charsPerLine = Math.max(12, Math.floor((readableW - padding * 2) / (fontSize * 0.55)));
    const lines = Math.max(1, Math.ceil(Math.max(1, text.length) / charsPerLine));
    return {
      w: readableW,
      h: Math.min(constraint.maxH, padding * 2 + lines * lineHeight),
      minW: Math.min(constraint.maxW, 220),
      minH: Math.min(constraint.maxH, padding * 2 + lineHeight),
      policyX: "expanding",
      policyY: "preferred",
    };
  },
  anchors(_data: unknown, rect: Rect): Anchor[] {
    return [{ name: "bubble_anchor", point: { x: rect.x + rect.w / 2, y: rect.y } }];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect): Drawable {
    const padding = numberStyle(style.padding, 18);
    if (typeof data !== "string" || data.length === 0) return { bbox: rect, ops: [] };
    const lines = wrapText(data, Math.max(1, rect.w - padding * 2), 18);
    const lineHeight = 26;
    const blockH = lineHeight * lines.length;
    const startY = rect.y + Math.max(padding, (rect.h - blockH) / 2);
    return {
      bbox: rect,
      ops: [
        { op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: String(style.fill ?? "#0f172a"), stroke: String(style.stroke ?? "#38bdf8") },
        ...lines.map((line, index) => ({
          op: "text" as const,
          x: rect.x + padding,
          y: startY + index * lineHeight,
          text: line,
          size: 18,
          fill: String(style.textColor ?? style.text ?? "#f8fafc"),
          align: "left" as const,
          baseline: "top" as const,
        })),
      ],
    };
  },
};

function asCells(data: unknown): Cell[] {
  return Array.isArray(data) ? (data as Cell[]) : [];
}

function cellRects(cells: Cell[], rect: Rect, style: Record<string, unknown>): Rect[] {
  if (cells.length === 0) return [];
  const padding = numberStyle(style.padding, 16);
  const gap = numberStyle(style.gap, 8);
  const availableW = Math.max(1, rect.w - padding * 2 - gap * (cells.length - 1));
  const cellW = availableW / cells.length;
  const cellH = Math.max(1, rect.h - padding * 2);
  return cells.map((_, index) => ({
    x: rect.x + padding + index * (cellW + gap),
    y: rect.y + padding,
    w: cellW,
    h: cellH,
  }));
}

function gridCellRects(cells: Cell[], rect: Rect, style: Record<string, unknown>): Rect[] {
  if (cells.length === 0) return [];
  const padding = numberStyle(style.padding, 16);
  const gap = numberStyle(style.gap, 6);
  const columns = gridColumns(style.columns, cells.length);
  const rows = Math.ceil(cells.length / columns);
  const availableW = Math.max(1, rect.w - padding * 2 - gap * (columns - 1));
  const availableH = Math.max(1, rect.h - padding * 2 - gap * (rows - 1));
  const cellW = availableW / columns;
  const cellH = availableH / rows;
  return cells.map((_, index) => {
    const row = Math.floor(index / columns);
    const col = index % columns;
    return {
      x: rect.x + padding + col * (cellW + gap),
      y: rect.y + padding + row * (cellH + gap),
      w: cellW,
      h: cellH,
    };
  });
}

function gridColumns(value: unknown, cellCount: number): number {
  const numeric = numberStyle(value, Math.ceil(Math.sqrt(Math.max(1, cellCount))));
  return Math.max(1, Math.min(Math.max(1, cellCount), Math.floor(numeric)));
}

function polylineOps(points: Point[], rect: Rect, style: Record<string, unknown>, space: SpaceNode | undefined, stroke: string) {
  if (points.length < 2) return [];
  const mapped = points.map((point) => projectPoint(space, rect, point, style));
  return mapped.slice(1).map((point, index) => ({
    op: "line" as const,
    x1: mapped[index].x,
    y1: mapped[index].y,
    x2: point.x,
    y2: point.y,
    stroke,
  }));
}

function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const charsPerLine = Math.max(1, Math.floor(maxWidth / (fontSize * 0.55)));
  const words = text.split(/(\s+)/).filter((part) => part.length > 0);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current.length === 0 ? word.trimStart() : current + word;
    if (next.trim().length > charsPerLine && current.trim().length > 0) {
      lines.push(current.trimEnd());
      current = word.trimStart();
      continue;
    }
    current = next;
    while (current.length > charsPerLine) {
      lines.push(current.slice(0, charsPerLine));
      current = current.slice(charsPerLine);
    }
  }
  if (current.trim().length > 0) lines.push(current.trimEnd());
  return lines.length > 0 ? lines : [""];
}

function plotMeasure(constraint: SizeConstraint): SizeRequest {
  const size = Math.min(constraint.maxW, constraint.maxH, 420);
  return {
    w: Math.max(180, size),
    h: Math.max(180, size),
    minW: 160,
    minH: 160,
    aspect: 1,
    grow: 1,
    policyX: "expanding",
    policyY: "expanding",
  };
}

function asPoint(data: unknown): Point | undefined {
  if (!data || typeof data !== "object") return undefined;
  const point = data as { x?: unknown; y?: unknown };
  return typeof point.x === "number" && typeof point.y === "number" ? { x: point.x, y: point.y } : undefined;
}

function asPoints(data: unknown): Point[] {
  return Array.isArray(data) ? data.map(asPoint).filter((point): point is Point => Boolean(point)) : [];
}

function numberStyle(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
