import { describe, expect, it } from "vitest";

import {
  parseExportRequestV1,
  parseProgramArtifactV1,
  resolveExportRequestV1,
} from "@onda/contracts/experimental";
import type {
  DefaultExportRequestV1,
  DiagnosticV1,
  EmitSourceV1,
  ExplicitExportRequestV1,
  ExportParseContextV1,
  ExportRequestV1,
  ExportResolutionContextV1,
  Mp4ExportConfigV1,
  ProgramArtifactV1,
  ProgramParseContextV1,
  ResolvedExportPlanV1,
  TraceSourceV1,
} from "@onda/contracts/experimental";

// @ts-expect-error ProgramArtifactV1 stays experimental until a real producer and consumer exist.
import type { ProgramArtifactV1 as StableProgramArtifactV1 } from "@onda/contracts";
// @ts-expect-error ExportRequestV1 stays experimental.
import type { ExportRequestV1 as StableExportRequestV1 } from "@onda/contracts";
// @ts-expect-error ResolvedExportPlanV1 stays experimental until renderer consumption.
import type { ResolvedExportPlanV1 as StableResolvedExportPlanV1 } from "@onda/contracts";
// @ts-expect-error ProgramParseContextV1 stays experimental.
import type { ProgramParseContextV1 as StableProgramParseContextV1 } from "@onda/contracts";
// @ts-expect-error ExportParseContextV1 stays experimental.
import type { ExportParseContextV1 as StableExportParseContextV1 } from "@onda/contracts";
// @ts-expect-error ExportResolutionContextV1 stays experimental.
import type { ExportResolutionContextV1 as StableExportResolutionContextV1 } from "@onda/contracts";
// @ts-expect-error TraceSourceV1 stays experimental.
import type { TraceSourceV1 as StableTraceSourceV1 } from "@onda/contracts";
// @ts-expect-error EmitSourceV1 stays experimental.
import type { EmitSourceV1 as StableEmitSourceV1 } from "@onda/contracts";
// @ts-expect-error DefaultExportRequestV1 stays experimental.
import type { DefaultExportRequestV1 as StableDefaultExportRequestV1 } from "@onda/contracts";
// @ts-expect-error ExplicitExportRequestV1 stays experimental.
import type { ExplicitExportRequestV1 as StableExplicitExportRequestV1 } from "@onda/contracts";
// @ts-expect-error Mp4ExportConfigV1 stays experimental.
import type { Mp4ExportConfigV1 as StableMp4ExportConfigV1 } from "@onda/contracts";
// @ts-expect-error Program parser must not leak from the stable root.
import { parseProgramArtifactV1 as stableParseProgramArtifactV1 } from "@onda/contracts";
// @ts-expect-error Export parser must not leak from the stable root.
import { parseExportRequestV1 as stableParseExportRequestV1 } from "@onda/contracts";
// @ts-expect-error Export resolver must not leak from the stable root.
import { resolveExportRequestV1 as stableResolveExportRequestV1 } from "@onda/contracts";

const programContext = Object.freeze({ path: Object.freeze(["artifact"]) }) satisfies ProgramParseContextV1;
const exportContext = Object.freeze({ path: Object.freeze(["artifact", "export"]) }) satisfies ExportParseContextV1;
const resolutionContext = Object.freeze({
  snapshotCount: 2,
  canvas: Object.freeze({ width: 1280, height: 720 }),
}) satisfies ExportResolutionContextV1;

const minimalWatch = Object.freeze({
  variables: Object.freeze({ arr: Object.freeze({}) }),
  sampling: Object.freeze({ strategy: "on_write" as const }),
});
const minimalManifest = Object.freeze({
  items: Object.freeze([
    Object.freeze({ id: "node", kind: "narrator", role: "subject" as const }),
  ]),
});

function traceArtifact(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: "1",
    source: { mode: "trace", algorithmJs: " return snapshots; ", watch: minimalWatch },
    manifest: minimalManifest,
    export: { mode: "default" },
    ...overrides,
  };
}

function explicitExport(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mode: "explicit",
    raster: { scale: 1, format: "png" },
    timing: { frameRate: 12, interpolationFrames: 4, durationMs: 1_000 },
    formats: ["png-sequence", "lottie", "keyframes", "mp4"],
    limits: { maxFrames: 25_000, maxDurationMs: 2_500_000, maxOutputBytes: 1_073_741_824 },
    lottie: { version: "5.12.2", frameRate: 30 },
    mp4: {
      codec: "mpeg4",
      pixelFormat: "yuv420p",
      quality: { mode: "encoder-default" },
    },
    unsupported: "report",
    ...overrides,
  };
}

