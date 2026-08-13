import type { WatchConfig } from "@onda/contracts";
import type { WatchConfigV1 } from "@onda/contracts/experimental";

export interface TraceWatchPlan {
  variables: Record<
    string,
    {
      identity: "by_value" | "by_index";
      point?: { x: string; y: string };
    }
  >;
  sampling:
    | { kind: "on_write"; targets: readonly string[] }
    | { kind: "every_nth"; n: number; targets: readonly string[] };
  scope: { entry: string };
}

export type TraceWatchPlanImportOutcome =
  | { ok: true; plan: TraceWatchPlan }
  | { ok: false; message: string };

export function importLegacyTraceWatchPlan(watch: WatchConfig): TraceWatchPlan {
  const targets = [...(watch.sampling.targets ?? [])];
  return {
    variables: mapVariables(watch.variables),
    sampling:
      watch.sampling.strategy === "every_nth"
        ? { kind: "every_nth", n: Math.max(1, watch.sampling.n ?? 1), targets }
        : { kind: "on_write", targets },
    scope: { entry: watch.scope?.entry ?? "global" },
  };
}

export function importTraceWatchPlanV1(watch: WatchConfigV1): TraceWatchPlanImportOutcome {
  const sampling = watch.sampling as {
    strategy?: unknown;
    targets?: string[];
    n?: number;
  };
  const targets = [...(sampling.targets ?? Object.keys(watch.variables))];
  const common = {
    variables: mapVariables(watch.variables),
    scope: { entry: watch.scope?.entry ?? "global" },
  };

  if (sampling.strategy === "on_write") {
    return { ok: true, plan: { ...common, sampling: { kind: "on_write", targets } } };
  }
  if (sampling.strategy === "every_nth") {
    if (!Number.isSafeInteger(sampling.n) || (sampling.n ?? 0) < 1) {
      return { ok: false, message: "Invalid V1 every_nth sampling interval." };
    }
    return {
      ok: true,
      plan: {
        ...common,
        sampling: { kind: "every_nth", n: sampling.n!, targets },
      },
    };
  }

  return {
    ok: false,
    message: `Unsupported V1 sampling strategy '${String(sampling.strategy)}'.`,
  };
}

function mapVariables(
  variables: Record<
    string,
    { identity?: "by_value" | "by_index"; x?: string; y?: string }
  >,
): TraceWatchPlan["variables"] {
  return Object.fromEntries(
    Object.entries(variables).map(([channel, binding]) => [
      channel,
      {
        identity: binding.identity ?? "by_value",
        ...(typeof binding.x === "string" && typeof binding.y === "string"
          ? { point: { x: binding.x, y: binding.y } }
          : {}),
      },
    ]),
  );
}
