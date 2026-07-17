import { describe, expect, it } from "vitest";

import {
  CAPABILITY_IDS_V1,
  createUnsupportedCapabilityDiagnosticV1,
  failedResultV1,
  okResultV1,
  sortDiagnosticsV1,
} from "@onda/contracts/experimental";
import type {
  CapabilityFactV1,
  CapabilityIdV1,
  CapabilityInventoryV1,
  CapabilityResultV1,
  DiagnosticV1,
  ErrorDiagnosticV1,
  ResultV1,
  WarningDiagnosticV1,
} from "@onda/contracts/experimental";

// @ts-expect-error V1 diagnostics remain experimental until real consumers are wired.
import type { DiagnosticV1 as StableDiagnosticV1 } from "@onda/contracts";
// @ts-expect-error V1 capability contracts remain experimental until real producers/consumers are wired.
import type { CapabilityIdV1 as StableCapabilityIdV1 } from "@onda/contracts";
// @ts-expect-error Experimental capability values must not leak through the stable root.
import { CAPABILITY_IDS_V1 as STABLE_CAPABILITY_IDS_V1 } from "@onda/contracts";
// @ts-expect-error Experimental result constructors must not leak through the stable root.
import { okResultV1 as stableOkResultV1 } from "@onda/contracts";

const warning: WarningDiagnosticV1<"AV1_CAP_UNSUPPORTED"> = {
  code: "AV1_CAP_UNSUPPORTED",
  severity: "warning",
  source: "capability",
  message: "general path is unavailable",
  path: ["formats", 2],
  details: { capabilityId: "lottie.path.general", format: "lottie" },
  roadmapId: "ROADMAP-FROM-PRODUCER",
};

const error: ErrorDiagnosticV1<"AV1_EMIT_ISOLATION_REQUIRED"> = {
  code: "AV1_EMIT_ISOLATION_REQUIRED",
  severity: "error",
  source: "capability",
  message: "emit requires process isolation",
  path: ["source", "emit"],
  details: { sandboxPolicyRequired: true },
  roadmapId: "ROADMAP-FROM-PRODUCER",
};

describe("Architecture V1 diagnostic contract", () => {
  it("enforces result severity invariants at its constructors", () => {
    const success = okResultV1({ accepted: true }, [warning]);
    const failure = failedResultV1(error, [warning]);

    expect(success).toEqual({ ok: true, value: { accepted: true }, diagnostics: [warning] });
    expect(failure).toEqual({ ok: false, diagnostics: [warning, error] });
    expect(() => okResultV1({ accepted: false }, [error as unknown as WarningDiagnosticV1])).toThrow(
      /ok result cannot contain error diagnostics/i,
    );
    expect(() => failedResultV1(warning as unknown as ErrorDiagnosticV1)).toThrow(
      /failed result requires an error diagnostic/i,
    );
  });

  it("sorts by source, segment path, and code without deduplicating equal entries", () => {
    const firstDuplicate = { ...warning, message: "first duplicate", path: ["formats", 10] } satisfies DiagnosticV1;
    const secondDuplicate = { ...firstDuplicate, message: "second duplicate" } satisfies DiagnosticV1;
    const earlierNumericPath = { ...warning, message: "numeric path", path: ["formats", 2] } satisfies DiagnosticV1;
    const laterCode = {
      ...warning,
      code: "AV1_EMIT_ISOLATION_REQUIRED",
      message: "later code",
      path: ["formats", 10],
      details: { sandboxPolicyRequired: true },
    } satisfies DiagnosticV1;
    const laterSource = {
      code: "AV1_ART_VERSION_REQUIRED",
      severity: "warning",
      source: "parser",
      message: "later source",
      path: ["artifact"],
      details: { expected: "1" },
    } satisfies DiagnosticV1;

    const sorted = sortDiagnosticsV1([
      laterSource,
      firstDuplicate,
      laterCode,
      earlierNumericPath,
      secondDuplicate,
    ]);

    expect(sorted.map((item) => item.message)).toEqual([
      "numeric path",
      "first duplicate",
      "second duplicate",
      "later code",
      "later source",
    ]);
  });

  it("uses segment-array paths and code-specific required details", () => {
    const valid: DiagnosticV1<"AV1_FORMAT_FAILED"> = {
      code: "AV1_FORMAT_FAILED",
      severity: "error",
      source: "renderer",
      message: "encoder failed",
      path: ["formats", 0],
      details: { format: "mp4", capabilityId: "export.mp4", causeCode: "ENCODER_EXIT" },
    };
    expect(valid.path).toEqual(["formats", 0]);

    const invalidPath: DiagnosticV1<"AV1_CAP_UNSUPPORTED"> = {
      ...warning,
      // @ts-expect-error Diagnostic paths are segment arrays, not legacy strings.
      path: "formats.0",
    };
    const missingFormat: DiagnosticV1<"AV1_CAP_UNSUPPORTED"> = {
      ...warning,
      // @ts-expect-error AV1_CAP_UNSUPPORTED requires both capabilityId and format.
      details: { capabilityId: "lottie.path.general" },
    };
    // @ts-expect-error Unsupported capability diagnostics require a roadmapId.
    const missingRoadmap: DiagnosticV1<"AV1_CAP_UNSUPPORTED"> = {
      code: "AV1_CAP_UNSUPPORTED",
      severity: "error",
      source: "capability",
      message: "missing roadmap",
      details: { capabilityId: "lottie.path.general", format: "lottie" },
    };
    void [invalidPath, missingFormat, missingRoadmap, STABLE_CAPABILITY_IDS_V1, stableOkResultV1];
  });
});

