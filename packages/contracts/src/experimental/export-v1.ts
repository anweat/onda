import type { RequestedFormatV1 } from "./capability-v1.js";
import {
  failedResultV1,
  okResultV1,
  type DiagnosticPathV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
} from "./diagnostic-v1.js";

export type ExportRequestV1 = DefaultExportRequestV1 | ExplicitExportRequestV1;

export interface ExportParseContextV1 {
  readonly path?: DiagnosticPathV1;
}

export interface DefaultExportRequestV1 {
  mode: "default";
  policy?: "balanced-v1" | "fast-preview-v1" | "quality-v1";
  formats?: RequestedFormatV1[];
}

export type Mp4ExportConfigV1 =
  | {
      codec: "mpeg4";
      pixelFormat: "yuv420p";
      quality: { mode: "encoder-default" };
    }
  | {
      codec: "h264";
      pixelFormat: "yuv420p";
      quality: { mode: "crf"; crf: 23 };
    };

export interface ExplicitExportRequestV1 {
  mode: "explicit";
  raster: {
    scale: number;
    format: "png";
  };
  timing: {
    frameRate: number;
    interpolationFrames: number;
    durationMs: number;
  };
  formats: RequestedFormatV1[];
  limits: {
    maxFrames: number;
    maxDurationMs: number;
    maxOutputBytes: number;
  };
  lottie: {
    version: "5.12.2";
    frameRate: 30;
  };
  mp4: Mp4ExportConfigV1;
  unsupported: "error" | "report";
}

export interface ResolvedExportPlanV1 {
  /** Present only when the complete plan exactly matches the frozen balanced-v1 table. */
  policyId?: "balanced-v1";
  raster: ExplicitExportRequestV1["raster"];
  timing: ExplicitExportRequestV1["timing"];
  formats: ExplicitExportRequestV1["formats"];
  limits: ExplicitExportRequestV1["limits"];
  lottie: ExplicitExportRequestV1["lottie"];
  mp4: ExplicitExportRequestV1["mp4"];
  unsupported: ExplicitExportRequestV1["unsupported"];
}

export interface ExportResolutionContextV1 {
  snapshotCount: number;
  canvas: {
    width: number;
    height: number;
  };
}

type RecordValue = Record<string, unknown>;
type ExportValueConstraint =
  | "object"
  | "positive-finite-number"
  | "positive-safe-integer"
  | "non-negative-safe-integer"
  | "derived-safe-integer"
  | "non-empty-array"
  | "non-empty-unique-array"
  | "known-literal"
  | "codec-quality-match";

const DEFAULT_ALLOWED_FIELDS = ["mode", "policy", "formats"] as const;
const EXPLICIT_ALLOWED_FIELDS = [
  "mode",
  "raster",
  "timing",
  "formats",
  "limits",
  "lottie",
  "mp4",
  "unsupported",
] as const;
const EXPLICIT_REQUIRED_FIELDS = [
  "raster",
  "timing",
  "formats",
  "limits",
  "lottie",
  "mp4",
  "unsupported",
] as const;
const KNOWN_POLICIES = ["balanced-v1", "fast-preview-v1", "quality-v1"] as const;
const KNOWN_FORMATS: readonly RequestedFormatV1[] = [
  "png-sequence",
  "lottie",
  "keyframes",
  "mp4",
];
const BALANCED_FORMATS: readonly RequestedFormatV1[] = [
  "png-sequence",
  "lottie",
  "keyframes",
  "mp4",
];
const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

export function parseExportRequestV1(
  input: unknown,
  context: ExportParseContextV1 = {},
): ResultV1<ExportRequestV1> {
  const rootPath = context.path === undefined ? [] : [...context.path];

  if (!isRecord(input)) {
    return failedResultV1(exportValueError(rootPath, "object", input));
  }
  if (!hasOwn(input, "mode")) {
    return failedResultV1(exportRequiredError([...rootPath, "mode"], "mode"));
  }
  if (input.mode !== "default" && input.mode !== "explicit") {
    return failedResultV1(exportValueError([...rootPath, "mode"], "known-literal", input.mode));
  }

  if (input.mode === "default") {
    return parseDefaultExportRequest(input, rootPath);
  }
  return parseExplicitExportRequest(input, rootPath);
}

