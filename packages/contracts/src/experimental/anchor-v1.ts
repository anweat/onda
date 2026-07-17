import {
  failedResultV1,
  okResultV1,
  type DiagnosticPathV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
} from "./diagnostic-v1.js";

export interface AnchorRefV1 {
  node: string;
  anchor: string;
}

export interface AnchorParseContextV1 {
  readonly path?: DiagnosticPathV1;
}

const ALLOWED_FIELDS: ["node", "anchor"] = ["node", "anchor"];

export function parseAnchorRefV1(
  input: unknown,
  context: AnchorParseContextV1 = {},
): ResultV1<AnchorRefV1> {
  const rootPath = [...(context.path ?? [])];
  if (!isRecord(input)) {
    return invalidValue(rootPath, "anchorRef", "object", input);
  }

  for (const field of ALLOWED_FIELDS) {
    if (!hasOwn(input, field)) {
      return failure({
        code: "AV1_ANC_FIELD_REQUIRED",
        severity: "error",
        source: "parser",
        message: `Anchor reference field ${field} is required.`,
        path: [...rootPath, field],
        details: { field },
      });
    }
  }

  const unknownField = Object.keys(input).find(
    (field) => !ALLOWED_FIELDS.some((allowedField) => allowedField === field),
  );
  if (unknownField !== undefined) {
    return failure({
      code: "AV1_ANC_FIELD_UNKNOWN",
      severity: "error",
      source: "parser",
      message: `Unknown anchor reference field ${unknownField}.`,
      path: [...rootPath, unknownField],
      details: { field: unknownField, allowedFields: [...ALLOWED_FIELDS] },
    });
  }

  if (typeof input.node !== "string") {
    return invalidValue([...rootPath, "node"], "node", "non-empty-string", input.node);
  }
  if (typeof input.anchor !== "string") {
    return invalidValue(
      [...rootPath, "anchor"],
      "anchor",
      "non-empty-string",
      input.anchor,
    );
  }
  if (input.node.trim().length === 0 || input.anchor.trim().length === 0) {
    return failure({
      code: "AV1_ANC_REF_INVALID",
      severity: "error",
      source: "parser",
      message: "Anchor reference node and anchor must be non-empty strings.",
      path: rootPath,
      details: { node: input.node, anchor: input.anchor },
    });
  }

  return okResultV1({ node: input.node, anchor: input.anchor });
}

function invalidValue(
  path: DiagnosticPathV1,
  field: "anchorRef" | "node" | "anchor",
  constraint: "object" | "non-empty-string",
  actual: unknown,
): ResultV1<never> {
  const normalizedActual = optionalDiagnosticActual(actual);
  return failure({
    code: "AV1_ANC_VALUE_INVALID",
    severity: "error",
    source: "parser",
    message: `${field} does not satisfy ${constraint}.`,
    path: [...path],
    details: {
      field,
      constraint,
      receivedType: receivedType(actual),
      ...(normalizedActual === undefined ? {} : { actual: normalizedActual }),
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

function receivedType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function optionalDiagnosticActual(value: unknown): JsonValueV1 | undefined {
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
