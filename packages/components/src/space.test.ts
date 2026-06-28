import { describe, expect, it } from "vitest";
import type { Rect, SpaceNode } from "@onda/contracts";
import { axisOps, projectPoint, rangeStyle } from "./space.js";

describe("cartesian space helpers", () => {
  const rect: Rect = { x: 10, y: 20, w: 200, h: 100 };

  it("projects cartesian points into screen coordinates with an inverted y axis", () => {
    const space: SpaceNode = { id: "plot", adapter: "cartesian2d", config: { xRange: [-1, 1], yRange: [0, 2] } };

    expect(projectPoint(space, rect, { x: -1, y: 0 })).toEqual({ x: 10, y: 120 });
    expect(projectPoint(space, rect, { x: 1, y: 2 })).toEqual({ x: 210, y: 20 });
  });

  it("falls back for invalid ranges and handles zero spans deterministically", () => {
    const invalid: SpaceNode = { id: "plot", adapter: "cartesian2d", config: { xRange: ["bad", 1], yRange: [0, 0] } };

    expect(rangeStyle(invalid.config?.xRange, [-1, 1])).toEqual([-1, 1]);
    expect(rangeStyle([Number.NaN, 0], [-1, 1])).toEqual([-1, 1]);
    expect(rangeStyle([0, Infinity], [-1, 1])).toEqual([-1, 1]);
    expect(rangeStyle([-Infinity, 0], [-1, 1])).toEqual([-1, 1]);
    expect(projectPoint(invalid, rect, { x: 0, y: 1 })).toEqual({ x: 110, y: 120 });
  });

  it("uses style ranges when no space is provided", () => {
    expect(projectPoint(undefined, rect, { x: 2, y: 4 }, { xRange: [0, 4], yRange: [0, 8] })).toEqual({ x: 110, y: 70 });
  });

  it("generates zero-axis ops when the configured range crosses zero", () => {
    const space: SpaceNode = { id: "plot", adapter: "cartesian2d", config: { xRange: [-1, 1], yRange: [-1, 1] } };
    const ops = axisOps(space, rect, { axis: "#334155" });

    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ op: "line", x1: 110, y1: 20, x2: 110, y2: 120 });
    expect(ops[1]).toMatchObject({ op: "line", x1: 10, y1: 70, x2: 210, y2: 70 });
  });

  it("omits axis ops for ranges that do not cross zero", () => {
    expect(axisOps({ id: "plot", adapter: "cartesian2d", config: { xRange: [1, 2], yRange: [-1, 1] } }, rect)).toHaveLength(1);
    expect(axisOps({ id: "plot", adapter: "cartesian2d", config: { xRange: [-1, 1], yRange: [1, 2] } }, rect)).toHaveLength(1);
    expect(axisOps({ id: "plot", adapter: "cartesian2d", config: { xRange: [1, 2], yRange: [3, 4] } }, rect)).toEqual([]);
  });
});
