import type { ComponentRegistry, Diagnostic, LayoutResult, Rect, SizeRequest, Snapshot, SnapshotLog, StageIR, StageNode } from "@onda/contracts";
import { columnBox, gridBox, leafBox, rowBox } from "./layout-box.js";
import { normalizeSizeRequest, toLegacySizeRequest } from "./size-request.js";

const MARGIN = 32;
const GAP = 24;
const ANCHOR_GAP = 6;
const POINTER = { w: 56, h: 44 };
const OVERLAY_H = 88;
const DEFAULT_SIZE_REQUEST: SizeRequest = { w: 1, h: 1 };
const COMPARISON_MAX_COMPARISONS = 3;
const COMPARISON_AREA_RATIO_LIMIT = 2.25;
const COMPARISON_ASPECT_RATIO_LIMIT = 1.5;
const SCORE_WEIGHTS = {
  hardViolation: 1000,
  overflow: 200,
  overlap: 120,
  anchored: 90,
  layoutSwitch: 90,
  measure: 80,
  comparison: 60,
  multiSubject: 40,
} as const;
const UNUSABLE_SCORE_THRESHOLD = 120;

export interface LayoutSolveState {
  candidateKind: string;
  result: LayoutResult;
  anchoredDirections?: Record<string, AnchorDirection>;
}

export interface LayoutProblem {
  stage: StageIR;
  canvas: Rect;
  contentArea: Rect;
  overlayArea: Rect;
  nodes: LayoutProblemNode[];
  contentNodes: StageNode[];
  companionNodes: StageNode[];
  overlayNodes: StageNode[];
  anchoredNodes: StageNode[];
  previous?: LayoutSolveState;
}

export interface LayoutProblemNode {
  node: StageNode;
  componentId: string;
  consumes?: string;
  target?: string;
  requested: SizeRequest;
  hasMeasure: boolean;
}

export interface LayoutCandidate {
  kind: string;
  rects: Record<string, Rect>;
  reason: string;
}

export interface CandidateScore {
  total: number;
  penalties: string[];
  diagnostics: Diagnostic[];
}

export interface ScoredLayoutCandidate {
  candidate: LayoutCandidate;
  score: CandidateScore;
}

interface TargetGroup {
  id: string;
  subject?: StageNode;
  comparisons: StageNode[];
  companions: StageNode[];
  ungrouped: StageNode[];
}

type CompanionPlacement = "left" | "right" | "top";
type ComparisonFlow = "auto" | "row" | "column";

interface MainLayoutOptions {
  companionPlacement?: CompanionPlacement;
  comparisonFlow?: ComparisonFlow;
  singleMode?: "full" | "centered";
}

type AnchorDirection = "top" | "right" | "bottom" | "left" | "far-top" | "far-right" | "far-bottom" | "far-left" | "fallback";

interface AnchoredPlacement {
  rect: Rect;
  direction: AnchorDirection;
  score: number;
}

interface AnchoredPlacementResult {
  rects: Record<string, Rect>;
  directions: Record<string, AnchorDirection>;
  penalty: number;
}

export function layoutStage(stage: StageIR, registry: ComponentRegistry, snapshot?: Snapshot): LayoutResult {
  return solveLayoutProblem(buildLayoutProblem(stage, registry, snapshot), registry, snapshot);
}

export function layoutStageSequence(stage: StageIR, registry: ComponentRegistry, snapshots: SnapshotLog): LayoutResult[] {
  let previous: LayoutSolveState | undefined;
  return snapshots.map((snapshot) => {
    const solved = solveLayoutProblemWithState(buildLayoutProblem(stage, registry, snapshot, previous), registry, snapshot);
    previous = solved.state;
    return solved.result;
  });
}

export function buildLayoutProblem(
  stage: StageIR,
  registry: ComponentRegistry,
  snapshot?: Snapshot,
  previous?: LayoutSolveState,
): LayoutProblem {
  const overlayNodes = stage.nodes.filter((node) => node.layoutRole === "overlay");
  const companionNodes = stage.nodes.filter((node) => node.layoutRole === "companion");
  const anchoredNodes = stage.nodes.filter((node) => node.layoutRole === "indicator" || node.layoutRole === "annotation");
  const contentNodes = stage.nodes.filter(
    (node) => node.layoutRole !== "indicator" && node.layoutRole !== "annotation" && node.layoutRole !== "overlay" && node.layoutRole !== "companion",
  );
  const horizontal = innerAxis(stage.canvas.width, overlayNodes.length > 0 ? OVERLAY_H : 1);
  const vertical = innerAxis(stage.canvas.height, overlayMinUsefulVerticalSize(stage, registry, snapshot, overlayNodes, horizontal.size));
  const overlayH = Math.min(
    measureOverlayHeight(stage, registry, snapshot, overlayNodes, horizontal.size, vertical.size),
    Math.max(1, vertical.size - (contentNodes.length > 0 ? 1 : 0)),
  );
  const overlayGap = overlayNodes.length > 0 ? Math.min(GAP, Math.max(0, vertical.size - overlayH - 1)) : 0;
  const contentH = Math.max(1, vertical.size - (overlayNodes.length > 0 ? overlayH + overlayGap : 0));
  const contentArea = { x: horizontal.start, y: vertical.start, w: horizontal.size, h: contentH };
  const overlayArea = { x: horizontal.start, y: vertical.start + contentH + overlayGap, w: horizontal.size, h: overlayH };
  return {
    stage,
    canvas: { x: 0, y: 0, w: stage.canvas.width, h: stage.canvas.height },
    contentArea,
    overlayArea,
    nodes: stage.nodes.map((node) =>
      buildLayoutProblemNode(node, registry, snapshot, node.layoutRole === "overlay" ? overlayArea : contentArea),
    ),
    contentNodes,
    companionNodes,
    overlayNodes,
    anchoredNodes,
    previous,
  };
}