export function resolveExportRequestV1(
  request: ExportRequestV1,
  context: ExportResolutionContextV1,
): ResultV1<ResolvedExportPlanV1> {
  if (
    request.mode === "default" &&
    request.policy !== undefined &&
    request.policy !== "balanced-v1"
  ) {
    return failedResultV1({
      code: "AV1_EXPORT_POLICY_UNSUPPORTED",
      severity: "error",
      source: "export",
      message: `Export policy ${request.policy} is recognized but not implemented.`,
      path: ["policy"],
      details: { policy: request.policy, supportedPolicies: ["balanced-v1"] },
      roadmapId: "AV1-P4-EXPORT-POLICIES",
    });
  }

  if (!isRecord(context)) {
    return failedResultV1(exportValueError([], "object", context));
  }
  const contextFields = ["snapshotCount", "canvas"] as const;
  const contextRequired = firstMissingField(context, contextFields);
  if (contextRequired !== undefined) {
    return failedResultV1(exportRequiredError([contextRequired], contextRequired));
  }
  const contextUnknown = firstUnknownField(context, contextFields);
  if (contextUnknown !== undefined) {
    return failedResultV1(
      unknownFieldError([contextUnknown], contextUnknown, contextFields),
    );
  }
  if (!isNonNegativeSafeInteger(context.snapshotCount)) {
    return failedResultV1(
      exportValueError(["snapshotCount"], "non-negative-safe-integer", context.snapshotCount),
    );
  }
  if (!isRecord(context.canvas)) {
    return failedResultV1(exportValueError(["canvas"], "object", context.canvas));
  }
  const canvasFields = ["width", "height"] as const;
  const canvasRequired = firstMissingField(context.canvas, canvasFields);
  if (canvasRequired !== undefined) {
    return failedResultV1(
      exportRequiredError(["canvas", canvasRequired], canvasRequired),
    );
  }
  const canvasUnknown = firstUnknownField(context.canvas, canvasFields);
  if (canvasUnknown !== undefined) {
    return failedResultV1(
      unknownFieldError(["canvas", canvasUnknown], canvasUnknown, canvasFields),
    );
  }
  if (!isPositiveSafeInteger(context.canvas.width)) {
    return failedResultV1(
      exportValueError(["canvas", "width"], "positive-safe-integer", context.canvas.width),
    );
  }
  if (!isPositiveSafeInteger(context.canvas.height)) {
    return failedResultV1(
      exportValueError(["canvas", "height"], "positive-safe-integer", context.canvas.height),
    );
  }

  const snapshotCountBigInt = BigInt(context.snapshotCount);
  const balancedDurationBigInt = snapshotCountBigInt * 500n;
  if (request.mode === "default" && balancedDurationBigInt > MAX_SAFE_INTEGER_BIGINT) {
    return failedResultV1(derivedValueError());
  }

  const plan =
    request.mode === "default"
      ? createBalancedPlan(
          Number(balancedDurationBigInt),
          request.formats === undefined ? BALANCED_FORMATS : request.formats,
        )
      : copyExplicitPlan(request);

  const transitionCount = context.snapshotCount === 0 ? 0n : snapshotCountBigInt - 1n;
  const pngFrameCountBigInt =
    context.snapshotCount === 0
      ? 0n
      : 1n + transitionCount * (BigInt(plan.timing.interpolationFrames) + 1n);
  if (pngFrameCountBigInt > MAX_SAFE_INTEGER_BIGINT) {
    return failedResultV1(derivedValueError());
  }

  const pngFrameCount = Number(pngFrameCountBigInt);
  if (pngFrameCount > plan.limits.maxFrames) {
    return failedResultV1({
      code: "AV1_EXPORT_MAX_FRAMES_EXCEEDED",
      severity: "error",
      source: "export",
      message: `Resolved PNG frame count ${pngFrameCount} exceeds ${plan.limits.maxFrames}.`,
      path: ["limits", "maxFrames"],
      details: { actual: pngFrameCount, max: plan.limits.maxFrames },
    });
  }
  if (plan.timing.durationMs > plan.limits.maxDurationMs) {
    return failedResultV1({
      code: "AV1_EXPORT_MAX_DURATION_EXCEEDED",
      severity: "error",
      source: "export",
      message: `Resolved duration ${plan.timing.durationMs}ms exceeds ${plan.limits.maxDurationMs}ms.`,
      path: ["limits", "maxDurationMs"],
      details: { actual: plan.timing.durationMs, max: plan.limits.maxDurationMs },
    });
  }

  const balancedDuration =
    balancedDurationBigInt <= MAX_SAFE_INTEGER_BIGINT ? Number(balancedDurationBigInt) : undefined;
  if (balancedDuration !== undefined && isCanonicalBalancedPlan(plan, balancedDuration)) {
    return okResultV1({ policyId: "balanced-v1", ...plan });
  }
  return okResultV1(plan);
}

