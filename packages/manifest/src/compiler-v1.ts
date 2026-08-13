import type { Action, LayoutRole, StageIR } from "@onda/contracts";
import {
  failedResultV1,
  okResultV1,
  type ManifestItemV1,
  type ManifestV1,
  type ResultV1,
  type RoleV1,
} from "@onda/contracts/experimental";
import {
  compileManifestPrimitives,
  type CompileManifestItem,
} from "./compiler-primitives.js";
import { importSpacesV1 } from "./space-v1.js";

/** Package-private until FND-PORT-PROMOTE adds its first production consumer. */
export function compileManifestV1(manifest: ManifestV1): ResultV1<StageIR> {
  const spaces = importSpacesV1(manifest.spaces);
  if (!spaces.ok) return spaces;

  const knownNodes = new Set(manifest.items.map((item) => item.id));
  for (let index = 0; index < manifest.items.length; index += 1) {
    const role = manifest.items[index]!.role;
    const anchor = anchorRole(role);
    if (anchor !== undefined && !knownNodes.has(anchor.ref.node)) {
      return failedResultV1({
        code: "AV1_ANC_NODE_UNKNOWN",
        severity: "error",
        source: "manifest",
        message: `Anchor reference uses unknown node ${anchor.ref.node}.`,
        path: ["items", index, "role", anchor.variant],
        details: { node: anchor.ref.node },
      });
    }
  }

  const stage = compileManifestPrimitives({
    ...(manifest.beat === undefined ? {} : { beat: manifest.beat }),
    ...(manifest.canvas === undefined ? {} : { canvas: manifest.canvas }),
    spaces: spaces.value,
    items: manifest.items.map(adaptItemV1),
    script: (manifest.script ?? []).map((step) => ({
      ...(step.at === undefined ? {} : { at: step.at }),
      ...(step.on === undefined ? {} : { on: step.on }),
      actions: step.do.map((action): Action => ({
        verb: "say",
        target: action.target,
        args: { text: action.args.text },
      })),
    })),
  });
  return okResultV1(stage, spaces.diagnostics);
}

function adaptItemV1(item: ManifestItemV1): CompileManifestItem {
  const role = adaptRoleV1(item.role);
  return {
    id: item.id,
    component: item.kind,
    ...(item.space === undefined ? {} : { space: item.space }),
    ...(item.bind === undefined ? {} : { channel: item.bind }),
    layoutRole: role.layoutRole,
    ...(role.target === undefined ? {} : { target: role.target }),
    ...(role.anchorTo === undefined ? {} : { anchorTo: role.anchorTo }),
    ...(item.style === undefined ? {} : { style: item.style }),
  };
}

function adaptRoleV1(role: RoleV1): {
  layoutRole: LayoutRole;
  target?: string;
  anchorTo?: { node: string; anchor: string };
} {
  if (role === "subject" || role === "overlay") return { layoutRole: role };
  if ("companion" in role) return { layoutRole: "companion", target: role.companion };
  if ("comparison" in role) return { layoutRole: "comparison", target: role.comparison };
  if (role.annotation !== undefined) {
    return { layoutRole: "annotation", anchorTo: { ...role.annotation } };
  }
  return { layoutRole: "indicator", anchorTo: { ...role.indicator! } };
}

function anchorRole(role: RoleV1):
  | { variant: "annotation" | "indicator"; ref: { node: string; anchor: string } }
  | undefined {
  if (typeof role === "string") return undefined;
  if (role.annotation !== undefined) return { variant: "annotation", ref: role.annotation };
  if (role.indicator !== undefined) return { variant: "indicator", ref: role.indicator };
  return undefined;
}
