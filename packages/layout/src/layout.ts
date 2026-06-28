import type { ComponentRegistry, Diagnostic, LayoutResult, Rect, Snapshot, StageIR, StageNode } from "@onda/contracts";

const MARGIN = 32;
const GAP = 24;
const POINTER = { w: 56, h: 44 };
const OVERLAY_H = 88;

export function layoutStage(stage: StageIR, registry: ComponentRegistry, snapshot?: Snapshot): LayoutResult {
  const rects: Record<string, Rect> = {};
  const diagnostics: Diagnostic[] = [];
  const overlayNodes = stage.nodes.filter((node) => node.layoutRole === "overlay");
  const companionNodes = stage.nodes.filter((node) => node.layoutRole === "companion");
  const contentNodes = stage.nodes.filter(
    (node) => node.layoutRole !== "indicator" && node.layoutRole !== "annotation" && node.layoutRole !== "overlay" && node.layoutRole !== "companion",
  );
  const contentH = stage.canvas.height - MARGIN * 2 - (overlayNodes.length > 0 ? OVERLAY_H + GAP : 0);
  const contentArea = { x: MARGIN, y: MARGIN, w: stage.canvas.width - MARGIN * 2, h: contentH };
  const mainArea = layoutCompanions(companionNodes, contentArea, rects);

  layoutContentNodes(contentNodes, mainArea, rects);
  layoutGrid(
    overlayNodes,
    { x: MARGIN, y: stage.canvas.height - MARGIN - OVERLAY_H, w: stage.canvas.width - MARGIN * 2, h: OVERLAY_H },
    rects,
  );

  for (const node of stage.nodes.filter((item) => item.layoutRole === "indicator" || item.layoutRole === "annotation")) {
    rects[node.id] = placeAnchoredNode(node, stage, registry, rects, snapshot, diagnostics);
  }

  diagnoseMeasure(stage, registry, rects, snapshot, diagnostics);
  diagnoseOverlaps(stage, rects, diagnostics);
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

function layoutCompanions(nodes: StageNode[], contentArea: Rect, rects: Record<string, Rect>): Rect {
  if (nodes.length === 0) return contentArea;
  const companionW = Math.floor(contentArea.w * 0.3);
  layoutGrid(nodes, { x: contentArea.x, y: contentArea.y, w: companionW, h: contentArea.h }, rects);
  return {
    x: contentArea.x + companionW + GAP,
    y: contentArea.y,
    w: contentArea.w - companionW - GAP,
    h: contentArea.h,
  };
}

function layoutContentNodes(nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  if (nodes.length === 0) return;
  if (nodes.length === 1) {
    rects[nodes[0].id] = area;
    return;
  }

  const subjects = nodes.filter((node) => node.layoutRole === "subject");
  const comparisons = nodes.filter((node) => node.layoutRole === "comparison");
  if (subjects.length > 0 && comparisons.length > 0) {
    layoutColumns([...subjects, ...comparisons, ...nodes.filter((node) => node.layoutRole !== "subject" && node.layoutRole !== "comparison")], area, rects);
    return;
  }

  layoutGrid(nodes, area, rects);
}

function layoutColumns(nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  const cellW = Math.max(1, (area.w - GAP * (nodes.length - 1)) / nodes.length);
  nodes.forEach((node, index) => {
    rects[node.id] = {
      x: area.x + index * (cellW + GAP),
      y: area.y,
      w: cellW,
      h: area.h,
    };
  });
}

function layoutGrid(nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  if (nodes.length === 0) return;
  const columns = Math.ceil(Math.sqrt(nodes.length));
  const rows = Math.ceil(nodes.length / columns);
  const cellW = Math.max(1, (area.w - GAP * (columns - 1)) / columns);
  const cellH = Math.max(1, (area.h - GAP * (rows - 1)) / rows);
  nodes.forEach((node, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    rects[node.id] = {
      x: area.x + col * (cellW + GAP),
      y: area.y + row * (cellH + GAP),
      w: cellW,
      h: cellH,
    };
  });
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
    return fallbackAnchoredRect(stage);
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
    return placeAtPoint({ x: targetRect.x + targetRect.w / 2, y: targetRect.y + targetRect.h / 2 }, stage);
  }

  return placeAtPoint(anchor.point, stage);
}

function diagnoseMeasure(
  stage: StageIR,
  registry: ComponentRegistry,
  rects: Record<string, Rect>,
  snapshot: Snapshot | undefined,
  diagnostics: Diagnostic[],
): void {
  for (const node of stage.nodes) {
    const rect = rects[node.id];
    const component = registry.get(node.component);
    if (!rect || !component?.measure) continue;
    const requested = component.measure(readNodeData(node, snapshot), { maxW: rect.w, maxH: rect.h });
    if (requested.w <= rect.w && requested.h <= rect.h) continue;
    diagnostics.push({
      type: "too_dense",
      severity: "warning",
      elements: [node.id],
      suggestions: ["减少同屏元素数量", "将该组件拆到单独 beat 或增大画布"],
    });
  }
}

function diagnoseOverlaps(stage: StageIR, rects: Record<string, Rect>, diagnostics: Diagnostic[]): void {
  const nodes = stage.nodes.filter((node) => node.layoutRole !== "indicator" && node.layoutRole !== "annotation");
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = rects[nodes[i].id];
      const b = rects[nodes[j].id];
      if (!a || !b) continue;
      const overlap = overlapArea(a, b);
      const minArea = Math.min(a.w * a.h, b.w * b.h);
      if (minArea <= 0 || overlap / minArea <= 0.3) continue;
      diagnostics.push({
        type: "overlap",
        severity: "warning",
        elements: [nodes[i].id, nodes[j].id],
        suggestions: ["减少同屏元素数量", "使用 comparison/companion 角色或拆分 beat"],
      });
    }
  }
}

function overlapArea(a: Rect, b: Rect): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

function placeAtPoint(point: { x: number; y: number }, stage: StageIR): Rect {
  return {
    x: clamp(point.x - POINTER.w / 2, MARGIN, stage.canvas.width - MARGIN - POINTER.w),
    y: clamp(point.y - POINTER.h - 6, MARGIN, stage.canvas.height - MARGIN - POINTER.h),
    w: POINTER.w,
    h: POINTER.h,
  };
}

function fallbackAnchoredRect(stage: StageIR): Rect {
  return {
    x: stage.canvas.width - MARGIN - POINTER.w,
    y: MARGIN,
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