export function generateCandidates(problem: LayoutProblem): LayoutCandidate[] {
  const candidates = [
    buildMainCandidate(problem, candidateKindFor(problem), "Equivalent to the pre-solver hard-coded layout route."),
  ];
  if (isSingleSubjectOnly(problem)) {
    candidates.push(
      buildMainCandidate(problem, "single-subject-centered", "Centers the subject while preserving its measured aspect ratio.", {
        singleMode: "centered",
      }),
    );
  }
  if (hasSubjectWithCompanion(problem)) {
    candidates.push(
      buildMainCandidate(problem, "subject-with-companion-right", "Places companion content to the right of its subject.", {
        companionPlacement: "right",
      }),
      buildMainCandidate(problem, "subject-with-companion-top", "Places companion content above its subject.", {
        companionPlacement: "top",
      }),
    );
  }
  if (hasComparison(problem)) {
    candidates.push(
      buildMainCandidate(problem, "comparison-column", "Stacks comparison members vertically for narrow or tall canvases.", {
        comparisonFlow: "column",
      }),
    );
  }
  if (shouldGenerateMultiSubjectAlternatives(problem)) {
    candidates.push(
      buildContentCandidate(problem, "multi-subject-row", "Alternative row layout for multiple comparable subjects.", layoutColumns),
      buildContentCandidate(problem, "multi-subject-stack", "Alternative stacked layout for multiple comparable subjects.", layoutRows),
    );
  }
  return candidates;
}

export function scoreCandidate(
  problem: LayoutProblem,
  candidate: LayoutCandidate,
  registry: ComponentRegistry,
  snapshot?: Snapshot,
): CandidateScore {
  const diagnostics: Diagnostic[] = [];
  const anchored = placeAnchoredNodes(problem, registry, candidate.rects, snapshot, diagnostics, problem.previous?.anchoredDirections);
  const rects = anchored.rects;
  const switchPenalty = diagnoseLayoutSwitch(problem, candidate.kind, Object.keys(rects), diagnostics);
  const comparisonPenalty = diagnoseComparison(problem, rects, diagnostics);
  const multiSubjectPenalty = diagnoseMultiSubject(problem, diagnostics);
  const measurePenalty = diagnoseMeasure(problem, rects, diagnostics);
  const overlapPenalty = diagnoseOverlaps(problem.stage, rects, diagnostics);
  const overflowPenalty = diagnoseOutOfCanvas(problem.stage, rects, diagnostics);
  const hardViolations = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
  return {
    total:
      SCORE_WEIGHTS.hardViolation * hardViolations +
      SCORE_WEIGHTS.overflow * overflowPenalty +
      SCORE_WEIGHTS.overlap * overlapPenalty +
      SCORE_WEIGHTS.anchored * anchored.penalty +
      SCORE_WEIGHTS.layoutSwitch * switchPenalty +
      SCORE_WEIGHTS.measure * measurePenalty +
      SCORE_WEIGHTS.comparison * comparisonPenalty +
      SCORE_WEIGHTS.multiSubject * multiSubjectPenalty,
    penalties: diagnostics.map((diagnostic) => diagnostic.type),
    diagnostics,
  };
}

export function selectBestCandidate(scored: ScoredLayoutCandidate[]): LayoutCandidate {
  return selectBestScoredCandidate(scored).candidate;
}

export function solveLayoutProblem(problem: LayoutProblem, registry: ComponentRegistry, snapshot?: Snapshot): LayoutResult {
  return solveLayoutProblemWithState(problem, registry, snapshot).result;
}

function solveLayoutProblemWithState(
  problem: LayoutProblem,
  registry: ComponentRegistry,
  snapshot?: Snapshot,
): { result: LayoutResult; state: LayoutSolveState } {
  const candidates = generateCandidates(problem);
  const scored = candidates.map((candidate) => ({ candidate, score: scoreCandidate(problem, candidate, registry, snapshot) }));
  const selectedScored = selectStableScoredCandidate(scored, problem.previous?.candidateKind);
  const selected = selectedScored.candidate;
  const diagnostics: Diagnostic[] = [];
  const anchored = placeAnchoredNodes(problem, registry, selected.rects, snapshot, diagnostics, problem.previous?.anchoredDirections);
  const rects = anchored.rects;
  const selectedElements = Object.keys(rects);

  // scoreCandidate uses the same diagnoser for candidate ranking; this pass records only the selected layout's public diagnostic.
  void diagnoseLayoutSwitch(problem, selected.kind, selectedElements, diagnostics);
  void diagnoseComparison(problem, rects, diagnostics);
  void diagnoseMultiSubject(problem, diagnostics);
  void diagnoseMeasure(problem, rects, diagnostics);
  void diagnoseOverlaps(problem.stage, rects, diagnostics);
  void diagnoseOutOfCanvas(problem.stage, rects, diagnostics);

  const result = {
    pass: diagnostics.every((diagnostic) => diagnostic.severity !== "error") && !hasUnusableDensity(problem, rects),
    rects,
    diagnostics,
  };
  return { result, state: { candidateKind: selected.kind, result, anchoredDirections: anchored.directions } };
}

function selectBestScoredCandidate(scored: ScoredLayoutCandidate[]): ScoredLayoutCandidate {
  if (scored.length === 0) {
    return {
      candidate: { kind: "empty", rects: {}, reason: "No layout candidates were generated." },
      score: { total: Number.POSITIVE_INFINITY, penalties: [], diagnostics: [] },
    };
  }
  return scored.reduce((best, next) => (next.score.total < best.score.total ? next : best));
}

function selectStableScoredCandidate(scored: ScoredLayoutCandidate[], previousKind?: string): ScoredLayoutCandidate {
  const best = selectBestScoredCandidate(scored);
  if (!previousKind || best.candidate.kind === previousKind) return best;
  const stable = scored.find((item) => item.candidate.kind === previousKind);
  if (!stable) return best;
  if (!isCleanStableScore(stable.score)) return best;
  if (!best.score.diagnostics.every((diagnostic) => diagnostic.type === "layout_switch" && diagnostic.severity === "warning")) return best;
  return stable;
}

function isCleanStableScore(score: CandidateScore): boolean {
  return score.diagnostics.length === 0;
}

