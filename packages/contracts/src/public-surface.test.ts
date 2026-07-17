import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import type {
  DataAssertion,
  DormantDiagnosticType,
  ExperimentalRenderResult,
  Frame,
  GeoShape,
  Geometry2dSpaceNode,
  GeometrySpec,
  RenderBackend,
  SpaceAdapter,
} from "@onda/contracts/experimental";
import type {
  Diagnostic,
  RenderResult,
  SamplingSpec,
  SamplingStrategy,
  SpaceNode,
  WatchConfig,
} from "@onda/contracts";

// The following imports are compile-time guards. Each moved type must remain
// unavailable from the stable root entry point.
// @ts-expect-error DataAssertion is experimental.
import type { DataAssertion as StableDataAssertion } from "@onda/contracts";
// @ts-expect-error DormantDiagnosticType is experimental.
import type { DormantDiagnosticType as StableDormantDiagnosticType } from "@onda/contracts";
// @ts-expect-error ExperimentalRenderResult is experimental.
import type { ExperimentalRenderResult as StableExperimentalRenderResult } from "@onda/contracts";
// @ts-expect-error Frame is experimental.
import type { Frame as StableFrame } from "@onda/contracts";
// @ts-expect-error GeoShape is experimental.
import type { GeoShape as StableGeoShape } from "@onda/contracts";
// @ts-expect-error Geometry2dSpaceNode is experimental.
import type { Geometry2dSpaceNode as StableGeometry2dSpaceNode } from "@onda/contracts";
// @ts-expect-error GeometrySpec is experimental.
import type { GeometrySpec as StableGeometrySpec } from "@onda/contracts";
// @ts-expect-error RenderBackend is experimental.
import type { RenderBackend as StableRenderBackend } from "@onda/contracts";
// @ts-expect-error SpaceAdapter is experimental.
import type { SpaceAdapter as StableSpaceAdapter } from "@onda/contracts";

const experimentalSurface: [
  DataAssertion?,
  DormantDiagnosticType?,
  ExperimentalRenderResult?,
  Frame?,
  GeoShape?,
  Geometry2dSpaceNode?,
  GeometrySpec?,
  RenderBackend?,
  SpaceAdapter?,
] = [];
void experimentalSurface;

describe("@onda/contracts public surface", () => {
  it("declares and resolves only stable and experimental package entry points", async () => {
    const packageJson = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    ) as { exports?: Record<string, { types?: string; import?: string; default?: string }> };

    expect(Object.keys(packageJson.exports ?? {}).sort()).toEqual([".", "./experimental"]);
    expect(packageJson.exports?.["."]).toEqual({
      types: "./src/index.ts",
      import: "./src/index.ts",
      default: "./src/index.ts",
    });
    expect(packageJson.exports?.["./experimental"]).toEqual({
      types: "./src/experimental.ts",
      import: "./src/experimental.ts",
      default: "./src/experimental.ts",
    });

    const require = createRequire(import.meta.url);
    expect(require.resolve("@onda/contracts").replaceAll("\\", "/")).toMatch(
      /packages\/contracts\/src\/index\.ts$/,
    );
    expect(require.resolve("@onda/contracts/experimental").replaceAll("\\", "/")).toMatch(
      /packages\/contracts\/src\/experimental\.ts$/,
    );

    let deepImportError: NodeJS.ErrnoException | undefined;
    try {
      require.resolve("@onda/contracts/src/index.ts");
    } catch (error) {
      deepImportError = error as NodeJS.ErrnoException;
    }
    expect(deepImportError?.code).toBe("ERR_PACKAGE_PATH_NOT_EXPORTED");
  });

  it("preserves current field-level compatibility during the entry-point split", () => {
    const watch: WatchConfig = {
      variables: {},
      sampling: { strategy: "on_write" },
      assertions: [],
    };
    const sampling: SamplingSpec = { strategy: "on_write", debounce_ms: 1 };
    const strategy: SamplingStrategy = "adaptive";
    const space: SpaceNode = { id: "main", adapter: "geometry2d" };
    const diagnostic: Diagnostic = {
      type: "grid_cell_too_small",
      severity: "warning",
      elements: [],
      suggestions: [],
    };
    const render: RenderResult = { frameCount: 1, durationMs: 0, pngSequence: [] };

    expect([watch, sampling, strategy, space, diagnostic, render]).toHaveLength(6);
  });
});