function parseDefaultExportRequest(
  input: RecordValue,
  path: DiagnosticPathV1,
): ResultV1<DefaultExportRequestV1> {
  const unknown = firstUnknownField(input, DEFAULT_ALLOWED_FIELDS);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, DEFAULT_ALLOWED_FIELDS));
  }

  let policy: DefaultExportRequestV1["policy"];
  if (hasOwn(input, "policy")) {
    if (typeof input.policy !== "string") {
      return failedResultV1(exportValueError([...path, "policy"], "known-literal", input.policy));
    }
    if (!isKnownPolicy(input.policy)) {
      return failedResultV1({
        code: "AV1_EXPORT_POLICY_UNKNOWN",
        severity: "error",
        source: "export",
        message: `Unknown export policy ${input.policy}.`,
        path: [...path, "policy"],
        details: {
          actual: input.policy,
          knownPolicies: ["balanced-v1", "fast-preview-v1", "quality-v1"],
        },
      });
    }
    policy = input.policy;
  }

  let formats: RequestedFormatV1[] | undefined;
  if (hasOwn(input, "formats")) {
    const parsedFormats = parseFormats(input.formats, [...path, "formats"]);
    if (!parsedFormats.ok) return parsedFormats;
    formats = parsedFormats.value;
  }

  const output: DefaultExportRequestV1 = { mode: "default" };
  if (policy !== undefined) output.policy = policy;
  if (formats !== undefined) output.formats = formats;
  return okResultV1(output);
}

function parseExplicitExportRequest(
  input: RecordValue,
  path: DiagnosticPathV1,
): ResultV1<ExplicitExportRequestV1> {
  for (const field of EXPLICIT_REQUIRED_FIELDS) {
    if (!hasOwn(input, field)) {
      return failedResultV1(exportRequiredError([...path, field], field));
    }
  }

  const unknown = firstUnknownField(input, EXPLICIT_ALLOWED_FIELDS);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, EXPLICIT_ALLOWED_FIELDS));
  }

  const raster = parseRaster(input.raster, [...path, "raster"]);
  if (!raster.ok) return raster;
  const timing = parseTiming(input.timing, [...path, "timing"]);
  if (!timing.ok) return timing;
  const formats = parseFormats(input.formats, [...path, "formats"]);
  if (!formats.ok) return formats;
  const limits = parseLimits(input.limits, [...path, "limits"]);
  if (!limits.ok) return limits;
  const lottie = parseLottie(input.lottie, [...path, "lottie"]);
  if (!lottie.ok) return lottie;
  const mp4 = parseMp4(input.mp4, [...path, "mp4"]);
  if (!mp4.ok) return mp4;
  const unsupported = parseUnsupported(input.unsupported, [...path, "unsupported"]);
  if (!unsupported.ok) return unsupported;

  return okResultV1({
    mode: "explicit",
    raster: raster.value,
    timing: timing.value,
    formats: formats.value,
    limits: limits.value,
    lottie: lottie.value,
    mp4: mp4.value,
    unsupported: unsupported.value,
  });
}