function measureOverlayHeight(
  stage: StageIR,
  registry: ComponentRegistry,
  snapshot: Snapshot | undefined,
  overlayNodes: StageNode[],
  maxW = Math.max(1, stage.canvas.width - MARGIN * 2),
  availableH = stage.canvas.height,
): number {
  if (overlayNodes.length === 0) return 0;
  const maxH = Math.max(1, Math.min(Math.floor(stage.canvas.height * 0.45), availableH));
  const requested = measureOverlayStackHeight(registry, snapshot, overlayNodes, maxW, maxH);
  return clamp(Math.max(OVERLAY_H, requested), 1, maxH);
}

function overlayMinUsefulVerticalSize(
  stage: StageIR,
  registry: ComponentRegistry,
  snapshot: Snapshot | undefined,
  overlayNodes: StageNode[],
  maxW: number,
): number {
  if (overlayNodes.length === 0) return 1;
  const maxH = Math.max(1, Math.floor(stage.canvas.height * 0.45));
  return Math.max(OVERLAY_H, measureOverlayStackHeight(registry, snapshot, overlayNodes, maxW, maxH)) + 1;
}

function measureOverlayStackHeight(
  registry: ComponentRegistry,
  snapshot: Snapshot | undefined,
  overlayNodes: StageNode[],
  maxW: number,
  maxH: number,
): number {
  return overlayNodes.reduce((sum, node, index) => {
    const request = registry.get(node.component)?.measure?.(readNodeData(node, snapshot), { maxW, maxH });
    const height = request ? normalizeSizeRequest(request, { maxW, maxH }, true).preferredH : OVERLAY_H;
    return sum + height + (index > 0 ? GAP : 0);
  }, 0);
}

function buildLayoutProblemNode(node: StageNode, registry: ComponentRegistry, snapshot: Snapshot | undefined, contentArea: Rect): LayoutProblemNode {
  const component = registry.get(node.component);
  const hasMeasure = Boolean(component?.measure);
  return {
    node,
    componentId: node.component,
    consumes: component?.consumes,
    target: node.target,
    requested: toLegacySizeRequest(
      normalizeSizeRequest(
        hasMeasure
          ? component?.measure?.(readNodeData(node, snapshot), {
              maxW: Math.max(1, contentArea.w),
              maxH: Math.max(1, contentArea.h),
            })
          : undefined,
        { maxW: Math.max(1, contentArea.w), maxH: Math.max(1, contentArea.h) },
        hasMeasure,
      ),
    ),
    hasMeasure,
  };
}

function candidateKindFor(problem: LayoutProblem): string {
  if (problem.companionNodes.length > 0) return "subject-with-companion";
  const subjects = problem.contentNodes.filter((node) => node.layoutRole === "subject");
  const comparisons = problem.contentNodes.filter((node) => node.layoutRole === "comparison");
  if (subjects.length > 0 && comparisons.length > 0) return "comparison-row";
  if (problem.contentNodes.length > 1) return "multi-subject-grid";
  if (problem.contentNodes.length === 1) return "single-subject";
  return "overlay-bottom";
}

function shouldGenerateMultiSubjectAlternatives(problem: LayoutProblem): boolean {
  const subjects = problem.contentNodes.filter((node) => node.layoutRole === "subject");
  const comparisons = problem.contentNodes.filter((node) => node.layoutRole === "comparison");
  return subjects.length > 2 && comparisons.length === 0 && !hasTargetedRelations(problem);
}

function isSingleSubjectOnly(problem: LayoutProblem): boolean {
  return (
    problem.contentNodes.length === 1 &&
    problem.contentNodes[0].layoutRole === "subject" &&
    problem.companionNodes.length === 0
  );
}

function hasSubjectWithCompanion(problem: LayoutProblem): boolean {
  return problem.companionNodes.some((node) => node.target) && problem.contentNodes.some((node) => node.layoutRole === "subject");
}

function hasComparison(problem: LayoutProblem): boolean {
  return problem.contentNodes.some((node) => node.layoutRole === "subject") && problem.contentNodes.some((node) => node.layoutRole === "comparison");
}

function buildMainCandidate(problem: LayoutProblem, kind: string, reason: string, options: MainLayoutOptions = {}): LayoutCandidate {
  const rects: Record<string, Rect> = {};
  layoutMain(problem, rects, options);
  layoutOverlayNodes(problem, rects);
  return { kind, rects, reason };
}

function buildContentCandidate(
  problem: LayoutProblem,
  kind: string,
  reason: string,
  layoutContent: (problem: LayoutProblem, nodes: StageNode[], area: Rect, rects: Record<string, Rect>) => void,
): LayoutCandidate {
  const rects: Record<string, Rect> = {};
  const mainArea = layoutCompanions(problem, problem.companionNodes, problem.contentArea, rects);
  layoutContent(problem, problem.contentNodes, mainArea, rects);
  layoutOverlayNodes(problem, rects);
  return { kind, rects, reason };
}

function layoutMain(problem: LayoutProblem, rects: Record<string, Rect>, options: MainLayoutOptions): void {
  if (options.singleMode === "centered" && isSingleSubjectOnly(problem)) {
    const node = problem.contentNodes[0];
    rects[node.id] = centeredAspectRect(problem, node, problem.contentArea);
    return;
  }

  if (hasTargetedRelations(problem)) {
    layoutTargetGroups(problem, problem.contentArea, rects, options);
    return;
  }

  const mainArea = layoutCompanions(problem, problem.companionNodes, problem.contentArea, rects, options.companionPlacement ?? "left");
  layoutContentNodesWithFlow(problem, problem.contentNodes, mainArea, rects, options.comparisonFlow ?? "auto");
}

function layoutOverlayNodes(problem: LayoutProblem, rects: Record<string, Rect>): void {
  layoutRows(problem, problem.overlayNodes, problem.overlayArea, rects);
}

function layoutCompanions(
  problem: LayoutProblem,
  nodes: StageNode[],
  contentArea: Rect,
  rects: Record<string, Rect>,
  placement: CompanionPlacement = "left",
): Rect {
  if (nodes.length === 0) return contentArea;
  const flow = allocateCompanionFlow(problem, nodes, contentArea, placement);
  layoutGrid(problem, nodes, flow.companionArea, rects);
  return flow.mainArea;
}

