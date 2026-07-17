import { describe, expect, it } from "vitest";

import {
  parseAnchorRefV1,
  parseManifestV1,
} from "@onda/contracts/experimental";
import type {
  CanvasV1,
  DiagnosticV1,
  ManifestItemV1,
  ManifestParseContextV1,
  ManifestV1,
  RoleV1,
  SayActionV1,
  ScriptStepV1,
  SpaceNodeV1,
} from "@onda/contracts/experimental";

// @ts-expect-error ManifestV1 remains experimental until producer and consumer are wired.
import type { ManifestV1 as StableManifestV1 } from "@onda/contracts";
// @ts-expect-error Manifest parser context remains experimental.
import type { ManifestParseContextV1 as StableManifestParseContextV1 } from "@onda/contracts";
// @ts-expect-error Manifest item remains experimental.
import type { ManifestItemV1 as StableManifestItemV1 } from "@onda/contracts";
// @ts-expect-error Manifest canvas remains experimental.
import type { CanvasV1 as StableCanvasV1 } from "@onda/contracts";
// @ts-expect-error Manifest role remains experimental.
import type { RoleV1 as StableRoleV1 } from "@onda/contracts";
// @ts-expect-error Manifest space remains experimental.
import type { SpaceNodeV1 as StableSpaceNodeV1 } from "@onda/contracts";
// @ts-expect-error Manifest script remains experimental.
import type { ScriptStepV1 as StableScriptStepV1 } from "@onda/contracts";
// @ts-expect-error Manifest say action remains experimental.
import type { SayActionV1 as StableSayActionV1 } from "@onda/contracts";
// @ts-expect-error The experimental parser must not leak through the stable root.
import { parseManifestV1 as stableParseManifestV1 } from "@onda/contracts";
// @ts-expect-error Module envelopes remain documentation-only until a real module is wired.
import type { ModuleRefV1 } from "@onda/contracts/experimental";
// @ts-expect-error Projection ports remain private documentation constraints.
import type { ProjectionModulePort } from "@onda/contracts/experimental";

const context = Object.freeze({
  path: Object.freeze(["source", "manifest"]),
}) satisfies ManifestParseContextV1;

const minimalItem = Object.freeze({ id: "node", kind: "narrator", role: "subject" as const });

function minimalManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { items: [{ ...minimalItem }], ...overrides };
}

function onlyDiagnostic(result: ReturnType<typeof parseManifestV1>): DiagnosticV1 {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected manifest parse failure.");
  expect(result.diagnostics).toHaveLength(1);
  return result.diagnostics[0]!;
}