function parseRaster(
  input: unknown,
  path: DiagnosticPathV1,
): ResultV1<ExplicitExportRequestV1["raster"]> {
  if (!isRecord(input)) return failedResultV1(exportValueError(path, "object", input));
  const required = firstMissingField(input, ["scale", "format"]);
  if (required !== undefined) {
    return failedResultV1(exportRequiredError([...path, required], required));
  }
  const unknown = firstUnknownField(input, ["scale", "format"]);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, ["scale", "format"]));
  }
  if (!isPositiveFiniteNumber(input.scale)) {
    return failedResultV1(exportValueError([...path, "scale"], "positive-finite-number", input.scale));
  }
  if (input.format !== "png") {
    return failedResultV1(exportValueError([...path, "format"], "known-literal", input.format));
  }
  return okResultV1({ scale: input.scale, format: "png" });
}

function parseTiming(
  input: unknown,
  path: DiagnosticPathV1,
): ResultV1<ExplicitExportRequestV1["timing"]> {
  if (!isRecord(input)) return failedResultV1(exportValueError(path, "object", input));
  const fields = ["frameRate", "interpolationFrames", "durationMs"] as const;
  const required = firstMissingField(input, fields);
  if (required !== undefined) {
    return failedResultV1(exportRequiredError([...path, required], required));
  }
  const unknown = firstUnknownField(input, fields);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, fields));
  }
  if (!isPositiveSafeInteger(input.frameRate)) {
    return failedResultV1(
      exportValueError([...path, "frameRate"], "positive-safe-integer", input.frameRate),
    );
  }
  if (!isNonNegativeSafeInteger(input.interpolationFrames)) {
    return failedResultV1(
      exportValueError(
        [...path, "interpolationFrames"],
        "non-negative-safe-integer",
        input.interpolationFrames,
      ),
    );
  }
  if (!isNonNegativeSafeInteger(input.durationMs)) {
    return failedResultV1(
      exportValueError([...path, "durationMs"], "non-negative-safe-integer", input.durationMs),
    );
  }
  return okResultV1({
    frameRate: input.frameRate,
    interpolationFrames: input.interpolationFrames,
    durationMs: input.durationMs,
  });
}

function parseLimits(
  input: unknown,
  path: DiagnosticPathV1,
): ResultV1<ExplicitExportRequestV1["limits"]> {
  if (!isRecord(input)) return failedResultV1(exportValueError(path, "object", input));
  const fields = ["maxFrames", "maxDurationMs", "maxOutputBytes"] as const;
  const required = firstMissingField(input, fields);
  if (required !== undefined) {
    return failedResultV1(exportRequiredError([...path, required], required));
  }
  const unknown = firstUnknownField(input, fields);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, fields));
  }
  for (const field of fields) {
    if (!isPositiveSafeInteger(input[field])) {
      return failedResultV1(
        exportValueError([...path, field], "positive-safe-integer", input[field]),
      );
    }
  }
  return okResultV1({
    maxFrames: input.maxFrames as number,
    maxDurationMs: input.maxDurationMs as number,
    maxOutputBytes: input.maxOutputBytes as number,
  });
}