function allocateCompanionFlow(
  problem: LayoutProblem,
  nodes: StageNode[],
  contentArea: Rect,
  placement: CompanionPlacement,
): { companionArea: Rect; mainArea: Rect } {
  const companionW = placement === "top" ? contentArea.w : companionExtent(problem, nodes, contentArea, "width");
  const companionH = placement === "top" ? companionExtent(problem, nodes, contentArea, "height") : contentArea.h;
  const companionRequest = normalizeSizeRequest({
    w: companionW,
    h: companionH,
    policyX: placement === "top" ? "expanding" : "fixed",
    policyY: placement === "top" ? "fixed" : "expanding",
  });
  const mainRequest = normalizeSizeRequest({
    w: Math.max(1, contentArea.w - (placement === "top" ? 0 : companionW + GAP)),
    h: Math.max(1, contentArea.h - (placement === "top" ? companionH + GAP : 0)),
    grow: 1,
    policyX: "expanding",
    policyY: "expanding",
  });
  const companion = leafBox("__companion", companionRequest);
  const main = leafBox("__main", mainRequest);
  const allocator =
    placement === "top"
      ? columnBox([companion, main], { gap: GAP })
      : placement === "right"
        ? rowBox([main, companion], { gap: GAP })
        : rowBox([companion, main], { gap: GAP });
  const allocated = allocator.allocate(contentArea).rects;
  return { companionArea: allocated.__companion, mainArea: allocated.__main };
}

function companionExtent(problem: LayoutProblem, nodes: StageNode[], area: Rect, axis: "width" | "height"): number {
  const measured = nodes
    .map((node) => problem.nodes.find((item) => item.node.id === node.id))
    .filter((item): item is LayoutProblemNode => Boolean(item?.hasMeasure))
    .map((item) => (axis === "width" ? item.requested.w : item.requested.h))
    .filter((value) => Number.isFinite(value) && value > 0);
  const available = axis === "width" ? area.w : area.h;
  const fallback = Math.floor(available * 0.3);
  const columns = selectGridColumns(problem, nodes, area);
  const rows = Math.ceil(nodes.length / columns);
  const trackCount = axis === "width" ? columns : rows;
  const preferred = measured.length > 0 ? Math.max(...measured) * trackCount + GAP * (trackCount - 1) : fallback;
  return clamp(preferred, 1, Math.max(1, available - GAP - 1));
}

function centeredAspectRect(problem: LayoutProblem, node: StageNode, area: Rect): Rect {
  const request = problem.nodes.find((item) => item.node.id === node.id)?.requested ?? DEFAULT_SIZE_REQUEST;
  const aspect = request.aspect && request.aspect > 0 ? request.aspect : request.w / request.h;
  if (!Number.isFinite(aspect) || aspect <= 0) return area;
  const areaAspect = area.w / area.h;
  const w = areaAspect > aspect ? area.h * aspect : area.w;
  const h = areaAspect > aspect ? area.h : area.w / aspect;
  return {
    x: area.x + (area.w - w) / 2,
    y: area.y + (area.h - h) / 2,
    w,
    h,
  };
}

function hasTargetedRelations(problem: LayoutProblem): boolean {
  return problem.nodes.some(
    (item) => Boolean(item.target) && (item.node.layoutRole === "companion" || item.node.layoutRole === "comparison"),
  );
}

function layoutTargetGroups(problem: LayoutProblem, area: Rect, rects: Record<string, Rect>, options: MainLayoutOptions = {}): void {
  const groups = buildTargetGroups(problem);
  if (groups.length === 0) {
    const mainArea = layoutCompanions(problem, problem.companionNodes, area, rects, options.companionPlacement ?? "left");
    layoutContentNodesWithFlow(problem, problem.contentNodes, mainArea, rects, options.comparisonFlow ?? "auto");
    return;
  }

  const areas = splitIntoGrid(groups.length, area);
  groups.forEach((group, index) => layoutTargetGroup(problem, group, areas[index], rects, options));
}

function buildTargetGroups(problem: LayoutProblem): TargetGroup[] {
  const subjects = problem.contentNodes.filter((node) => node.layoutRole === "subject");
  const groups = new Map<string, TargetGroup>();
  for (const subject of subjects) {
    groups.set(subject.id, { id: subject.id, subject, comparisons: [], companions: [], ungrouped: [] });
  }

  const groupedContentIds = new Set(subjects.map((node) => node.id));
  const groupedCompanionIds = new Set<string>();
  for (const comparison of problem.contentNodes.filter((node) => node.layoutRole === "comparison" && node.target && groups.has(node.target))) {
    groups.get(comparison.target!)?.comparisons.push(comparison);
    groupedContentIds.add(comparison.id);
  }
  for (const companion of problem.companionNodes.filter((node) => node.target && groups.has(node.target))) {
    groups.get(companion.target!)?.companions.push(companion);
    groupedCompanionIds.add(companion.id);
  }

  const result = Array.from(groups.values());
  const ungroupedContent = problem.contentNodes.filter((node) => !groupedContentIds.has(node.id));
  const ungroupedCompanions = problem.companionNodes.filter((node) => !groupedCompanionIds.has(node.id));
  for (const node of ungroupedContent) {
    result.push({
      id: node.id,
      comparisons: node.layoutRole === "comparison" ? [node] : [],
      companions: [],
      ungrouped: node.layoutRole === "comparison" ? [] : [node],
    });
  }
  for (const companion of ungroupedCompanions) {
    result.push({ id: companion.id, comparisons: [], companions: [companion], ungrouped: [] });
  }
  return result;
}

function layoutTargetGroup(problem: LayoutProblem, group: TargetGroup, area: Rect, rects: Record<string, Rect>, options: MainLayoutOptions): void {
  const mainNodes = [group.subject, ...group.comparisons, ...group.ungrouped].filter((node): node is StageNode => Boolean(node));
  if (group.companions.length === 0) {
    layoutContentNodesWithFlow(problem, mainNodes, area, rects, options.comparisonFlow ?? "auto");
    return;
  }

  if (mainNodes.length === 0) {
    layoutGrid(problem, group.companions, area, rects);
    return;
  }

  const mainArea = layoutCompanions(problem, group.companions, area, rects, options.companionPlacement ?? "left");
  layoutContentNodesWithFlow(problem, mainNodes, mainArea, rects, options.comparisonFlow ?? "auto");
}

