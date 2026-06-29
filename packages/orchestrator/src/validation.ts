import type { LayoutResult, Manifest, SnapshotLog, StageIR, WatchConfig } from "@onda/contracts";
import { createBuiltinRegistry } from "@onda/components";
import { traceCode, traceEmit } from "@onda/interpreter";
import { layoutStageSequence } from "@onda/layout";
import { compileManifest, ManifestCompileError } from "@onda/manifest";

/**
 * 两种数据前端：
 *  - trace：js-interpreter 逐步追踪 algorithmJs（ES5），自动推断身份/事件；
 *  - emit：原生沙箱跑 emitJs，模型用 viz API 显式吐数据。
 * 两者都产出同一个 SnapshotLog，下游一致。
 */
export type GeneratedOndaProgram =
  | { mode?: "trace"; algorithmJs: string; watch: WatchConfig; manifest: Manifest }
  | { mode: "emit"; emitJs: string; manifest: Manifest };

export interface GenerationValidationOptions {
  allowEmit?: boolean;
}

export interface GenerationDiagnostic {
  source: "shape" | "interpreter" | "manifest" | "registry" | "layout";
  code: string;
  message: string;
  severity: "error" | "warning";
  path?: string;
  itemId?: string;
}

export type GenerationValidationResult =
  | {
      ok: true;
      diagnostics: GenerationDiagnostic[];
      snapshots: SnapshotLog;
      stage: StageIR;
      layouts: LayoutResult[];
    }
  | {
      ok: false;
      diagnostics: GenerationDiagnostic[];
      snapshots?: SnapshotLog;
      stage?: StageIR;
      layouts?: LayoutResult[];
    };

