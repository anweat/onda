import type { CapabilityIdV1, RequestedFormatV1 } from "./capability-v1.js";

export type JsonValueV1 =
  | null
  | boolean
  | number
  | string
  | JsonValueV1[]
  | { [key: string]: JsonValueV1 };

export type DiagnosticPathV1 = ReadonlyArray<string | number>;

export type DiagnosticSourceV1 =
  | "parser"
  | "manifest"
  | "capability"
  | "layout"
  | "renderer"
  | "export";

export type DiagnosticCodeV1 =
  | "AV1_ART_VERSION_REQUIRED"
  | "AV1_ART_VERSION_UNKNOWN"
  | "AV1_ART_SOURCE_MISSING"
  | "AV1_ART_SOURCE_CONFLICT"
  | "AV1_ART_FIELD_REQUIRED"
  | "AV1_ART_FIELD_UNKNOWN"
  | "AV1_ART_VALUE_INVALID"
  | "AV1_WATCH_FIELD_REQUIRED"
  | "AV1_WATCH_FIELD_UNKNOWN"
  | "AV1_WATCH_VALUE_INVALID"
  | "AV1_WATCH_CHANNEL_INVALID"
  | "AV1_WATCH_BINDING_REF_UNKNOWN"
  | "AV1_MFT_FIELD_REQUIRED"
  | "AV1_MFT_FIELD_UNKNOWN"
  | "AV1_MFT_VALUE_INVALID"
  | "AV1_MFT_SPACE_UNSUPPORTED"
  | "AV1_MFT_ACTION_UNSUPPORTED"
  | "AV1_SMP_N_REQUIRED"
  | "AV1_SMP_N_INVALID"
  | "AV1_SMP_FIELD_REQUIRED"
  | "AV1_SMP_FIELD_UNKNOWN"
  | "AV1_SMP_FIELD_FORBIDDEN"
  | "AV1_SMP_VALUE_INVALID"
  | "AV1_SMP_TARGET_UNKNOWN"
  | "AV1_SMP_TARGET_DUPLICATE"
  | "AV1_SMP_UNSUPPORTED_STRATEGY"
  | "AV1_ANC_FIELD_REQUIRED"
  | "AV1_ANC_FIELD_UNKNOWN"
  | "AV1_ANC_VALUE_INVALID"
  | "AV1_ANC_REF_INVALID"
  | "AV1_ANC_NODE_UNKNOWN"
  | "AV1_ANC_ANCHOR_UNKNOWN"
  | "AV1_CAP_UNSUPPORTED"
  | "AV1_EMIT_ISOLATION_REQUIRED"
  | "AV1_FORMAT_UNSUPPORTED"
  | "AV1_FORMAT_FAILED"
  | "AV1_OUTPUT_COMMIT_FAILED"
  | "AV1_EXPORT_MAX_FRAMES_EXCEEDED"
  | "AV1_EXPORT_MAX_DURATION_EXCEEDED"
  | "AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED"
  | "AV1_EXPORT_FIELD_REQUIRED"
  | "AV1_EXPORT_VALUE_INVALID"
  | "AV1_EXPORT_POLICY_UNKNOWN"
  | "AV1_EXPORT_POLICY_UNSUPPORTED"
  | "AV1_LEGACY_INPUT_CONFLICT"
  | "AV1_LEGACY_INPUT_MISSING"
  | "AV1_LEGACY_OPS_TRANSITIONAL";