function layoutContentNodes(problem: LayoutProblem, nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  layoutContentNodesWithFlow(problem, nodes, area, rects, "auto");
}

function layoutContentNodesWithFlow(problem: LayoutProblem, nodes: StageNode[], area: Rect, rects: Record<string, Rect>, flow: ComparisonFlow): void {
  if (nodes.length === 0) return;
  if (nodes.length === 1) {
    Object.assign(rects, leafForNode(problem, nodes[0], area).allocate(area).rects);
    return;
  }

  const subjects = nodes.filter((node) => node.layoutRole === "subject");
  const comparisons = nodes.filter((node) => node.layoutRole === "comparison");
  if (subjects.length > 0 && comparisons.length > 0) {
    const ordered = [...subjects, ...comparisons, ...nodes.filter((node) => node.layoutRole !== "subject" && node.layoutRole !== "comparison")];
    if (flow === "column") {
      layoutRows(problem, ordered, area, rects);
      return;
    }
    layoutColumns(problem, ordered, area, rects);
    return;
  }

  layoutGrid(problem, nodes, area, rects);
}

function layoutColumns(problem: LayoutProblem, nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  Object.assign(rects, rowBox(nodes.map((node) => leafForNode(problem, node, area)), { gap: GAP }).allocate(area).rects);
}

function layoutRows(problem: LayoutProblem, nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  Object.assign(rects, columnBox(nodes.map((node) => leafForNode(problem, node, area)), { gap: GAP }).allocate(area).rects);
}

function layoutGrid(problem: LayoutProblem, nodes: StageNode[], area: Rect, rects: Record<string, Rect>): void {
  if (nodes.length === 0) return;
  const leaves = nodes.map((node) => leafForNode(problem, node, area));
  const columns = selectGridColumns(problem, nodes, area);
  Object.assign(rects, gridBox(leaves, { columns, gap: GAP }).allocate(area).rects);
}

function leafForNode(problem: LayoutProblem, node: StageNode, area: Rect) {
  const item = problem.nodes.find((candidate) => candidate.node.id === node.id);
  const request =
    item && !item.hasMeasure
      ? { ...item.requested, grow: Math.max(item.requested.grow ?? 0, 1), policyX: "expanding" as const, policyY: "expanding" as const }
      : item?.requested ?? DEFAULT_SIZE_REQUEST;
  return leafBox(
    node.id,
    normalizeSizeRequest(request, { maxW: Math.max(1, area.w), maxH: Math.max(1, area.h) }, item?.hasMeasure ?? false),
  );
}

function selectGridColumns(problem: LayoutProblem, nodes: StageNode[], area: Rect): number {
  if (nodes.length <= 1) return 1;
  const sqrtColumns = Math.ceil(Math.sqrt(nodes.length));
  const candidates = new Set<number>([sqrtColumns]);
  for (let columns = 1; columns <= Math.min(nodes.length, 4); columns++) {
    candidates.add(columns);
  }
  return [...candidates]
    .map((columns) => ({ columns, score: scoreGridColumns(problem, nodes, area, columns, sqrtColumns) }))
    .reduce((best, next) => (next.score < best.score ? next : best)).columns;
}

function scoreGridColumns(problem: LayoutProblem, nodes: StageNode[], area: Rect, columns: number, sqrtColumns: number): number {
  const allocated = gridBox(nodes.map((node) => leafForNode(problem, node, area)), { columns, gap: GAP }).allocate(area);
  const measure = nodes.reduce((sum, node) => {
    const item = problem.nodes.find((candidate) => candidate.node.id === node.id);
    const rect = allocated.rects[node.id];
    if (!item || !rect) return sum;
    return sum + measurePenalty(item.requested, rect);
  }, 0);
  return measure + allocated.diagnostics.length * 10 + Math.abs(columns - sqrtColumns) * 0.001;
}

function splitIntoGrid(count: number, area: Rect): Rect[] {
  if (count === 0) return [];
  const { columns, rows } = gridShape(count);
  const cellW = Math.max(1, (area.w - GAP * (columns - 1)) / columns);
  const cellH = Math.max(1, (area.h - GAP * (rows - 1)) / rows);
  return Array.from({ length: count }, (_, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    return {
      x: area.x + col * (cellW + GAP),
      y: area.y + row * (cellH + GAP),
      w: cellW,
      h: cellH,
    };
  });
}

function gridShape(count: number): { columns: number; rows: number } {
  const columns = Math.ceil(Math.sqrt(count));
  return { columns, rows: Math.ceil(count / columns) };
}

function placeAnchoredNodes(
  problem: LayoutProblem,
  registry: ComponentRegistry,
  baseRects: Record<string, Rect>,
  snapshot: Snapshot | undefined,
  diagnostics: Diagnostic[],
  previousDirections: Record<string, AnchorDirection> = {},
): AnchoredPlacementResult {
  const rects: Record<string, Rect> = { ...baseRects };
  const directions: Record<string, AnchorDirection> = {};
  let penalty = 0;
  for (const node of orderedAnchoredNodes(problem.anchoredNodes)) {
    const placed = placeAnchoredNode(node, problem.stage, registry, rects, snapshot, diagnostics, previousDirections[node.id]);
    rects[node.id] = placed.rect;
    directions[node.id] = placed.direction;
    penalty += placed.score;
  }
  return { rects, directions, penalty };
}

function orderedAnchoredNodes(nodes: StageNode[]): StageNode[] {
  return [...nodes].sort((left, right) => {
    if (left.layoutRole !== right.layoutRole) return left.layoutRole === "indicator" ? -1 : 1;
    return left.id.localeCompare(right.id);
  });
}