describe("Architecture V1 capability contract", () => {
  it("freezes the exact first-batch capability identifiers", () => {
    expect(CAPABILITY_IDS_V1).toEqual([
      "emit.execution",
      "space.geometry2d",
      "lottie.path.simple",
      "lottie.path.general",
      "export.mp4",
    ]);

    const id: CapabilityIdV1 = "lottie.path.simple";
    // @ts-expect-error Unknown capabilities cannot silently enter the inventory.
    const unknownId: CapabilityIdV1 = "lottie.path.unknown";
    void [id, unknownId];
  });

  it("requires unsupported facts to carry owner and closure metadata", () => {
    const unsupported: CapabilityFactV1<"space.geometry2d"> = {
      id: "space.geometry2d",
      support: "unsupported",
      producer: "space-adapter",
      consumer: "orchestrator",
      closure: {
        roadmapId: "ROADMAP-FROM-PRODUCER",
        todoId: "AV1-TODO-P1-GEOMETRY2D",
        ownerPhase: "P1",
        closingTask: "Implement and wire the geometry2d adapter.",
        closingTests: ["SKL-003"],
      },
    };
    const supported: CapabilityFactV1<"lottie.path.simple"> = {
      id: "lottie.path.simple",
      support: "supported",
      producer: "renderer",
      consumer: "orchestrator",
    };
    const emitUnsupported: CapabilityFactV1<"emit.execution"> = {
      id: "emit.execution",
      support: "unsupported",
      producer: "emit-adapter",
      consumer: "orchestrator",
      closure: {
        roadmapId: "ROADMAP-FROM-PRODUCER",
        todoId: "AV1-TODO-P2-EMIT-ISOLATION",
        ownerPhase: "P2",
        closingTask: "Provide an isolated low-privilege emit process.",
        closingTests: ["SEC-EMIT-010"],
      },
    };

    expect(createUnsupportedCapabilityDiagnosticV1(unsupported, "lottie", "warning")).toEqual({
      code: "AV1_CAP_UNSUPPORTED",
      severity: "warning",
      source: "capability",
      message: "Capability space.geometry2d is unavailable for lottie.",
      details: { capabilityId: "space.geometry2d", format: "lottie" },
      roadmapId: "ROADMAP-FROM-PRODUCER",
    });
    expect(createUnsupportedCapabilityDiagnosticV1(emitUnsupported, "lottie", "error")).toEqual({
      code: "AV1_EMIT_ISOLATION_REQUIRED",
      severity: "error",
      source: "capability",
      message: "Emit execution requires an isolated sandbox policy.",
      details: { sandboxPolicyRequired: true },
      roadmapId: "ROADMAP-FROM-PRODUCER",
    });

    const missingClosure: CapabilityFactV1<"lottie.path.general"> = {
      id: "lottie.path.general",
      support: "unsupported",
      producer: "renderer",
      consumer: "orchestrator",
      // @ts-expect-error Unsupported facts require closure metadata.
      closure: undefined,
    };
    const falseUnsupportedMetadata: CapabilityFactV1<"lottie.path.simple"> = {
      id: "lottie.path.simple",
      support: "supported",
      producer: "renderer",
      consumer: "orchestrator",
      // @ts-expect-error Supported facts cannot masquerade as unsupported TODOs.
      closure: unsupported.closure,
    };
    const wrongProducer: CapabilityFactV1<"space.geometry2d"> = {
      id: "space.geometry2d",
      support: "supported",
      // @ts-expect-error Every capability ID is bound to its owning backend/adapter.
      producer: "renderer",
      consumer: "orchestrator",
    };
    void [supported, missingClosure, falseUnsupportedMetadata, wrongProducer];
  });

  it("keeps a complete inventory and assessment result as experimental DTOs", () => {
    const closure = {
      roadmapId: "ROADMAP-FROM-PRODUCER",
      todoId: "AV1-TODO-TEST-CAPABILITY",
      ownerPhase: "P0.3",
      closingTask: "Test-only synthetic closure metadata.",
      closingTests: ["SKL-005"],
    } as const;
    const inventory = {
      "emit.execution": {
        id: "emit.execution",
        support: "unsupported",
        producer: "emit-adapter",
        consumer: "orchestrator",
        closure,
      },
      "space.geometry2d": {
        id: "space.geometry2d",
        support: "unsupported",
        producer: "space-adapter",
        consumer: "orchestrator",
        closure,
      },
      "lottie.path.simple": {
        id: "lottie.path.simple",
        support: "supported",
        producer: "renderer",
        consumer: "orchestrator",
      },
      "lottie.path.general": {
        id: "lottie.path.general",
        support: "unsupported",
        producer: "renderer",
        consumer: "orchestrator",
        closure,
      },
      "export.mp4": {
        id: "export.mp4",
        support: "supported",
        producer: "export-adapter",
        consumer: "orchestrator",
      },
    } satisfies CapabilityInventoryV1;
    const result: CapabilityResultV1 = okResultV1(
      {
        assessments: [
          { id: "lottie.path.simple", format: "lottie", status: "supported" },
        ],
      },
      [],
    );
    const genericResult: ResultV1<{ inventory: CapabilityInventoryV1 }> = okResultV1({ inventory });

    const { "export.mp4": omitted, ...withoutMp4 } = inventory;
    // @ts-expect-error A complete inventory contains one fact for every frozen capability ID.
    const incomplete: CapabilityInventoryV1 = withoutMp4;

    expect(Object.keys(inventory)).toEqual(CAPABILITY_IDS_V1);
    expect(result).toEqual({
      ok: true,
      value: {
        assessments: [
          { id: "lottie.path.simple", format: "lottie", status: "supported" },
        ],
      },
      diagnostics: [],
    });
    expect(genericResult.ok).toBe(true);
    void [omitted, incomplete];
  });
});
