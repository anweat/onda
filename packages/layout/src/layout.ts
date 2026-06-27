import type { ComponentRegistry, Diagnostic, LayoutResult, Rect, Snapshot, StageIR, StageNode } from "@onda/contracts";

const MARGIN = 32;
const GAP = 24;
const POINTER = { w: 56, h: 44 };
const OVERLAY_H = 88;

export function layoutStage(stage: StageIR, registry: ComponentRegistry, snapshot?: Snapshot): LayoutResult {
  const rects: Record<string, Rect> = {};
  const diagnostics: Diagnostic[] = [];
  const macroNodes = stage.nodes.filter((node) => node.layoutRole !== "indicator" && node.layoutRole !== "annotation");
  const hasCompanion = macroNodes.some((node) => node.layoutRole === "companion");
  const overlayNodes = macroNodes.filter((node) => node.layoutRole === "overlay");
  const contentH = stage.canvas.height - MARGIN * 2 - (overlayNodes.length > 0 ? OVERLAY_H + GAP : 0);

  for (const node of macroNodes) {
    if (node.layoutRole === "companion") {
      rects[node.id] = {
        x: MARGIN,
        y: MARGIN,
        w: Math.floor(stage.canvas.width * 0.3),
        h: contentH,
      };
      continue;
    }

    if (node.layoutRole === "overlay") {
      rects[node.id] = {
        x: MARGIN,
        y: stage.canvas.height - MARGIN - OVERLAY_H,
        w: stage.canvas.width - MARGIN * 2,
        h: OVERLAY_H,
      };
      continue;
    }

    if (node.layoutRole === "subject") {
      const companionW = hasCompanion ? Math.floor(stage.canvas.width * 0.3) : 0;
      const x = hasCompanion ? MARGIN + companionW + GAP : MARGIN;
      rects[node.id] = {
        x,
        y: MARGIN,
        w: stage.canvas.width - x - MARGIN,
        h: contentH,
      };
      continue;
    }

    rects[node.id] = { x: MARGIN, y: MARGIN, w: stage.canvas.width - MARGIN * 2, h: contentH };
  }

  for (const node of stage.nodes.filter((item) => item.layoutRole === "indicator" || item.layoutRole === "annotation")) {
    rects[node.id] = placeAnchoredNode(node, stage, registry, rects, snapshot, diagnostics);
  }

  for (const [id, rect] of Object.entries(rects)) {
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > stage.canvas.width || rect.y + rect.h > stage.canvas.height) {
      diagnostics.push({
        type: "out_of_canvas",
        severity: "error",
        elements: [id],
        suggestions: ["减少同屏元素数量", "将注释或指针拆到后续 beat 展示"],
      });
    }
  }

  return {
    pass: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    rects,
    diagnostics,
  };
}

function placeAnchoredNode(
  node: StageNode,
  stage: StageIR,
  registry: ComponentRegistry,
  rects: Record<string, Rect>,
  snapshot: Snapshot | undefined,
  diagnostics: Diagnostic[],
): Rect {
  if (!node.anchorTo) return { x: MARGIN, y: MARGIN, w: POINTER.w, h: POINTER.h };
  const target = stage.nodes.find((candidate) => candidate.id === node.anchorTo?.node);
  const targetRect = rects[node.anchorTo.node];
  const targetComponent = target ? registry.get(target.component) : undefined;
  if (!target || !targetRect || !targetComponent) {
    diagnostics.push({
      type: "annotation_far",
      severity: "warning",
      elements: [node.id],
      suggestions: ["确认 indicator/annotation 的 target 指向已存在组件"],
    });
    return { x: MARGIN, y: MARGIN, w: POINTER.w, h: POINTER.h };
  }

  const targetData = readNodeData(target, snapshot);
  const dynamicAnchor = node.anchorTo.anchor === "default" ? scalarAnchor(node, snapshot) : node.anchorTo.anchor;
  const targetSpace = stage.spaces.find((space) => space.id === target.space);
  const anchor = targetComponent.anchors(targetData, targetRect, targetSpace).find((item) => item.name === dynamicAnchor);
  if (!anchor) {
    diagnostics.push({
      type: "annotation_far",
      severity: "warning",
      elements: [node.id, target.id],
      suggestions: [`确认目标组件暴露 '${dynamicAnchor}' 锚点`],
    });
    return { x: targetRect.x, y: targetRect.y, w: POINTER.w, h: POINTER.h };
  }

  return {
    x: clamp(anchor.point.x - POINTER.w / 2, MARGIN, stage.canvas.width - MARGIN - POINTER.w),
    y: clamp(anchor.point.y - POINTER.h - 6, MARGIN, stage.canvas.height - MARGIN - POINTER.h),
    w: POINTER.w,
    h: POINTER.h,
  };
}

function scalarAnchor(node: StageNode, snapshot: Snapshot | undefined): string {
  const value = node.channel ? snapshot?.scalars[node.channel] : undefined;
  return typeof value === "number" ? `element_${value}` : "element_0";
}

function readNodeData(node: StageNode, snapshot: Snapshot | undefined): unknown {
  if (!node.channel || !snapshot) return undefined;
  return snapshot.points?.[node.channel] ?? snapshot.cells[node.channel] ?? snapshot.scalars[node.channel];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
