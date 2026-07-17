import { describe, expect, it } from "vitest";

import {
  parseSamplingSpecV1,
  parseWatchConfigV1,
} from "@onda/contracts/experimental";
import type {
  DiagnosticV1,
  WatchConfigV1,
  WatchParseContextV1,
  WatchScopeV1,
  WatchVariableBindingV1,
} from "@onda/contracts/experimental";

// @ts-expect-error WatchConfigV1 remains experimental until producer and interpreter consumer are wired.
import type { WatchConfigV1 as StableWatchConfigV1 } from "@onda/contracts";
// @ts-expect-error Watch parser context remains experimental with the parser.
import type { WatchParseContextV1 as StableWatchParseContextV1 } from "@onda/contracts";
// @ts-expect-error Watch variable bindings remain experimental with WatchConfigV1.
import type { WatchVariableBindingV1 as StableWatchVariableBindingV1 } from "@onda/contracts";
// @ts-expect-error Watch scope remains experimental with WatchConfigV1.
import type { WatchScopeV1 as StableWatchScopeV1 } from "@onda/contracts";
// @ts-expect-error The experimental parser must not leak through the stable root.
import { parseWatchConfigV1 as stableParseWatchConfigV1 } from "@onda/contracts";

const context = Object.freeze({
  path: Object.freeze(["source", "watch"]),
}) satisfies WatchParseContextV1;

function onlyDiagnostic(result: ReturnType<typeof parseWatchConfigV1>): DiagnosticV1 {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected watch parse failure.");
  expect(result.diagnostics).toHaveLength(1);
  return result.diagnostics[0]!;
}

function validWatch(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    variables: { arr: {} },
    sampling: { strategy: "on_write" },
    ...overrides,
  };
}

