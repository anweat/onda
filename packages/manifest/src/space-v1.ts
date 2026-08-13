import type { SpaceNode } from "@onda/contracts";
import {
  failedResultV1,
  okResultV1,
  type ErrorDiagnosticV1,
  type JsonValueV1,
  type ResultV1,
  type SpaceNodeV1,
} from "@onda/contracts/experimental";

type ManifestConstraint = Extract<
  ErrorDiagnosticV1<"AV1_MFT_VALUE_INVALID">["details"],
  { constraint: unknown }
>["constraint"];

export function importSpacesV1(spaces: readonly SpaceNodeV1[] | undefined): ResultV1<SpaceNode[]> {
  const mapped: SpaceNode[] = [];
  for (let index = 0; index < (spaces?.length ?? 0); index += 1) {
    const space = spaces![index] as SpaceNodeV1;
    const adapter = (space as { adapter?: unknown }).adapter;
    if (adapter === "pixel") {
      mapped.push({ id: space.id, adapter: "pixel" });
      continue;
    }
    if (adapter !== "cartesian2d") {
      return invalid(
        ["spaces", index, "adapter"],
        "adapter",
        "known-adapter",
        adapter,
      );
    }

    const config = (space as { config?: unknown }).config;
    if (config === undefined) {
      mapped.push({ id: space.id, adapter: "cartesian2d" });
      continue;
    }
    if (!isRecord(config)) {
      return invalid(["spaces", index, "config"], "config", "object", config);
    }

    const mappedConfig: Record<string, unknown> = {};
    for (const field of ["xRange", "yRange"] as const) {
      if (!Object.prototype.hasOwnProperty.call(config, field)) continue;
      const range = config[field];
      if (!isFinitePair(range)) {
        return invalid(
          ["spaces", index, "config", field],
          field,
          "finite-number-pair",
          range,
        );
      }
      mappedConfig[field] = [range[0], range[1]];
    }
    mapped.push({
      id: space.id,
      adapter: "cartesian2d",
      config: mappedConfig,
    });
  }
  return okResultV1(mapped);
}

function invalid(
  path: ReadonlyArray<string | number>,
  field: string,
  constraint: ManifestConstraint,
  actual: unknown,
): ResultV1<never> {
  const normalized = optionalActual(actual);
  return failedResultV1({
    code: "AV1_MFT_VALUE_INVALID",
    severity: "error",
    source: "parser",
    message: `${field} does not satisfy ${constraint}.`,
    path,
    details: {
      field,
      constraint,
      receivedType: receivedType(actual),
      ...(normalized === undefined ? {} : { actual: normalized }),
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFinitePair(value: unknown): value is [number, number] {
  return Array.isArray(value)
    && value.length === 2
    && typeof value[0] === "number"
    && Number.isFinite(value[0])
    && typeof value[1] === "number"
    && Number.isFinite(value[1]);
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
    value === null
    || typeof value === "string"
    || typeof value === "number"
    || typeof value === "boolean"
  ) {
    return value;
  }
  return undefined;
}