describe("ManifestV1 experimental parser", () => {
  it("MFT-001 parses the minimum without materializing consumer defaults", () => {
    const input = Object.freeze({ items: Object.freeze([minimalItem]) });
    const withContext = parseManifestV1(input, context);
    const withoutContext = parseManifestV1({ items: [{ ...minimalItem }] });

    expect(withContext).toEqual({
      ok: true,
      value: { items: [{ id: "node", kind: "narrator", role: "subject" }] },
      diagnostics: [],
    });
    expect(withoutContext).toEqual(withContext);
    if (withContext.ok) {
      expect(withContext.value).not.toBe(input);
      expect(withContext.value.items).not.toBe(input.items);
      expect(withContext.value.items[0]).not.toBe(input.items[0]);
      for (const field of ["beat", "spaces", "script", "canvas"] as const) {
        expect(withContext.value).not.toHaveProperty(field);
      }
      expect(withContext.value.items[0]).not.toHaveProperty("space");
      expect(withContext.value.items[0]).not.toHaveProperty("style");
    }
  });

  it.each([null, [], "manifest", 1, true])("MFT-002 rejects non-object root %#", (input) => {
    expect(onlyDiagnostic(parseManifestV1(input, context))).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      severity: "error",
      source: "parser",
      path: context.path,
      details: { field: "manifest", constraint: "object", receivedType: receivedType(input) },
    });
  });

  it("MFT-002 requires own items before rejecting root unknown fields", () => {
    expect(onlyDiagnostic(parseManifestV1({}, context))).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "items"],
      details: { field: "items" },
    });
    expect(onlyDiagnostic(parseManifestV1({ emphasis: "node" }, context))).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "items"],
    });
    expect(
      onlyDiagnostic(parseManifestV1({ ...minimalManifest(), emphasis: "node" }, context)),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...context.path, "emphasis"],
      details: {
        field: "emphasis",
        allowedFields: ["beat", "spaces", "items", "script", "canvas"],
      },
    });
    const inheritedItems = Object.assign(Object.create({ items: [{ ...minimalItem }] }), {});
    expect(onlyDiagnostic(parseManifestV1(inheritedItems, context))).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      details: { field: "items" },
    });
  });

  it.each([0, 1.5, Number.MAX_SAFE_INTEGER])("MFT-003 preserves finite non-negative beat %s", (beat) => {
    expect(parseManifestV1(minimalManifest({ beat }), context)).toMatchObject({
      ok: true,
      value: { beat },
    });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, "1", null])(
    "MFT-003 rejects invalid beat %#",
    (beat) => {
      const diagnostic = onlyDiagnostic(parseManifestV1(minimalManifest({ beat }), context));
      expect(diagnostic).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "beat"],
        details: {
          field: "beat",
          constraint: "finite-non-negative-number",
          receivedType: receivedType(beat),
        },
      });
      expect(() => JSON.stringify(diagnostic)).not.toThrow();
    },
  );

  it("MFT-004 accepts explicit canvas defaults without filling an omitted background", () => {
    const explicit = parseManifestV1(
      minimalManifest({ canvas: { width: 1280, height: 720, background: "#111827" } }),
      context,
    );
    const noBackground = parseManifestV1(
      minimalManifest({ canvas: { width: 1, height: Number.MAX_SAFE_INTEGER } }),
      context,
    );
    expect(explicit).toMatchObject({
      ok: true,
      value: { canvas: { width: 1280, height: 720, background: "#111827" } },
    });
    expect(noBackground).toMatchObject({
      ok: true,
      value: { canvas: { width: 1, height: Number.MAX_SAFE_INTEGER } },
    });
    if (noBackground.ok) expect(noBackground.value.canvas).not.toHaveProperty("background");
  });

  it("MFT-004 validates canvas required, unknown, values, and background in fixed order", () => {
    expect(onlyDiagnostic(parseManifestV1(minimalManifest({ canvas: {} }), context))).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "canvas", "width"],
      details: { field: "width" },
    });
    expect(
      onlyDiagnostic(
        parseManifestV1(minimalManifest({ canvas: { width: 1, height: 1, extra: true } }), context),
      ),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...context.path, "canvas", "extra"],
      details: { field: "extra", allowedFields: ["width", "height", "background"] },
    });
    for (const [field, value] of [["width", 0], ["height", 1.5], ["height", Number.MAX_SAFE_INTEGER + 1]] as const) {
      const canvas = { width: 1, height: 1, [field]: value };
      expect(onlyDiagnostic(parseManifestV1(minimalManifest({ canvas }), context))).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "canvas", field],
        details: { field, constraint: "positive-safe-integer" },
      });
    }
    for (const background of ["", "  ", 1, null]) {
      expect(
        onlyDiagnostic(
          parseManifestV1(minimalManifest({ canvas: { width: 1, height: 1, background } }), context),
        ),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "canvas", "background"],
        details: { field: "background", constraint: "non-empty-string" },
      });
    }
  });

  it("MFT-005 accepts empty/pixel spaces in order and preserves prototype-like ids", () => {
    expect(parseManifestV1(minimalManifest({ spaces: [] }), context)).toMatchObject({
      ok: true,
      value: { spaces: [] },
    });
    const spaces = [{ id: "__proto__", adapter: "pixel" }, { id: "constructor", adapter: "pixel" }];
    const result = parseManifestV1(minimalManifest({ spaces }), context);
    expect(result).toMatchObject({ ok: true, value: { spaces } });
    if (result.ok) {
      expect(result.value.spaces).not.toBe(spaces);
      expect(result.value.spaces?.[0]).not.toBe(spaces[0]);
    }
  });

  it("MFT-005 rejects invalid space containers, missing fields, and pixel config", () => {
    expect(onlyDiagnostic(parseManifestV1(minimalManifest({ spaces: {} }), context))).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "spaces"],
      details: { field: "spaces", constraint: "array" },
    });
    expect(onlyDiagnostic(parseManifestV1(minimalManifest({ spaces: [null] }), context))).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "spaces", 0],
      details: { field: "space", constraint: "object" },
    });
    expect(onlyDiagnostic(parseManifestV1(minimalManifest({ spaces: [{}] }), context))).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "spaces", 0, "id"],
      details: { field: "id" },
    });
    expect(
      onlyDiagnostic(
        parseManifestV1(minimalManifest({ spaces: [{ id: "stage", adapter: "pixel", config: {} }] }), context),
      ),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...context.path, "spaces", 0, "config"],
      details: { field: "config", allowedFields: ["id", "adapter"] },
    });
  });

  it("MFT-006 accepts exact cartesian ranges including equal and reversed tuples", () => {
    const spaces = [
      { id: "equal", adapter: "cartesian2d", config: { xRange: [1, 1], yRange: [2, 2] } },
      { id: "reverse", adapter: "cartesian2d", config: { xRange: [5, -5], yRange: [4, -4] } },
    ];
    const result = parseManifestV1(minimalManifest({ spaces }), context);
    expect(result).toMatchObject({ ok: true, value: { spaces } });
    if (result.ok) {
      const parsed = result.value.spaces![0] as Extract<SpaceNodeV1, { adapter: "cartesian2d" }>;
      expect(parsed.config).not.toBe(spaces[0]!.config);
      expect(parsed.config?.xRange).not.toBe(spaces[0]!.config.xRange);
      expect(parsed.config?.yRange).not.toBe(spaces[0]!.config.yRange);
    }
  });

  it("MFT-006 rejects an unknown cartesian config field before range values", () => {
    expect(
      onlyDiagnostic(
        parseManifestV1(
          minimalManifest({
            spaces: [{ id: "plot", adapter: "cartesian2d", config: { extra: true, xRange: [1] } }],
          }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...context.path, "spaces", 0, "config", "extra"],
      details: { field: "extra", allowedFields: ["xRange", "yRange"] },
    });
  });

  it.each([[1], [1, 2, 3], [1, Number.NaN], ["0", 1]] as unknown[])(
    "MFT-006 rejects invalid finite pair %#",
    (xRange) => {
      expect(
        onlyDiagnostic(
          parseManifestV1(
            minimalManifest({ spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange } }] }),
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "spaces", 0, "config", "xRange"],
        details: { field: "xRange", constraint: "finite-number-pair" },
      });
    },
  );

  it("MFT-006 rejects sparse, extra-key, and accessor ranges without invoking getters", () => {
    const sparse = new Array(2);
    const extra = [0, 1] as number[] & { extra?: number };
    extra.extra = 2;
    let getterCalls = 0;
    const accessor = [0, 1];
    Object.defineProperty(accessor, "0", {
      enumerable: true,
      get() { getterCalls += 1; return 0; },
    });
    for (const xRange of [sparse, extra, accessor]) {
      expect(
        onlyDiagnostic(
          parseManifestV1(
            minimalManifest({ spaces: [{ id: "plot", adapter: "cartesian2d", config: { xRange } }] }),
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "spaces", 0, "config", "xRange"],
        details: { field: "xRange", constraint: "finite-number-pair" },
      });
    }
    expect(getterCalls).toBe(0);
  });

  it("MFT-007 distinguishes geometry2d unsupported from an unknown adapter", () => {
    expect(
      onlyDiagnostic(
        parseManifestV1(minimalManifest({ spaces: [{ id: "geo", adapter: "geometry2d" }] }), context),
      ),
    ).toMatchObject({
      code: "AV1_MFT_SPACE_UNSUPPORTED",
      severity: "error",
      source: "capability",
      path: [...context.path, "spaces", 0, "adapter"],
      details: { adapter: "geometry2d", supportedAdapters: ["pixel", "cartesian2d"] },
      roadmapId: "AV1-P3-GEOMETRY",
    });
    for (const adapter of ["future", "module", "projection", 1]) {
      expect(
        onlyDiagnostic(
          parseManifestV1(minimalManifest({ spaces: [{ id: "x", adapter }] }), context),
        ),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "spaces", 0, "adapter"],
        details: { field: "adapter", constraint: "known-adapter", receivedType: receivedType(adapter) },
      });
    }
  });

  it("MFT-008 validates the non-empty item collection and exact item shape", () => {
    expect(onlyDiagnostic(parseManifestV1({ items: [] }, context))).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items"],
      details: { field: "items", constraint: "non-empty-array" },
    });
    expect(onlyDiagnostic(parseManifestV1({ items: [null] }, context))).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items", 0],
      details: { field: "item", constraint: "object" },
    });
    expect(onlyDiagnostic(parseManifestV1({ items: [{}] }, context))).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "items", 0, "id"],
    });
    for (const field of ["target", "params", "assets", "extensions"]) {
      expect(
        onlyDiagnostic(
          parseManifestV1({ items: [{ ...minimalItem, [field]: {} }] }, context),
        ),
      ).toMatchObject({
        code: "AV1_MFT_FIELD_UNKNOWN",
        path: [...context.path, "items", 0, field],
        details: {
          field,
          allowedFields: ["id", "kind", "role", "space", "bind", "style"],
        },
      });
    }
  });

  it.each(["id", "kind", "space", "bind"] as const)(
    "MFT-009 rejects empty/whitespace item %s without trimming",
    (field) => {
      for (const value of ["", "  "]) {
        expect(
          onlyDiagnostic(parseManifestV1({ items: [{ ...minimalItem, [field]: value }] }, context)),
        ).toMatchObject({
          code: "AV1_MFT_VALUE_INVALID",
          path: [...context.path, "items", 0, field],
          details: { field, constraint: field === "bind" ? "direct-channel" : "non-empty-string" },
        });
      }
    },
  );

  it("MFT-009 accepts direct identifiers and defers existence/duplicate checks", () => {
    const items = [
      { id: " same ", kind: " missing-kind ", role: { companion: " missing-target " }, space: " missing-space ", bind: " channel " },
      { id: " same ", kind: "other", role: "overlay" },
    ];
    const result = parseManifestV1({ items }, context);
    expect(result).toMatchObject({ ok: true, value: { items } });
    expect(
      onlyDiagnostic(parseManifestV1({ items: [{ ...minimalItem, bind: "snapshot.arr" }] }, context)),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items", 0, "bind"],
      details: { field: "bind", constraint: "direct-channel", actual: "snapshot.arr" },
    });
  });

  it("MFT-010 deep-copies a JSON-safe style including prototype-like keys", () => {
    const nested = { colors: ["red", null, true, 1], __proto__: null };
    const style = Object.fromEntries([["__proto__", nested], ["constructor", { value: 1 }]]);
    const result = parseManifestV1({ items: [{ ...minimalItem, style }] }, context);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const parsed = result.value.items[0]!.style!;
      expect(Object.hasOwn(parsed, "__proto__")).toBe(true);
      expect(parsed).not.toBe(style);
      expect(parsed.__proto__).not.toBe(nested);
      expect((parsed.__proto__ as { colors: unknown[] }).colors).not.toBe(nested.colors);
    }
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    undefined,
    1n,
    Symbol("x"),
    () => 0,
  ])("MFT-010 rejects an invalid style leaf %# with a serializable diagnostic", (bad) => {
    const diagnostic = onlyDiagnostic(
      parseManifestV1({ items: [{ ...minimalItem, style: { nested: [bad] } }] }, context),
    );
    expect(diagnostic).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items", 0, "style", "nested", 0],
      details: { field: "style", constraint: "json-value", receivedType: receivedType(bad) },
    });
    expect(() => JSON.stringify(diagnostic)).not.toThrow();
  });

  it("MFT-010 rejects cycles and exotic style roots", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(
      onlyDiagnostic(parseManifestV1({ items: [{ ...minimalItem, style: cycle }] }, context)),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items", 0, "style", "self"],
      details: { field: "style", constraint: "json-value" },
    });
    expect(
      onlyDiagnostic(parseManifestV1({ items: [{ ...minimalItem, style: new Date(0) }] }, context)),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items", 0, "style"],
      details: { field: "style", constraint: "json-object" },
    });
  });

  it("MFT-010 accepts shared non-cyclic values as separate fresh clones", () => {
    const shared = { value: [1, 2] };
    const result = parseManifestV1(
      { items: [{ ...minimalItem, style: { left: shared, right: shared } }] },
      context,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      const style = result.value.items[0]!.style! as Record<string, { value: number[] }>;
      expect(style.left).not.toBe(shared);
      expect(style.right).not.toBe(shared);
      expect(style.left).not.toBe(style.right);
      expect(style.left.value).not.toBe(shared.value);
    }
  });

  it("MFT-010 rejects accessor, sparse, and extra-key style data without invoking getters", () => {
    let getterCalls = 0;
    const accessor: Record<string, unknown> = {};
    Object.defineProperty(accessor, "danger", {
      enumerable: true,
      get() { getterCalls += 1; return "executed"; },
    });
    const sparse = new Array(2);
    const extra = [1] as unknown[] & { extra?: number };
    extra.extra = 2;
    for (const [value, suffix] of [[accessor, ["danger"]], [sparse, []], [extra, []]] as const) {
      expect(
        onlyDiagnostic(
          parseManifestV1(
            { items: [{ ...minimalItem, style: { nested: value } }] },
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "items", 0, "style", "nested", ...suffix],
        details: { field: "style", constraint: "json-value" },
      });
    }
    expect(getterCalls).toBe(0);
  });

  it("MFT-011 parses all core roles and enforces one non-empty payload", () => {
    const roles: RoleV1[] = [
      "subject",
      "overlay",
      { companion: " node " },
      { comparison: "node" },
    ];
    for (const role of roles) {
      expect(parseManifestV1({ items: [{ ...minimalItem, role }] }, context)).toMatchObject({
        ok: true,
        value: { items: [{ role }] },
      });
    }
    for (const role of ["future", null, [], {}, { companion: "" }, { comparison: "  " }]) {
      expect(
        onlyDiagnostic(parseManifestV1({ items: [{ ...minimalItem, role }] }, context)),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "items", 0, "role"],
        details: { field: "role", constraint: "known-role" },
      });
    }
    expect(
      onlyDiagnostic(
        parseManifestV1({ items: [{ ...minimalItem, role: { companion: "a", comparison: "b" } }] }, context),
      ),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "items", 0, "role"],
      details: { field: "role", constraint: "known-role" },
    });
  });

  it("MFT-012 parses structured anchor roles freshly and passes Anchor failures through", () => {
    const anchor = Object.freeze({ node: "node", anchor: "element.0" });
    const result = parseManifestV1(
      { items: [{ ...minimalItem, role: { annotation: anchor } }] },
      context,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { items: [{ role: { annotation: { node: "node", anchor: "element.0" } } }] },
    });
    if (result.ok) {
      const role = result.value.items[0]!.role as Extract<RoleV1, { annotation: unknown }>;
      expect(role.annotation).not.toBe(anchor);
    }

    const badAnchor = "node.default";
    const direct = parseAnchorRefV1(badAnchor, {
      path: [...context.path, "items", 0, "role", "indicator"],
    });
    const nested = parseManifestV1(
      { items: [{ ...minimalItem, role: { indicator: badAnchor } }] },
      context,
    );
    expect(direct.ok).toBe(false);
    expect(nested).toEqual(direct);
  });

  it("MFT-013 accepts absent/empty script and exact at/on steps", () => {
    expect(parseManifestV1(minimalManifest({ script: [] }), context)).toMatchObject({
      ok: true,
      value: { script: [] },
    });
    const script = [
      { at: 0.5, do: [] },
      { on: " scope.swap ", do: [] },
    ];
    expect(parseManifestV1(minimalManifest({ script }), context)).toMatchObject({
      ok: true,
      value: { script },
    });
  });

  it("MFT-013 emits the exact missing/conflicting trigger diagnostics", () => {
    expect(
      onlyDiagnostic(parseManifestV1(minimalManifest({ script: [{ do: [] }] }), context)),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "script", 0],
      details: { field: "trigger", oneOf: ["at", "on"] },
    });
    expect(
      onlyDiagnostic(
        parseManifestV1(minimalManifest({ script: [{ at: 0, on: "event", do: [] }] }), context),
      ),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "script", 0],
      details: {
        field: "trigger",
        constraint: "exactly-one-trigger",
        receivedType: "object",
      },
    });
  });

  it.each([-1, Number.NaN, "0"])("MFT-013 rejects invalid at %#", (at) => {
    expect(
      onlyDiagnostic(parseManifestV1(minimalManifest({ script: [{ at, do: [] }] }), context)),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "script", 0, "at"],
      details: { field: "at", constraint: "finite-non-negative-number" },
    });
  });

  it.each(["", "  ", 1, null])("MFT-013 rejects invalid on %#", (on) => {
    expect(
      onlyDiagnostic(parseManifestV1(minimalManifest({ script: [{ on, do: [] }] }), context)),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "script", 0, "on"],
      details: { field: "on", constraint: "non-empty-string" },
    });
  });

  it("MFT-014 parses exact Say actions, including empty text", () => {
    const script = [{ at: 0, do: [{ verb: "say", target: " narrator ", args: { text: "" } }] }];
    const result = parseManifestV1(minimalManifest({ script }), context);
    expect(result).toMatchObject({ ok: true, value: { script } });
    if (result.ok) {
      expect(result.value.script).not.toBe(script);
      expect(result.value.script?.[0]).not.toBe(script[0]);
      expect(result.value.script?.[0]!.do[0]).not.toBe(script[0]!.do[0]);
      expect(result.value.script?.[0]!.do[0]!.args).not.toBe(script[0]!.do[0]!.args);
    }
  });

  it("MFT-014 rejects Say unknown fields, legacy bubble, and invalid target/text", () => {
    expect(
      onlyDiagnostic(
        parseManifestV1(
          minimalManifest({ script: [{ at: 0, do: [{ verb: "say", target: "n", args: { text: "x" }, duration: 1 }] }] }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...context.path, "script", 0, "do", 0, "duration"],
    });
    expect(
      onlyDiagnostic(
        parseManifestV1(
          minimalManifest({ script: [{ at: 0, do: [{ verb: "say", target: "n", args: { bubble: "legacy" } }] }] }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_REQUIRED",
      path: [...context.path, "script", 0, "do", 0, "args", "text"],
      details: { field: "text" },
    });
    expect(
      onlyDiagnostic(
        parseManifestV1(
          minimalManifest({
            script: [{ at: 0, do: [{ verb: "say", target: "n", args: { text: "x", bubble: "legacy" } }] }],
          }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_MFT_FIELD_UNKNOWN",
      path: [...context.path, "script", 0, "do", 0, "args", "bubble"],
      details: { field: "bubble", allowedFields: ["text"] },
    });
    for (const [field, value] of [["target", "  "], ["text", 1]] as const) {
      const action = { verb: "say", target: "node", args: { text: "ok" } } as Record<string, unknown>;
      if (field === "target") action.target = value;
      else action.args = { text: value };
      expect(
        onlyDiagnostic(parseManifestV1(minimalManifest({ script: [{ at: 0, do: [action] }] }), context)),
      ).toMatchObject({
        code: "AV1_MFT_VALUE_INVALID",
        path: [...context.path, "script", 0, "do", 0, ...(field === "text" ? ["args", "text"] : [field])],
      });
    }
  });

  it.each(["appear", "disappear", "move", "morph", "highlight", "wait", "focus"])(
    "MFT-014 reports legacy verb %s as roadmap-bound unsupported",
    (verb) => {
      expect(
        onlyDiagnostic(
          parseManifestV1(
            minimalManifest({ script: [{ at: 0, do: [{ verb, target: "node", args: { text: "x" } }] }] }),
            context,
          ),
        ),
      ).toMatchObject({
        code: "AV1_MFT_ACTION_UNSUPPORTED",
        severity: "error",
        source: "capability",
        path: [...context.path, "script", 0, "do", 0, "verb"],
        details: { verb, supportedVerbs: ["say"] },
        roadmapId: "AV1-P4-RENDER-ACTIONS",
      });
    },
  );

  it("MFT-014 rejects an unknown verb as invalid rather than unsupported", () => {
    expect(
      onlyDiagnostic(
        parseManifestV1(
          minimalManifest({ script: [{ at: 0, do: [{ verb: "future", target: "node", args: { text: "x" } }] }] }),
          context,
        ),
      ),
    ).toMatchObject({
      code: "AV1_MFT_VALUE_INVALID",
      path: [...context.path, "script", 0, "do", 0, "verb"],
      details: { field: "verb", constraint: "known-verb", actual: "future" },
    });
  });

  it("MFT-015 locks A-H first-error ordering across multiple invalid categories", () => {
    const cases: Array<[unknown, string, Array<string | number>]> = [
      [{ items: [], extra: true, beat: -1 }, "AV1_MFT_FIELD_UNKNOWN", [...context.path, "extra"]],
      [minimalManifest({ beat: -1, spaces: {}, canvas: {} }), "AV1_MFT_VALUE_INVALID", [...context.path, "beat"]],
      [minimalManifest({ spaces: {}, script: {}, canvas: {} }), "AV1_MFT_VALUE_INVALID", [...context.path, "spaces"]],
      [{ items: [null], script: {}, canvas: {} }, "AV1_MFT_VALUE_INVALID", [...context.path, "items", 0]],
      [minimalManifest({ script: {}, canvas: {} }), "AV1_MFT_VALUE_INVALID", [...context.path, "script"]],
      [minimalManifest({ script: [{ at: 0, extra: true }], canvas: {} }), "AV1_MFT_FIELD_REQUIRED", [...context.path, "script", 0, "do"]],
      [minimalManifest({ script: [{ do: [], extra: true }], canvas: {} }), "AV1_MFT_FIELD_REQUIRED", [...context.path, "script", 0]],
      [minimalManifest({ script: [{ at: 0, do: [{ verb: "appear", extra: true }] }] }), "AV1_MFT_FIELD_REQUIRED", [...context.path, "script", 0, "do", 0, "target"]],
    ];
    for (const [input, code, path] of cases) {
      expect(onlyDiagnostic(parseManifestV1(input, context))).toMatchObject({ code, path });
    }
  });

  it("MFT-015 locks nested B-H precedence with adversarial multi-error inputs", () => {
    const cases: Array<[unknown, string, Array<string | number>]> = [
      [minimalManifest({ canvas: { width: 0, height: 0, extra: true } }), "AV1_MFT_FIELD_UNKNOWN", [...context.path, "canvas", "extra"]],
      [minimalManifest({ spaces: [{ id: "", adapter: "cartesian2d", extra: true }] }), "AV1_MFT_FIELD_UNKNOWN", [...context.path, "spaces", 0, "extra"]],
      [{ items: [{ id: "", kind: "", role: "future", extra: true }] }, "AV1_MFT_FIELD_UNKNOWN", [...context.path, "items", 0, "extra"]],
      [{ items: [{ ...minimalItem, role: { companion: "", extra: true } }] }, "AV1_MFT_FIELD_UNKNOWN", [...context.path, "items", 0, "role", "extra"]],
      [{ items: [{ ...minimalItem, style: { first: Number.NaN, second: undefined } }] }, "AV1_MFT_VALUE_INVALID", [...context.path, "items", 0, "style", "first"]],
      [minimalManifest({ script: [{ at: -1, do: {}, extra: true }] }), "AV1_MFT_FIELD_UNKNOWN", [...context.path, "script", 0, "extra"]],
      [minimalManifest({ script: [{ at: -1, do: {} }] }), "AV1_MFT_VALUE_INVALID", [...context.path, "script", 0, "at"]],
      [minimalManifest({ script: [{ at: 0, do: [{ verb: "appear", target: "", args: null, extra: true }] }] }), "AV1_MFT_ACTION_UNSUPPORTED", [...context.path, "script", 0, "do", 0, "verb"]],
      [minimalManifest({ script: [{ at: 0, do: [{ verb: "say", target: "", args: null, extra: true }] }] }), "AV1_MFT_FIELD_UNKNOWN", [...context.path, "script", 0, "do", 0, "extra"]],
      [minimalManifest({ script: [{ at: 0, do: [{ verb: "say", target: "", args: null }] }] }), "AV1_MFT_VALUE_INVALID", [...context.path, "script", 0, "do", 0, "target"]],
    ];
    for (const [input, code, path] of cases) {
      expect(onlyDiagnostic(parseManifestV1(input, context))).toMatchObject({ code, path });
    }
  });

  it("MFT-015 stays deterministic, ignores inherited unknowns, and returns fresh nested values", () => {
    const item = Object.assign(Object.create({ target: "legacy" }), {
      id: "node",
      kind: "narrator",
      role: { annotation: { node: "node", anchor: "default" } },
      style: { nested: [1, { value: true }] },
    });
    const input = Object.freeze({ items: Object.freeze([item]) });
    const first = parseManifestV1(input, context);
    const second = parseManifestV1(input, context);
    expect(second).toEqual(first);
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.value.items[0]).not.toBe(item);
      expect(first.value.items[0]!.style).not.toBe(item.style);
      expect((first.value.items[0]!.style!.nested as unknown[])[1]).not.toBe(item.style.nested[1]);
    }

    const nestedInput = {
      canvas: { width: 10, height: 10 },
      items: [{ id: "node", kind: "narrator", role: { companion: "target" } }],
      script: [{ at: 0, do: [{ verb: "say", target: "node", args: { text: "x" } }] }],
    };
    const nested = parseManifestV1(nestedInput, context);
    expect(nested.ok).toBe(true);
    if (nested.ok) {
      expect(nested.value.canvas).not.toBe(nestedInput.canvas);
      expect(nested.value.items[0]!.role).not.toBe(nestedInput.items[0]!.role);
      expect(nested.value.script).not.toBe(nestedInput.script);
      expect(nested.value.script![0]!.do).not.toBe(nestedInput.script[0]!.do);
    }
  });

  it("MFT-016 keeps exact unions and every Manifest symbol out of the stable API", () => {
    const canvas: CanvasV1 = { width: 1280, height: 720 };
    const item: ManifestItemV1 = { id: "node", kind: "narrator", role: "subject" };
    // @ts-expect-error String anchors are legacy-only.
    const stringAnchor: RoleV1 = { annotation: "node.default" };
    // @ts-expect-error Role variants are mutually exclusive.
    const conflictingRole: RoleV1 = { companion: "a", comparison: "b" };
    // @ts-expect-error geometry2d is not a V1 space variant.
    const legacySpace: SpaceNodeV1 = { id: "geo", adapter: "geometry2d" };
    // @ts-expect-error Pixel spaces cannot carry config.
    const pixelConfig: SpaceNodeV1 = { id: "stage", adapter: "pixel", config: {} };
    // @ts-expect-error at/on are mutually exclusive.
    const conflictingStep: ScriptStepV1 = { at: 0, on: "event", do: [] };
    // @ts-expect-error Only say is a native V1 action.
    const legacyAction: SayActionV1 = { verb: "appear", target: "node", args: { text: "x" } };
    const bubbleAction: SayActionV1 = {
      verb: "say",
      target: "node",
      args: {
        // @ts-expect-error bubble is legacy glue, not V1 args.
        bubble: "legacy",
      },
    };
    const manifest: ManifestV1 = { items: [item] };
    const legacyRoot: ManifestV1 = {
      items: [item],
      // @ts-expect-error emphasis is legacy-only.
      emphasis: "node",
    };
    const legacyItem: ManifestItemV1 = {
      id: "node",
      kind: "narrator",
      role: "subject",
      // @ts-expect-error target is not a ManifestItemV1 field.
      target: "other",
    };
    const openConfig: SpaceNodeV1 = {
      id: "plot",
      adapter: "cartesian2d",
      config: {
        // @ts-expect-error cartesian config is exact.
        extra: true,
      },
    };
    const durationAction: SayActionV1 = {
      verb: "say",
      target: "node",
      args: { text: "x" },
      // @ts-expect-error duration is not a native SayActionV1 field.
      duration: 1,
    };
    void [
      stringAnchor,
      conflictingRole,
      legacySpace,
      pixelConfig,
      conflictingStep,
      legacyAction,
      bubbleAction,
      manifest,
      legacyRoot,
      legacyItem,
      openConfig,
      durationAction,
      canvas,
      stableParseManifestV1,
    ];
  });
});

function receivedType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
