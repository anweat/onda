import {
  failedResultV1,
  okResultV1,
  type DiagnosticPathV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
} from "./diagnostic-v1.js";

export type SamplingSpecV1 =
  | { strategy: "on_write"; targets?: string[] }
  | { strategy: "every_nth"; targets?: string[]; n: number };

export interface SamplingParseContextV1 {
  readonly declaredChannels: readonly string[];
  readonly path?: DiagnosticPathV1;
}

const MAX_N = Number.MAX_SAFE_INTEGER;
const UNSUPPORTED_STRATEGY_ROADMAP = "AV1-P1-SAMPLING-STRATEGIES";

export function parseSamplingSpecV1(
  input: unknown,
  context: SamplingParseContextV1,
): ResultV1<SamplingSpecV1> {
  const rootPath = [...(context.path ?? [])];
  const rootField = lastStringSegment(rootPath) ?? "sampling";

  if (!isRecord(input)) {
    return invalidValue(rootPath, rootField, "object", input);
  }

  if (!hasOwn(input, "strategy")) {
    return failure({
      code: "AV1_SMP_FIELD_REQUIRED",
      severity: "error",
      source: "parser",
      message: "Sampling strategy is required.",
      path: [...rootPath, "strategy"],
      details: { field: "strategy" },
    });
  }

  const strategy = input.strategy;
  if (typeof strategy !== "string") {
    return invalidValue(
      [...rootPath, "strategy"],
      "strategy",
      "known-strategy-string",
      strategy,
    );
  }

  if (strategy !== "on_write" && strategy !== "every_nth") {
    return failure({
      code: "AV1_SMP_UNSUPPORTED_STRATEGY",
      severity: "error",
      source: "capability",
      message: `Sampling strategy ${strategy} is not supported in V1.`,
      path: [...rootPath, "strategy"],
      details: { strategy },
      roadmapId: UNSUPPORTED_STRATEGY_ROADMAP,
    });
  }

  const forbiddenField =
    strategy === "on_write" && hasOwn(input, "n")
      ? "n"
      : hasOwn(input, "debounce_ms")
        ? "debounce_ms"
        : undefined;
  if (forbiddenField !== undefined) {
    return failure({
      code: "AV1_SMP_FIELD_FORBIDDEN",
      severity: "error",
      source: "parser",
      message: `${forbiddenField} is forbidden for ${strategy}.`,
      path: [...rootPath, forbiddenField],
      details: { field: forbiddenField, strategy },
    });
  }

  const allowedFields =
    strategy === "on_write" ? ["strategy", "targets"] : ["strategy", "targets", "n"];
  const unknownField = Object.keys(input).find((field) => !allowedFields.includes(field));
  if (unknownField !== undefined) {
    return failure({
      code: "AV1_SMP_FIELD_UNKNOWN",
      severity: "error",
      source: "parser",
      message: `Unknown sampling field ${unknownField}.`,
      path: [...rootPath, unknownField],
      details: { field: unknownField, allowedFields },
    });
  }

  let n: number | undefined;
  if (strategy === "every_nth") {
    if (!hasOwn(input, "n")) {
      const path = [...rootPath, "n"];
      return failure({
        code: "AV1_SMP_N_REQUIRED",
        severity: "error",
        source: "parser",
        message: "every_nth requires n.",
        path,
        details: { path },
      });
    }
    if (
      typeof input.n !== "number" ||
      !Number.isSafeInteger(input.n) ||
      input.n < 1 ||
      input.n > MAX_N
    ) {
      return failure({
        code: "AV1_SMP_N_INVALID",
        severity: "error",
        source: "parser",
        message: "n must be a positive safe integer.",
        path: [...rootPath, "n"],
        details: { actual: diagnosticActual(input.n), min: 1, max: MAX_N },
      });
    }
    n = input.n;
  }

  const targetsResult = parseTargets(
    input.targets,
    hasOwn(input, "targets"),
    context,
    rootPath,
  );
  if (!targetsResult.ok) return targetsResult;

  const targets = targetsResult.value;
  if (strategy === "every_nth") {
    return okResultV1({
      strategy,
      ...(targets === undefined ? {} : { targets }),
      n: n!,
    });
  }
  return okResultV1({ strategy, ...(targets === undefined ? {} : { targets }) });
}

function parseTargets(
  value: unknown,
  present: boolean,
  context: SamplingParseContextV1,
  rootPath: DiagnosticPathV1,
): ResultV1<string[] | undefined> {
  if (!present) return okResultV1(undefined);
  const targetsPath = [...rootPath, "targets"];
  if (!Array.isArray(value)) return invalidValue(targetsPath, "targets", "array", value);
  if (value.length === 0) return invalidValue(targetsPath, "targets", "non-empty-array", value);

  const seen = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const target = value[index];
    const path = [...targetsPath, index];
    if (typeof target !== "string" || target.length === 0) {
      return invalidValue(path, "targets", "non-empty-string", target);
    }
    if (seen.has(target)) {
      return failure({
        code: "AV1_SMP_TARGET_DUPLICATE",
        severity: "error",
        source: "parser",
        message: `Sampling target ${target} is duplicated.`,
        path,
        details: { target, index },
      });
    }
    if (!context.declaredChannels.includes(target)) {
      return failure({
        code: "AV1_SMP_TARGET_UNKNOWN",
        severity: "error",
        source: "parser",
        message: `Sampling target ${target} is not declared.`,
        path,
        details: { target },
      });
    }
    seen.add(target);
  }
  return okResultV1([...value] as string[]);
}

function invalidValue(
  path: DiagnosticPathV1,
  field: string,
  constraint: "object" | "known-strategy-string" | "array" | "non-empty-array" | "non-empty-string",
  actual: unknown,
): ResultV1<never> {
  const normalizedActual = optionalDiagnosticActual(actual);
  return failure({
    code: "AV1_SMP_VALUE_INVALID",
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

function diagnosticActual(value: unknown): JsonValueV1 {
  return optionalDiagnosticActual(value) ?? receivedType(value);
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
  if (Array.isArray(value) && value.every((item) => optionalDiagnosticActual(item) !== undefined)) {
    return value.map((item) => optionalDiagnosticActual(item)!) as JsonValueV1[];
  }
  return undefined;
}