function onlyDiagnostic(result: { ok: boolean; diagnostics: DiagnosticV1[] }): DiagnosticV1 {
  expect(result.ok).toBe(false);
  expect(result.diagnostics).toHaveLength(1);
  return result.diagnostics[0]!;
}

describe("ProgramArtifactV1 experimental parser", () => {
  it("ART-001 parses trace and composes fresh Watch/Manifest/Export values", () => {
    const input = Object.freeze(traceArtifact());
    const result = parseProgramArtifactV1(input, programContext);

    expect(result).toEqual({
      ok: true,
      value: {
        version: "1",
        source: {
          mode: "trace",
          algorithmJs: " return snapshots; ",
          watch: { variables: { arr: {} }, sampling: { strategy: "on_write" } },
        },
        manifest: { items: [{ id: "node", kind: "narrator", role: "subject" }] },
        export: { mode: "default" },
      },
      diagnostics: [],
    });
    if (result.ok) {
      expect(result.value).not.toBe(input);
      expect(result.value.source).not.toBe(input.source);
      expect(result.value.manifest).not.toBe(input.manifest);
      expect(result.value.export).not.toBe(input.export);
    }
  });

  it("ART-002 parses emit without watch and keeps code exact", () => {
    const result = parseProgramArtifactV1({
      version: "1",
      source: { mode: "emit", emitJs: " emit.step(); " },
      manifest: minimalManifest,
      export: { mode: "default" },
    });
    expect(result).toMatchObject({
      ok: true,
      value: { source: { mode: "emit", emitJs: " emit.step(); " } },
    });
  });

  it("ART-003/004 rejects trace/emit cross-fields in canonical order, including own undefined", () => {
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({
      source: { mode: "trace", algorithmJs: "code", watch: minimalWatch, emitJs: undefined },
    }), programContext))).toMatchObject({
      code: "AV1_ART_SOURCE_CONFLICT",
      source: "parser",
      path: [...programContext.path!, "source"],
      details: { fields: ["emitJs"] },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({
      source: { mode: "emit", emitJs: "code", watch: minimalWatch, algorithmJs: "trace" },
    }), programContext))).toMatchObject({
      code: "AV1_ART_SOURCE_CONFLICT",
      path: [...programContext.path!, "source"],
      details: { fields: ["algorithmJs", "watch"] },
    });
  });

  it("ART-005/006 maps missing and unknown versions with JSON-safe optional actual", () => {
    const missing = traceArtifact();
    delete missing.version;
    expect(onlyDiagnostic(parseProgramArtifactV1(missing, programContext))).toMatchObject({
      code: "AV1_ART_VERSION_REQUIRED",
      path: [...programContext.path!, "version"],
      details: { expected: "1" },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({ version: "2" }), programContext))).toMatchObject({
      code: "AV1_ART_VERSION_UNKNOWN",
      path: [...programContext.path!, "version"],
      details: { expected: "1", supportedVersions: ["1"], actual: "2" },
    });
    const nonJson = onlyDiagnostic(parseProgramArtifactV1(traceArtifact({ version: 1n }), programContext));
    expect(nonJson).toMatchObject({
      code: "AV1_ART_VERSION_UNKNOWN",
      path: [...programContext.path!, "version"],
      details: { expected: "1", supportedVersions: ["1"] },
    });
    expect(nonJson.details).not.toHaveProperty("actual");
    expect(() => JSON.stringify(nonJson)).not.toThrow();
  });

  it("ART-009/010/011 applies required/unknown/value first-error paths", () => {
    expect(onlyDiagnostic(parseProgramArtifactV1(null, programContext))).toMatchObject({
      code: "AV1_ART_VALUE_INVALID",
      path: programContext.path,
      details: { constraint: "object", receivedType: "null" },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1({ ...traceArtifact(), extra: true }, programContext))).toMatchObject({
      code: "AV1_ART_FIELD_UNKNOWN",
      path: [...programContext.path!, "extra"],
      details: { field: "extra", allowedFields: ["version", "source", "manifest", "export"] },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({
      source: { mode: "trace", algorithmJs: "code", watch: minimalWatch, extra: true },
    }), programContext))).toMatchObject({
      code: "AV1_ART_FIELD_UNKNOWN",
      path: [...programContext.path!, "source", "extra"],
      details: { allowedFields: ["mode", "algorithmJs", "watch"] },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({
      export: { mode: "explicit", ...explicitExport(), raster: { scale: 1, format: "png", extra: true } },
    }), programContext))).toMatchObject({
      code: "AV1_ART_FIELD_UNKNOWN",
      path: [...programContext.path!, "export", "raster", "extra"],
    });
  });

  it("ART-010 freezes source missing/mode/value paths and inherited-field handling", () => {
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({ source: {} }), programContext))).toMatchObject({
      code: "AV1_ART_SOURCE_MISSING",
      path: [...programContext.path!, "source"],
      details: { requiredFields: ["mode"] },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({ source: { mode: "future" } }), programContext))).toMatchObject({
      code: "AV1_ART_VALUE_INVALID",
      path: [...programContext.path!, "source", "mode"],
      details: { constraint: "known-source-mode", actual: "future" },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({
      source: { mode: "emit", emitJs: "  " },
    }), programContext))).toMatchObject({
      code: "AV1_ART_VALUE_INVALID",
      path: [...programContext.path!, "source", "emitJs"],
      details: { constraint: "non-empty-string" },
    });
    const inheritedVersion = Object.assign(Object.create({ version: "1" }), traceArtifact());
    delete inheritedVersion.version;
    expect(onlyDiagnostic(parseProgramArtifactV1(inheritedVersion, programContext))).toMatchObject({
      code: "AV1_ART_VERSION_REQUIRED",
    });
  });

  it("ART-012 passes child diagnostics through and preserves only legal style extension data", () => {
    const watchInput = traceArtifact({
      source: { mode: "trace", algorithmJs: "code", watch: { variables: {}, sampling: {} } },
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(watchInput, programContext))).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...programContext.path!, "source", "watch", "variables"],
    });
    expect(onlyDiagnostic(parseProgramArtifactV1(traceArtifact({
      manifest: { items: [{ id: "node", kind: "narrator", role: "subject", params: {} }] },
    }), programContext))).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...programContext.path!, "manifest", "items", 0, "params"],
    });
    const style = { palette: ["red", { alpha: 0.5 }] };
    const styled = parseProgramArtifactV1(traceArtifact({
      manifest: { items: [{ id: "node", kind: "narrator", role: "subject", style }] },
    }), programContext);
    expect(styled).toMatchObject({ ok: true, value: { manifest: { items: [{ style }] } } });
    if (styled.ok) expect(styled.value.manifest.items[0]!.style).not.toBe(style);
  });
});

