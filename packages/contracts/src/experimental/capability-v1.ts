import type {
  DiagnosticV1,
  ResultV1,
} from "./diagnostic-v1.js";

export const CAPABILITY_IDS_V1 = [
  "emit.execution",
  "space.geometry2d",
  "lottie.path.simple",
  "lottie.path.general",
  "export.mp4",
] as const;

export type CapabilityIdV1 = (typeof CAPABILITY_IDS_V1)[number];
export type RequestedFormatV1 = "png-sequence" | "lottie" | "keyframes" | "mp4";
export interface CapabilityProducerByIdV1 {
  "emit.execution": "emit-adapter";
  "space.geometry2d": "space-adapter";
  "lottie.path.simple": "renderer";
  "lottie.path.general": "renderer";
  "export.mp4": "export-adapter";
}
export type CapabilityProducerV1 = CapabilityProducerByIdV1[CapabilityIdV1];
export type ArchitecturePhaseV1 = "P0.3" | "P1" | "P2" | "P3" | "P4" | "P5" | "P6" | "P7";

export interface CapabilityClosureV1 {
  roadmapId: string;
  todoId: `AV1-TODO-${string}`;
  ownerPhase: ArchitecturePhaseV1;
  closingTask: string;
  closingTests: readonly [string, ...string[]];
}

interface CapabilityFactBaseV1<Id extends CapabilityIdV1> {
  id: Id;
  producer: CapabilityProducerByIdV1[Id];
  consumer: "orchestrator";
}

export type SupportedCapabilityFactV1<Id extends CapabilityIdV1 = CapabilityIdV1> =
  CapabilityFactBaseV1<Id> & {
    support: "supported";
  };

export type UnsupportedCapabilityFactV1<Id extends CapabilityIdV1 = CapabilityIdV1> =
  CapabilityFactBaseV1<Id> & {
    support: "unsupported";
    closure: CapabilityClosureV1;
  };

export type CapabilityFactV1<Id extends CapabilityIdV1 = CapabilityIdV1> =
  | SupportedCapabilityFactV1<Id>
  | UnsupportedCapabilityFactV1<Id>;

export type CapabilityInventoryV1 = {
  readonly [Id in CapabilityIdV1]: CapabilityFactV1<Id>;
};

export interface CapabilityRequirementV1 {
  id: CapabilityIdV1;
  format: RequestedFormatV1;
}

export type CapabilityAssessmentV1 =
  | { id: CapabilityIdV1; format: RequestedFormatV1; status: "supported" }
  | {
      id: CapabilityIdV1;
      format: RequestedFormatV1;
      status: "unsupported";
      diagnostic: DiagnosticV1<"AV1_CAP_UNSUPPORTED" | "AV1_EMIT_ISOLATION_REQUIRED">;
    };

export type CapabilityResultV1 = ResultV1<{
  assessments: CapabilityAssessmentV1[];
}>;

export function createUnsupportedCapabilityDiagnosticV1<Id extends CapabilityIdV1>(
  fact: UnsupportedCapabilityFactV1<Id>,
  format: RequestedFormatV1,
  severity: "error" | "warning",
): DiagnosticV1<"AV1_CAP_UNSUPPORTED" | "AV1_EMIT_ISOLATION_REQUIRED"> {
  if (fact.id === "emit.execution") {
    return {
      code: "AV1_EMIT_ISOLATION_REQUIRED",
      severity,
      source: "capability",
      message: "Emit execution requires an isolated sandbox policy.",
      details: { sandboxPolicyRequired: true },
      roadmapId: fact.closure.roadmapId,
    };
  }

  return {
    code: "AV1_CAP_UNSUPPORTED",
    severity,
    source: "capability",
    message: `Capability ${fact.id} is unavailable for ${format}.`,
    details: { capabilityId: fact.id, format },
    roadmapId: fact.closure.roadmapId,
  };
}