describe("WatchConfigV1 experimental parser", () => {
  it("WAT-001 parses the minimal watch without materializing defaults", () => {
    const input = Object.freeze({
      variables: Object.freeze({ arr: Object.freeze({}) }),
      sampling: Object.freeze({ strategy: "on_write" }),
    });

    const result = parseWatchConfigV1(input, context);

    expect(result).toEqual({
      ok: true,
      value: {
        variables: { arr: {} },
        sampling: { strategy: "on_write" },
      },
      diagnostics: [],
    });
    if (result.ok) {
      expect(result.value).not.toBe(input);
      expect(result.value.variables).not.toBe(input.variables);
      expect(result.value.variables.arr).not.toBe(input.variables.arr);
      expect(result.value.sampling).not.toBe(input.sampling);
      expect(result.value.variables.arr).not.toHaveProperty("identity");
      expect(result.value.sampling).not.toHaveProperty("targets");
    }
    expect(context.path).toEqual(["source", "watch"]);
  });

  it.each([null, [], "watch", 1, true])(
    "WAT-002 rejects non-object root %#",
    (input) => {
      expect(onlyDiagnostic(parseWatchConfigV1(input, context))).toMatchObject({
        code: "AV1_WATCH_VALUE_INVALID",
        severity: "error",
        source: "parser",
        path: ["source", "watch"],
        details: {
          field: "watch",
          constraint: "object",
          receivedType: expectedReceivedType(input),
        },
      });
    },
  );

  it("WAT-003 requires own variables before sampling", () => {
    expect(onlyDiagnostic(parseWatchConfigV1({}, context))).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      severity: "error",
      source: "parser",
      path: [...context.path, "variables"],
      details: { field: "variables" },
    });
    expect(
      onlyDiagnostic(parseWatchConfigV1({ variables: { arr: {} } }, context)),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "sampling"],
      details: { field: "sampling" },
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1({ unexpected: true, sampling: { strategy: "on_write" } }, context),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "variables"],
    });
  });

  it.each([null, [], "arr", 1, true])(
    "WAT-004 rejects invalid variables value %#",
    (variables) => {
      expect(
        onlyDiagnostic(parseWatchConfigV1(validWatch({ variables }), context)),
      ).toMatchObject({
        code: "AV1_WATCH_VALUE_INVALID",
        path: [...context.path, "variables"],
        details: {
          field: "variables",
          constraint: "object",
          receivedType: expectedReceivedType(variables),
        },
      });
    },
  );

  it("WAT-004 rejects an empty variables object", () => {
    expect(
      onlyDiagnostic(parseWatchConfigV1(validWatch({ variables: {} }), context)),
    ).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...context.path, "variables"],
      details: {
        field: "variables",
        constraint: "non-empty-object",
        receivedType: "object",
      },
    });
  });

  it.each(["", "   "])("WAT-005 rejects invalid channel key %j", (channel) => {
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          validWatch({ variables: Object.fromEntries([[channel, {}]]) }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_CHANNEL_INVALID",
      severity: "error",
      source: "parser",
      path: [...context.path, "variables", channel],
      details: {
        channel,
        constraint: "non-empty-non-whitespace-string",
      },
    });
  });

  it("WAT-005 preserves valid channel spelling and own-key order", () => {
    const result = parseWatchConfigV1(
      {
        variables: { zeta: {}, " spaced ": {}, alpha: {} },
        sampling: { strategy: "on_write", targets: [" spaced ", "zeta"] },
      },
      context,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.value.variables)).toEqual(["zeta", " spaced ", "alpha"]);
      expect(result.value.sampling.targets).toEqual([" spaced ", "zeta"]);
    }
  });

  it("WAT-005 preserves prototype-like channel keys as own data", () => {
    const variables = Object.fromEntries([
      ["__proto__", {}],
      ["constructor", {}],
    ]);
    const result = parseWatchConfigV1(
      {
        variables,
        sampling: { strategy: "on_write", targets: ["__proto__"] },
      },
      context,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.value.variables)).toEqual(["__proto__", "constructor"]);
      expect(Object.hasOwn(result.value.variables, "__proto__")).toBe(true);
      expect(result.value.variables.__proto__).toEqual({});
    }
  });

  it.each([null, [], "binding", 1, true])(
    "WAT-006 rejects invalid binding %#",
    (binding) => {
      expect(
        onlyDiagnostic(
          parseWatchConfigV1(validWatch({ variables: { arr: binding } }), context),
        ),
      ).toMatchObject({
        code: "AV1_WATCH_VALUE_INVALID",
        path: [...context.path, "variables", "arr"],
        details: {
          field: "arr",
          constraint: "object",
          receivedType: expectedReceivedType(binding),
        },
      });
    },
  );

  it("WAT-007 rejects root, binding, and scope unknown own fields", () => {
    expect(
      onlyDiagnostic(parseWatchConfigV1({ ...validWatch(), assertions: [] }, context)),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_UNKNOWN",
      path: [...context.path, "assertions"],
      details: {
        field: "assertions",
        allowedFields: ["variables", "sampling", "scope"],
      },
    });

    for (const field of ["component", "into", "label", "highlight_on", "role"]) {
      expect(
        onlyDiagnostic(
          parseWatchConfigV1(
            validWatch({ variables: { arr: { [field]: "legacy" } } }),
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_WATCH_FIELD_UNKNOWN",
        path: [...context.path, "variables", "arr", field],
        details: { field, allowedFields: ["identity", "x", "y"] },
      });
    }

    expect(
      onlyDiagnostic(
        parseWatchConfigV1(validWatch({ scope: { entry: "main", label: "legacy" } }), context),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_UNKNOWN",
      path: [...context.path, "scope", "label"],
      details: { field: "label", allowedFields: ["entry"] },
    });
  });

  it("WAT-008 ignores inherited required, unknown, channel, and binding fields", () => {
    const inheritedRoot = Object.assign(
      Object.create({ variables: { ghost: {} }, assertions: [] }),
      { sampling: { strategy: "on_write" } },
    );
    expect(onlyDiagnostic(parseWatchConfigV1(inheritedRoot, context))).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "variables"],
    });

    const variables = Object.assign(Object.create({ ghost: {} }), {
      arr: Object.assign(Object.create({ identity: "by_index", component: "legacy" }), {}),
    });
    const result = parseWatchConfigV1(
      { variables, sampling: { strategy: "on_write", targets: ["arr"] } },
      context,
    );

    expect(result).toEqual({
      ok: true,
      value: { variables: { arr: {} }, sampling: { strategy: "on_write", targets: ["arr"] } },
      diagnostics: [],
    });
  });

  it("WAT-009 accepts only the two identity modes and does not materialize the default", () => {
    const result = parseWatchConfigV1(
      {
        variables: {
          defaulted: {},
          value: { identity: "by_value" },
          index: { identity: "by_index" },
        },
        sampling: { strategy: "on_write" },
      },
      context,
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        variables: {
          defaulted: {},
          value: { identity: "by_value" },
          index: { identity: "by_index" },
        },
      },
    });

    for (const identity of ["future", 1, null, true]) {
      expect(
        onlyDiagnostic(
          parseWatchConfigV1(
            validWatch({ variables: { arr: { identity } } }),
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_WATCH_VALUE_INVALID",
        path: [...context.path, "variables", "arr", "identity"],
        details: {
          field: "identity",
          constraint: "known-identity",
          receivedType: expectedReceivedType(identity),
          actual: identity,
        },
      });
    }
  });

  it.each([
    [Number.NaN, "NaN"],
    [Number.POSITIVE_INFINITY, "Infinity"],
    [Number.NEGATIVE_INFINITY, "-Infinity"],
  ])("WAT-009 keeps invalid numeric diagnostics JSON-safe for %s", (identity, actual) => {
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(validWatch({ variables: { arr: { identity } } }), context),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      details: { field: "identity", receivedType: "number", actual },
    });
  });

  it.each([
    {},
    () => 0,
    Symbol("identity"),
    1n,
    undefined,
  ])("WAT-009 omits a non-JSON-safe actual value for %#", (identity) => {
    const diagnostic = onlyDiagnostic(
      parseWatchConfigV1(validWatch({ variables: { arr: { identity } } }), context),
    );

    expect(diagnostic).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      details: { field: "identity", receivedType: expectedReceivedType(identity) },
    });
    expect(diagnostic.details).not.toHaveProperty("actual");
    expect(() => JSON.stringify(diagnostic)).not.toThrow();
  });

  it("WAT-010 requires x and y as a pair", () => {
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          validWatch({ variables: { x: {}, point: { x: "x" } } }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "variables", "point", "y"],
      details: { field: "y", requiredWith: "x" },
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          validWatch({ variables: { y: {}, point: { y: "y" } } }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "variables", "point", "x"],
      details: { field: "x", requiredWith: "y" },
    });
  });

  it.each([
    ["x", 1],
    ["x", ""],
    ["x", "  "],
    ["y", null],
    ["y", ""],
    ["y", "\t"],
  ] as const)("WAT-011 rejects invalid %s value %#", (field, value) => {
    const binding = field === "x" ? { x: value, y: "axis" } : { x: "axis", y: value };
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          validWatch({ variables: { axis: {}, point: binding } }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...context.path, "variables", "point", field],
      details: {
        field,
        constraint: "non-empty-string",
        receivedType: expectedReceivedType(value),
        actual: value,
      },
    });
  });

  it.each(["x", "y"] as const)("WAT-011 rejects an own undefined %s value", (field) => {
    const binding = field === "x" ? { x: undefined, y: "axis" } : { x: "axis", y: undefined };
    const diagnostic = onlyDiagnostic(
      parseWatchConfigV1(
        validWatch({ variables: { axis: {}, point: binding } }),
        context,
      ),
    );

    expect(diagnostic).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...context.path, "variables", "point", field],
      details: {
        field,
        constraint: "non-empty-string",
        receivedType: "undefined",
      },
    });
    expect(diagnostic.details).not.toHaveProperty("actual");
  });

  it("WAT-012 rejects undeclared x and y references in fixed order", () => {
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          validWatch({ variables: { point: { x: "missing-x", y: "missing-y" } } }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_BINDING_REF_UNKNOWN",
      path: [...context.path, "variables", "point", "x"],
      details: { field: "x", reference: "missing-x" },
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          validWatch({ variables: { x: {}, point: { x: "x", y: "missing-y" } } }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_BINDING_REF_UNKNOWN",
      path: [...context.path, "variables", "point", "y"],
      details: { field: "y", reference: "missing-y" },
    });
  });

  it("WAT-013 preserves valid point bindings, including self and equal references", () => {
    const point = Object.freeze({ x: "theta", y: "loss" });
    const input = Object.freeze({
      variables: Object.freeze({
        theta: Object.freeze({}),
        loss: Object.freeze({}),
        path: point,
        diagonal: Object.freeze({ x: "theta", y: "theta" }),
        self: Object.freeze({ x: "self", y: "self" }),
      }),
      sampling: Object.freeze({ strategy: "on_write", targets: Object.freeze(["path"]) }),
    });

    const result = parseWatchConfigV1(input, context);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.variables.path).toEqual({ x: "theta", y: "loss" });
      expect(result.value.variables.diagonal).toEqual({ x: "theta", y: "theta" });
      expect(result.value.variables.self).toEqual({ x: "self", y: "self" });
      expect(result.value.variables.path).not.toBe(point);
    }
  });

  it("WAT-014 preserves omitted scope and accepts an exact entry", () => {
    const omitted = parseWatchConfigV1(validWatch(), context);
    const explicitInput = { ...validWatch(), scope: { entry: " main " } };
    const explicit = parseWatchConfigV1(explicitInput, context);

    expect(omitted.ok).toBe(true);
    if (omitted.ok) expect(omitted.value).not.toHaveProperty("scope");
    expect(explicit).toMatchObject({
      ok: true,
      value: { scope: { entry: " main " } },
    });
    if (explicit.ok) expect(explicit.value.scope).not.toBe(explicitInput.scope);
  });

  it("WAT-015 validates scope shape, required field, unknown field, then entry value", () => {
    for (const scope of [null, [], "main", 1]) {
      expect(
        onlyDiagnostic(parseWatchConfigV1(validWatch({ scope }), context)),
      ).toMatchObject({
        code: "AV1_WATCH_VALUE_INVALID",
        path: [...context.path, "scope"],
        details: {
          field: "scope",
          constraint: "object",
          receivedType: expectedReceivedType(scope),
        },
      });
    }
    expect(
      onlyDiagnostic(parseWatchConfigV1(validWatch({ scope: {} }), context)),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "scope", "entry"],
      details: { field: "entry" },
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(validWatch({ scope: { entry: 1, extra: true } }), context),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_UNKNOWN",
      path: [...context.path, "scope", "extra"],
      details: { field: "extra", allowedFields: ["entry"] },
    });
    for (const entry of [1, null, "", "  "]) {
      expect(
        onlyDiagnostic(parseWatchConfigV1(validWatch({ scope: { entry } }), context)),
      ).toMatchObject({
        code: "AV1_WATCH_VALUE_INVALID",
        path: [...context.path, "scope", "entry"],
        details: {
          field: "entry",
          constraint: "non-empty-string",
          receivedType: expectedReceivedType(entry),
          actual: entry,
        },
      });
    }
  });

  it("WAT-016 resolves sampling targets against fresh own channels without sorting", () => {
    const variables = Object.assign(Object.create({ inherited: {} }), {
      zeta: {},
      alpha: {},
      middle: {},
    });
    const result = parseWatchConfigV1(
      {
        variables,
        sampling: { strategy: "on_write", targets: ["middle", "zeta"] },
      },
      context,
    );

    expect(result).toEqual({
      ok: true,
      value: {
        variables: { zeta: {}, alpha: {}, middle: {} },
        sampling: { strategy: "on_write", targets: ["middle", "zeta"] },
      },
      diagnostics: [],
    });
  });

  it.each([
    { strategy: "on_write", targets: [] },
    { strategy: "on_write", targets: ["arr", "arr"] },
    { strategy: "on_write", targets: ["missing"] },
    { strategy: "adaptive" },
  ])("WAT-017 passes Sampling diagnostics through unchanged for %#", (sampling) => {
    const direct = parseSamplingSpecV1(sampling, {
      declaredChannels: ["arr"],
      path: [...context.path, "sampling"],
    });
    const nested = parseWatchConfigV1(validWatch({ sampling }), context);

    expect(direct.ok).toBe(false);
    expect(nested).toEqual(direct);
  });

  it("WAT-018 uses the fixed first-error order and remains pure and deterministic", () => {
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          { variables: [], sampling: {}, unexpected: true },
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_UNKNOWN",
      path: [...context.path, "unexpected"],
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          {
            variables: {
              first: { extra: true, identity: "future" },
              " ": null,
            },
            sampling: {},
          },
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_UNKNOWN",
      path: [...context.path, "variables", "first", "extra"],
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          {
            variables: {
              point: { identity: "future", x: 1, y: null },
            },
            sampling: { strategy: "on_write" },
          },
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...context.path, "variables", "point", "identity"],
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          {
            variables: {
              point: { x: 1, y: null },
            },
            sampling: { strategy: "on_write" },
          },
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...context.path, "variables", "point", "x"],
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          {
            variables: {
              point: { x: "missing" },
            },
            sampling: { strategy: "on_write" },
          },
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_FIELD_REQUIRED",
      path: [...context.path, "variables", "point", "y"],
      details: { field: "y", requiredWith: "x" },
    });
    expect(
      onlyDiagnostic(
        parseWatchConfigV1(
          {
            variables: { arr: {} },
            sampling: {},
            scope: { entry: 1 },
          },
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_WATCH_VALUE_INVALID",
      path: [...context.path, "scope", "entry"],
    });

    const input = Object.freeze({
      variables: Object.freeze({
        x: Object.freeze({}),
        point: Object.freeze({ x: "x", y: "x" }),
      }),
      sampling: Object.freeze({ strategy: "on_write", targets: Object.freeze(["point"]) }),
      scope: Object.freeze({ entry: "main" }),
    });
    const first = parseWatchConfigV1(input, context);
    const second = parseWatchConfigV1(input, context);
    expect(second).toEqual(first);
    expect(input).toEqual({
      variables: { x: {}, point: { x: "x", y: "x" } },
      sampling: { strategy: "on_write", targets: ["point"] },
      scope: { entry: "main" },
    });
    if (first.ok) {
      expect(first.value).not.toBe(input);
      expect(first.value.variables).not.toBe(input.variables);
      expect(first.value.variables.point).not.toBe(input.variables.point);
      expect(first.value.sampling).not.toBe(input.sampling);
      expect(first.value.sampling.targets).not.toBe(input.sampling.targets);
      expect(first.value.scope).not.toBe(input.scope);
    }
  });

  it("WAT-019 keeps invalid and legacy shapes out of the experimental type and stable API", () => {
    // @ts-expect-error variables is required.
    const missingVariables: WatchConfigV1 = { sampling: { strategy: "on_write" } };
    // @ts-expect-error sampling is required.
    const missingSampling: WatchConfigV1 = { variables: { arr: {} } };
    const legacyComponent: WatchConfigV1 = {
      variables: {
        arr: {
          // @ts-expect-error component belongs to the legacy watch surface.
          component: "trace/Array1D",
        },
      },
      sampling: { strategy: "on_write" },
    };
    const legacyAssertions: WatchConfigV1 = {
      variables: { arr: {} },
      sampling: { strategy: "on_write" },
      // @ts-expect-error assertions does not enter WatchConfigV1.
      assertions: [],
    };
    // @ts-expect-error Only by_value and by_index are V1 identity modes.
    const futureIdentity: WatchVariableBindingV1 = { identity: "future" };
    const scope: WatchScopeV1 = { entry: "main" };
    // @ts-expect-error Point bindings require both x and y.
    const xOnly: WatchVariableBindingV1 = { x: "x" };
    // @ts-expect-error Point binding coordinates are channel names, not numbers.
    const numericAxis: WatchVariableBindingV1 = { x: 1, y: "y" };
    const emptyScope: WatchConfigV1 = {
      variables: { arr: {} },
      sampling: { strategy: "on_write" },
      // @ts-expect-error Explicit scope requires entry.
      scope: {},
    };
    const legacySampling: WatchConfigV1 = {
      variables: { arr: {} },
      sampling: {
        strategy: "on_write",
        // @ts-expect-error debounce_ms remains legacy-only.
        debounce_ms: 1,
      },
    };
    void [
      missingVariables,
      missingSampling,
      legacyComponent,
      legacyAssertions,
      futureIdentity,
      scope,
      xOnly,
      numericAxis,
      emptyScope,
      legacySampling,
      stableParseWatchConfigV1,
    ];
  });

  it.each(["extension", "module", "import", "check", "validator"])(
    "WAT-020 rejects dormant future field %s at root and binding boundaries",
    (field) => {
      expect(
        onlyDiagnostic(
          parseWatchConfigV1({ ...validWatch(), [field]: {} }, context),
        ),
      ).toMatchObject({
        code: "AV1_WATCH_FIELD_UNKNOWN",
        path: [...context.path, field],
        details: {
          field,
          allowedFields: ["variables", "sampling", "scope"],
        },
      });
      expect(
        onlyDiagnostic(
          parseWatchConfigV1(
            validWatch({ variables: { arr: { [field]: {} } } }),
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_WATCH_FIELD_UNKNOWN",
        path: [...context.path, "variables", "arr", field],
        details: { field, allowedFields: ["identity", "x", "y"] },
      });
    },
  );
});

function expectedReceivedType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
