import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Manifest } from "@onda/contracts";
import type { ManifestV1, ResultV1 } from "@onda/contracts/experimental";
import { compileManifest } from "./compiler.js";
import { compileManifestV1 } from "./compiler-v1.js";

function expectSuccess<T>(result: ResultV1<T>): T {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error("Expected successful ResultV1");
  expect(result.diagnostics).toEqual([]);
  return result.value;
}

describe("compileManifestV1", () => {
  it("FND-MFT-001 compiles the V1-expressible subset to the legacy StageIR baseline", () => {
    const legacy: Manifest = {
      beat: 3,
      canvas: { width: 960, height: 540, background: "#000000" },
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [-2, 2], yRange: [0, 4] } }],
      items: [
        { id: "curve", kind: "plot/Curve", role: "subject", space: "plot", bind: "snapshot.points" },
        { id: "label", kind: "text", role: { companion: "curve" }, bind: "scene.label" },
      ],
      script: [{ on: "curve.ready", do: [{ verb: "say", target: "label", args: { text: "ready" } }] }],
    };
    const v1: ManifestV1 = {
      beat: 3,
      canvas: { width: 960, height: 540, background: "#000000" },
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [-2, 2], yRange: [0, 4] } }],
      items: [
        { id: "curve", kind: "plot/Curve", role: "subject", space: "plot", bind: "points" },
        { id: "label", kind: "text", role: { companion: "curve" }, bind: "scene.label" },
      ],
      script: [{ on: "curve.ready", do: [{ verb: "say", target: "label", args: { text: "ready" } }] }],
    };

    expect(expectSuccess(compileManifestV1(v1))).toEqual(compileManifest(legacy));
  });

  it("FND-MFT-002 preserves structured annotations and rejects an unknown anchor node", () => {
    const stage = expectSuccess(compileManifestV1({
      items: [
        { id: "target", kind: "shape", role: "subject" },
        { id: "note", kind: "text", role: { annotation: { node: "target", anchor: "east" } } },
      ],
    }));

    expect(stage.nodes[1]).toMatchObject({
      id: "note",
      layoutRole: "annotation",
      anchorTo: { node: "target", anchor: "east" },
    });
    const failed = compileManifestV1({
      items: [{ id: "note", kind: "text", role: { annotation: { node: "missing", anchor: "east" } } }],
    });
    expect(failed).toMatchObject({
      ok: false,
      diagnostics: [{
        code: "AV1_ANC_NODE_UNKNOWN",
        source: "manifest",
        path: ["items", 0, "role", "annotation"],
        details: { node: "missing" },
      }],
    });
  });

  it("FND-MFT-003 keeps dots in node and anchor ids without string parsing ambiguity", () => {
    const stage = expectSuccess(compileManifestV1({
      items: [
        { id: "series.primary.v1", kind: "plot/Curve", role: "subject" },
        {
          id: "note",
          kind: "text",
          role: { annotation: { node: "series.primary.v1", anchor: "point.max.x" } },
        },
      ],
    }));

    expect(stage.nodes[1]?.anchorTo).toEqual({ node: "series.primary.v1", anchor: "point.max.x" });
  });

  it("FND-MFT-004 compiles indicators directly to layoutRole and anchorTo", () => {
    const stage = expectSuccess(compileManifestV1({
      items: [
        { id: "array", kind: "trace/Array1D", role: "subject" },
        { id: "pointer", kind: "trace/Pointer", role: { indicator: { node: "array", anchor: "element_0" } } },
      ],
    }));

    expect(stage.nodes[1]).toMatchObject({
      layoutRole: "indicator",
      anchorTo: { node: "array", anchor: "element_0" },
    });
    expect(stage.nodes[1]).not.toHaveProperty("target");
  });

  it("FND-MFT-005 maps a direct bind without adding or stripping prefixes", () => {
    const stage = expectSuccess(compileManifestV1({
      items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "scene.values.current" }],
    }));

    expect(stage.nodes[0]?.channel).toBe("scene.values.current");
  });

  it("FND-MFT-006 prepends the default pixel stage exactly once", () => {
    const implicit = expectSuccess(compileManifestV1({
      items: [{ id: "shape", kind: "shape", role: "subject" }],
    }));
    const explicit = expectSuccess(compileManifestV1({
      spaces: [{ id: "stage", adapter: "pixel" }],
      items: [{ id: "shape", kind: "shape", role: "subject" }],
    }));

    expect(implicit.spaces).toEqual([{ id: "stage", adapter: "pixel" }]);
    expect(explicit.spaces).toEqual([{ id: "stage", adapter: "pixel" }]);
    expect(implicit.nodes[0]?.space).toBe("stage");
  });

  it("FND-MFT-007 preserves finite cartesian2d ranges, including reversed ranges", () => {
    const stage = expectSuccess(compileManifestV1({
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [5, -5], yRange: [2, 2] } }],
      items: [{ id: "curve", kind: "plot/Curve", role: "subject", space: "plot" }],
    }));

    expect(stage.spaces).toEqual([
      { id: "stage", adapter: "pixel" },
      { id: "plot", adapter: "cartesian2d", config: { xRange: [5, -5], yRange: [2, 2] } },
    ]);
  });

  it("FND-MFT-008 returns a stable failure for an unknown adapter without pixel fallback", () => {
    const unsafe = {
      spaces: [{ id: "custom", adapter: "projection3d" }],
      items: [{ id: "shape", kind: "shape", role: "subject", space: "custom" }],
    } as unknown as ManifestV1;

    expect(compileManifestV1(unsafe)).toMatchObject({
      ok: false,
      diagnostics: [{
        code: "AV1_MFT_VALUE_INVALID",
        path: ["spaces", 0, "adapter"],
        details: { field: "adapter", constraint: "known-adapter", actual: "projection3d" },
      }],
    });
  });

  it("FND-MFT-009 applies the built-in cartesian semantic checker after unsafe input bypass", () => {
    const unsafe = {
      spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange: [0, Number.POSITIVE_INFINITY] } }],
      items: [{ id: "curve", kind: "plot/Curve", role: "subject", space: "plot" }],
    } as unknown as ManifestV1;

    expect(compileManifestV1(unsafe)).toMatchObject({
      ok: false,
      diagnostics: [{
        code: "AV1_MFT_VALUE_INVALID",
        path: ["spaces", 0, "config", "xRange"],
        details: { field: "xRange", constraint: "finite-number-pair" },
      }],
    });
  });

  it("FND-MFT-010 keeps the manifest implementation free of reverse-layer dependencies", () => {
    const files = ["compiler.ts", "compiler-v1.ts", "compiler-primitives.ts", "space-v1.ts"];
    const sourceDirectory = fileURLToPath(new URL(".", import.meta.url));
    const source = files.map((file) => readFileSync(`${sourceDirectory}${file}`, "utf8")).join("\n");

    expect(source).not.toMatch(/@onda\/(?:orchestrator|cli|provider)/);
  });
});
