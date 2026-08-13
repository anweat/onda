import { describe, expect, it } from "vitest";
import type { Manifest } from "@onda/contracts";
import { compileManifest, ManifestCompileError } from "./compiler.js";

describe("compileManifest", () => {
  it("compiles roles, snapshot bindings, anchors, and At timeline entries", () => {
    const manifest: Manifest = {
      canvas: { width: 960, height: 540, background: "#000000" },
      emphasis: "array",
      items: [
        { id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" },
        { id: "code", kind: "source-listing", role: { companion: "array" }, bind: "scene.source" },
        { id: "baseline", kind: "trace/Array1D", role: { comparison: "array" }, bind: "snapshot.other" },
        { id: "ptr_i", kind: "trace/Pointer", role: { indicator: "array.element_0" }, bind: "snapshot.i" },
      ],
      script: [{ at: 0, do: [{ verb: "appear", target: "array" }] }],
    };

    const stage = compileManifest(manifest);

    expect(stage.canvas).toEqual({ width: 960, height: 540, background: "#000000" });
    expect(stage.spaces).toEqual([{ id: "stage", adapter: "pixel" }]);
    expect(stage.nodes).toMatchObject([
      { id: "array", component: "trace/Array1D", channel: "arr", layoutRole: "subject" },
      { id: "code", component: "source-listing", channel: "scene.source", layoutRole: "companion", target: "array" },
      { id: "baseline", component: "trace/Array1D", channel: "other", layoutRole: "comparison", target: "array" },
      {
        id: "ptr_i",
        component: "trace/Pointer",
        channel: "i",
        layoutRole: "indicator",
        anchorTo: { node: "array", anchor: "element_0" },
      },
    ]);
    expect(stage.nodes[0]).not.toHaveProperty("target");
    expect(stage.nodes[3]).not.toHaveProperty("target");
    expect(stage.timeline).toEqual([
      { beatStart: 0, trigger: { kind: "at", beat: 0 }, actions: [{ verb: "appear", target: "array" }] },
    ]);
  });

  it("reports duplicate ids and unknown role targets", () => {
    const manifest: Manifest = {
      emphasis: "missing",
      items: [
        { id: "array", kind: "trace/Array1D", role: "subject" },
        { id: "array", kind: "source-listing", role: { companion: "missing" } },
      ],
    };

    expect(() => compileManifest(manifest)).toThrow(ManifestCompileError);
    try {
      compileManifest(manifest);
    } catch (error) {
      const diagnostics = (error as ManifestCompileError).diagnostics.map((d) => d.code);
      expect(diagnostics).toEqual(["duplicate_item_id", "unknown_emphasis", "unknown_role_target"]);
    }
  });

  it("reports invalid script triggers and unknown action targets", () => {
    const manifest: Manifest = {
      beat: 3,
      items: [{ id: "array", kind: "trace/Array1D", role: "subject" }],
      script: [
        { at: 1, on: "bubbleSort.swap", do: [{ verb: "say", target: "missing" }] },
        { on: "", do: [{ verb: "say", target: "array" }] },
        { at: 5, do: [{ verb: "say", target: "array" }] },
      ],
    };

    expect(() => compileManifest(manifest)).toThrow(ManifestCompileError);
    try {
      compileManifest(manifest);
    } catch (error) {
      const diagnostics = (error as ManifestCompileError).diagnostics.map((d) => d.code);
      expect(diagnostics).toEqual([
        "script_trigger_conflict",
        "unknown_action_target",
        "script_on_empty",
        "script_at_out_of_range",
      ]);
    }
  });

  it("compiles explicit cartesian spaces and validates item space refs", () => {
    const manifest: Manifest = {
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [-2, 2], yRange: [0, 4] } }],
      items: [{ id: "curve", kind: "plot/Curve", role: "subject", space: "plot" }],
    };

    const stage = compileManifest(manifest);

    expect(stage.spaces).toEqual([
      { id: "stage", adapter: "pixel" },
      { id: "plot", adapter: "cartesian2d", config: { xRange: [-2, 2], yRange: [0, 4] } },
    ]);
    expect(stage.nodes[0]).toMatchObject({ id: "curve", component: "plot/Curve", space: "plot" });

    expect(() =>
      compileManifest({
        items: [{ id: "bad", kind: "plot/Curve", role: "subject", space: "missing" }],
      }),
    ).toThrow(ManifestCompileError);
  });

  it("preserves the legacy empty bind as an undefined channel", () => {
    const stage = compileManifest({
      items: [{ id: "shape", kind: "shape", role: "subject", bind: "" }],
    });

    expect(stage.nodes[0]).toHaveProperty("channel", undefined);
  });

  it("preserves empty legacy companion and comparison refs without a target field", () => {
    const stage = compileManifest({
      items: [
        { id: "companion", kind: "shape", role: { companion: "" } },
        { id: "comparison", kind: "shape", role: { comparison: "" } },
      ],
    });

    expect(stage.nodes[0]).not.toHaveProperty("target");
    expect(stage.nodes[1]).not.toHaveProperty("target");
  });
});