function placeAnchoredNode(
  node: StageNode,
  stage: StageIR,
  registry: ComponentRegistry,
  rects: Record<string, Rect>,
  snapshot: Snapshot | undefined,
  diagnostics: Diagnostic[],
  previousDirection?: AnchorDirection,
): AnchoredPlacement {
  const size = anchoredNodeSize(node, stage, registry, snapshot);
  if (!node.anchorTo) {
    diagnostics.push({
      type: "anchor_missing",
      severity: "warning",
      elements: [node.id],
      suggestions: ["为 indicator/annotation 指定 anchorTo，或改用 overlay/companion 角色"],
    });
    return { rect: fallbackAnchoredRect(stage, size), direction: "fallback", score: 1 };
  }
  const target = stage.nodes.find((candidate) => candidate.id === node.anchorTo?.node);
  const targetRect = rects[node.anchorTo.node];
  const targetComponent = target ? registry.get(target.component) : undefined;
  if (!target || !targetRect || !targetComponent) {
    diagnostics.push({
      type: "anchor_missing",
      severity: "warning",
      elements: [node.id, node.anchorTo.node],
      suggestions: ["确认 indicator/annotation 的 target 指向已存在组件"],
    });
    return { rect: fallbackAnchoredRect(stage, size), direction: "fallback", score: 1 };
  }

  const targetData = readNodeData(target, snapshot);
  const dynamicAnchor = node.anchorTo.anchor === "default" ? scalarAnchor(node, snapshot) : node.anchorTo.anchor;
  const targetSpace = stage.spaces.find((space) => space.id === target.space);
  const anchor = targetComponent.anchors(targetData, targetRect, targetSpace, target.style).find((item) => item.name === dynamicAnchor);
  if (!anchor) {
    diagnostics.push({
      type: "anchor_missing",
      severity: "warning",
      elements: [node.id, target.id],
      suggestions: [`确认目标组件暴露 '${dynamicAnchor}' 锚点`],
    });
    return placeAtPoint({ x: targetRect.x + targetRect.w / 2, y: targetRect.y + targetRect.h / 2 }, size, stage, rects, previousDirection);
  }

  return placeAtPoint(anchor.point, size, stage, rects, previousDirection);
}

function diagnoseLayoutSwitch(problem: LayoutProblem, candidateKind: string, elements: string[], diagnostics: Diagnostic[]): number {
  if (!problem.previous || problem.previous.candidateKind === candidateKind) return 0;
  diagnostics.push({
    type: "layout_switch",
    severity: "warning",
    elements,
    suggestions: ["保持相邻快照的宏观布局类型稳定", "将布局角色变化拆到明确的 beat 边界"],
  });
  return 1;
}

function diagnoseComparison(problem: LayoutProblem, rects: Record<string, Rect>, diagnostics: Diagnostic[]): number {
  return comparisonGroups(problem).reduce((penalty, group) => penalty + diagnoseComparisonGroup(problem, group, rects, diagnostics), 0);
}

function diagnoseComparisonGroup(
  problem: LayoutProblem,
  group: LayoutProblemNode[],
  rects: Record<string, Rect>,
  diagnostics: Diagnostic[],
): number {
  const subjects = group.filter((item) => item.node.layoutRole === "subject");
  const comparisons = group.filter((item) => item.node.layoutRole === "comparison");
  if (subjects.length === 0 || comparisons.length === 0) return 0;

  let penalty = 0;
  const elements = group.map((item) => item.node.id);
  if (comparisons.length > COMPARISON_MAX_COMPARISONS) {
    const excessComparisons = comparisons.slice(COMPARISON_MAX_COMPARISONS);
    penalty += excessComparisons.length;
    diagnostics.push({
      type: "comparison_too_many",
      severity: "warning",
      elements: excessComparisons.map((item) => item.node.id),
      suggestions: ["将 comparison 组拆成多个 beat", "保留最关键的 2-3 个对象同屏比较"],
    });
  }

  const consumesSignatures = new Set(group.map((item) => item.consumes ?? `missing:${item.componentId}`));
  if (consumesSignatures.size > 1) {
    penalty += consumesSignatures.size - 1;
    diagnostics.push({
      type: "comparison_channel_incompatible",
      severity: "warning",
      elements,
      suggestions: ["统一 comparison 组内组件的数据类型", "将不同数据通道拆成 companion 或后续 beat"],
    });
  }

  const spaceSignatures = new Set(group.map((item) => spaceSignature(problem.stage, item.node.space)));
  if (spaceSignatures.size > 1) {
    penalty += spaceSignatures.size - 1;
    diagnostics.push({
      type: "comparison_space_mismatch",
      severity: "warning",
      elements,
      suggestions: ["统一 comparison 对象的 space adapter/config", "将不同坐标系的对象拆到后续 beat"],
    });
  }

  return penalty + diagnoseComparisonSizeAsymmetry(group, rects, diagnostics);
}

function comparisonGroups(problem: LayoutProblem): LayoutProblemNode[][] {
  const comparisons = problem.nodes.filter((item) => item.node.layoutRole === "comparison");
  const targetedComparisons = comparisons.filter((item) => item.target);
  if (targetedComparisons.length === 0) return [comparisonItems(problem)];

  const subjectsById = new Map(problem.nodes.filter((item) => item.node.layoutRole === "subject").map((item) => [item.node.id, item]));
  const groups = new Map<string, LayoutProblemNode[]>();
  for (const comparison of targetedComparisons) {
    const target = comparison.target!;
    const group = groups.get(target) ?? [];
    if (group.length === 0) {
      const subject = subjectsById.get(target);
      if (subject) group.push(subject);
      groups.set(target, group);
    }
    group.push(comparison);
  }

  const ungroupedComparisons = comparisons.filter((item) => !item.target);
  if (ungroupedComparisons.length > 0) {
    const groupedSubjectIds = new Set(groups.keys());
    const subjectItems = Array.from(subjectsById.entries())
      .filter(([id]) => !groupedSubjectIds.has(id))
      .map(([, item]) => item);
    groups.set("ungrouped", [...subjectItems, ...ungroupedComparisons]);
  }
  return Array.from(groups.values());
}

function comparisonItems(problem: LayoutProblem): LayoutProblemNode[] {
  const comparisonIds = new Set(
    problem.contentNodes.filter((node) => node.layoutRole === "subject" || node.layoutRole === "comparison").map((node) => node.id),
  );
  return problem.nodes.filter((item) => comparisonIds.has(item.node.id));
}

