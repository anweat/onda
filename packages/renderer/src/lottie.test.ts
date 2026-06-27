import { describe, expect, it } from "vitest";
import type { LayoutResult, SnapshotLog, StageIR } from "@onda/contracts";
import { createBuiltinRegistry } from "@onda/components";
import { renderLottie } from "./lottie.js";

describe("renderLottie", () => {
  it("keeps one layer per cell id and moves it across swapped snapshots", () => {
    const snapshots: SnapshotLog = [
      {
        step: 0,
        line: 1,
        scope: "bubbleSort",
        cells: { arr: [{ id: "c0", v: 3 }, { id: "c1", v: 1 }] },
        scalars: {},
        events: [],
      },
      {
        step: 1,
        line: 2,
        scope: "bubbleSort",
        cells: { arr: [{ id: "c1", v: 1 }, { id: "c0", v: 3 }] },
        scalars: {},
        events: [{ type: "swap", cells: ["c0", "c1"] }],
      },
    ];
    const stage: StageIR = {
      canvas: { width: 640, height: 360, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = {
      pass: true,
      rects: { array: { x: 40, y: 40, w: 400, h: 200 } },
      diagnostics: [],
    };

    const result = renderLottie(snapshots, stage, layout, createBuiltinRegistry());
    const lottie = result.lottie as { layers: Array<{ nm: string; ks: { p: { k: Array<{ s: number[] }> } } }> };
    const c0 = lottie.layers.find((layer) => layer.nm === "c0")!;

    expect(lottie.layers.map((layer) => layer.nm).sort()).toEqual(["c0", "c1"]);
    expect(c0.ks.p.k).toHaveLength(2);
    expect(c0.ks.p.k[0].s[0]).not.toBe(c0.ks.p.k[1].s[0]);
  });
});
