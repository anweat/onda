import type {
  LayoutRole,
  Manifest,
  Role,
  StageIR,
} from "@onda/contracts";
import {
  compileManifestPrimitives,
  withDefaultStage,
  type CompileManifestItem,
} from "./compiler-primitives.js";

export interface ManifestDiagnostic {
  code: string;
  message: string;
  itemId?: string;
}

export class ManifestCompileError extends Error {
  readonly diagnostics: ManifestDiagnostic[];

  constructor(diagnostics: ManifestDiagnostic[]) {
    super(diagnostics.map((d) => d.message).join("; "));
    this.name = "ManifestCompileError";
    this.diagnostics = diagnostics;
  }
}

export function compileManifest(manifest: Manifest): StageIR {
  const diagnostics = validateManifest(manifest);
  if (diagnostics.length > 0) throw new ManifestCompileError(diagnostics);

  return compileManifestPrimitives({
    ...(manifest.beat === undefined ? {} : { beat: manifest.beat }),
    ...(manifest.canvas === undefined ? {} : { canvas: manifest.canvas }),
    spaces: manifest.spaces ?? [],
    items: manifest.items.map((item): CompileManifestItem => {
      const role = parseRole(item.role);
      const target = role.layoutRole === "companion" || role.layoutRole === "comparison"
        ? role.target
        : undefined;
      return {
        id: item.id,
        component: item.kind,
        ...(item.space === undefined ? {} : { space: item.space }),
        ...(item.bind ? { channel: parseChannel(item.bind) } : {}),
        layoutRole: role.layoutRole,
        ...(target ? { target } : {}),
        ...(role.anchorTo === undefined ? {} : { anchorTo: role.anchorTo }),
        ...(item.style === undefined ? {} : { style: item.style }),
      };
    }),
    script: (manifest.script ?? []).map((step) => ({
      ...(step.at === undefined ? {} : { at: step.at }),
      ...(step.on === undefined ? {} : { on: step.on }),
      actions: step.do,
    })),
  });
}

function parseChannel(bind: string): string {
  return bind.startsWith("snapshot.") ? bind.slice("snapshot.".length) : bind;
}

interface ParsedRole {
  layoutRole: LayoutRole;
  /** Raw role reference used for validation; only companion/comparison emit StageNode.target. */
  target?: string;
  anchorTo?: { node: string; anchor: string };
}

function parseRole(role: Role): ParsedRole {
  if (role === "subject" || role === "overlay") return { layoutRole: role };

  if ("companion" in role) return { layoutRole: "companion", target: role.companion };
  if ("comparison" in role) return { layoutRole: "comparison", target: role.comparison };
  if ("annotation" in role) {
    return { layoutRole: "annotation", target: role.annotation, anchorTo: parseAnchorRef(role.annotation) };
  }
  return { layoutRole: "indicator", target: role.indicator, anchorTo: parseAnchorRef(role.indicator) };
}

function parseAnchorRef(ref: string): { node: string; anchor: string } {
  const dot = ref.indexOf(".");
  if (dot === -1) return { node: ref, anchor: "default" };
  return { node: ref.slice(0, dot), anchor: ref.slice(dot + 1) };
}

function targetNode(ref: string): string {
  return parseAnchorRef(ref).node;
}

function validateManifest(manifest: Manifest): ManifestDiagnostic[] {
  const diagnostics: ManifestDiagnostic[] = [];
  if (manifest.items.length === 0) {
    diagnostics.push({ code: "empty_items", message: "Manifest must contain at least one item." });
    return diagnostics;
  }

  const seen = new Set<string>();
  const spaceIds = new Set(withDefaultStage(manifest.spaces ?? []).map((space) => space.id));
  for (const item of manifest.items) {
    if (seen.has(item.id)) {
      diagnostics.push({ code: "duplicate_item_id", message: `Duplicate item id '${item.id}'.`, itemId: item.id });
    }
    seen.add(item.id);
    if (item.space && !spaceIds.has(item.space)) {
      diagnostics.push({ code: "unknown_space", message: `Item '${item.id}' references unknown space '${item.space}'.`, itemId: item.id });
    }
  }

  if (manifest.emphasis && !seen.has(manifest.emphasis)) {
    diagnostics.push({
      code: "unknown_emphasis",
      message: `Emphasis references unknown item '${manifest.emphasis}'.`,
    });
  }

  for (const item of manifest.items) {
    const parsed = parseRole(item.role);
    if (parsed.target && !seen.has(targetNode(parsed.target))) {
      diagnostics.push({
        code: "unknown_role_target",
        message: `Item '${item.id}' references unknown target '${parsed.target}'.`,
        itemId: item.id,
      });
    }
  }

  for (const [index, step] of (manifest.script ?? []).entries()) {
    const hasAt = step.at !== undefined;
    const hasOn = step.on !== undefined;
    if (hasAt && hasOn) {
      diagnostics.push({
        code: "script_trigger_conflict",
        message: `Script step ${index} cannot use both 'at' and 'on'.`,
      });
    }
    if (hasOn && !step.on?.trim()) {
      diagnostics.push({ code: "script_on_empty", message: `Script step ${index} has an empty 'on' trigger.` });
    }
    if (manifest.beat !== undefined && hasAt && typeof step.at === "number" && step.at > manifest.beat) {
      diagnostics.push({
        code: "script_at_out_of_range",
        message: `Script step ${index} uses at:${step.at}, beyond manifest beat:${manifest.beat}.`,
      });
    }
    for (const action of step.do) {
      if (action.target && !seen.has(targetNode(action.target))) {
        diagnostics.push({
          code: "unknown_action_target",
          message: `Script step ${index} action '${action.verb}' references unknown target '${action.target}'.`,
        });
      }
    }
  }

  return diagnostics;
}