describe("ExportRequestV1 parser and resolver", () => {
  it("EXP-001/002 keeps parser defaults absent and resolves the exact balanced table", () => {
    const parsed = parseExportRequestV1({ mode: "default" }, exportContext);
    expect(parsed).toEqual({ ok: true, value: { mode: "default" }, diagnostics: [] });
    if (!parsed.ok) throw new Error("expected parsed export");
    const resolved = resolveExportRequestV1(parsed.value, resolutionContext);
    expect(resolved).toEqual({
      ok: true,
      value: {
        policyId: "balanced-v1",
        raster: { scale: 1, format: "png" },
        timing: { frameRate: 12, interpolationFrames: 4, durationMs: 1_000 },
        formats: ["png-sequence", "lottie", "keyframes", "mp4"],
        limits: { maxFrames: 25_000, maxDurationMs: 2_500_000, maxOutputBytes: 1_073_741_824 },
        lottie: { version: "5.12.2", frameRate: 30 },
        mp4: { codec: "mpeg4", pixelFormat: "yuv420p", quality: { mode: "encoder-default" } },
        unsupported: "report",
      },
      diagnostics: [],
    });
  });

  it("EXP-003/004/009 separates known unsupported and unknown policies", () => {
    for (const policy of ["fast-preview-v1", "quality-v1"] as const) {
      const parsed = parseExportRequestV1({ mode: "default", policy }, exportContext);
      expect(parsed).toMatchObject({ ok: true, value: { policy } });
      if (!parsed.ok) continue;
      expect(onlyDiagnostic(resolveExportRequestV1(parsed.value, resolutionContext))).toMatchObject({
        code: "AV1_EXPORT_POLICY_UNSUPPORTED",
        source: "export",
        path: ["policy"],
        details: { policy, supportedPolicies: ["balanced-v1"] },
        roadmapId: "AV1-P4-EXPORT-POLICIES",
      });
    }
    expect(onlyDiagnostic(parseExportRequestV1({ mode: "default", policy: "future" }, exportContext))).toMatchObject({
      code: "AV1_EXPORT_POLICY_UNKNOWN",
      source: "export",
      path: [...exportContext.path!, "policy"],
      details: {
        actual: "future",
        knownPolicies: ["balanced-v1", "fast-preview-v1", "quality-v1"],
      },
    });
  });

  it("EXP-005/006 parses every explicit field and requires them in declaration order", () => {
    const input = explicitExport();
    const parsed = parseExportRequestV1(input, exportContext);
    expect(parsed).toMatchObject({ ok: true, value: input, diagnostics: [] });
    if (parsed.ok && parsed.value.mode === "explicit") {
      expect(parsed.value).not.toBe(input);
      expect(parsed.value.formats).not.toBe(input.formats);
      expect(parsed.value.mp4).not.toBe(input.mp4);
    }
    const missing = explicitExport();
    delete missing.raster;
    delete missing.timing;
    expect(onlyDiagnostic(parseExportRequestV1(missing, exportContext))).toMatchObject({
      code: "AV1_EXPORT_FIELD_REQUIRED",
      path: [...exportContext.path!, "raster"],
      details: { field: "raster" },
    });
  });

  it.each([
    ["raster", "scale", 0, "positive-finite-number"],
    ["raster", "scale", Number.POSITIVE_INFINITY, "positive-finite-number"],
    ["timing", "frameRate", 1.5, "positive-safe-integer"],
    ["timing", "interpolationFrames", -1, "non-negative-safe-integer"],
    ["timing", "durationMs", Number.MAX_SAFE_INTEGER + 1, "non-negative-safe-integer"],
    ["limits", "maxFrames", 0, "positive-safe-integer"],
    ["limits", "maxDurationMs", -1, "positive-safe-integer"],
    ["limits", "maxOutputBytes", 1.5, "positive-safe-integer"],
  ])("EXP-007 rejects %s.%s=%s by %s", (group, field, value, constraint) => {
    const base = explicitExport();
    const nested = { ...(base[group] as Record<string, unknown>), [field]: value };
    const diagnostic = onlyDiagnostic(parseExportRequestV1({ ...base, [group]: nested }, exportContext));
    expect(diagnostic).toMatchObject({
      code: "AV1_EXPORT_VALUE_INVALID",
      path: [...exportContext.path!, group, field],
      details: { constraint },
    });
    expect(() => JSON.stringify(diagnostic)).not.toThrow();
  });

  it("EXP-008/012 assigns policyId only by complete canonical equality", () => {
    const explicit = parseExportRequestV1(explicitExport(), exportContext);
    if (!explicit.ok) throw new Error("expected explicit parse");
    const canonical = resolveExportRequestV1(explicit.value, resolutionContext);
    expect(canonical).toMatchObject({ ok: true, value: { policyId: "balanced-v1" } });
    const subset = parseExportRequestV1({ mode: "default", formats: ["mp4", "png-sequence"] }, exportContext);
    if (!subset.ok) throw new Error("expected subset parse");
    const subsetPlan = resolveExportRequestV1(subset.value, resolutionContext);
    expect(subsetPlan).toMatchObject({ ok: true, value: { formats: ["mp4", "png-sequence"] } });
    if (subsetPlan.ok) expect(subsetPlan.value).not.toHaveProperty("policyId");
  });

  it("EXP-013..016 enforces the exact MP4 discriminated union", () => {
    const h264 = parseExportRequestV1(explicitExport({
      mp4: { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "crf", crf: 23 } },
    }), exportContext);
    expect(h264).toMatchObject({ ok: true, value: { mp4: { codec: "h264", quality: { crf: 23 } } } });
    for (const mp4 of [
      { codec: "mpeg4", pixelFormat: "yuv420p", quality: { mode: "crf", crf: 23 } },
      { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "encoder-default" } },
    ]) {
      expect(onlyDiagnostic(parseExportRequestV1(explicitExport({ mp4 }), exportContext))).toMatchObject({
        code: "AV1_EXPORT_VALUE_INVALID",
        path: [...exportContext.path!, "mp4"],
        details: { constraint: "codec-quality-match" },
      });
    }
  });

  it("locks explicit nested required -> unknown -> value first-error order", () => {
    const cases: Array<[Record<string, unknown>, string, Array<string | number>]> = [
      [explicitExport({ raster: { format: "gif", extra: true } }), "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "raster", "scale"]],
      [explicitExport({ raster: { scale: 0, format: "gif", extra: true } }), "AV1_ART_FIELD_UNKNOWN", [...exportContext.path!, "raster", "extra"]],
      [explicitExport({ raster: { scale: 0, format: "gif" } }), "AV1_EXPORT_VALUE_INVALID", [...exportContext.path!, "raster", "scale"]],
      [explicitExport({ timing: { interpolationFrames: -1, durationMs: -1, extra: true } }), "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "timing", "frameRate"]],
      [explicitExport({ timing: { frameRate: 0, interpolationFrames: -1, durationMs: -1, extra: true } }), "AV1_ART_FIELD_UNKNOWN", [...exportContext.path!, "timing", "extra"]],
      [explicitExport({ timing: { frameRate: 0, interpolationFrames: -1, durationMs: -1 } }), "AV1_EXPORT_VALUE_INVALID", [...exportContext.path!, "timing", "frameRate"]],
      [explicitExport({ limits: { maxDurationMs: 0, maxOutputBytes: 0, extra: true } }), "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "limits", "maxFrames"]],
      [explicitExport({ limits: { maxFrames: 0, maxDurationMs: 0, maxOutputBytes: 0, extra: true } }), "AV1_ART_FIELD_UNKNOWN", [...exportContext.path!, "limits", "extra"]],
      [explicitExport({ limits: { maxFrames: 0, maxDurationMs: 0, maxOutputBytes: 0 } }), "AV1_EXPORT_VALUE_INVALID", [...exportContext.path!, "limits", "maxFrames"]],
      [explicitExport({ lottie: { frameRate: 29, extra: true } }), "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "lottie", "version"]],
      [explicitExport({ lottie: { version: "future", frameRate: 29, extra: true } }), "AV1_ART_FIELD_UNKNOWN", [...exportContext.path!, "lottie", "extra"]],
      [explicitExport({ lottie: { version: "future", frameRate: 29 } }), "AV1_EXPORT_VALUE_INVALID", [...exportContext.path!, "lottie", "version"]],
      [explicitExport({ mp4: { pixelFormat: "future", quality: {}, extra: true } }), "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "mp4", "codec"]],
      [explicitExport({ mp4: { codec: "future", pixelFormat: "future", quality: {}, extra: true } }), "AV1_ART_FIELD_UNKNOWN", [...exportContext.path!, "mp4", "extra"]],
      [explicitExport({ mp4: { codec: "future", pixelFormat: "future", quality: {} } }), "AV1_EXPORT_VALUE_INVALID", [...exportContext.path!, "mp4", "codec"]],
      [explicitExport({ mp4: { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "future", extra: true } } }), "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "mp4", "quality", "crf"]],
      [explicitExport({ mp4: { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "future", crf: 23, extra: true } } }), "AV1_ART_FIELD_UNKNOWN", [...exportContext.path!, "mp4", "quality", "extra"]],
      [explicitExport({ mp4: { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "future", crf: 23 } } }), "AV1_EXPORT_VALUE_INVALID", [...exportContext.path!, "mp4", "quality", "mode"]],
    ];
    const missingRoot = explicitExport({ extra: true });
    delete missingRoot.raster;
    cases.unshift([missingRoot, "AV1_EXPORT_FIELD_REQUIRED", [...exportContext.path!, "raster"]]);
    cases.unshift([
      explicitExport({ extra: true, raster: { scale: 0, format: "gif" } }),
      "AV1_ART_FIELD_UNKNOWN",
      [...exportContext.path!, "extra"],
    ]);
    for (const [input, code, path] of cases) {
      expect(onlyDiagnostic(parseExportRequestV1(input, exportContext))).toMatchObject({ code, path });
    }
  });

  it("EXP-018..020 resolves zero/one/n frame bounds and rejects derived overflow", () => {
    const parsed = parseExportRequestV1(explicitExport({
      timing: { frameRate: 12, interpolationFrames: 4, durationMs: 0 },
    }), exportContext);
    if (!parsed.ok) throw new Error("expected explicit parse");
    expect(resolveExportRequestV1(parsed.value, { snapshotCount: 0, canvas: { width: 1, height: 1 } })).toMatchObject({ ok: true });
    expect(resolveExportRequestV1(parsed.value, { snapshotCount: 1, canvas: { width: 1, height: 1 } })).toMatchObject({ ok: true });
    const overflow = parseExportRequestV1(explicitExport({
      timing: { frameRate: 12, interpolationFrames: Number.MAX_SAFE_INTEGER, durationMs: 0 },
    }), exportContext);
    if (!overflow.ok) throw new Error("expected overflow request to parse");
    expect(onlyDiagnostic(resolveExportRequestV1(overflow.value, { snapshotCount: 2, canvas: { width: 1, height: 1 } }))).toMatchObject({
      code: "AV1_EXPORT_VALUE_INVALID",
      path: ["snapshotCount"],
      details: { constraint: "derived-safe-integer" },
    });
  });

  it("EXP-020 rejects default duration overflow before derived frame checks", () => {
    const snapshotCount = Math.floor(Number.MAX_SAFE_INTEGER / 500) + 1;
    expect(onlyDiagnostic(resolveExportRequestV1(
      { mode: "default" },
      { snapshotCount, canvas: { width: 1, height: 1 } },
    ))).toMatchObject({
      code: "AV1_EXPORT_VALUE_INVALID",
      path: ["snapshotCount"],
      details: { constraint: "derived-safe-integer", receivedType: "number" },
    });
  });

  it("EXP-021..024 treats equal limits as valid and reports strict exceed paths", () => {
    const equal = parseExportRequestV1(explicitExport({
      timing: { frameRate: 12, interpolationFrames: 4, durationMs: 1_000 },
      limits: { maxFrames: 6, maxDurationMs: 1_000, maxOutputBytes: 1 },
    }), exportContext);
    if (!equal.ok) throw new Error("expected equal request parse");
    expect(resolveExportRequestV1(equal.value, resolutionContext)).toMatchObject({ ok: true });

    const frames = parseExportRequestV1(explicitExport({ limits: { maxFrames: 5, maxDurationMs: 1_000, maxOutputBytes: 1 } }), exportContext);
    if (!frames.ok) throw new Error("expected frame request parse");
    expect(onlyDiagnostic(resolveExportRequestV1(frames.value, resolutionContext))).toMatchObject({
      code: "AV1_EXPORT_MAX_FRAMES_EXCEEDED",
      path: ["limits", "maxFrames"],
      details: { actual: 6, max: 5 },
    });

    const duration = parseExportRequestV1(explicitExport({
      timing: { frameRate: 12, interpolationFrames: 0, durationMs: 100 },
      limits: { maxFrames: 2, maxDurationMs: 99, maxOutputBytes: 1 },
    }), exportContext);
    if (!duration.ok) throw new Error("expected duration request parse");
    expect(onlyDiagnostic(resolveExportRequestV1(duration.value, resolutionContext))).toMatchObject({
      code: "AV1_EXPORT_MAX_DURATION_EXCEEDED",
      path: ["limits", "maxDurationMs"],
      details: { actual: 100, max: 99 },
    });
  });

  it("EXP-025 validates context in fixed order", () => {
    const request = { mode: "default" } satisfies DefaultExportRequestV1;
    for (const snapshotCount of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(onlyDiagnostic(resolveExportRequestV1(request, { snapshotCount, canvas: { width: 0, height: 0 } }))).toMatchObject({
        code: "AV1_EXPORT_VALUE_INVALID",
        path: ["snapshotCount"],
        details: { constraint: "non-negative-safe-integer" },
      });
    }
    expect(onlyDiagnostic(resolveExportRequestV1(request, { snapshotCount: 0, canvas: null } as unknown as ExportResolutionContextV1))).toMatchObject({
      code: "AV1_EXPORT_VALUE_INVALID",
      path: ["canvas"],
      details: { constraint: "object" },
    });
    for (const width of [0, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(onlyDiagnostic(resolveExportRequestV1(request, { snapshotCount: 0, canvas: { width, height: 0 } }))).toMatchObject({
        code: "AV1_EXPORT_VALUE_INVALID",
        path: ["canvas", "width"],
        details: { constraint: "positive-safe-integer" },
      });
    }
    for (const height of [0, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(onlyDiagnostic(resolveExportRequestV1(request, { snapshotCount: 0, canvas: { width: 1, height } }))).toMatchObject({
        code: "AV1_EXPORT_VALUE_INVALID",
        path: ["canvas", "height"],
        details: { constraint: "positive-safe-integer" },
      });
    }
    expect(onlyDiagnostic(resolveExportRequestV1(
      { mode: "default", policy: "fast-preview-v1" },
      { snapshotCount: -1, canvas: { width: 0, height: 0 } },
    ))).toMatchObject({ code: "AV1_EXPORT_POLICY_UNSUPPORTED", path: ["policy"] });
  });

  it("EXP-025 requires an exact own resolver context", () => {
    const request = { mode: "default" } satisfies DefaultExportRequestV1;
    const inheritedSnapshot = Object.assign(
      Object.create({ snapshotCount: 2 }),
      { canvas: { width: 1, height: 1 } },
    ) as ExportResolutionContextV1;
    expect(onlyDiagnostic(resolveExportRequestV1(request, inheritedSnapshot))).toMatchObject({
      code: "AV1_EXPORT_FIELD_REQUIRED",
      path: ["snapshotCount"],
      details: { field: "snapshotCount" },
    });

    const inheritedCanvas = Object.assign(
      Object.create({ canvas: { width: 1, height: 1 } }),
      { snapshotCount: 2 },
    ) as ExportResolutionContextV1;
    expect(onlyDiagnostic(resolveExportRequestV1(request, inheritedCanvas))).toMatchObject({
      code: "AV1_EXPORT_FIELD_REQUIRED",
      path: ["canvas"],
      details: { field: "canvas" },
    });

    const inheritedWidth = {
      snapshotCount: 2,
      canvas: Object.assign(Object.create({ width: 1 }), { height: 1 }),
    } as ExportResolutionContextV1;
    expect(onlyDiagnostic(resolveExportRequestV1(request, inheritedWidth))).toMatchObject({
      code: "AV1_EXPORT_FIELD_REQUIRED",
      path: ["canvas", "width"],
      details: { field: "width" },
    });

    expect(onlyDiagnostic(resolveExportRequestV1(request, {
      snapshotCount: 2,
      canvas: { width: 1, height: 1 },
      extra: true,
    } as ExportResolutionContextV1))).toMatchObject({
      code: "AV1_ART_FIELD_UNKNOWN",
      path: ["extra"],
      details: { field: "extra", allowedFields: ["snapshotCount", "canvas"] },
    });
    expect(onlyDiagnostic(resolveExportRequestV1(request, {
      snapshotCount: 2,
      canvas: { width: 1, height: 1, extra: true },
    } as ExportResolutionContextV1))).toMatchObject({
      code: "AV1_ART_FIELD_UNKNOWN",
      path: ["canvas", "extra"],
      details: { field: "extra", allowedFields: ["width", "height"] },
    });
  });

  it("EXP-026 preserves maxOutputBytes without performing a byte gate", () => {
    const parsed = parseExportRequestV1(explicitExport({
      limits: { maxFrames: 25_000, maxDurationMs: 2_500_000, maxOutputBytes: 1 },
    }), exportContext);
    if (!parsed.ok) throw new Error("expected byte limit request parse");
    expect(resolveExportRequestV1(parsed.value, resolutionContext)).toMatchObject({
      ok: true,
      value: { limits: { maxOutputBytes: 1 } },
    });
  });

  it("EXP-043/044 preserves formats order and points duplicate failure at the second item", () => {
    const formats = ["mp4", "keyframes", "png-sequence"];
    const parsed = parseExportRequestV1({ mode: "default", formats }, exportContext);
    expect(parsed).toMatchObject({ ok: true, value: { formats } });
    if (parsed.ok) expect(parsed.value.formats).not.toBe(formats);
    expect(onlyDiagnostic(parseExportRequestV1({ mode: "default", formats: [] }, exportContext))).toMatchObject({
      code: "AV1_EXPORT_VALUE_INVALID",
      path: [...exportContext.path!, "formats"],
      details: { constraint: "non-empty-array" },
    });
    expect(onlyDiagnostic(parseExportRequestV1({ mode: "default", formats: ["mp4", "png-sequence", "mp4"] }, exportContext))).toMatchObject({
      code: "AV1_EXPORT_VALUE_INVALID",
      path: [...exportContext.path!, "formats", 2],
      details: { constraint: "non-empty-unique-array", actual: "mp4" },
    });
  });
});

describe("Program/Export experimental type surface", () => {
  it("freezes XOR, literals, contexts, and stable isolation at compile time", () => {
    const trace: TraceSourceV1 = { mode: "trace", algorithmJs: "code", watch: { variables: { arr: {} }, sampling: { strategy: "on_write" } } };
    const emit: EmitSourceV1 = { mode: "emit", emitJs: "code" };
    const mpeg4: Extract<Mp4ExportConfigV1, { codec: "mpeg4" }> = { codec: "mpeg4", pixelFormat: "yuv420p", quality: { mode: "encoder-default" } };
    const h264: Extract<Mp4ExportConfigV1, { codec: "h264" }> = { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "crf", crf: 23 } };
    // @ts-expect-error Trace source cannot carry emitJs.
    const traceConflict: TraceSourceV1 = { ...trace, emitJs: "emit" };
    // @ts-expect-error Emit source cannot carry watch.
    const emitConflict: EmitSourceV1 = { ...emit, watch: trace.watch };
    // @ts-expect-error Default request cannot carry explicit raster config.
    const defaultConflict: DefaultExportRequestV1 = { mode: "default", raster: { scale: 1, format: "png" } };
    // @ts-expect-error Explicit request has an exact top-level shape.
    const explicitExtra: ExplicitExportRequestV1 = { ...({} as ExplicitExportRequestV1), extra: true };
    // @ts-expect-error MPEG4 cannot use CRF quality.
    const mpeg4Crf: Mp4ExportConfigV1 = { codec: "mpeg4", pixelFormat: "yuv420p", quality: { mode: "crf", crf: 23 } };
    // @ts-expect-error H264 cannot use encoder-default quality.
    const h264EncoderDefault: Mp4ExportConfigV1 = { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "encoder-default" } };
    // @ts-expect-error H264 requires exact crf=23.
    const badH264: Mp4ExportConfigV1 = { codec: "h264", pixelFormat: "yuv420p", quality: { mode: "crf", crf: 24 } };
    // @ts-expect-error Formats are a closed literal union.
    const badFormat: ExportRequestV1 = { mode: "default", formats: ["gif"] };
    // @ts-expect-error Canonical policy ids are closed.
    const badPlan: ResolvedExportPlanV1 = { ...({} as ResolvedExportPlanV1), policyId: "balanced-v2" };
    const rasterExtra: ExplicitExportRequestV1["raster"] = {
      scale: 1,
      format: "png",
      // @ts-expect-error Raster config is exact.
      extra: true,
    };
    const timingExtra: ExplicitExportRequestV1["timing"] = {
      frameRate: 12,
      interpolationFrames: 4,
      durationMs: 1_000,
      // @ts-expect-error Timing config is exact.
      extra: true,
    };
    const limitsExtra: ExplicitExportRequestV1["limits"] = {
      maxFrames: 25_000,
      maxDurationMs: 2_500_000,
      maxOutputBytes: 1_073_741_824,
      // @ts-expect-error Limits config is exact.
      extra: true,
    };
    const lottieExtra: ExplicitExportRequestV1["lottie"] = {
      version: "5.12.2",
      frameRate: 30,
      // @ts-expect-error Lottie config is exact.
      extra: true,
    };
    const mp4Extra: Extract<Mp4ExportConfigV1, { codec: "mpeg4" }> = {
      codec: "mpeg4",
      pixelFormat: "yuv420p",
      quality: { mode: "encoder-default" },
      // @ts-expect-error MP4 config is exact.
      extra: true,
    };
    const mpeg4QualityExtra: Extract<Mp4ExportConfigV1, { codec: "mpeg4" }>["quality"] = {
      mode: "encoder-default",
      // @ts-expect-error MPEG4 quality config is exact.
      extra: true,
    };
    const h264QualityExtra: Extract<Mp4ExportConfigV1, { codec: "h264" }>["quality"] = {
      mode: "crf",
      crf: 23,
      // @ts-expect-error H264 quality config is exact.
      extra: true,
    };
    const resolutionCanvasExtra: ExportResolutionContextV1["canvas"] = {
      width: 1,
      height: 1,
      // @ts-expect-error Resolver canvas context is exact.
      extra: true,
    };
    const resolutionContextExtra: ExportResolutionContextV1 = {
      snapshotCount: 1,
      canvas: { width: 1, height: 1 },
      // @ts-expect-error Resolver context is exact.
      extra: true,
    };
    const contexts: [ProgramParseContextV1, ExportParseContextV1, ExportResolutionContextV1] = [{ path: ["a"] }, { path: ["e"] }, resolutionContext];
    const types: [ProgramArtifactV1?, ExplicitExportRequestV1?, DefaultExportRequestV1?] = [];
    void [
      trace,
      emit,
      mpeg4,
      h264,
      traceConflict,
      emitConflict,
      defaultConflict,
      explicitExtra,
      mpeg4Crf,
      h264EncoderDefault,
      badH264,
      badFormat,
      badPlan,
      rasterExtra,
      timingExtra,
      limitsExtra,
      lottieExtra,
      mp4Extra,
      mpeg4QualityExtra,
      h264QualityExtra,
      resolutionCanvasExtra,
      resolutionContextExtra,
      contexts,
      types,
      stableParseProgramArtifactV1,
      stableParseExportRequestV1,
      stableResolveExportRequestV1,
    ];
  });
});
