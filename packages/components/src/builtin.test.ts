import { describe, expect, it } from "vitest";
import type { Cell, Rect, SpaceNode } from "@onda/contracts";
import {
  array1DComponent,
  array2DComponent,
  codeListingComponent,
  createBuiltinRegistry,
  curveComponent,
  narratorComponent,
  pointComponent,
  pointerComponent,
  trajectoryComponent,
} from "./index.js";

describe("builtin components", () => {
  const cells: Cell[] = [
    { id: "c0", v: 3 },
    { id: "c1", v: 1 },
    { id: "c2", v: 2 },
  ];
  const rect: Rect = { x: 100, y: 80, w: 300, h: 160 };

  it("registers MVP components", () => {
    const registry = createBuiltinRegistry();
    expect(registry.get("trace/Array1D")).toBeDefined();
    expect(registry.get("trace/Array2D")).toBeDefined();
    expect(registry.get("trace/Pointer")).toBeDefined();
    expect(registry.get("source-listing")).toBeDefined();
    expect(registry.get("narrator")).toBeDefined();
    expect(registry.get("plot/Curve")).toBeDefined();
    expect(registry.get("plot/Trajectory")).toBeDefined();
    expect(registry.get("plot/Point")).toBeDefined();
  });

  it("renders one cell rect per Array1D cell with stable cell ids", () => {
    const drawable = array1DComponent.render(cells, {}, rect);
    const cellRects = drawable.ops.filter((op): op is Extract<typeof op, { op: "rect" }> => op.op === "rect" && Boolean(op.cellId));
    expect(cellRects.map((op) => op.cellId)).toEqual(["c0", "c1", "c2"]);
  });

  it("exposes element anchors for each Array1D cell", () => {
    const anchors = array1DComponent.anchors(cells, rect);
    expect(anchors.map((anchor) => anchor.name)).toEqual(["element_0", "element_1", "element_2"]);
    expect(anchors[1].point.x).toBeGreaterThan(anchors[0].point.x);
  });

  it("aligns Array1D anchors with styled render geometry", () => {
    const styled = { padding: 24, gap: 24 };
    const anchors = array1DComponent.anchors(cells, rect, undefined, styled);
    const drawable = array1DComponent.render(cells, styled, rect);
    const cellRects = drawable.ops.filter((op): op is Extract<typeof op, { op: "rect" }> => op.op === "rect" && Boolean(op.cellId));

    expect(anchors[2].point.x).toBeCloseTo(cellRects[2].x + cellRects[2].w / 2);
    expect(anchors[2].point.y).toBeCloseTo(rect.y + styled.padding);
  });

  it("renders Array2D cells in a column-constrained grid", () => {
    const drawable = array2DComponent.render(cells, { columns: 2 }, rect);
    const cellRects = drawable.ops.filter((op): op is Extract<typeof op, { op: "rect" }> => op.op === "rect" && Boolean(op.cellId));

    expect(cellRects.map((op) => op.cellId)).toEqual(["c0", "c1", "c2"]);
    expect(cellRects[1].x).toBeGreaterThan(cellRects[0].x);
    expect(cellRects[2].y).toBeGreaterThan(cellRects[0].y);
  });

  it("aligns Array2D anchors with styled column geometry", () => {
    const styled = { columns: 2, padding: 20, gap: 12 };
    const anchors = array2DComponent.anchors(cells, rect, undefined, styled);
    const drawable = array2DComponent.render(cells, styled, rect);
    const cellRects = drawable.ops.filter((op): op is Extract<typeof op, { op: "rect" }> => op.op === "rect" && Boolean(op.cellId));

    expect(anchors.find((anchor) => anchor.name === "element_2")?.point).toMatchObject({
      x: cellRects[2].x + cellRects[2].w / 2,
      y: cellRects[2].y + cellRects[2].h / 2,
    });
    expect(anchors.map((anchor) => anchor.name)).toContain("cell_1_0");
  });

  it("exposes Array2D anchors by linear index and row-column name", () => {
    const anchors = array2DComponent.anchors(cells, rect);
    const names = anchors.map((anchor) => anchor.name);

    expect(names).toContain("element_0");
    expect(names).toContain("cell_0_0");
    expect(names).toContain("cell_0_2");
  });

  it("renders narrator text in a speech panel", () => {
    const drawable = narratorComponent.render("Swap the larger value to the right.", {}, { x: 10, y: 20, w: 300, h: 80 });
    const textOp = drawable.ops.find((op): op is Extract<typeof op, { op: "text" }> => op.op === "text");

    expect(drawable.ops.some((op) => op.op === "rect")).toBe(true);
    expect(textOp?.text).toContain("Swap");
    expect(textOp?.align).toBe("left");
    expect(textOp?.baseline).toBe("top");
  });

  it("wraps narrator text inside its measured panel", () => {
    const text = "A longer narration should wrap across multiple visual lines rather than drawing one unbounded text operation.";
    const measured = narratorComponent.measure!(text, { maxW: 360, maxH: 240 });
    const drawable = narratorComponent.render(text, {}, { x: 10, y: 20, w: measured.w, h: measured.h });
    const textOps = drawable.ops.filter((op): op is Extract<typeof op, { op: "text" }> => op.op === "text");

    expect(textOps.length).toBeGreaterThan(1);
    expect(textOps.every((op) => op.x >= 10 && op.x <= 10 + measured.w)).toBe(true);
    expect(textOps.every((op) => op.y >= 20 && op.y <= 20 + measured.h)).toBe(true);
  });

  it("keeps Array1D render operations inside its bbox", () => {
    const drawable = array1DComponent.render(cells, {}, rect);

    expect(drawable.ops.every((op) => opWithinRect(op, drawable.bbox))).toBe(true);
  });

  it("does not render a narrator panel before text is available", () => {
    const drawable = narratorComponent.render(undefined, {}, { x: 10, y: 20, w: 300, h: 80 });

    expect(drawable.ops).toEqual([]);
  });

  it("renders code listing lines from the left padding edge", () => {
    const drawable = codeListingComponent.render("let i = 0;\ni++;", {}, { x: 10, y: 20, w: 300, h: 80 });
    const textOps = drawable.ops.filter((op): op is Extract<typeof op, { op: "text" }> => op.op === "text");

    expect(textOps).toHaveLength(2);
    expect(textOps[0].x).toBe(26);
    expect(textOps[0].align).toBe("left");
    expect(textOps[0].baseline).toBe("top");
  });

  it("measures code listings from line count and longest line length", () => {
    const short = codeListingComponent.measure?.("let i = 0;", { maxW: 800, maxH: 600 });
    const long = codeListingComponent.measure?.("let accumulatedValue = previous[index] + current[index];\nreturn accumulatedValue;", {
      maxW: 800,
      maxH: 600,
    });

    expect(short?.w).toBeGreaterThan(0);
    expect(long?.w).toBeGreaterThan(short?.w ?? 0);
    expect(long?.h).toBeGreaterThan(short?.h ?? 0);
    expect(long?.minW).toBeGreaterThan(0);
    expect(long?.minH).toBeGreaterThan(0);
  });

  it("measures narrator height from text length", () => {
    const short = narratorComponent.measure?.("Short note.", { maxW: 480, maxH: 240 });
    const long = narratorComponent.measure?.(
      "A longer narration should wrap across multiple visual lines so the overlay reserves enough vertical space.",
      { maxW: 480, maxH: 240 },
    );

    expect(short?.h).toBeGreaterThan(0);
    expect(long?.h).toBeGreaterThan(short?.h ?? 0);
    expect(long?.w).toBeLessThanOrEqual(480);
  });

  it("maps Curve points through a cartesian2d space", () => {
    const space: SpaceNode = { id: "plot", adapter: "cartesian2d", config: { xRange: [-1, 1], yRange: [0, 1] } };
    const drawable = curveComponent.render(
      [
        { x: -1, y: 0 },
        { x: 1, y: 1 },
      ],
      {},
      { x: 10, y: 20, w: 200, h: 100 },
      space,
    );
    const diagonal = drawable.ops.find((op): op is Extract<typeof op, { op: "line" }> => op.op === "line" && op.stroke === "#38bdf8")!;

    expect(diagonal).toMatchObject({ x1: 10, y1: 120, x2: 210, y2: 20 });
  });

  it("measures plot-like components with square aspect intent", () => {
    const constraint = { maxW: 640, maxH: 360 };

    expect(curveComponent.measure?.([], constraint)).toMatchObject({ aspect: 1, policyX: "expanding", policyY: "expanding" });
    expect(trajectoryComponent.measure?.([], constraint)).toMatchObject({ aspect: 1, policyX: "expanding", policyY: "expanding" });
    expect(pointComponent.measure?.({ x: 0, y: 0 }, constraint)).toMatchObject({ aspect: 1, policyX: "minimum", policyY: "minimum" });
  });

  it("measures pointers as fixed anchored affordances", () => {
    expect(pointerComponent.measure?.(0, { maxW: 200, maxH: 200 })).toMatchObject({
      w: 56,
      h: 44,
      minW: 56,
      minH: 44,
      policyX: "fixed",
      policyY: "fixed",
    });
  });

  it("renders Trajectory latest-point anchor in cartesian space", () => {
    const space: SpaceNode = { id: "plot", adapter: "cartesian2d", config: { xRange: [0, 2], yRange: [0, 2] } };
    const anchors = trajectoryComponent.anchors(
      [
        { x: 0, y: 0 },
        { x: 2, y: 2 },
      ],
      { x: 10, y: 20, w: 200, h: 100 },
      space,
    );

    expect(anchors).toEqual([{ name: "latest", point: { x: 210, y: 20 } }]);
  });

  it("renders Trajectory latest point with a stable cell id", () => {
    const drawable = trajectoryComponent.render(
      [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      { cellId: "gd_head" },
      { x: 10, y: 20, w: 200, h: 100 },
    );
    const latest = drawable.ops.find((op): op is Extract<typeof op, { op: "rect" }> => op.op === "rect" && Boolean(op.cellId));

    expect(latest?.cellId).toBe("gd_head");
  });

  it("renders a Point in cartesian space", () => {
    const space: SpaceNode = { id: "plot", adapter: "cartesian2d", config: { xRange: [0, 2], yRange: [0, 2] } };
    const drawable = pointComponent.render({ x: 1, y: 1 }, { pointSize: 10 }, { x: 10, y: 20, w: 200, h: 100 }, space);
    const point = drawable.ops.find((op): op is Extract<typeof op, { op: "rect" }> => op.op === "rect")!;

    expect(point).toMatchObject({ x: 105, y: 65, w: 10, h: 10 });
  });
});

function opWithinRect(op: ReturnType<typeof array1DComponent.render>["ops"][number], rect: Rect): boolean {
  if (op.op === "rect") {
    return op.x >= rect.x && op.y >= rect.y && op.x + op.w <= rect.x + rect.w && op.y + op.h <= rect.y + rect.h;
  }
  if (op.op === "text") {
    return op.x >= rect.x && op.x <= rect.x + rect.w && op.y >= rect.y && op.y <= rect.y + rect.h;
  }
  if (op.op === "line") {
    return (
      op.x1 >= rect.x &&
      op.x1 <= rect.x + rect.w &&
      op.y1 >= rect.y &&
      op.y1 <= rect.y + rect.h &&
      op.x2 >= rect.x &&
      op.x2 <= rect.x + rect.w &&
      op.y2 >= rect.y &&
      op.y2 <= rect.y + rect.h
    );
  }
  return true;
}
