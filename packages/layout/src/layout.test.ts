import { describe, expect, it } from "vitest";
import type { ComponentDefinition, Snapshot, StageIR } from "@onda/contracts";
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

  it("lays out comparison nodes side by side with the subject", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "left", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "right", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "comparison", style: {} },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      { step: 0, line: 1, scope: "s", cells: { a: [{ id: "a0", v: 1 }], b: [{ id: "b0", v: 2 }] }, scalars: {}, events: [] },
    );

    expect(result.pass).toBe(true);
    expect(result.rects.left.w).toBe(result.rects.right.w);
    expect(result.rects.right.x).toBeGreaterThan(result.rects.left.x + result.rects.left.w);
  });

  it("places multiple subjects in a grid instead of overlapping full canvas", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "a", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "b", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "subject", style: {} },
          { id: "c", component: "trace/Array1D", space: "stage", channel: "c", layoutRole: "subject", style: {} },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(result.pass).toBe(true);
    expect(new Set(Object.values(result.rects).map((rect) => `${rect.x},${rect.y}`)).size).toBe(3);
    expect(result.rects.a.w).toBeLessThan(960 - 64);
  });

  it("does not produce negative grid sizes on very small canvases", () => {
    const result = layoutStage(
      {
        canvas: { width: 120, height: 120, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: Array.from({ length: 12 }, (_, index) => ({
          id: `n${index}`,
          component: "trace/Array1D",
          space: "stage",
          channel: `c${index}`,
          layoutRole: "subject" as const,
          style: {},
        })),
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(Object.values(result.rects).every((rect) => rect.w > 0 && rect.h > 0)).toBe(true);
  });

  it("uses component measure requests to report dense layouts", () => {
    let measured = false;
    const largeComponent: ComponentDefinition = {
      id: "test/Large",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => {
        measured = true;
        return { w: 2000, h: 2000 };
      },
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === largeComponent.id ? largeComponent : undefined), all: () => [largeComponent] };
    const result = layoutStage(
      {
        canvas: { width: 320, height: 180, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "huge", component: largeComponent.id, space: "stage", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      registry,
    );

    expect(measured).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "too_dense", severity: "warning", elements: ["huge"] })]),
    );
  });

  it("falls back near the target when an anchor is missing", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
          {
            id: "ptr",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "indicator",
            anchorTo: { node: "array", anchor: "missing" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "annotation_far", elements: ["ptr", "array"] })]));
    expect(result.rects.ptr.x).toBeGreaterThan(result.rects.array.x);
    expect(result.rects.ptr.y).toBeGreaterThanOrEqual(32);
  });

  it("falls back away from the fixed top-left corner when an anchored target is missing", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          {
            id: "ptr",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "indicator",
            anchorTo: { node: "missing", anchor: "default" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "annotation_far", elements: ["ptr"] })]));
    expect(result.rects.ptr).not.toMatchObject({ x: 32, y: 32 });
    expect(result.rects.ptr.x).toBeGreaterThan(800);
  });
});
