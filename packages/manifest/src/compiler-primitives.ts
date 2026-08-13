import type {
  Action,
  LayoutRole,
  SpaceNode,
  StageIR,
} from "@onda/contracts";

export interface CompileManifestItem {
  id: string;
  component: string;
  space?: string;
  channel?: string;
  layoutRole: LayoutRole;
  target?: string;
  anchorTo?: { node: string; anchor: string };
  style?: Record<string, unknown>;
}

export interface CompileManifestStep {
  at?: number;
  on?: string;
  actions: Action[];
}

export interface CompileManifestInput {
  beat?: number;
  canvas?: { width: number; height: number; background?: string };
  spaces: SpaceNode[];
  items: CompileManifestItem[];
  script: CompileManifestStep[];
}

const DEFAULT_CANVAS = {
  width: 1280,
  height: 720,
  background: "#111827",
};

export function compileManifestPrimitives(input: CompileManifestInput): StageIR {
  return {
    canvas: {
      width: input.canvas?.width ?? DEFAULT_CANVAS.width,
      height: input.canvas?.height ?? DEFAULT_CANVAS.height,
      background: input.canvas?.background ?? DEFAULT_CANVAS.background,
    },
    clock: { durationBeats: inferDurationBeats(input) },
    spaces: withDefaultStage(input.spaces),
    nodes: input.items.map((item) => ({
      id: item.id,
      component: item.component,
      space: item.space ?? "stage",
      channel: item.channel,
      layoutRole: item.layoutRole,
      ...(item.target === undefined ? {} : { target: item.target }),
      anchorTo: item.anchorTo,
      style: item.style ?? {},
    })),
    timeline: input.script.map((step, index) => {
      const beat = step.at ?? index;
      return {
        beatStart: beat,
        trigger: step.at !== undefined
          ? { kind: "at" as const, beat }
          : { kind: "on" as const, event: step.on ?? "" },
        actions: step.actions,
      };
    }),
  };
}

export function withDefaultStage(spaces: SpaceNode[]): SpaceNode[] {
  return spaces.some((space) => space.id === "stage")
    ? spaces
    : [{ id: "stage", adapter: "pixel" }, ...spaces];
}

function inferDurationBeats(input: CompileManifestInput): number {
  if (typeof input.beat === "number" && Number.isFinite(input.beat)) {
    return Math.max(0, input.beat);
  }

  const atBeats = input.script
    .map((step) => step.at)
    .filter((beat): beat is number => typeof beat === "number" && Number.isFinite(beat));
  if (atBeats.length > 0) return Math.max(0, ...atBeats);

  return Math.max(0, input.script.length - 1);
}
