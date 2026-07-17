import {
  failedResultV1,
  okResultV1,
  type DiagnosticPathV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
  type WarningDiagnosticV1,
} from "./diagnostic-v1.js";
import {
  parseExportRequestV1,
  type ExportRequestV1,
} from "./export-v1.js";
import { parseManifestV1, type ManifestV1 } from "./manifest-v1.js";
import { parseWatchConfigV1, type WatchConfigV1 } from "./watch-v1.js";

export interface ProgramArtifactV1 {
  version: "1";
  source: TraceSourceV1 | EmitSourceV1;
  manifest: ManifestV1;
  export: ExportRequestV1;
}

export interface TraceSourceV1 {
  mode: "trace";
  algorithmJs: string;
  watch: WatchConfigV1;
  emitJs?: never;
}

export interface EmitSourceV1 {
  mode: "emit";
  emitJs: string;
  algorithmJs?: never;
  watch?: never;
}

export interface ProgramParseContextV1 {
  readonly path?: DiagnosticPathV1;
}

const ROOT_FIELDS = ["version", "source", "manifest", "export"] as const;
const TRACE_SOURCE_FIELDS = ["mode", "algorithmJs", "watch"] as const;
const EMIT_SOURCE_FIELDS = ["mode", "emitJs"] as const;

export function parseProgramArtifactV1(
  input: unknown,
  context: ProgramParseContextV1 = {},
): ResultV1<ProgramArtifactV1> {
  const rootPath = [...(context.path ?? [])];
  if (!isRecord(input)) return invalid(rootPath, "object", input);

  for (const field of ROOT_FIELDS) {
    if (hasOwn(input, field)) continue;
    if (field === "version") return versionRequired([...rootPath, field]);
    return fieldRequired([...rootPath, field], field);
  }

  const rootUnknown = firstUnknown(input, ROOT_FIELDS);
  if (rootUnknown !== undefined) return fieldUnknown(rootPath, rootUnknown, ROOT_FIELDS);

  if (input.version !== "1") return versionUnknown([...rootPath, "version"], input.version);

  const source = parseSource(input.source, [...rootPath, "source"]);
  if (!source.ok) return source;

  const warnings: WarningDiagnosticV1[] = [...source.diagnostics];
  const manifest = parseManifestV1(input.manifest, { path: [...rootPath, "manifest"] });
  if (!manifest.ok) return manifest;
  warnings.push(...manifest.diagnostics);

  const exportRequest = parseExportRequestV1(input.export, { path: [...rootPath, "export"] });
  if (!exportRequest.ok) return exportRequest;
  warnings.push(...exportRequest.diagnostics);

  return okResultV1(
    {
      version: "1",
      source: source.value,
      manifest: manifest.value,
      export: exportRequest.value,
    },
    warnings,
  );
}

function parseSource(
  input: unknown,
  path: DiagnosticPathV1,
): ResultV1<TraceSourceV1 | EmitSourceV1> {
  if (!isRecord(input)) return invalid(path, "object", input);
  if (!hasOwn(input, "mode")) {
    return failure({
      code: "AV1_ART_SOURCE_MISSING",
      severity: "error",
      source: "parser",
      message: "Program source mode is required.",
      path: [...path],
      details: { requiredFields: ["mode"] },
    });
  }
  if (input.mode !== "trace" && input.mode !== "emit") {
    return invalid([...path, "mode"], "known-source-mode", input.mode);
  }

  if (input.mode === "trace") {
    if (hasOwn(input, "emitJs")) return sourceConflict(path, ["emitJs"]);
    for (const field of ["algorithmJs", "watch"] as const) {
      if (!hasOwn(input, field)) return fieldRequired([...path, field], field);
    }
    const unknown = firstUnknown(input, TRACE_SOURCE_FIELDS);
    if (unknown !== undefined) return fieldUnknown(path, unknown, TRACE_SOURCE_FIELDS);
    if (!isNonWhitespaceString(input.algorithmJs)) {
      return invalid([...path, "algorithmJs"], "non-empty-string", input.algorithmJs);
    }
    const watch = parseWatchConfigV1(input.watch, { path: [...path, "watch"] });
    if (!watch.ok) return watch;
    return okResultV1(
      { mode: "trace", algorithmJs: input.algorithmJs, watch: watch.value },
      watch.diagnostics,
    );
  }

  const conflicts = (["algorithmJs", "watch"] as const).filter((field) => hasOwn(input, field));
  if (conflicts.length > 0) return sourceConflict(path, conflicts);
  if (!hasOwn(input, "emitJs")) return fieldRequired([...path, "emitJs"], "emitJs");
  const unknown = firstUnknown(input, EMIT_SOURCE_FIELDS);
  if (unknown !== undefined) return fieldUnknown(path, unknown, EMIT_SOURCE_FIELDS);
  if (!isNonWhitespaceString(input.emitJs)) {
    return invalid([...path, "emitJs"], "non-empty-string", input.emitJs);
  }
  return okResultV1({ mode: "emit", emitJs: input.emitJs });
}