function diagnoseComparisonSizeAsymmetry(
  group: LayoutProblemNode[],
  rects: Record<string, Rect>,
  diagnostics: Diagnostic[],
): number {
  const measured = group.filter((item) => item.hasMeasure);
  if (measured.length < 2) return 0;

  const requestedAreas = measured.map((item) => item.requested.w * item.requested.h).filter((area) => Number.isFinite(area) && area > 0);
  const requestedAspects = measured
    .map((item) => (item.requested.aspect && item.requested.aspect > 0 ? item.requested.aspect : item.requested.w / item.requested.h))
    .filter((aspect) => Number.isFinite(aspect) && aspect > 0);
  const assignedAreas = measured
    .map((item) => rects[item.node.id])
    .filter((rect): rect is Rect => Boolean(rect))
    .map((rect) => rect.w * rect.h)
    .filter((area) => Number.isFinite(area) && area > 0);
  const areaRatio = Math.max(ratio(requestedAreas), ratio(assignedAreas));
  const aspectRatio = ratio(requestedAspects);
  if (areaRatio <= COMPARISON_AREA_RATIO_LIMIT && aspectRatio <= COMPARISON_ASPECT_RATIO_LIMIT) return 0;

  diagnostics.push({
    type: "comparison_size_asymmetry",
    severity: "warning",
    elements: measured.map((item) => item.node.id),
    suggestions: ["统一 comparison 组件的尺寸需求或比例", "将尺寸差异过大的对象拆到后续 beat"],
  });
  return Math.max(areaRatio - 1, aspectRatio - 1);
}

function diagnoseMultiSubject(problem: LayoutProblem, diagnostics: Diagnostic[]): number {
  const subjectIds = new Set(problem.contentNodes.filter((node) => node.layoutRole === "subject").map((node) => node.id));
  const hasComparison = problem.contentNodes.some((node) => node.layoutRole === "comparison");
  const subjects = problem.nodes.filter((item) => subjectIds.has(item.node.id));
  if (subjects.length <= 2 || hasComparison) return 0;

  const subjectElements = subjects.map((item) => item.node.id);
  const consumesSignatures = new Set(subjects.map((item) => item.consumes ?? `missing:${item.componentId}`));
  const spaceSignatures = new Set(subjects.map((item) => spaceSignature(problem.stage, item.node.space)));
  const compatible = consumesSignatures.size === 1 && spaceSignatures.size === 1;
  diagnostics.push({
    type: "too_many_subjects",
    severity: "warning",
    elements: subjectElements,
    suggestions: compatible
      ? ["这些 subject 可改为 subject + comparison 组，或拆成多个 beat"]
      : ["将不同数据类型或坐标系的 subject 拆成多个 beat"],
  });
  return subjects.length - 2;
}

function diagnoseMeasure(problem: LayoutProblem, rects: Record<string, Rect>, diagnostics: Diagnostic[]): number {
  let penalty = 0;
  for (const item of problem.nodes) {
    const rect = rects[item.node.id];
    if (!rect || !item.hasMeasure) continue;
    const requested = item.requested;
    penalty += measurePenalty(requested, rect);
    if (requested.w <= rect.w && requested.h <= rect.h) continue;
    diagnostics.push({
      type: "too_dense",
      severity: "warning",
      elements: [item.node.id],
      suggestions: ["减少同屏元素数量", "将该组件拆到单独 beat 或增大画布"],
    });
  }
  return penalty;
}

function hasUnusableDensity(problem: LayoutProblem, rects: Record<string, Rect>): boolean {
  return problem.nodes.some((item) => {
    if (!item.hasMeasure || item.node.layoutRole === "overlay") return false;
    const rect = rects[item.node.id];
    if (!rect) return false;
    return measurePenalty(item.requested, rect) * SCORE_WEIGHTS.measure >= UNUSABLE_SCORE_THRESHOLD;
  });
}

function diagnoseOverlaps(stage: StageIR, rects: Record<string, Rect>, diagnostics: Diagnostic[]): number {
  let penalty = 0;
  const nodes = stage.nodes.filter((node) => node.layoutRole !== "indicator" && node.layoutRole !== "annotation");
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = rects[nodes[i].id];
      const b = rects[nodes[j].id];
      if (!a || !b) continue;
      const overlap = overlapArea(a, b);
      const minArea = Math.min(a.w * a.h, b.w * b.h);
      if (minArea <= 0) continue;
      const overlapRatio = overlap / minArea;
      penalty += overlapRatio;
      if (overlapRatio <= 0.3) continue;
      diagnostics.push({
        type: "overlap",
        severity: "warning",
        elements: [nodes[i].id, nodes[j].id],
        suggestions: ["减少同屏元素数量", "使用 comparison/companion 角色或拆分 beat"],
      });
    }
  }
  return penalty;
}

function diagnoseOutOfCanvas(stage: StageIR, rects: Record<string, Rect>, diagnostics: Diagnostic[]): number {
  let penalty = 0;
  for (const [id, rect] of Object.entries(rects)) {
    penalty += overflowPenalty(stage, rect);
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > stage.canvas.width || rect.y + rect.h > stage.canvas.height) {
      diagnostics.push({
        type: "out_of_canvas",
        severity: "error",
        elements: [id],
        suggestions: ["减少同屏元素数量", "将注释或指针拆到后续 beat 展示"],
      });
    }
  }
  return penalty;
}

function measurePenalty(requested: SizeRequest, rect: Rect): number {
  const widthDeficit = requested.w > 0 ? Math.max(0, requested.w - rect.w) / requested.w : 0;
  const heightDeficit = requested.h > 0 ? Math.max(0, requested.h - rect.h) / requested.h : 0;
  const aspectPenalty = requested.aspect && rect.h > 0 ? Math.abs(rect.w / rect.h - requested.aspect) / requested.aspect : 0;
  return widthDeficit + heightDeficit + aspectPenalty;
}

