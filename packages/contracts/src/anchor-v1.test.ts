import { describe, expect, it } from "vitest";

import { parseAnchorRefV1 } from "@onda/contracts/experimental";
import type {
  AnchorParseContextV1,
  AnchorRefV1,
  DiagnosticV1,
} from "@onda/contracts/experimental";

// @ts-expect-error AnchorRefV1 remains experimental until manifest/layout consumers are wired.
import type { AnchorRefV1 as StableAnchorRefV1 } from "@onda/contracts";
// @ts-expect-error Anchor parser context remains experimental with the parser.
import type { AnchorParseContextV1 as StableAnchorParseContextV1 } from "@onda/contracts";
// @ts-expect-error The experimental parser must not leak through the stable root.
import { parseAnchorRefV1 as stableParseAnchorRefV1 } from "@onda/contracts";

const context = Object.freeze({
  path: Object.freeze(["manifest", "items", 0, "role", "annotation"]),
}) satisfies AnchorParseContextV1;

function onlyDiagnostic(result: ReturnType<typeof parseAnchorRefV1>): DiagnosticV1 {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected anchor parse failure.");
  expect(result.diagnostics).toHaveLength(1);
  return result.diagnostics[0]!;
}

describe("AnchorRefV1 experimental parser", () => {
  it("parses an own structured ref exactly and returns a fresh deterministic object", () => {
    const input = Object.freeze({ node: " array ", anchor: "element.0" });

    const first = parseAnchorRefV1(input, context);
    const second = parseAnchorRefV1(input, context);
    const withoutContext = parseAnchorRefV1({ node: "array", anchor: "default" });

    expect(first).toEqual({
      ok: true,
      value: { node: " array ", anchor: "element.0" },
      diagnostics: [],
    });
    expect(second).toEqual(first);
    expect(withoutContext).toEqual({
      ok: true,
      value: { node: "array", anchor: "default" },
      diagnostics: [],
    });
    if (first.ok) expect(first.value).not.toBe(input);
    expect(input).toEqual({ node: " array ", anchor: "element.0" });
    expect(context.path).toEqual(["manifest", "items", 0, "role", "annotation"]);
  });

  it.each([null, [], "node.anchor", 1, true])(
    "rejects non-object root %# without invoking the legacy string grammar",
    (input) => {
      expect(onlyDiagnostic(parseAnchorRefV1(input, context))).toMatchObject({
        code: "AV1_ANC_VALUE_INVALID",
        severity: "error",
        source: "parser",
        path: ["manifest", "items", 0, "role", "annotation"],
        details: { field: "anchorRef", constraint: "object" },
      });
    },
  );

  it("requires own node and anchor fields", () => {
    expect(onlyDiagnostic(parseAnchorRefV1({ anchor: "default" }, context))).toMatchObject({
      code: "AV1_ANC_FIELD_REQUIRED",
      path: [...context.path, "node"],
      details: { field: "node" },
    });
    expect(onlyDiagnostic(parseAnchorRefV1({ node: "array" }, context))).toMatchObject({
      code: "AV1_ANC_FIELD_REQUIRED",
      path: [...context.path, "anchor"],
      details: { field: "anchor" },
    });

    const inheritedNode = Object.assign(Object.create({ node: "array" }), { anchor: "default" });
    expect(onlyDiagnostic(parseAnchorRefV1(inheritedNode, context))).toMatchObject({
      code: "AV1_ANC_FIELD_REQUIRED",
      details: { field: "node" },
    });
    const inheritedAnchor = Object.assign(Object.create({ anchor: "default" }), { node: "array" });
    expect(onlyDiagnostic(parseAnchorRefV1(inheritedAnchor, context))).toMatchObject({
      code: "AV1_ANC_FIELD_REQUIRED",
      details: { field: "anchor" },
    });

    const inheritedUnknown = Object.assign(Object.create({ target: "legacy" }), {
      node: "array",
      anchor: "default",
    });
    expect(parseAnchorRefV1(inheritedUnknown, context)).toEqual({
      ok: true,
      value: { node: "array", anchor: "default" },
      diagnostics: [],
    });
  });

  it("rejects non-string and empty fields without coercion or trimming", () => {
    expect(onlyDiagnostic(parseAnchorRefV1({ node: 1, anchor: "default" }, context))).toMatchObject({
      code: "AV1_ANC_VALUE_INVALID",
      path: [...context.path, "node"],
      details: { field: "node", constraint: "non-empty-string", receivedType: "number", actual: 1 },
    });
    expect(onlyDiagnostic(parseAnchorRefV1({ node: "array", anchor: null }, context))).toMatchObject({
      code: "AV1_ANC_VALUE_INVALID",
      path: [...context.path, "anchor"],
      details: { field: "anchor", constraint: "non-empty-string", receivedType: "null", actual: null },
    });
    for (const [node, anchor] of [
      ["", "default"],
      ["  ", "default"],
      ["array", ""],
      ["array", "  "],
    ] as const) {
      expect(onlyDiagnostic(parseAnchorRefV1({ node, anchor }, context))).toMatchObject({
        code: "AV1_ANC_REF_INVALID",
        path: context.path,
        details: { node, anchor },
      });
    }
  });

  it("rejects unknown own fields with the exact allowed field tuple", () => {
    expect(
      onlyDiagnostic(
        parseAnchorRefV1({ node: "array", anchor: "default", target: "legacy" }, context),
      ),
    ).toMatchObject({
      code: "AV1_ANC_FIELD_UNKNOWN",
      path: [...context.path, "target"],
      details: { field: "target", allowedFields: ["node", "anchor"] },
    });
  });

  it("keeps invalid shapes and the parser out of the stable API", () => {
    // @ts-expect-error node is required.
    const missingNode: AnchorRefV1 = { anchor: "default" };
    // @ts-expect-error anchor is required.
    const missingAnchor: AnchorRefV1 = { node: "array" };
    // @ts-expect-error members are strings, not coercible numbers.
    const numericNode: AnchorRefV1 = { node: 1, anchor: "default" };
    // @ts-expect-error anchor is also a string, not a coercible number.
    const numericAnchor: AnchorRefV1 = { node: "array", anchor: 1 };
    // @ts-expect-error V1 does not accept the legacy string grammar.
    const legacyString: AnchorRefV1 = "array.default";
    // @ts-expect-error exact literals cannot add legacy fields.
    const extraField: AnchorRefV1 = { node: "array", anchor: "default", target: "array" };
    void [
      missingNode,
      missingAnchor,
      numericNode,
      numericAnchor,
      legacyString,
      extraField,
      stableParseAnchorRefV1,
    ];
  });
});
