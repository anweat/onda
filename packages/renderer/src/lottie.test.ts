import { describe, expect, it } from "vitest";
import type { ComponentDefinition, LayoutResult, Rect, SnapshotLog, StageIR } from "@onda/contracts";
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
    const lottie = result.lottie as { layers: Array<{ nm: string; ks: { p: { k: Array<{ s: number[] }> } }; shapes: Array<{ s?: { k: unknown } }> }> };
    const c0 = lottie.layers.find((layer) => layer.nm === "c0")!;
    const params = result.keyframeParams as { rectTracks: Record<string, Array<{ w: number; h: number }>> };

    expect(lottie.layers.filter((layer) => layer.nm === "c0" || layer.nm === "c1").map((layer) => layer.nm).sort()).toEqual(["c0", "c1"]);
    expect(c0.ks.p.k).toHaveLength(2);
    expect(c0.ks.p.k[0].s[0]).not.toBe(c0.ks.p.k[1].s[0]);
    expect(params.rectTracks.c0[0].w).not.toBe(36);
    expect(params.rectTracks.c0[0].h).not.toBe(80);
  });

  it("uses the matching layout for each snapshot", () => {
    const renderedRects: Rect[] = [];
    const recorder: ComponentDefinition = {
      id: "test/RectRecorder",
      consumes: "Cell[]",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (_data, _style, rect) => {
        renderedRects.push(rect);
        return { bbox: rect, ops: [{ op: "rect", x: rect.x, y: rect.y, w: 20, h: 10, fill: "#ffffff", cellId: "c0" }] };
      },
    };
    const registry = { get: (id: string) => (id === recorder.id ? recorder : undefined), all: () => [recorder] };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: { arr: [{ id: "c0", v: 1 }] }, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "s", cells: { arr: [{ id: "c0", v: 1 }] }, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "array", component: recorder.id, space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { array: { x: 10, y: 20, w: 100, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { array: { x: 110, y: 20, w: 100, h: 40 } }, diagnostics: [] },
    ];

    const result = renderLottie(snapshots, stage, layouts, registry);
    const params = result.keyframeParams as { rectTracks: Record<string, Array<{ x: number }>> };

    expect(renderedRects.map((rect) => rect.x)).toEqual([10, 110]);
    expect(params.rectTracks.c0.map((frame) => frame.x)).toEqual([10, 110]);
  });

  it("emits text tracks for cell labels and narrator timeline text", () => {
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: { arr: [{ id: "c0", v: 3 }] }, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "s", cells: { arr: [{ id: "c0", v: 3 }] }, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      clock: { durationBeats: 1 },
      nodes: [
        { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
        { id: "guide", component: "narrator", space: "stage", layoutRole: "overlay", style: {} },
      ],
      timeline: [{ beatStart: 1, trigger: { kind: "at", beat: 1 }, actions: [{ verb: "say", target: "guide", args: { text: "Done." } }] }],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { array: { x: 10, y: 20, w: 160, h: 80 }, guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { array: { x: 10, y: 20, w: 160, h: 80 }, guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
    ];

    const result = renderLottie(snapshots, stage, layouts, createBuiltinRegistry());
    const lottie = result.lottie as { layers: Array<{ ty: number; nm: string }> };
    const params = result.keyframeParams as { textTracks: Record<string, Array<{ text: string }>> };
    const textValues = Object.values(params.textTracks).flatMap((track) => track.map((frame) => frame.text));

    expect(lottie.layers.some((layer) => layer.ty === 5)).toBe(true);
    expect(textValues).toContain("3");
    expect(textValues).toContain("Done.");
  });

  it("emits line and simple path layers while reporting unsupported paths", () => {
    const vectorRecorder: ComponentDefinition = {
      id: "test/VectorRecorder",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      render: (_data, _style, rect) => ({
        bbox: rect,
        ops: [
          { op: "line", x1: rect.x, y1: rect.y, x2: rect.x + 20, y2: rect.y + 10, stroke: "#38bdf8" },
          { op: "path", d: `M ${rect.x} ${rect.y} L ${rect.x + 10} ${rect.y} L ${rect.x + 10} ${rect.y + 10} Z`, fill: "#f59e0b" },
          { op: "path", d: "Q 0 0 10 10", stroke: "#ffffff" },
        ],
      }),
    };
    const registry = { get: (id: string) => (id === vectorRecorder.id ? vectorRecorder : undefined), all: () => [vectorRecorder] };
    const snapshots: SnapshotLog = [{ step: 0, line: 1, scope: "s", cells: {}, scalars: {}, events: [] }];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "viz", component: vectorRecorder.id, space: "stage", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = { pass: true, rects: { viz: { x: 10, y: 20, w: 100, h: 40 } }, diagnostics: [] };

    const result = renderLottie(snapshots, stage, layout, registry);
    const lottie = result.lottie as { layers: Array<{ nm: string }> };
    const params = result.keyframeParams as {
      lineTracks: Record<string, unknown[]>;
      pathTracks: Record<string, unknown[]>;
      unsupportedPaths: unknown[];
    };

    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["viz:line:0", "viz:path:1"]));
    expect(params.lineTracks["viz:line:0"]).toHaveLength(1);
    expect(params.pathTracks["viz:path:1"]).toHaveLength(1);
    expect(params.unsupportedPaths).toHaveLength(1);
  });
});