export interface DiagnosticDetailsByCodeV1 {
  AV1_ART_VERSION_REQUIRED: { expected: string };
  AV1_ART_VERSION_UNKNOWN: {
    expected: "1";
    supportedVersions: ["1"];
    actual?: JsonValueV1;
  };
  AV1_ART_SOURCE_MISSING: { requiredFields: string[] };
  AV1_ART_SOURCE_CONFLICT: { fields: string[] };
  AV1_ART_FIELD_REQUIRED: { field: string };
  AV1_ART_FIELD_UNKNOWN: { field: string; allowedFields: string[] };
  AV1_ART_VALUE_INVALID: {
    constraint: "object" | "non-empty-string" | "known-source-mode";
    receivedType: string;
    actual?: JsonValueV1;
  };
  AV1_WATCH_FIELD_REQUIRED: { field: string; requiredWith?: string };
  AV1_WATCH_FIELD_UNKNOWN: { field: string; allowedFields: string[] };
  AV1_WATCH_VALUE_INVALID: {
    field: string;
    constraint: "object" | "non-empty-object" | "known-identity" | "non-empty-string";
    receivedType: string;
    actual?: JsonValueV1;
  };
  AV1_WATCH_CHANNEL_INVALID: {
    channel: string;
    constraint: "non-empty-non-whitespace-string";
  };
  AV1_WATCH_BINDING_REF_UNKNOWN: { field: "x" | "y"; reference: string };
  AV1_MFT_FIELD_REQUIRED: { field: string; oneOf?: ["at", "on"] };
  AV1_MFT_FIELD_UNKNOWN: { field: string; allowedFields: string[] };
  AV1_MFT_VALUE_INVALID: {
    field: string;
    constraint:
      | "object"
      | "array"
      | "non-empty-array"
      | "string"
      | "non-empty-string"
      | "finite-non-negative-number"
      | "positive-safe-integer"
      | "known-role"
      | "known-adapter"
      | "known-verb"
      | "exactly-one-trigger"
      | "finite-number-pair"
      | "json-object"
      | "json-value"
      | "direct-channel";
    receivedType: string;
    actual?: JsonValueV1;
  };
  AV1_MFT_SPACE_UNSUPPORTED: {
    adapter: "geometry2d";
    supportedAdapters: ["pixel", "cartesian2d"];
  };
  AV1_MFT_ACTION_UNSUPPORTED: {
    verb: "appear" | "disappear" | "move" | "morph" | "highlight" | "wait" | "focus";
    supportedVerbs: ["say"];
  };
  AV1_SMP_N_REQUIRED: { path: DiagnosticPathV1 };
  AV1_SMP_N_INVALID: { actual: JsonValueV1; min: number; max: number };
  AV1_SMP_FIELD_REQUIRED: { field: string };
  AV1_SMP_FIELD_UNKNOWN: { field: string; allowedFields: string[] };
  AV1_SMP_FIELD_FORBIDDEN: { field: string; strategy: string };
  AV1_SMP_VALUE_INVALID: {
    field: string;
    constraint:
      | "object"
      | "known-strategy-string"
      | "array"
      | "non-empty-array"
      | "non-empty-string";
    receivedType: string;
    actual?: JsonValueV1;
  };
  AV1_SMP_TARGET_UNKNOWN: { target: string };
  AV1_SMP_TARGET_DUPLICATE: { target: string; index: number };
  AV1_SMP_UNSUPPORTED_STRATEGY: { strategy: string };
  AV1_ANC_FIELD_REQUIRED: { field: "node" | "anchor" };
  AV1_ANC_FIELD_UNKNOWN: { field: string; allowedFields: ["node", "anchor"] };
  AV1_ANC_VALUE_INVALID: {
    field: "anchorRef" | "node" | "anchor";
    constraint: "object" | "non-empty-string";
    receivedType: string;
    actual?: JsonValueV1;
  };
  AV1_ANC_REF_INVALID: { node: string; anchor: string };
  AV1_ANC_NODE_UNKNOWN: { node: string };
  AV1_ANC_ANCHOR_UNKNOWN: { node: string; anchor: string; snapshotStep: number };
  AV1_CAP_UNSUPPORTED: { capabilityId: CapabilityIdV1; format: RequestedFormatV1 };
  AV1_EMIT_ISOLATION_REQUIRED: { sandboxPolicyRequired: true };
  AV1_FORMAT_UNSUPPORTED: { format: RequestedFormatV1; capabilityId: CapabilityIdV1 };
  AV1_FORMAT_FAILED: {
    format: RequestedFormatV1;
    capabilityId: CapabilityIdV1;
    causeCode: string;
  };
  AV1_OUTPUT_COMMIT_FAILED: {
    generationId: string;
    logicalArtifactId: string;
    recoveryState: "clean" | "backup_restored" | "manual_recovery_required";
  };
  AV1_EXPORT_MAX_FRAMES_EXCEEDED: { actual: number; max: number };
  AV1_EXPORT_MAX_DURATION_EXCEEDED: { actual: number; max: number };
  AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED: { actualBytes: number; maxBytes: number };
  AV1_EXPORT_FIELD_REQUIRED: { field: string };
  AV1_EXPORT_VALUE_INVALID: {
    constraint:
      | "object"
      | "non-empty-string"
      | "finite-number"
      | "positive-finite-number"
      | "safe-integer"
      | "positive-safe-integer"
      | "non-negative-safe-integer"
      | "derived-safe-integer"
      | "non-empty-array"
      | "non-empty-unique-array"
      | "known-literal"
      | "codec-quality-match";
    receivedType: string;
    actual?: JsonValueV1;
  };
  AV1_EXPORT_POLICY_UNKNOWN: {
    actual: string;
    knownPolicies: ["balanced-v1", "fast-preview-v1", "quality-v1"];
  };
  AV1_EXPORT_POLICY_UNSUPPORTED: {
    policy: string;
    supportedPolicies: ["balanced-v1"];
  };
  AV1_LEGACY_INPUT_CONFLICT: { files: string[] };
  AV1_LEGACY_INPUT_MISSING: { files: string[] };
  AV1_LEGACY_OPS_TRANSITIONAL: { sourceFile: string; removalPhase: string };
}

