import { describe, expect, it } from "vitest";
import type { ComponentDefinition, LayoutResult, Rect, SnapshotLog, StageIR } from "@onda/contracts";
import { createBuiltinRegistry } from "@onda/components";
import { planCanvasFrames, renderPngFrames } from "./canvas.js";

const POINTER_TEST_CANVAS = { width: 320, height: 180, background: "#111827" } as const;
const EXPECTED_CENTER_MORPH_THRESHOLD_RATIO = 0.45;

describe("renderPngFrames", () => {
  it("renders one PNG buffer per snapshot", () => {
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
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = {
      pass: true,
      rects: { array: { x: 24, y: 24, w: 260, h: 100 } },
      diagnostics: [],
    };

    const frames = renderPngFrames(snapshots, stage, layout, createBuiltinRegistry());

    expect(frames).toHaveLength(2);
    expect([...frames[0].subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("plans FLIP interpolation frames between snapshots", () => {
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: { arr: [{ id: "c0", v: 2 }, { id: "c1", v: 1 }] }, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "s", cells: { arr: [{ id: "c1", v: 1 }, { id: "c0", v: 2 }] }, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = {
      pass: true,
      rects: { array: { x: 24, y: 24, w: 260, h: 100 } },
      diagnostics: [],
    };

    const frames = planCanvasFrames(snapshots, stage, layout, createBuiltinRegistry(), { interpolationFrames: 2 });
    const c0Xs = frames.map((frame) => frame.cellPositions.c0.x);

    expect(frames).toHaveLength(4);
    expect(c0Xs[0]).toBeLessThan(c0Xs[1]);
    expect(c0Xs[1]).toBeLessThan(c0Xs[2]);
    expect(c0Xs[2]).toBeLessThan(c0Xs[3]);
  });

  it("uses easing for cell FLIP positions without changing keyframe endpoints", () => {
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: { arr: [{ id: "c0", v: 2 }, { id: "c1", v: 1 }] }, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "s", cells: { arr: [{ id: "c1", v: 1 }, { id: "c0", v: 2 }] }, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = {
      pass: true,
      rects: { array: { x: 24, y: 24, w: 260, h: 100 } },
      diagnostics: [],
    };

    const frames = planCanvasFrames(snapshots, stage, layout, createBuiltinRegistry(), { interpolationFrames: 1 });
    const c0Xs = frames.map((frame) => frame.cellPositions.c0.x);
    const linearMidpoint = (c0Xs[0] + c0Xs[2]) / 2;

    expect(c0Xs).toHaveLength(3);
    expect(c0Xs[1]).toBeGreaterThan(linearMidpoint);
  });

  it("uses the cell body rect, not its text label, as the FLIP position source", () => {
    const cellRecorder: ComponentDefinition = {
      id: "test/CellWithLabel",
      consumes: "Cell[]",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (_data, _style, rect) => ({
        bbox: rect,
        ops: [
          { op: "rect", x: 10, y: 20, w: 30, h: 40, fill: "#ffffff", cellId: "c0" },
          { op: "text", x: 200, y: 160, text: "label", cellId: "c0" },
        ],
      }),
    };
    const registry = {
      get(id: string) {
        return id === "test/CellWithLabel" ? cellRecorder : undefined;
      },
      all: () => [cellRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: { arr: [{ id: "c0", v: 1 }] }, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "array", component: "test/CellWithLabel", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = {
      pass: true,
      rects: { array: { x: 0, y: 0, w: 320, h: 180 } },
      diagnostics: [],
    };

    const frames = planCanvasFrames(snapshots, stage, layout, registry);

    expect(frames[0].cellPositions.c0).toEqual({ x: 25, y: 40 });
  });

  it("uses the matching layout for each frame so anchored pointers can move", () => {
    const renderedPointerRects: Rect[] = [];
    const pointerRecorder: ComponentDefinition = {
      id: "trace/Pointer",
      consumes: "number",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (_data, _style, rect) => {
        renderedPointerRects.push(rect);
        return { bbox: rect, ops: [{ op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: "#ffffff" }] };
      },
    };
    const registry = {
      get(id: string) {
        if (id === "trace/Pointer") return pointerRecorder;
        return createBuiltinRegistry().get(id);
      },
      all: () => [pointerRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: { i: 0 }, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: { i: 1 }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "ptr_i", component: "trace/Pointer", space: "stage", channel: "i", layoutRole: "indicator", style: {} }],
      timeline: [],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      { pass: true, rects: { ptr_i: { x: 120, y: 20, w: 20, h: 20 } }, diagnostics: [] },
    ];

    renderPngFrames(snapshots, stage, layouts, registry);

    expect(renderedPointerRects.map((rect) => rect.x)).toEqual([20, 120]);
  });

  it("interpolates non-cell node rects with the default easing", () => {
    const pointerRecorder: ComponentDefinition = {
      id: "trace/Pointer",
      consumes: "number",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (_data, _style, rect) => ({
        bbox: rect,
        ops: [{ op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: "#ffffff" }],
      }),
    };
    const registry = {
      get(id: string) {
        return id === "trace/Pointer" ? pointerRecorder : undefined;
      },
      all: () => [pointerRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: { i: 0 }, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: { i: 1 }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "ptr_i", component: "trace/Pointer", space: "stage", channel: "i", layoutRole: "indicator", style: {} }],
      timeline: [],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      { pass: true, rects: { ptr_i: { x: 120, y: 20, w: 20, h: 20 } }, diagnostics: [] },
    ];

    const frames = planCanvasFrames(snapshots, stage, layouts, registry, { interpolationFrames: 1 });
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(pointerXs).toEqual([20, 107.5, 120]);
  });

  it("can keep interpolation linear when requested", () => {
    const pointerRecorder: ComponentDefinition = {
      id: "trace/Pointer",
      consumes: "number",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (_data, _style, rect) => ({
        bbox: rect,
        ops: [{ op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: "#ffffff" }],
      }),
    };
    const registry = {
      get(id: string) {
        return id === "trace/Pointer" ? pointerRecorder : undefined;
      },
      all: () => [pointerRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: { i: 0 }, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: { i: 1 }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "ptr_i", component: "trace/Pointer", space: "stage", channel: "i", layoutRole: "indicator", style: {} }],
      timeline: [],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      { pass: true, rects: { ptr_i: { x: 120, y: 20, w: 20, h: 20 } }, diagnostics: [] },
    ];

    const frames = planCanvasFrames(snapshots, stage, layouts, registry, { interpolationFrames: 1, easing: "linear" });
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(pointerXs).toEqual([20, 70, 120]);
  });

  it("cuts macro layout jumps instead of interpolating through them", () => {
    const pointerRecorder: ComponentDefinition = {
      id: "trace/Pointer",
      consumes: "number",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (_data, _style, rect) => ({
        bbox: rect,
        ops: [{ op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: "#ffffff" }],
      }),
    };
    const registry = {
      get(id: string) {
        return id === "trace/Pointer" ? pointerRecorder : undefined;
      },
      all: () => [pointerRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: { i: 0 }, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: { i: 1 }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "ptr_i", component: "trace/Pointer", space: "stage", channel: "i", layoutRole: "indicator", style: {} }],
      timeline: [],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      { pass: true, rects: { ptr_i: { x: 280, y: 140, w: 20, h: 20 } }, diagnostics: [] },
    ];

    const frames = planCanvasFrames(snapshots, stage, layouts, registry, { interpolationFrames: 2 });
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(frames).toHaveLength(2);
    expect(pointerXs).toEqual([20, 280]);
  });

  it("cuts when the layout node set changes between keyframes", () => {
    const layouts: LayoutResult[] = [
      { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      {
        pass: true,
        rects: {
          ptr_i: { x: 120, y: 20, w: 20, h: 20 },
          ptr_j: { x: 160, y: 20, w: 20, h: 20 },
        },
        diagnostics: [],
      },
    ];

    const frames = planPointerFrames({ interpolationFrames: 2, easing: "linear" }, layouts, [pointerStageNode("ptr_i"), pointerStageNode("ptr_j")]);

    expect(frames).toHaveLength(2);
    expect(frames[0].drawables.ptr_j).toBeUndefined();
    expect(frames[1].drawables.ptr_j).toBeDefined();
  });

  it("cuts size jumps but interpolates size changes exactly at the threshold", () => {
    const thresholdFrames = planPointerFrames(
      { interpolationFrames: 1, easing: "linear" },
      [
        { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
        { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 35, h: 20 } }, diagnostics: [] },
      ],
    );
    const thresholdWidths = thresholdFrames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).w);

    const jumpFrames = planPointerFrames(
      { interpolationFrames: 1, easing: "linear" },
      [
        { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
        { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 36, h: 20 } }, diagnostics: [] },
      ],
    );
    const jumpWidths = jumpFrames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).w);

    expect(thresholdFrames).toHaveLength(3);
    expect(thresholdWidths).toEqual([20, 27.5, 35]);
    expect(jumpFrames).toHaveLength(2);
    expect(jumpWidths).toEqual([20, 36]);
  });

  it("interpolates center movement just under the macro threshold", () => {
    const underThresholdShift = Math.hypot(POINTER_TEST_CANVAS.width, POINTER_TEST_CANVAS.height) * EXPECTED_CENTER_MORPH_THRESHOLD_RATIO - 0.001;
    const frames = planPointerFrames(
      { interpolationFrames: 1, easing: "linear" },
      [
        { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
        { pass: true, rects: { ptr_i: { x: 20 + underThresholdShift, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      ],
    );
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(frames).toHaveLength(3);
    expect(pointerXs[0]).toBe(20);
    expect(pointerXs[1]).toBeCloseTo(20 + underThresholdShift / 2);
  });

  it("cuts center movement just over the macro threshold", () => {
    const overThresholdShift = Math.hypot(POINTER_TEST_CANVAS.width, POINTER_TEST_CANVAS.height) * EXPECTED_CENTER_MORPH_THRESHOLD_RATIO + 0.001;
    const frames = planPointerFrames(
      { interpolationFrames: 1, easing: "linear" },
      [
        { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
        { pass: true, rects: { ptr_i: { x: 20 + overThresholdShift, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      ],
    );
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(frames).toHaveLength(2);
    expect(pointerXs[0]).toBe(20);
    expect(pointerXs[1]).toBeCloseTo(20 + overThresholdShift);
  });

  it("keeps beat interpolation linear while visual easing is non-linear", () => {
    const frames = planPointerFrames({ interpolationFrames: 1 });
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(frames.map((frame) => frame.beat)).toEqual([0, 1, 2]);
    expect(pointerXs).toEqual([20, 107.5, 120]);
  });

  it("supports easeInOutCubic interpolation", () => {
    const frames = planPointerFrames({ interpolationFrames: 3, easing: "easeInOutCubic" });
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(pointerXs).toEqual([20, 26.25, 70, 113.75, 120]);
  });

  it("supports custom easing functions and rejects unknown easing names", () => {
    const frames = planPointerFrames({ interpolationFrames: 1, easing: () => 0.25 });
    const pointerXs = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "rect" }>).x);

    expect(pointerXs).toEqual([20, 45, 120]);
    expect(() => planPointerFrames({ interpolationFrames: 1, easing: "typo" as never })).toThrow("Unknown easing");
  });

  it("uses the source snapshot data for non-cell interpolated frames", () => {
    const pointerRecorder: ComponentDefinition = {
      id: "trace/Pointer",
      consumes: "number",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (data, _style, rect) => ({
        bbox: rect,
        ops: [{ op: "text", x: rect.x, y: rect.y, text: String(data), size: 12 }],
      }),
    };
    const registry = {
      get(id: string) {
        return id === "trace/Pointer" ? pointerRecorder : undefined;
      },
      all: () => [pointerRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: { i: 0 }, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: { i: 1 }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "ptr_i", component: "trace/Pointer", space: "stage", channel: "i", layoutRole: "indicator", style: {} }],
      timeline: [],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
      { pass: true, rects: { ptr_i: { x: 120, y: 20, w: 20, h: 20 } }, diagnostics: [] },
    ];

    const frames = planCanvasFrames(snapshots, stage, layouts, registry, { interpolationFrames: 1 });
    const labels = frames.map((frame) => (frame.drawables.ptr_i.ops[0] as Extract<(typeof frame.drawables.ptr_i.ops)[number], { op: "text" }>).text);

    expect(labels).toEqual(["0", "0", "1"]);
  });

  it("passes the node space definition into component render", () => {
    const seenAdapters: string[] = [];
    const plotRecorder: ComponentDefinition = {
      id: "plot/Recorder",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      render: (_data, _style, rect, space) => {
        seenAdapters.push(space?.adapter ?? "");
        return { bbox: rect, ops: [] };
      },
    };
    const registry = {
      get(id: string) {
        return id === "plot/Recorder" ? plotRecorder : undefined;
      },
      all: () => [plotRecorder],
    };
    const snapshots: SnapshotLog = [{ step: 0, line: 1, scope: "s", cells: {}, scalars: {}, events: [] }];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [-1, 1], yRange: [-1, 1] } }],
      nodes: [{ id: "curve", component: "plot/Recorder", space: "plot", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = { pass: true, rects: { curve: { x: 10, y: 20, w: 100, h: 80 } }, diagnostics: [] };

    planCanvasFrames(snapshots, stage, layout, registry);

    expect(seenAdapters).toEqual(["cartesian2d"]);
  });

  it("feeds point-series artifacts from snapshot.points into plot components", () => {
    const renderedData: unknown[] = [];
    const trajectoryRecorder: ComponentDefinition = {
      id: "plot/Trajectory",
      consumes: "Point[]",
      defaultStyle: {},
      verbs: ["move"],
      anchors: () => [],
      render: (data, _style, rect) => {
        renderedData.push(data);
        return { bbox: rect, ops: [] };
      },
    };
    const registry = {
      get(id: string) {
        return id === "plot/Trajectory" ? trajectoryRecorder : undefined;
      },
      all: () => [trajectoryRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "gd", cells: {}, scalars: {}, points: { path: [{ x: 2, y: 4 }] }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [-1, 3], yRange: [0, 5] } }],
      nodes: [{ id: "path", component: "plot/Trajectory", space: "plot", channel: "path", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = { pass: true, rects: { path: { x: 10, y: 20, w: 100, h: 80 } }, diagnostics: [] };

    planCanvasFrames(snapshots, stage, layout, registry);

    expect(renderedData).toEqual([[{ x: 2, y: 4 }]]);
  });

  it("maps At timeline beats through the StageIR clock instead of snapshot indexes", () => {
    const renderedNarration: unknown[] = [];
    const narratorRecorder: ComponentDefinition = {
      id: "narrator",
      consumes: "string",
      defaultStyle: {},
      verbs: ["say"],
      anchors: () => [],
      render: (data, _style, rect) => {
        renderedNarration.push(data);
        return { bbox: rect, ops: [{ op: "text", x: rect.x, y: rect.y, text: String(data), size: 12 }] };
      },
    };
    const registry = {
      get(id: string) {
        if (id === "narrator") return narratorRecorder;
        return createBuiltinRegistry().get(id);
      },
      all: () => [narratorRecorder],
    };
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      clock: { durationBeats: 6 },
      nodes: [{ id: "guide", component: "narrator", space: "stage", layoutRole: "overlay", style: {} }],
      timeline: [{ beatStart: 5, trigger: { kind: "at", beat: 5 }, actions: [{ verb: "say", target: "guide", args: { text: "Late beat." } }] }],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
    ];
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: {}, events: [] },
      { step: 2, line: 3, scope: "s", cells: {}, scalars: {}, events: [] },
    ];

    planCanvasFrames(snapshots, stage, layouts, registry);

    expect(renderedNarration).toEqual([undefined, undefined, "Late beat."]);
  });

  it("keeps At narration on the current beat during interpolated frames", () => {
    const renderedNarration: unknown[] = [];
    const narratorRecorder: ComponentDefinition = {
      id: "narrator",
      consumes: "string",
      defaultStyle: {},
      verbs: ["say"],
      anchors: () => [],
      render: (data, _style, rect) => {
        renderedNarration.push(data);
        return { bbox: rect, ops: [{ op: "text", x: rect.x, y: rect.y, text: String(data), size: 12 }] };
      },
    };
    const registry = {
      get(id: string) {
        return id === "narrator" ? narratorRecorder : undefined;
      },
      all: () => [narratorRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "s", cells: {}, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "s", cells: {}, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      clock: { durationBeats: 2 },
      nodes: [{ id: "guide", component: "narrator", space: "stage", layoutRole: "overlay", style: {} }],
      timeline: [{ beatStart: 2, trigger: { kind: "at", beat: 2 }, actions: [{ verb: "say", target: "guide", args: { text: "Arrived." } }] }],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
    ];

    const frames = planCanvasFrames(snapshots, stage, layouts, registry, { interpolationFrames: 1 });
    const narration = frames.map((frame) => (frame.drawables.guide.ops[0] as Extract<(typeof frame.drawables.guide.ops)[number], { op: "text" }>).text);

    expect(renderedNarration).toEqual([undefined, "Arrived.", undefined]);
    expect(narration).toEqual(["undefined", "undefined", "Arrived."]);
  });

  it("feeds narrator text from On(event) timeline say actions", () => {
    const renderedNarration: unknown[] = [];
    const narratorRecorder: ComponentDefinition = {
      id: "narrator",
      consumes: "string",
      defaultStyle: {},
      verbs: ["say"],
      anchors: () => [],
      render: (data, _style, rect) => {
        renderedNarration.push(data);
        return { bbox: rect, ops: [{ op: "text", x: rect.x, y: rect.y, text: String(data), size: 12 }] };
      },
    };
    const registry = {
      get(id: string) {
        return id === "narrator" ? narratorRecorder : undefined;
      },
      all: () => [narratorRecorder],
    };
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "bubbleSort", cells: {}, scalars: {}, events: [] },
      { step: 1, line: 2, scope: "bubbleSort", cells: {}, scalars: {}, events: [{ type: "swap" }] },
      { step: 2, line: 3, scope: "bubbleSort", cells: {}, scalars: {}, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      clock: { durationBeats: 2 },
      nodes: [{ id: "guide", component: "narrator", space: "stage", layoutRole: "overlay", style: {} }],
      timeline: [{ beatStart: 0, trigger: { kind: "on", event: "bubbleSort.swap" }, actions: [{ verb: "say", target: "guide", args: { text: "Swap happened." } }] }],
    };
    const layouts: LayoutResult[] = [
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
      { pass: true, rects: { guide: { x: 10, y: 120, w: 300, h: 40 } }, diagnostics: [] },
    ];

    planCanvasFrames(snapshots, stage, layouts, registry);

    expect(renderedNarration).toEqual([undefined, "Swap happened.", "Swap happened."]);
  });

  it("glides the trajectory head point through interpolation frames via FLIP", () => {
    const registry = createBuiltinRegistry();
    const snapshots: SnapshotLog = [
      { step: 0, line: 1, scope: "gd", cells: {}, scalars: {}, points: { path: [{ x: 0, y: 0 }] }, events: [] },
      { step: 1, line: 2, scope: "gd", cells: {}, scalars: {}, points: { path: [{ x: 0, y: 0 }, { x: 2, y: 2 }] }, events: [] },
    ];
    const stage: StageIR = {
      canvas: { width: 320, height: 180, background: "#111827" },
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [0, 2], yRange: [0, 2] } }],
      nodes: [{ id: "traj", component: "plot/Trajectory", space: "plot", channel: "path", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const layout: LayoutResult = { pass: true, rects: { traj: { x: 0, y: 0, w: 200, h: 100 } }, diagnostics: [] };

    const frames = planCanvasFrames(snapshots, stage, layout, registry, { interpolationFrames: 2 });
    const headXs = frames.map((frame) => frame.cellPositions.trajectory_head.x);

    // 末点持稳定 cellId，FLIP 让它在补间帧里沿曲线单调滑动，而非逐帧跳变。
    expect(frames).toHaveLength(4);
    expect(headXs[0]).toBeLessThan(headXs[1]);
    expect(headXs[1]).toBeLessThan(headXs[2]);
    expect(headXs[2]).toBeLessThan(headXs[3]);
  });
});

