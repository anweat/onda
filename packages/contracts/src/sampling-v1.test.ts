import { describe, expect, it } from "vitest";

import { parseSamplingSpecV1 } from "@onda/contracts/experimental";
import type {
  DiagnosticV1,
  SamplingParseContextV1,
  SamplingSpecV1,
} from "@onda/contracts/experimental";

// @ts-expect-error Sampling V1 remains experimental until producer and interpreter consumer are wired.
import type { SamplingSpecV1 as StableSamplingSpecV1 } from "@onda/contracts";
// @ts-expect-error Sampling parser context remains experimental with the parser.
import type { SamplingParseContextV1 as StableSamplingParseContextV1 } from "@onda/contracts";
// @ts-expect-error The experimental parser must not leak through the stable root.
import { parseSamplingSpecV1 as stableParseSamplingSpecV1 } from "@onda/contracts";

const context = Object.freeze({
  declaredChannels: Object.freeze(["arr", "i", "j"]),
  path: Object.freeze(["source", "watch", "sampling"]),
}) satisfies SamplingParseContextV1;

function onlyDiagnostic(result: ReturnType<typeof parseSamplingSpecV1>): DiagnosticV1 {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected sampling parse failure.");
  expect(result.diagnostics).toHaveLength(1);
  return result.diagnostics[0]!;
}