interface DiagnosticSourceByCodeV1 {
  AV1_ART_VERSION_REQUIRED: "parser";
  AV1_ART_VERSION_UNKNOWN: "parser";
  AV1_ART_SOURCE_MISSING: "parser";
  AV1_ART_SOURCE_CONFLICT: "parser";
  AV1_ART_FIELD_REQUIRED: "parser";
  AV1_ART_FIELD_UNKNOWN: "parser";
  AV1_ART_VALUE_INVALID: "parser";
  AV1_WATCH_FIELD_REQUIRED: "parser";
  AV1_WATCH_FIELD_UNKNOWN: "parser";
  AV1_WATCH_VALUE_INVALID: "parser";
  AV1_WATCH_CHANNEL_INVALID: "parser";
  AV1_WATCH_BINDING_REF_UNKNOWN: "parser";
  AV1_MFT_FIELD_REQUIRED: "parser";
  AV1_MFT_FIELD_UNKNOWN: "parser";
  AV1_MFT_VALUE_INVALID: "parser";
  AV1_MFT_SPACE_UNSUPPORTED: "capability";
  AV1_MFT_ACTION_UNSUPPORTED: "capability";
  AV1_SMP_N_REQUIRED: "parser";
  AV1_SMP_N_INVALID: "parser";
  AV1_SMP_FIELD_REQUIRED: "parser";
  AV1_SMP_FIELD_UNKNOWN: "parser";
  AV1_SMP_FIELD_FORBIDDEN: "parser";
  AV1_SMP_VALUE_INVALID: "parser";
  AV1_SMP_TARGET_UNKNOWN: "parser";
  AV1_SMP_TARGET_DUPLICATE: "parser";
  AV1_SMP_UNSUPPORTED_STRATEGY: "capability";
  AV1_ANC_FIELD_REQUIRED: "parser";
  AV1_ANC_FIELD_UNKNOWN: "parser";
  AV1_ANC_VALUE_INVALID: "parser";
  AV1_ANC_REF_INVALID: "parser";
  AV1_ANC_NODE_UNKNOWN: "manifest";
  AV1_ANC_ANCHOR_UNKNOWN: "layout";
  AV1_CAP_UNSUPPORTED: "capability";
  AV1_EMIT_ISOLATION_REQUIRED: "capability";
  AV1_FORMAT_UNSUPPORTED: "renderer" | "export";
  AV1_FORMAT_FAILED: "renderer" | "export";
  AV1_OUTPUT_COMMIT_FAILED: "export";
  AV1_EXPORT_MAX_FRAMES_EXCEEDED: "export";
  AV1_EXPORT_MAX_DURATION_EXCEEDED: "export";
  AV1_EXPORT_MAX_OUTPUT_BYTES_EXCEEDED: "export";
  AV1_EXPORT_FIELD_REQUIRED: "export";
  AV1_EXPORT_VALUE_INVALID: "export";
  AV1_EXPORT_POLICY_UNKNOWN: "export";
  AV1_EXPORT_POLICY_UNSUPPORTED: "export";
  AV1_LEGACY_INPUT_CONFLICT: "parser";
  AV1_LEGACY_INPUT_MISSING: "parser";
  AV1_LEGACY_OPS_TRANSITIONAL: "parser";
}