function parseLottie(
  input: unknown,
  path: DiagnosticPathV1,
): ResultV1<ExplicitExportRequestV1["lottie"]> {
  if (!isRecord(input)) return failedResultV1(exportValueError(path, "object", input));
  const fields = ["version", "frameRate"] as const;
  const required = firstMissingField(input, fields);
  if (required !== undefined) {
    return failedResultV1(exportRequiredError([...path, required], required));
  }
  const unknown = firstUnknownField(input, fields);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, fields));
  }
  if (input.version !== "5.12.2") {
    return failedResultV1(exportValueError([...path, "version"], "known-literal", input.version));
  }
  if (input.frameRate !== 30) {
    return failedResultV1(exportValueError([...path, "frameRate"], "known-literal", input.frameRate));
  }
  return okResultV1({ version: "5.12.2", frameRate: 30 });
}

function parseMp4(input: unknown, path: DiagnosticPathV1): ResultV1<Mp4ExportConfigV1> {
  if (!isRecord(input)) return failedResultV1(exportValueError(path, "object", input));
  const fields = ["codec", "pixelFormat", "quality"] as const;
  const required = firstMissingField(input, fields);
  if (required !== undefined) {
    return failedResultV1(exportRequiredError([...path, required], required));
  }
  const unknown = firstUnknownField(input, fields);
  if (unknown !== undefined) {
    return failedResultV1(unknownFieldError([...path, unknown], unknown, fields));
  }
  if (input.codec !== "mpeg4" && input.codec !== "h264") {
    return failedResultV1(exportValueError([...path, "codec"], "known-literal", input.codec));
  }
  if (input.pixelFormat !== "yuv420p") {
    return failedResultV1(
      exportValueError([...path, "pixelFormat"], "known-literal", input.pixelFormat),
    );
  }
  if (!isRecord(input.quality)) {
    return failedResultV1(exportValueError([...path, "quality"], "object", input.quality));
  }

  if (
    (input.codec === "mpeg4" && isExactH264Quality(input.quality)) ||
    (input.codec === "h264" && isExactMpeg4Quality(input.quality))
  ) {
    return failedResultV1(exportValueError(path, "codec-quality-match", input));
  }

  if (input.codec === "mpeg4") {
    const qualityRequired = firstMissingField(input.quality, ["mode"]);
    if (qualityRequired !== undefined) {
      return failedResultV1(
        exportRequiredError([...path, "quality", qualityRequired], qualityRequired),
      );
    }
    const qualityUnknown = firstUnknownField(input.quality, ["mode"]);
    if (qualityUnknown !== undefined) {
      return failedResultV1(
        unknownFieldError(
          [...path, "quality", qualityUnknown],
          qualityUnknown,
          ["mode"],
        ),
      );
    }
    if (input.quality.mode === "crf") {
      return failedResultV1(exportValueError(path, "codec-quality-match", input));
    }
    if (input.quality.mode !== "encoder-default") {
      return failedResultV1(
        exportValueError([...path, "quality", "mode"], "known-literal", input.quality.mode),
      );
    }
    return okResultV1({
      codec: "mpeg4",
      pixelFormat: "yuv420p",
      quality: { mode: "encoder-default" },
    });
  }

  const qualityFields = ["mode", "crf"] as const;
  const qualityRequired = firstMissingField(input.quality, qualityFields);
  if (qualityRequired !== undefined) {
    return failedResultV1(exportRequiredError([...path, "quality", qualityRequired], qualityRequired));
  }
  const qualityUnknown = firstUnknownField(input.quality, qualityFields);
  if (qualityUnknown !== undefined) {
    return failedResultV1(
      unknownFieldError([...path, "quality", qualityUnknown], qualityUnknown, qualityFields),
    );
  }
  if (input.quality.mode === "encoder-default") {
    return failedResultV1(exportValueError(path, "codec-quality-match", input));
  }
  if (input.quality.mode !== "crf") {
    return failedResultV1(
      exportValueError([...path, "quality", "mode"], "known-literal", input.quality.mode),
    );
  }
  if (input.quality.crf !== 23) {
    return failedResultV1(
      exportValueError([...path, "quality", "crf"], "known-literal", input.quality.crf),
    );
  }
  return okResultV1({
    codec: "h264",
    pixelFormat: "yuv420p",
    quality: { mode: "crf", crf: 23 },
  });
}

