import type { SnapshotLog } from "@onda/contracts";
import type { WatchConfigV1 } from "@onda/contracts/experimental";
import { InterpreterStepLimitError, traceCodeWithPlan } from "./instrument.js";
import { importTraceWatchPlanV1 } from "./watch-plan.js";

export type TraceExecutionOutcome =
  | { ok: true; snapshots: SnapshotLog }
  | {
      ok: false;
      failure: {
        kind: "interpreter_error" | "step_limit";
        message: string;
      };
    };

export function executeTraceSourceV1(
  source: string,
  watch: WatchConfigV1,
): TraceExecutionOutcome {
  const imported = importTraceWatchPlanV1(watch);
  if (!imported.ok) {
    return {
      ok: false,
      failure: { kind: "interpreter_error", message: imported.message },
    };
  }

  try {
    return { ok: true, snapshots: traceCodeWithPlan(source, imported.plan) };
  } catch (error) {
    return {
      ok: false,
      failure: {
        kind: error instanceof InterpreterStepLimitError ? "step_limit" : "interpreter_error",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}