describe("SamplingSpecV1 experimental parser", () => {
  it("parses the supported union without expanding or aliasing targets", () => {
    const onWriteInput = Object.freeze({
      strategy: "on_write",
      targets: Object.freeze(["j", "arr"]),
    });
    const everyNthInput = Object.freeze({ strategy: "every_nth", n: Number.MAX_SAFE_INTEGER });

    const onWrite = parseSamplingSpecV1(onWriteInput, context);
    const everyNth = parseSamplingSpecV1(everyNthInput, context);
    const everyFirstInput = Object.freeze({
      strategy: "every_nth",
      n: 1,
      targets: Object.freeze(["i", "arr"]),
    });
    const everyFirst = parseSamplingSpecV1(everyFirstInput, context);
    const allChannels = parseSamplingSpecV1({ strategy: "on_write" }, context);

    expect(onWrite).toEqual({
      ok: true,
      value: { strategy: "on_write", targets: ["j", "arr"] },
      diagnostics: [],
    });
    expect(everyNth).toEqual({
      ok: true,
      value: { strategy: "every_nth", n: Number.MAX_SAFE_INTEGER },
      diagnostics: [],
    });
    expect(everyFirst).toEqual({
      ok: true,
      value: { strategy: "every_nth", n: 1, targets: ["i", "arr"] },
      diagnostics: [],
    });
    expect(allChannels).toEqual({
      ok: true,
      value: { strategy: "on_write" },
      diagnostics: [],
    });
    if (onWrite.ok) expect(onWrite.value.targets).not.toBe(onWriteInput.targets);
    if (everyFirst.ok) expect(everyFirst.value.targets).not.toBe(everyFirstInput.targets);
    expect(parseSamplingSpecV1(onWriteInput, context)).toEqual(onWrite);
    expect(onWriteInput).toEqual({ strategy: "on_write", targets: ["j", "arr"] });
    expect(context.declaredChannels).toEqual(["arr", "i", "j"]);
  });

  it("returns stable shape diagnostics for invalid roots, fields, and discriminants", () => {
    expect(onlyDiagnostic(parseSamplingSpecV1(null, context))).toMatchObject({
      code: "AV1_SMP_VALUE_INVALID",
      source: "parser",
      path: ["source", "watch", "sampling"],
      details: { field: "sampling", constraint: "object", receivedType: "null" },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({}, context))).toMatchObject({
      code: "AV1_SMP_FIELD_REQUIRED",
      path: ["source", "watch", "sampling", "strategy"],
      details: { field: "strategy" },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: 1 }, context))).toMatchObject({
      code: "AV1_SMP_VALUE_INVALID",
      path: ["source", "watch", "sampling", "strategy"],
      details: { field: "strategy", constraint: "known-strategy-string", receivedType: "number" },
    });
    expect(
      onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", extra: true }, context)),
    ).toMatchObject({
      code: "AV1_SMP_FIELD_UNKNOWN",
      path: ["source", "watch", "sampling", "extra"],
      details: { field: "extra", allowedFields: ["strategy", "targets"] },
    });

    const inheritedStrategy = Object.create({ strategy: "on_write" }) as Record<string, unknown>;
    expect(onlyDiagnostic(parseSamplingSpecV1(inheritedStrategy, context))).toMatchObject({
      code: "AV1_SMP_FIELD_REQUIRED",
      path: ["source", "watch", "sampling", "strategy"],
    });
    const inheritedN = Object.assign(Object.create({ n: 2 }), { strategy: "every_nth" });
    expect(onlyDiagnostic(parseSamplingSpecV1(inheritedN, context))).toMatchObject({
      code: "AV1_SMP_N_REQUIRED",
      path: ["source", "watch", "sampling", "n"],
    });
  });

  it("enforces the exact every_nth n boundary and forbidden legacy fields", () => {
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "every_nth" }, context))).toMatchObject({
      code: "AV1_SMP_N_REQUIRED",
      path: ["source", "watch", "sampling", "n"],
      details: { path: ["source", "watch", "sampling", "n"] },
    });

    for (const actual of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      "2",
    ]) {
      expect(
        onlyDiagnostic(parseSamplingSpecV1({ strategy: "every_nth", n: actual }, context)),
      ).toMatchObject({
        code: "AV1_SMP_N_INVALID",
        path: ["source", "watch", "sampling", "n"],
        details: { actual: expectedDiagnosticActual(actual), min: 1, max: Number.MAX_SAFE_INTEGER },
      });
    }

    for (const input of [
      { strategy: "on_write", n: 1 },
      { strategy: "on_write", debounce_ms: 1 },
      { strategy: "every_nth", n: 1, debounce_ms: 1 },
    ]) {
      expect(onlyDiagnostic(parseSamplingSpecV1(input, context))).toMatchObject({
        code: "AV1_SMP_FIELD_FORBIDDEN",
        source: "parser",
      });
    }
  });

  it("validates explicit targets without expanding, sorting, or deduplicating", () => {
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", targets: [] }, context))).toMatchObject({
      code: "AV1_SMP_VALUE_INVALID",
      path: ["source", "watch", "sampling", "targets"],
      details: { field: "targets", constraint: "non-empty-array", receivedType: "array" },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", targets: "arr" }, context))).toMatchObject({
      code: "AV1_SMP_VALUE_INVALID",
      details: { field: "targets", constraint: "array", receivedType: "string" },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", targets: [""] }, context))).toMatchObject({
      code: "AV1_SMP_VALUE_INVALID",
      path: ["source", "watch", "sampling", "targets", 0],
      details: { field: "targets", constraint: "non-empty-string", receivedType: "string" },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", targets: [1] }, context))).toMatchObject({
      code: "AV1_SMP_VALUE_INVALID",
      path: ["source", "watch", "sampling", "targets", 0],
      details: { field: "targets", constraint: "non-empty-string", receivedType: "number" },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", targets: ["arr", "arr"] }, context))).toMatchObject({
      code: "AV1_SMP_TARGET_DUPLICATE",
      path: ["source", "watch", "sampling", "targets", 1],
      details: { target: "arr", index: 1 },
    });
    expect(onlyDiagnostic(parseSamplingSpecV1({ strategy: "on_write", targets: ["missing"] }, context))).toMatchObject({
      code: "AV1_SMP_TARGET_UNKNOWN",
      path: ["source", "watch", "sampling", "targets", 0],
      details: { target: "missing" },
    });
  });

  it.each(["on_external_loop", "on_event", "adaptive", "future_strategy"])(
    "returns roadmap-bound unsupported for %s",
    (strategy) => {
      expect(onlyDiagnostic(parseSamplingSpecV1({ strategy }, context))).toMatchObject({
        code: "AV1_SMP_UNSUPPORTED_STRATEGY",
        severity: "error",
        source: "capability",
        path: ["source", "watch", "sampling", "strategy"],
        details: { strategy },
        roadmapId: "AV1-P1-SAMPLING-STRATEGIES",
      });
    },
  );

  it("keeps invalid union members and the parser out of the stable API", () => {
    // @ts-expect-error on_write cannot carry n in V1.
    const onWriteWithN: SamplingSpecV1 = { strategy: "on_write", n: 1 };
    // @ts-expect-error every_nth requires n in V1.
    const everyNthWithoutN: SamplingSpecV1 = { strategy: "every_nth" };
    // @ts-expect-error V1 removes legacy debounce_ms from both supported members.
    const withDebounce: SamplingSpecV1 = { strategy: "on_write", debounce_ms: 1 };
    // @ts-expect-error every_nth n is numeric, not a coercible string.
    const everyNthStringN: SamplingSpecV1 = { strategy: "every_nth", n: "2" };
    // @ts-expect-error Legacy strategies are not accepted V1 members.
    const legacyStrategy: SamplingSpecV1 = { strategy: "on_event" };
    void [
      onWriteWithN,
      everyNthWithoutN,
      withDebounce,
      everyNthStringN,
      legacyStrategy,
      stableParseSamplingSpecV1,
    ];
  });
});

function expectedDiagnosticActual(value: unknown): unknown {
  if (typeof value === "number" && !Number.isFinite(value)) {
    if (Number.isNaN(value)) return "NaN";
    return value > 0 ? "Infinity" : "-Infinity";
  }
  return value;
}
