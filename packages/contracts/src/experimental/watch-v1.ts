import {
  failedResultV1,
  okResultV1,
  type DiagnosticPathV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
} from "./diagnostic-v1.js";
import { parseSamplingSpecV1, type SamplingSpecV1 } from "./sampling-v1.js";

export interface WatchConfigV1 {
  variables: Record<string, WatchVariableBindingV1>;
  sampling: SamplingSpecV1;
  scope?: WatchScopeV1;
}

export type WatchVariableBindingV1 =
  | { identity?: "by_value" | "by_index"; x?: never; y?: never }
  | { identity?: "by_value" | "by_index"; x: string; y: string };

export interface WatchScopeV1 {
  entry: string;
}

export interface WatchParseContextV1 {
  readonly path?: DiagnosticPathV1;
}

const ROOT_ALLOWED_FIELDS = ["variables", "sampling", "scope"] as const;
const BINDING_ALLOWED_FIELDS = ["identity", "x", "y"] as const;
const SCOPE_ALLOWED_FIELDS = ["entry"] as const;

export function parseWatchConfigV1(
  input: unknown,
  context: WatchParseContextV1 = {},
): ResultV1<WatchConfigV1> {
  const rootPath = [...(context.path ?? [])];
  const rootField = lastStringSegment(rootPath) ?? "watch";
  if (!isRecord(input)) {
    return invalidValue(rootPath, rootField, "object", input);
  }

  for (const field of ["variables", "sampling"] as const) {
    if (!hasOwn(input, field)) return requiredField([...rootPath, field], field);
  }

  const rootUnknown = firstUnknownField(input, ROOT_ALLOWED_FIELDS);
  if (rootUnknown !== undefined) {
    return unknownField(rootPath, rootUnknown, ROOT_ALLOWED_FIELDS);
  }

  const variablesInput = input.variables;
  const variablesPath = [...rootPath, "variables"];
  if (!isRecord(variablesInput)) {
    return invalidValue(variablesPath, "variables", "object", variablesInput);
  }

  const declaredChannels = Object.keys(variablesInput);
  if (declaredChannels.length === 0) {
    return invalidValue(variablesPath, "variables", "non-empty-object", variablesInput);
  }

  const variableEntries: Array<[string, WatchVariableBindingV1]> = [];
  for (const channel of declaredChannels) {
    const bindingPath = [...variablesPath, channel];
    if (channel.trim().length === 0) {
      return failure({
        code: "AV1_WATCH_CHANNEL_INVALID",
        severity: "error",
        source: "parser",
        message: "Watch channel must be a non-empty, non-whitespace string.",
        path: bindingPath,
        details: { channel, constraint: "non-empty-non-whitespace-string" },
      });
    }

    const bindingInput = variablesInput[channel];
    if (!isRecord(bindingInput)) {
      return invalidValue(bindingPath, channel, "object", bindingInput);
    }

    const bindingUnknown = firstUnknownField(bindingInput, BINDING_ALLOWED_FIELDS);
    if (bindingUnknown !== undefined) {
      return unknownField(bindingPath, bindingUnknown, BINDING_ALLOWED_FIELDS);
    }

    const identityPresent = hasOwn(bindingInput, "identity");
    const identity = bindingInput.identity;
    if (identityPresent && identity !== "by_value" && identity !== "by_index") {
      return invalidValue(
        [...bindingPath, "identity"],
        "identity",
        "known-identity",
        identity,
      );
    }

    const xPresent = hasOwn(bindingInput, "x");
    const yPresent = hasOwn(bindingInput, "y");
    if (xPresent && !isNonWhitespaceString(bindingInput.x)) {
      return invalidValue([...bindingPath, "x"], "x", "non-empty-string", bindingInput.x);
    }
    if (yPresent && !isNonWhitespaceString(bindingInput.y)) {
      return invalidValue([...bindingPath, "y"], "y", "non-empty-string", bindingInput.y);
    }

    if (xPresent !== yPresent) {
      const missingField = xPresent ? "y" : "x";
      const requiredWith = xPresent ? "x" : "y";
      return requiredField([...bindingPath, missingField], missingField, requiredWith);
    }

    if (xPresent && yPresent) {
      const x = bindingInput.x as string;
      const y = bindingInput.y as string;
      if (!declaredChannels.includes(x)) return unknownBindingRef(bindingPath, "x", x);
      if (!declaredChannels.includes(y)) return unknownBindingRef(bindingPath, "y", y);
      variableEntries.push([channel, {
        ...(identityPresent ? { identity: identity as "by_value" | "by_index" } : {}),
        x,
        y,
      }]);
    } else {
      const binding: WatchVariableBindingV1 = identityPresent
        ? { identity: identity as "by_value" | "by_index" }
        : {};
      variableEntries.push([channel, binding]);
    }
  }
  const variables = Object.fromEntries(variableEntries) as Record<
    string,
    WatchVariableBindingV1
  >;

  let scope: WatchScopeV1 | undefined;
  if (hasOwn(input, "scope")) {
    const scopePath = [...rootPath, "scope"];
    const scopeInput = input.scope;
    if (!isRecord(scopeInput)) {
      return invalidValue(scopePath, "scope", "object", scopeInput);
    }
    if (!hasOwn(scopeInput, "entry")) {
      return requiredField([...scopePath, "entry"], "entry");
    }
    const scopeUnknown = firstUnknownField(scopeInput, SCOPE_ALLOWED_FIELDS);
    if (scopeUnknown !== undefined) {
      return unknownField(scopePath, scopeUnknown, SCOPE_ALLOWED_FIELDS);
    }
    if (!isNonWhitespaceString(scopeInput.entry)) {
      return invalidValue(
        [...scopePath, "entry"],
        "entry",
        "non-empty-string",
        scopeInput.entry,
      );
    }
    scope = { entry: scopeInput.entry };
  }

  const sampling = parseSamplingSpecV1(input.sampling, {
    declaredChannels: [...declaredChannels],
    path: [...rootPath, "sampling"],
  });
  if (!sampling.ok) return sampling;

  return okResultV1(
    {
      variables,
      sampling: sampling.value,
      ...(scope === undefined ? {} : { scope }),
    },
    sampling.diagnostics,
  );
}