export type DiagnosticV1<C extends DiagnosticCodeV1 = DiagnosticCodeV1> = {
  [Code in C]: {
      code: Code;
      severity: "error" | "warning";
      source: DiagnosticSourceByCodeV1[Code];
      message: string;
      path?: DiagnosticPathV1;
      details: DiagnosticDetailsByCodeV1[Code];
    } & (Code extends UnsupportedDiagnosticCodeV1
      ? { roadmapId: string }
      : { roadmapId?: string });
}[C];

type UnsupportedDiagnosticCodeV1 =
  | "AV1_SMP_UNSUPPORTED_STRATEGY"
  | "AV1_MFT_SPACE_UNSUPPORTED"
  | "AV1_MFT_ACTION_UNSUPPORTED"
  | "AV1_CAP_UNSUPPORTED"
  | "AV1_EMIT_ISOLATION_REQUIRED"
  | "AV1_FORMAT_UNSUPPORTED"
  | "AV1_EXPORT_POLICY_UNSUPPORTED";

export type WarningDiagnosticV1<C extends DiagnosticCodeV1 = DiagnosticCodeV1> = DiagnosticV1<C> & {
  severity: "warning";
};

export type ErrorDiagnosticV1<C extends DiagnosticCodeV1 = DiagnosticCodeV1> = DiagnosticV1<C> & {
  severity: "error";
};

export type ResultV1<T> =
  | { ok: true; value: T; diagnostics: WarningDiagnosticV1[] }
  | { ok: false; diagnostics: DiagnosticV1[] };

export function okResultV1<T>(
  value: T,
  diagnostics: readonly WarningDiagnosticV1[] = [],
): ResultV1<T> {
  const checkedDiagnostics: readonly DiagnosticV1[] = diagnostics;
  if (checkedDiagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new TypeError("An ok result cannot contain error diagnostics.");
  }
  return { ok: true, value, diagnostics: sortDiagnosticsV1(diagnostics) as WarningDiagnosticV1[] };
}

export function failedResultV1<T = never>(
  primaryError: ErrorDiagnosticV1,
  diagnostics: readonly DiagnosticV1[] = [],
): ResultV1<T> {
  const checkedPrimary: DiagnosticV1 = primaryError;
  if (checkedPrimary.severity !== "error") {
    throw new TypeError("A failed result requires an error diagnostic.");
  }
  return { ok: false, diagnostics: sortDiagnosticsV1([...diagnostics, primaryError]) };
}

/**
 * Stable comparator: source and code use locale-independent UTF-16 code-unit order;
 * paths compare segment-by-segment, strings before numbers, and numeric segments numerically.
 */
export function sortDiagnosticsV1(diagnostics: readonly DiagnosticV1[]): DiagnosticV1[] {
  return diagnostics
    .map((diagnostic, index) => ({ diagnostic, index }))
    .sort((left, right) => {
      const sourceOrder = compareText(left.diagnostic.source, right.diagnostic.source);
      if (sourceOrder !== 0) return sourceOrder;
      const pathOrder = comparePath(left.diagnostic.path ?? [], right.diagnostic.path ?? []);
      if (pathOrder !== 0) return pathOrder;
      const codeOrder = compareText(left.diagnostic.code, right.diagnostic.code);
      return codeOrder !== 0 ? codeOrder : left.index - right.index;
    })
    .map(({ diagnostic }) => diagnostic);
}

function comparePath(left: DiagnosticPathV1, right: DiagnosticPathV1): number {
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftSegment = left[index];
    const rightSegment = right[index];
    if (typeof leftSegment === "number" && typeof rightSegment === "number") {
      if (leftSegment !== rightSegment) return leftSegment - rightSegment;
      continue;
    }
    if (typeof leftSegment === "string" && typeof rightSegment === "string") {
      const order = compareText(leftSegment, rightSegment);
      if (order !== 0) return order;
      continue;
    }
    return typeof leftSegment === "string" ? -1 : 1;
  }
  return left.length - right.length;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
