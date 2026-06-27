import { describe, expect, it } from "vitest";
import type { Snapshot, StageIR } from "@onda/contracts";
import { createBuiltinRegistry } from "@onda/components";
import { layoutStage } from "./layout.js";

describe("layoutStage", () => {
  const stage: StageIR = {
    canvas: { width: 960, height: 540, background: "#111827" },
    spaces: [{ id: "stage", adapter: "pixel" }],
    nodes: [
      { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
      { id: "code", component: "source-listing", space: "stage", channel: "source", layoutRole: "companion", style: {} },
      {
        id: "ptr_i",
        component: "trace/Pointer",
        space: "stage",
        channel: "i",
        layoutRole: "indicator",
        anchorTo: { node: "array", anchor: "default" },
        style: {},
      },
    ],
    timeline: [],
  };
  const snapshot: Snapshot = {
    step: 0,
    line: 1,
    scope: "bubbleSort",
    cells: { arr: [{ id: "c0", v: 3 }, { id: "c1", v: 1 }, { id: "c2", v: 2 }] },
    scalars: { i: 1 },
    events: [],
  };

  it("lays out companion, subject, and a scalar-driven pointer anchor", () => {
    const result = layoutStage(stage, createBuiltinRegistry(), snapshot);

    expect(result.pass).toBe(true);
    expect(result.rects.code.x).toBe(32);
    expect(result.rects.array.x).toBeGreaterThan(result.rects.code.x + result.rects.code.w);
    expect(result.rects.ptr_i.x).toBeGreaterThan(result.rects.array.x);
    expect(result.rects.ptr_i.y).toBeLessThan(result.rects.array.y + 40);
  });
});