function requiredField(
  path: DiagnosticPathV1,
  field: string,
  requiredWith?: string,
): ResultV1<never> {
  return failure({
    code: "AV1_WATCH_FIELD_REQUIRED",
    severity: "error",
    source: "parser",
    message: `${field} is required.`,
    path: [...path],
    details: { field, ...(requiredWith === undefined ? {} : { requiredWith }) },
  });
}

function unknownField(
  rootPath: DiagnosticPathV1,
  field: string,
  allowedFields: readonly string[],
): ResultV1<never> {
  return failure({
    code: "AV1_WATCH_FIELD_UNKNOWN",
    severity: "error",
    source: "parser",
    message: `Unknown watch field ${field}.`,
    path: [...rootPath, field],
    details: { field, allowedFields: [...allowedFields] },
  });
}

function invalidValue(
  path: DiagnosticPathV1,
  field: string,
  constraint: "object" | "non-empty-object" | "known-identity" | "non-empty-string",
  actual: unknown,
): ResultV1<never> {
  const normalizedActual = optionalDiagnosticActual(actual);
  return failure({
    code: "AV1_WATCH_VALUE_INVALID",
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

function unknownBindingRef(
  bindingPath: DiagnosticPathV1,
  field: "x" | "y",
  reference: string,
): ResultV1<never> {
  return failure({
    code: "AV1_WATCH_BINDING_REF_UNKNOWN",
    severity: "error",
    source: "parser",
    message: `${field} references an undeclared watch channel.`,
    path: [...bindingPath, field],
    details: { field, reference },
  });
}

function failure<T>(diagnostic: ErrorDiagnosticV1): ResultV1<T> {
  return failedResultV1<T>(diagnostic);
}

function firstUnknownField(
  record: Record<string, unknown>,
  allowedFields: readonly string[],
): string | undefined {
  return Object.keys(record).find((field) => !allowedFields.includes(field));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, field);
}

function isNonWhitespaceString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function lastStringSegment(path: DiagnosticPathV1): string | undefined {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (typeof path[index] === "string") return path[index] as string;
  }
  return undefined;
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