function overflowPenalty(stage: StageIR, rect: Rect): number {
  const overflowLeft = Math.max(0, -rect.x);
  const overflowTop = Math.max(0, -rect.y);
  const overflowRight = Math.max(0, rect.x + rect.w - stage.canvas.width);
  const overflowBottom = Math.max(0, rect.y + rect.h - stage.canvas.height);
  return (
    (overflowLeft + overflowRight) / Math.max(1, stage.canvas.width) +
    (overflowTop + overflowBottom) / Math.max(1, stage.canvas.height)
  );
}

function spaceSignature(stage: StageIR, spaceId: string): string {
  const space = stage.spaces.find((candidate) => candidate.id === spaceId);
  if (!space) return `missing:${spaceId}`;
  return `${space.adapter}:${stableSerialize(space.config ?? {})}`;
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableSerialize(item)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function ratio(values: number[]): number {
  if (values.length < 2) return 1;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min > 0 ? max / min : 1;
}

function positiveFinite(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function innerAxis(canvasSize: number, minUsefulSize = 1): { start: number; size: number } {
  const preferredSize = canvasSize - MARGIN * 2;
  if (preferredSize >= minUsefulSize) return { start: MARGIN, size: preferredSize };
  return { start: 0, size: Math.max(1, canvasSize) };
}

function overlapArea(a: Rect, b: Rect): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

function placeAtPoint(
  point: { x: number; y: number },
  size: { w: number; h: number },
  stage: StageIR,
  occupiedRects: Record<string, Rect> = {},
  preferredDirection?: AnchorDirection,
): AnchoredPlacement {
  const candidates = anchoredCandidates(point, size).map((candidate) => {
    const rect = clampRectToCanvas(candidate.rect, stage);
    return {
      rect,
      direction: candidate.direction,
      score: scoreAnchoredRect(stage, candidate.rect, rect, occupiedRects, point, candidate.direction, preferredDirection),
    };
  });
  return candidates.reduce((best, next) => {
    if (next.score < best.score) return next;
    if (next.score === best.score && preferredDirection && next.direction === preferredDirection && best.direction !== preferredDirection) return next;
    return best;
  });
}

function anchoredCandidates(point: { x: number; y: number }, size: { w: number; h: number }): Array<{ direction: AnchorDirection; rect: Rect }> {
  const stepX = size.w + ANCHOR_GAP;
  const stepY = size.h + ANCHOR_GAP;
  return [
    { direction: "top", rect: { x: point.x - size.w / 2, y: point.y - stepY, w: size.w, h: size.h } },
    { direction: "right", rect: { x: point.x + ANCHOR_GAP, y: point.y - size.h / 2, w: size.w, h: size.h } },
    { direction: "bottom", rect: { x: point.x - size.w / 2, y: point.y + ANCHOR_GAP, w: size.w, h: size.h } },
    { direction: "left", rect: { x: point.x - stepX, y: point.y - size.h / 2, w: size.w, h: size.h } },
    { direction: "far-top", rect: { x: point.x - size.w / 2, y: point.y - stepY * 2, w: size.w, h: size.h } },
    { direction: "far-right", rect: { x: point.x + ANCHOR_GAP + stepX, y: point.y - size.h / 2, w: size.w, h: size.h } },
    { direction: "far-bottom", rect: { x: point.x - size.w / 2, y: point.y + ANCHOR_GAP + stepY, w: size.w, h: size.h } },
    { direction: "far-left", rect: { x: point.x - stepX * 2, y: point.y - size.h / 2, w: size.w, h: size.h } },
  ];
}

function scoreAnchoredRect(
  stage: StageIR,
  rawRect: Rect,
  rect: Rect,
  occupiedRects: Record<string, Rect>,
  anchor: { x: number; y: number },
  direction: AnchorDirection,
  preferredDirection?: AnchorDirection,
): number {
  const area = Math.max(1, rect.w * rect.h);
  const overlapPenalty = Object.values(occupiedRects).reduce((sum, occupied) => sum + overlapArea(rect, occupied) / area, 0);
  const centerX = rect.x + rect.w / 2;
  const centerY = rect.y + rect.h / 2;
  const distancePenalty = Math.hypot(centerX - anchor.x, centerY - anchor.y) / Math.max(1, stage.canvas.width, stage.canvas.height);
  const stickyBonus = preferredDirection && direction === preferredDirection ? 0.25 : 0;
  return Math.max(0, 1000 * overflowPenalty(stage, rawRect) + 120 * overlapPenalty + distancePenalty - stickyBonus);
}

function clampRectToCanvas(rect: Rect, stage: StageIR): Rect {
  return {
    ...rect,
    x: clampRectAxis(rect.x, rect.w, stage.canvas.width),
    y: clampRectAxis(rect.y, rect.h, stage.canvas.height),
  };
}

function fallbackAnchoredRect(stage: StageIR, size: { w: number; h: number } = POINTER): Rect {
  return clampRectToCanvas({
    x: stage.canvas.width - MARGIN - size.w,
    y: MARGIN,
    w: size.w,
    h: size.h,
  }, stage);
}

function anchoredNodeSize(node: StageNode, stage: StageIR, registry: ComponentRegistry, snapshot: Snapshot | undefined): { w: number; h: number } {
  const maxW = Math.max(1, stage.canvas.width - MARGIN * 2);
  const maxH = Math.max(1, stage.canvas.height - MARGIN * 2);
  const request = registry.get(node.component)?.measure?.(readNodeData(node, snapshot), { maxW, maxH });
  const normalized = normalizeSizeRequest(
    request ?? { w: POINTER.w, h: POINTER.h, policyX: "fixed", policyY: "fixed" },
    { maxW, maxH },
    Boolean(request),
  );
  return {
    w: clamp(normalized.preferredW, 1, maxW),
    h: clamp(normalized.preferredH, 1, maxH),
  };
}

function clampRectAxis(value: number, size: number, canvasSize: number): number {
  if (size >= canvasSize) return 0;
  const preferredMin = MARGIN;
  const preferredMax = canvasSize - MARGIN - size;
  if (preferredMax >= preferredMin) return clamp(value, preferredMin, preferredMax);
  return clamp(value, 0, canvasSize - size);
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
