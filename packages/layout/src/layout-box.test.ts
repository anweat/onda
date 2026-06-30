import { describe, expect, it } from "vitest";
import { columnBox, leafBox, rowBox } from "./layout-box.js";
import { normalizeSizeRequest } from "./size-request.js";

describe("layout boxes", () => {
  it("distributes row surplus by grow factor", () => {
    const row = rowBox(
      [
        leafBox("a", normalizeSizeRequest({ w: 100, h: 40, grow: 0 })),
        leafBox("b", normalizeSizeRequest({ w: 100, h: 40, grow: 1 })),
        leafBox("c", normalizeSizeRequest({ w: 100, h: 40, grow: 3 })),
      ],
      { gap: 16 },
    );

    const result = row.allocate({ x: 0, y: 0, w: 400, h: 80 });

    expect(result.rects.a.w).toBeCloseTo(100);
    expect(result.rects.b.w).toBeGreaterThan(100);
    expect(result.rects.c.w).toBeGreaterThan(result.rects.b.w);
    expect(result.rects.c.x + result.rects.c.w).toBeLessThanOrEqual(400);
  });

  it("respects max width before distributing remaining row surplus", () => {
    const row = rowBox(
      [
        leafBox("a", normalizeSizeRequest({ w: 100, h: 40 })),
        leafBox("b", normalizeSizeRequest({ w: 100, h: 40, grow: 1, maxW: 140 })),
        leafBox("c", normalizeSizeRequest({ w: 100, h: 40, grow: 1 })),
      ],
      { gap: 16 },
    );

    const result = row.allocate({ x: 0, y: 0, w: 500, h: 80 });

    expect(result.rects.b.w).toBeCloseTo(140);
    expect(result.rects.c.w).toBeGreaterThan(result.rects.b.w);
  });

  it("shrinks columns below preferred before violating minimum size", () => {
    const column = columnBox(
      [
        leafBox("a", normalizeSizeRequest({ w: 80, h: 120, minH: 60 })),
        leafBox("b", normalizeSizeRequest({ w: 80, h: 120, minH: 60 })),
      ],
      { gap: 20 },
    );

    const result = column.allocate({ x: 0, y: 0, w: 200, h: 180 });

    expect(result.rects.a.h).toBeLessThan(120);
    expect(result.rects.b.h).toBeLessThan(120);
    expect(result.rects.a.h).toBeGreaterThanOrEqual(60);
    expect(result.rects.b.h).toBeGreaterThanOrEqual(60);
    expect(result.diagnostics).toHaveLength(0);
  });

  it("keeps finite rects and reports density when shortage is below total minimum", () => {
    const column = columnBox(
      [
        leafBox("a", normalizeSizeRequest({ w: 80, h: 120, minH: 90 })),
        leafBox("b", normalizeSizeRequest({ w: 80, h: 120, minH: 90 })),
      ],
      { gap: 20 },
    );

    const result = column.allocate({ x: 0, y: 0, w: 200, h: 120 });

    expect(result.rects.a.h).toBeGreaterThan(0);
    expect(result.rects.b.h).toBeGreaterThan(0);
    expect(result.rects.b.y + result.rects.b.h).toBeLessThanOrEqual(120);
    expect(result.diagnostics).toEqual([expect.objectContaining({ type: "too_dense" })]);
  });

  it("keeps nested leaf ids in density diagnostics", () => {
    const nested = rowBox(
      [
        leafBox("a", normalizeSizeRequest({ w: 80, h: 80, minW: 80 })),
        columnBox([
          leafBox("b", normalizeSizeRequest({ w: 80, h: 80, minW: 80 })),
          leafBox("c", normalizeSizeRequest({ w: 80, h: 80, minW: 80 })),
        ]),
      ],
      { gap: 20 },
    );

    const result = nested.allocate({ x: 0, y: 0, w: 100, h: 120 });

    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "too_dense", elements: ["a", "b", "c"] })]));
  });

  it("centers fixed leaves inside larger allocated slots", () => {
    const leaf = leafBox("fixed", normalizeSizeRequest({ w: 80, h: 40, policyX: "fixed", policyY: "fixed" }), {
      alignX: "center",
      alignY: "center",
    });

    const result = leaf.allocate({ x: 10, y: 20, w: 200, h: 100 });

    expect(result.rects.fixed).toEqual({ x: 70, y: 50, w: 80, h: 40 });
  });
});