function planPointerFrames(
  options: Parameters<typeof planCanvasFrames>[4],
  layouts: LayoutResult[] = [
    { pass: true, rects: { ptr_i: { x: 20, y: 20, w: 20, h: 20 } }, diagnostics: [] },
    { pass: true, rects: { ptr_i: { x: 120, y: 20, w: 20, h: 20 } }, diagnostics: [] },
  ],
  nodes: StageIR["nodes"] = [pointerStageNode("ptr_i")],
) {
  const pointerRecorder: ComponentDefinition = {
    id: "trace/Pointer",
    consumes: "number",
    defaultStyle: {},
    verbs: ["move"],
    anchors: () => [],
    render: (_data, _style, rect) => ({
      bbox: rect,
      ops: [{ op: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h, fill: "#ffffff" }],
    }),
  };
  const registry = {
    get(id: string) {
      return id === "trace/Pointer" ? pointerRecorder : undefined;
    },
    all: () => [pointerRecorder],
  };
  const snapshots: SnapshotLog = [
    { step: 0, line: 1, scope: "s", cells: {}, scalars: { i: 0 }, events: [] },
    { step: 1, line: 2, scope: "s", cells: {}, scalars: { i: 1 }, events: [] },
  ];
  const stage: StageIR = {
    canvas: POINTER_TEST_CANVAS,
    spaces: [{ id: "stage", adapter: "pixel" }],
    clock: { durationBeats: 2 },
    nodes,
    timeline: [],
  };

  return planCanvasFrames(snapshots, stage, layouts, registry, options);
}

function pointerStageNode(id: string): StageIR["nodes"][number] {
  return { id, component: "trace/Pointer", space: "stage", channel: "i", layoutRole: "indicator", style: {} };
}