function parseUnsupported(
  input: unknown,
  path: DiagnosticPathV1,
): ResultV1<ExplicitExportRequestV1["unsupported"]> {
  if (input !== "error" && input !== "report") {
    return failedResultV1(exportValueError(path, "known-literal", input));
  }
  return okResultV1(input);
}

function parseFormats(input: unknown, path: DiagnosticPathV1): ResultV1<RequestedFormatV1[]> {
  if (!Array.isArray(input) || input.length === 0) {
    return failedResultV1(exportValueError(path, "non-empty-array", input));
  }
  const seen = new Set<RequestedFormatV1>();
  const formats: RequestedFormatV1[] = [];
  for (let index = 0; index < input.length; index += 1) {
    const value = input[index];
    if (!isRequestedFormat(value)) {
      return failedResultV1(exportValueError([...path, index], "known-literal", value));
    }
    if (seen.has(value)) {
      return failedResultV1(
        exportValueError([...path, index], "non-empty-unique-array", value),
      );
    }
    seen.add(value);
    formats.push(value);
  }
  return okResultV1(formats);
}

function createBalancedPlan(
  durationMs: number,
  formats: readonly RequestedFormatV1[],
): Omit<ResolvedExportPlanV1, "policyId"> {
  return {
    raster: { scale: 1, format: "png" },
    timing: { frameRate: 12, interpolationFrames: 4, durationMs },
    formats: [...formats],
    limits: {
      maxFrames: 25_000,
      maxDurationMs: 2_500_000,
      maxOutputBytes: 1_073_741_824,
    },
    lottie: { version: "5.12.2", frameRate: 30 },
    mp4: {
      codec: "mpeg4",
      pixelFormat: "yuv420p",
      quality: { mode: "encoder-default" },
    },
    unsupported: "report",
  };
}

function copyExplicitPlan(
  request: ExplicitExportRequestV1,
): Omit<ResolvedExportPlanV1, "policyId"> {
  return {
    raster: { scale: request.raster.scale, format: request.raster.format },
    timing: {
      frameRate: request.timing.frameRate,
      interpolationFrames: request.timing.interpolationFrames,
      durationMs: request.timing.durationMs,
    },
    formats: [...request.formats],
    limits: {
      maxFrames: request.limits.maxFrames,
      maxDurationMs: request.limits.maxDurationMs,
      maxOutputBytes: request.limits.maxOutputBytes,
    },
    lottie: { version: request.lottie.version, frameRate: request.lottie.frameRate },
    mp4:
      request.mp4.codec === "mpeg4"
        ? {
            codec: "mpeg4",
            pixelFormat: request.mp4.pixelFormat,
            quality: { mode: "encoder-default" },
          }
        : {
            codec: "h264",
            pixelFormat: request.mp4.pixelFormat,
            quality: { mode: "crf", crf: request.mp4.quality.crf },
          },
    unsupported: request.unsupported,
  };
}

function isCanonicalBalancedPlan(
  plan: Omit<ResolvedExportPlanV1, "policyId">,
  balancedDurationMs: number,
): boolean {
  return (
    plan.raster.scale === 1 &&
    plan.raster.format === "png" &&
    plan.timing.frameRate === 12 &&
    plan.timing.interpolationFrames === 4 &&
    plan.timing.durationMs === balancedDurationMs &&
    arraysEqual(plan.formats, BALANCED_FORMATS) &&
    plan.limits.maxFrames === 25_000 &&
    plan.limits.maxDurationMs === 2_500_000 &&
    plan.limits.maxOutputBytes === 1_073_741_824 &&
    plan.lottie.version === "5.12.2" &&
    plan.lottie.frameRate === 30 &&
    plan.mp4.codec === "mpeg4" &&
    plan.mp4.pixelFormat === "yuv420p" &&
    plan.mp4.quality.mode === "encoder-default" &&
    plan.unsupported === "report"
  );
}

