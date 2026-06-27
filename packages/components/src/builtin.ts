import type { Anchor, Cell, ComponentDefinition, Drawable, Point, Rect, SizeConstraint, SizeRequest, SpaceNode } from "@onda/contracts";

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
  anchors(data: unknown, rect: Rect): Anchor[] {
    const cells = asCells(data);
    return cellRects(cells, rect, DEFAULT_ARRAY_STYLE).map((cellRect, index) => ({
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
          y: rect.y + rect.h + 18,
          text: String(cell.v),
          size: 14,
          fill: String(merged.text),
          cellId: cell.id,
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
  anchors(data: unknown, rect: Rect): Anchor[] {
    const cells = asCells(data);
    const rects = gridCellRects(cells, rect, DEFAULT_ARRAY2D_STYLE);
    const columns = gridColumns(DEFAULT_ARRAY2D_STYLE.columns, cells.length);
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
  anchors(): Anchor[] {
    return [];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable {
    const merged = { ...DEFAULT_PLOT_STYLE, ...style };
    const points = asPoints(data);
    return {
      bbox: rect,
      ops: [...axisOps(rect, merged, space), ...polylineOps(points, rect, merged, space, String(merged.stroke))],
    };
  },
};

export const trajectoryComponent: ComponentDefinition = {
  id: "plot/Trajectory",
  consumes: "Point[]",
  defaultStyle: { ...DEFAULT_PLOT_STYLE, stroke: "#a78bfa", fill: "#f59e0b" },
  verbs: ["appear", "move", "highlight"],
  anchors(data: unknown, rect: Rect, space?: SpaceNode): Anchor[] {
    const points = asPoints(data);
    if (points.length === 0) return [];
    const last = mapCartesianPoint(points[points.length - 1], rect, DEFAULT_PLOT_STYLE, space);
    return [{ name: "latest", point: last }];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable {
    const merged: Record<string, unknown> = { ...DEFAULT_PLOT_STYLE, stroke: "#a78bfa", fill: "#f59e0b", ...style };
    const points = asPoints(data);
    const last = points.length > 0 ? mapCartesianPoint(points[points.length - 1], rect, merged, space) : undefined;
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
  anchors(data: unknown, rect: Rect, space?: SpaceNode): Anchor[] {
    const point = asPoint(data);
    return point ? [{ name: "center", point: mapCartesianPoint(point, rect, DEFAULT_PLOT_STYLE, space) }] : [];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable {
    const merged = { ...DEFAULT_PLOT_STYLE, ...style };
    const point = asPoint(data);
    if (!point) return { bbox: rect, ops: [] };
    const mapped = mapCartesianPoint(point, rect, merged, space);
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
  anchors(_data: unknown, rect: Rect): Anchor[] {
    return [{ name: "bubble_anchor", point: { x: rect.x + rect.w / 2, y: rect.y } }];
  },
  render(data: unknown, style: Record<string, unknown>, rect: Rect): Drawable {
    const padding = numberStyle(style.padding, 18);
    if (typeof data !== "string" || data.length === 0) return { bbox: rect, ops: [] };
    return {
      bbox: rect,
      ops: [
        { op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: String(style.fill ?? "#0f172a"), stroke: String(style.stroke ?? "#38bdf8") },
        {
          op: "text",
          x: rect.x + padding,
          y: rect.y + rect.h / 2,
          text: data,
          size: 18,
          fill: String(style.textColor ?? style.text ?? "#f8fafc"),
          align: "left",
          baseline: "middle",
        },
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
  const mapped = points.map((point) => mapCartesianPoint(point, rect, style, space));
  return mapped.slice(1).map((point, index) => ({
    op: "line" as const,
    x1: mapped[index].x,
    y1: mapped[index].y,
    x2: point.x,
    y2: point.y,
    stroke,
  }));
}

function axisOps(rect: Rect, style: Record<string, unknown>, space: SpaceNode | undefined) {
  const xRange = rangeStyle(space?.config?.xRange ?? style.xRange, [-1, 1]);
  const yRange = rangeStyle(space?.config?.yRange ?? style.yRange, [-1, 1]);
  const ops = [];
  if (xRange[0] <= 0 && xRange[1] >= 0) {
    const x = mapRange(0, xRange, [rect.x, rect.x + rect.w]);
    ops.push({ op: "line" as const, x1: x, y1: rect.y, x2: x, y2: rect.y + rect.h, stroke: String(style.axis ?? "#334155") });
  }
  if (yRange[0] <= 0 && yRange[1] >= 0) {
    const y = mapRange(0, yRange, [rect.y + rect.h, rect.y]);
    ops.push({ op: "line" as const, x1: rect.x, y1: y, x2: rect.x + rect.w, y2: y, stroke: String(style.axis ?? "#334155") });
  }
  return ops;
}

function mapCartesianPoint(point: Point, rect: Rect, style: Record<string, unknown>, space: SpaceNode | undefined): Point {
  const xRange = rangeStyle(space?.config?.xRange ?? style.xRange, [-1, 1]);
  const yRange = rangeStyle(space?.config?.yRange ?? style.yRange, [-1, 1]);
  return {
    x: mapRange(point.x, xRange, [rect.x, rect.x + rect.w]),
    y: mapRange(point.y, yRange, [rect.y + rect.h, rect.y]),
  };
}

function mapRange(value: number, from: [number, number], to: [number, number]): number {
  const span = from[1] - from[0];
  if (span === 0) return to[0];
  return to[0] + ((value - from[0]) / span) * (to[1] - to[0]);
}

function rangeStyle(value: unknown, fallback: [number, number]): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return fallback;
  const [min, max] = value;
  return typeof min === "number" && typeof max === "number" && Number.isFinite(min) && Number.isFinite(max) ? [min, max] : fallback;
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