function versionRequired(path: DiagnosticPathV1): ResultV1<never> {
  return failure({
    code: "AV1_ART_VERSION_REQUIRED",
    severity: "error",
    source: "parser",
    message: "Program artifact version is required.",
    path: [...path],
    details: { expected: "1" },
  });
}

function versionUnknown(path: DiagnosticPathV1, actual: unknown): ResultV1<never> {
  const normalized = optionalActual(actual);
  return failure({
    code: "AV1_ART_VERSION_UNKNOWN",
    severity: "error",
    source: "parser",
    message: "Program artifact version is not supported.",
    path: [...path],
    details: {
      expected: "1",
      supportedVersions: ["1"],
      ...(normalized === undefined ? {} : { actual: normalized }),
    },
  });
}

function sourceConflict(path: DiagnosticPathV1, fields: readonly string[]): ResultV1<never> {
  return failure({
    code: "AV1_ART_SOURCE_CONFLICT",
    severity: "error",
    source: "parser",
    message: "Program source contains fields from conflicting variants.",
    path: [...path],
    details: { fields: [...fields] },
  });
}

function fieldRequired(path: DiagnosticPathV1, field: string): ResultV1<never> {
  return failure({
    code: "AV1_ART_FIELD_REQUIRED",
    severity: "error",
    source: "parser",
    message: `${field} is required.`,
    path: [...path],
    details: { field },
  });
}

function fieldUnknown(
  path: DiagnosticPathV1,
  field: string,
  allowedFields: readonly string[],
): ResultV1<never> {
  return failure({
    code: "AV1_ART_FIELD_UNKNOWN",
    severity: "error",
    source: "parser",
    message: `Unknown program artifact field ${field}.`,
    path: [...path, field],
    details: { field, allowedFields: [...allowedFields] },
  });
}

function invalid(
  path: DiagnosticPathV1,
  constraint: "object" | "non-empty-string" | "known-source-mode",
  actual: unknown,
): ResultV1<never> {
  const normalized = optionalActual(actual);
  return failure({
    code: "AV1_ART_VALUE_INVALID",
    severity: "error",
    source: "parser",
    message: `Program artifact value does not satisfy ${constraint}.`,
    path: [...path],
    details: {
      constraint,
      receivedType: receivedType(actual),
      ...(normalized === undefined ? {} : { actual: normalized }),
    },
  });
}

function failure<T>(diagnostic: ErrorDiagnosticV1): ResultV1<T> {
  return failedResultV1<T>(diagnostic);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, field);
}

function firstUnknown(
  record: Record<string, unknown>,
  allowedFields: readonly string[],
): string | undefined {
  return Object.keys(record).find((field) => !allowedFields.includes(field));
}

function isNonWhitespaceString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function receivedType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function optionalActual(value: unknown): JsonValueV1 | undefined {
  if (typeof value === "number" && !Number.isFinite(value)) {
    if (Number.isNaN(value)) return "NaN";
    return value > 0 ? "Infinity" : "-Infinity";
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return undefined;
}