export function validateGeneration(input: unknown, options: GenerationValidationOptions = {}): GenerationValidationResult {
  const shapeDiagnostics = validateShape(input, options);
  if (shapeDiagnostics.length > 0) return { ok: false, diagnostics: shapeDiagnostics };

  const record = input as Record<string, unknown>;
  const program = input as GeneratedOndaProgram;
  let snapshots: SnapshotLog;
  try {
    snapshots = isEmitMode(record)
      ? traceEmit(record.emitJs as string)
      : traceCode(record.algorithmJs as string, record.watch as WatchConfig);
  } catch (error) {
    return {
      ok: false,
      diagnostics: [
        {
          source: "interpreter",
          code: "trace_failed",
          severity: "error",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }

  if (snapshots.length === 0) {
    return {
      ok: false,
      snapshots,
      diagnostics: [{ source: "interpreter", code: "no_snapshots", severity: "error", message: "Generated code produced no snapshots." }],
    };
  }

  let stage: StageIR;
  try {
    stage = compileManifest(program.manifest);
  } catch (error) {
    if (error instanceof ManifestCompileError) {
      return {
        ok: false,
        snapshots,
        diagnostics: error.diagnostics.map((diagnostic) => ({
          source: "manifest",
          code: diagnostic.code,
          severity: "error",
          message: diagnostic.message,
          itemId: diagnostic.itemId,
        })),
      };
    }
    return {
      ok: false,
      snapshots,
      diagnostics: [
        {
          source: "manifest",
          code: "compile_failed",
          severity: "error",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }

  const registry = createBuiltinRegistry();
  const registryDiagnostics = stage.nodes
    .filter((node) => !registry.get(node.component))
    .map((node): GenerationDiagnostic => ({
      source: "registry",
      code: "unknown_component",
      severity: "error",
      itemId: node.id,
      message: `Item '${node.id}' uses unknown component '${node.component}'.`,
    }));

  const channelDiagnostics = validateChannels(stage, snapshots);
  if (registryDiagnostics.length > 0 || channelDiagnostics.length > 0) {
    return { ok: false, snapshots, stage, diagnostics: [...registryDiagnostics, ...channelDiagnostics] };
  }

  const timelineDiagnostics = validateTimelineTriggers(stage, snapshots);
  const layouts = layoutStageSequence(stage, registry, snapshots);
  const layoutDiagnostics = layouts.flatMap((layout, index) =>
    layout.diagnostics.map((diagnostic): GenerationDiagnostic => ({
      source: "layout",
      code: diagnostic.type,
      severity: diagnostic.severity,
      path: `layouts[${index}]`,
      message: diagnostic.suggestions[0] ?? diagnostic.type,
    })),
  );
  const hasLayoutError = layoutDiagnostics.some((diagnostic) => diagnostic.severity === "error") || layouts.some((layout) => !layout.pass);
  const diagnostics = [...timelineDiagnostics, ...layoutDiagnostics];

  return hasLayoutError
    ? { ok: false, diagnostics, snapshots, stage, layouts }
    : { ok: true, diagnostics, snapshots, stage, layouts };
}

function validateShape(input: unknown, options: GenerationValidationOptions): GenerationDiagnostic[] {
  const diagnostics: GenerationDiagnostic[] = [];
  if (!isRecord(input)) {
    return [{ source: "shape", code: "not_object", severity: "error", message: "Generation must be an object." }];
  }
  if (input.mode !== undefined && input.mode !== "trace" && input.mode !== "emit") {
    diagnostics.push({ source: "shape", code: "invalid_mode", severity: "error", path: "mode", message: "mode must be either 'trace' or 'emit'." });
  }
  if (isEmitMode(input)) {
    if (!options.allowEmit) {
      diagnostics.push({
        source: "shape",
        code: "emit_not_allowed",
        severity: "error",
        path: "mode",
        message: "emit mode executes generated JavaScript and must be enabled explicitly.",
      });
    }
    if (typeof input.emitJs !== "string" || input.emitJs.trim().length === 0) {
      diagnostics.push({ source: "shape", code: "missing_emit", severity: "error", path: "emitJs", message: "emitJs must be a non-empty string in emit mode." });
    }
    if (input.algorithmJs !== undefined || input.watch !== undefined) {
      diagnostics.push({
        source: "shape",
        code: "mixed_data_frontends",
        severity: "error",
        path: "mode",
        message: "emit mode must not include algorithmJs or watch; use one data frontend per program.",
      });
    }
  } else {
    if (input.emitJs !== undefined) {
      diagnostics.push({
        source: "shape",
        code: "emit_mode_required",
        severity: "error",
        path: "emitJs",
        message: "emitJs is only valid when mode is 'emit'.",
      });
    }
    if (typeof input.algorithmJs !== "string" || input.algorithmJs.trim().length === 0) {
      diagnostics.push({ source: "shape", code: "missing_algorithm", severity: "error", path: "algorithmJs", message: "algorithmJs must be a non-empty string (or set mode:'emit' with emitJs)." });
    }
    if (!isRecord(input.watch)) {
      diagnostics.push({ source: "shape", code: "missing_watch", severity: "error", path: "watch", message: "watch must be an object." });
    } else {
      if (!isRecord(input.watch.variables) || Object.keys(input.watch.variables).length === 0) {
        diagnostics.push({ source: "shape", code: "missing_watch_variables", severity: "error", path: "watch.variables", message: "watch.variables must contain at least one binding." });
      }
      if (!isRecord(input.watch.sampling) || typeof input.watch.sampling.strategy !== "string") {
        diagnostics.push({ source: "shape", code: "missing_sampling", severity: "error", path: "watch.sampling", message: "watch.sampling.strategy is required." });
      }
    }
  }
  if (!isRecord(input.manifest)) {
    diagnostics.push({ source: "shape", code: "missing_manifest", severity: "error", path: "manifest", message: "manifest must be an object." });
  } else if (!Array.isArray(input.manifest.items) || input.manifest.items.length === 0) {
    diagnostics.push({ source: "shape", code: "missing_manifest_items", severity: "error", path: "manifest.items", message: "manifest.items must contain at least one item." });
  }
  return diagnostics;
}

function validateChannels(stage: StageIR, snapshots: SnapshotLog): GenerationDiagnostic[] {
  const channels = new Set<string>();
  for (const snapshot of snapshots) {
    for (const channel of Object.keys(snapshot.cells)) channels.add(channel);
    for (const channel of Object.keys(snapshot.scalars)) channels.add(channel);
    for (const channel of Object.keys(snapshot.points ?? {})) channels.add(channel);
  }

  return stage.nodes
    .filter((node) => node.channel && !channels.has(node.channel))
    .map((node): GenerationDiagnostic => ({
      source: "manifest",
      code: "unknown_channel",
      severity: "error",
      itemId: node.id,
      message: `Item '${node.id}' binds snapshot channel '${node.channel}', but the algorithm/watch output does not produce it.`,
    }));
}

function validateTimelineTriggers(stage: StageIR, snapshots: SnapshotLog): GenerationDiagnostic[] {
  return stage.timeline.flatMap((entry, index): GenerationDiagnostic[] => {
    const trigger = entry.trigger;
    if (trigger.kind !== "on") return [];
    const matches = snapshots.filter((snapshot) =>
      snapshot.events.some((event) => eventMatchesTimelineTrigger(trigger.event, snapshot.scope, event.type)),
    );
    if (matches.length === 0) {
      return [
        {
          source: "manifest",
          code: "event_not_found",
          severity: "warning",
          path: `script[${index}].on`,
          message: `Timeline event '${trigger.event}' did not occur in the generated snapshot log; the action will never activate.`,
        },
      ];
    }
    if (matches.length > 1) {
      return [
        {
          source: "manifest",
          code: "event_multiple_matches",
          severity: "warning",
          path: `script[${index}].on`,
          message: `Timeline event '${trigger.event}' occurred on ${matches.length} snapshots; On(event) currently activates on the first occurrence only.`,
        },
      ];
    }
    return [];
  });
}

function eventMatchesTimelineTrigger(trigger: string, scope: string, eventType: string): boolean {
  return trigger === eventType || trigger === `${scope}.${eventType}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEmitMode(input: Record<string, unknown>): boolean {
  return input.mode === "emit";
}