function arraysEqual(
  left: readonly RequestedFormatV1[],
  right: readonly RequestedFormatV1[],
): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function isExactMpeg4Quality(input: RecordValue): boolean {
  return Object.keys(input).length === 1 && hasOwn(input, "mode") && input.mode === "encoder-default";
}

function isExactH264Quality(input: RecordValue): boolean {
  return (
    Object.keys(input).length === 2 &&
    hasOwn(input, "mode") &&
    hasOwn(input, "crf") &&
    input.mode === "crf" &&
    input.crf === 23
  );
}

function exportRequiredError(
  path: DiagnosticPathV1,
  field: string,
): ErrorDiagnosticV1<"AV1_EXPORT_FIELD_REQUIRED"> {
  return {
    code: "AV1_EXPORT_FIELD_REQUIRED",
    severity: "error",
    source: "export",
    message: `Export field ${field} is required.`,
    path: [...path],
    details: { field },
  };
}

function unknownFieldError(
  path: DiagnosticPathV1,
  field: string,
  allowedFields: readonly string[],
): ErrorDiagnosticV1<"AV1_ART_FIELD_UNKNOWN"> {
  return {
    code: "AV1_ART_FIELD_UNKNOWN",
    severity: "error",
    source: "parser",
    message: `Unknown export field ${field}.`,
    path: [...path],
    details: { field, allowedFields: [...allowedFields] },
  };
}

function exportValueError(
  path: DiagnosticPathV1,
  constraint: ExportValueConstraint,
  input: unknown,
): ErrorDiagnosticV1<"AV1_EXPORT_VALUE_INVALID"> {
  const actual = jsonSafeActual(input);
  return {
    code: "AV1_EXPORT_VALUE_INVALID",
    severity: "error",
    source: "export",
    message: `Export value must satisfy ${constraint}.`,
    path: [...path],
    details: {
      constraint,
      receivedType: receivedType(input),
      ...(actual === undefined ? {} : { actual }),
    },
  };
}

function derivedValueError(): ErrorDiagnosticV1<"AV1_EXPORT_VALUE_INVALID"> {
  return {
    code: "AV1_EXPORT_VALUE_INVALID",
    severity: "error",
    source: "export",
    message: "Derived export timing or frame count exceeds the safe integer range.",
    path: ["snapshotCount"],
    details: { constraint: "derived-safe-integer", receivedType: "number" },
  };
}

function firstMissingField(
  input: RecordValue,
  fields: readonly string[],
): string | undefined {
  return fields.find((field) => !hasOwn(input, field));
}

function firstUnknownField(
  input: RecordValue,
  allowedFields: readonly string[],
): string | undefined {
  return Object.keys(input).find((field) => !allowedFields.includes(field));
}

function hasOwn(input: RecordValue, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(input, field);
}

function isRecord(input: unknown): input is RecordValue {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

function isPositiveFiniteNumber(input: unknown): input is number {
  return typeof input === "number" && Number.isFinite(input) && input > 0;
}

function isPositiveSafeInteger(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input > 0;
}

function isNonNegativeSafeInteger(input: unknown): input is number {
  return typeof input === "number" && Number.isSafeInteger(input) && input >= 0;
}

function isKnownPolicy(input: string): input is DefaultExportRequestV1["policy"] & string {
  return (KNOWN_POLICIES as readonly string[]).includes(input);
}

function isRequestedFormat(input: unknown): input is RequestedFormatV1 {
  return typeof input === "string" && (KNOWN_FORMATS as readonly string[]).includes(input);
}

function receivedType(input: unknown): string {
  if (input === null) return "null";
  if (Array.isArray(input)) return "array";
  return typeof input;
}

function jsonSafeActual(input: unknown): JsonValueV1 | undefined {
  if (input === null || typeof input === "boolean" || typeof input === "string") return input;
  if (typeof input === "number") return Number.isFinite(input) ? input : String(input);
  return undefined;
}
