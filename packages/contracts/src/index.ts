/**
 * Onda 稳定端口契约 —— 已有跨模块 producer/consumer 的单一来源。
 * 对应 ARCHITECTURE.md §二。改这里需要同步相关模块。
 * 约束：
 * - 本文件只定义跨模块边界；解释器内部读写流 `RWOp` 仍属于 @onda/interpreter 内部类型。
 * - 外部模块应消费 `SnapshotLog`，不要直接依赖低层 instrumentation 事件。
 * - 尚无 producer/consumer 的草案只能从 `@onda/contracts/experimental` 导入。
 */

// ───────────────────────── 基础几何 ─────────────────────────
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface SizeConstraint {
  maxW: number;
  maxH: number;
}
export type LayoutSizePolicy = "fixed" | "minimum" | "preferred" | "expanding";

export interface SizeRequest {
  w: number;
  h: number;
  /** 伸展优先级，越大越先吃掉富余空间 */
  grow?: number;
  /** 固有宽高比 w/h，留空表示可自由拉伸 */
  aspect?: number;
  /** 最小可用宽度；缺省由 layout 按兼容规则标准化。 */
  minW?: number;
  /** 最小可用高度；缺省由 layout 按兼容规则标准化。 */
  minH?: number;
  /** 最大有用宽度；缺省表示无有限上限。 */
  maxW?: number;
  /** 最大有用高度；缺省表示无有限上限。 */
  maxH?: number;
  policyX?: LayoutSizePolicy;
  policyY?: LayoutSizePolicy;
}

// ───────────────────────── 2.1 WatchConfig ✅ ─────────────────────────
export interface WatchConfig {
  variables: Record<string, VarBinding>;
  sampling: SamplingSpec;
  scope?: { entry?: string };
  /** Legacy input compatibility; versioned WatchConfigV1 will exclude assertions. */
  assertions?: DataAssertion[];
}

interface DataAssertion {
  check: string;
  on: "every_step" | "after_step";
  severity?: "error" | "warning";
}

export interface VarBinding {
  component: string;
  identity?: "by_value" | "by_index";
  into?: string;
  x?: string;
  y?: string;
  label?: string;
  highlight_on?: string;
}

export type SamplingStrategy =
  | "on_write"
  | "every_nth"
  /** Legacy-only input; V1 must return an unsupported diagnostic. */
  | "on_external_loop"
  /** Legacy-only input; V1 must return an unsupported diagnostic. */
  | "on_event"
  /** Legacy-only input; V1 must return an unsupported diagnostic. */
  | "adaptive";

export interface SamplingSpec {
  strategy: SamplingStrategy;
  targets?: string[];
  n?: number;
  /** Legacy-only input; not part of the future SamplingSpecV1. */
  debounce_ms?: number;
}

// ───────────────────────── 2.2 SnapshotLog ✅ ─────────────────────────
export type SnapshotLog = Snapshot[];

export interface Snapshot {
  step: number;
  line: number;
  scope: string;
  cells: Record<string, Cell[]>;
  scalars: Record<string, number>;
  points?: Record<string, Point[]>;
  events: VizEvent[];
}

export interface Cell {
  id: string;
  v: number | string;
  flags?: Record<string, unknown>;
}

export interface VizEvent {
  type: string;
  cells?: string[];
  payload?: Record<string, unknown>;
}

// ───────────────────────── 2.3 Manifest ✅ ─────────────────────────
export interface Manifest {
  beat?: number;
  spaces?: SpaceNode[];
  items: ManifestItem[];
  script?: ScriptStep[];
  emphasis?: string;
  canvas?: { width: number; height: number; background?: string };
}

export interface ManifestItem {
  id: string;
  kind: string;
  role: Role;
  space?: string;
  target?: string;
  bind?: string;
  style?: Record<string, unknown>;
}

export type Role =
  | "subject"
  | { companion: string }
  | { comparison: string }
  | { annotation: string }
  | { indicator: string }
  | "overlay";

export type Verb =
  | "appear"
  | "disappear"
  | "move"
  | "morph"
  | "highlight"
  | "wait"
  | "say"
  | "focus";

export interface ScriptStep {
  at?: number;
  on?: string; // 🔶 v0.2
  do: Action[];
}

export interface Action {
  verb: Verb;
  target?: string;
  duration?: number | "auto";
  args?: Record<string, unknown>;
}

// ───────────────────────── 2.4 StageIR ✅ ─────────────────────────
export interface StageIR {
  canvas: { width: number; height: number; background: string };
  clock?: { durationBeats: number };
  spaces: SpaceNode[];
  nodes: StageNode[];
  timeline: TimelineEntry[];
}

export interface SpaceNode {
  id: string;
  /** geometry2d remains legacy input compatibility until ManifestV1 is introduced. */
  adapter: "pixel" | "cartesian2d" | "geometry2d";
  config?: Record<string, unknown>;
}

export type LayoutRole =
  | "subject"
  | "companion"
  | "comparison"
  | "annotation"
  | "indicator"
  | "overlay";

export interface StageNode {
  id: string;
  component: string;
  space: string;
  channel?: string;
  layoutRole: LayoutRole;
  /** Role relationship target for companion/comparison nodes. */
  target?: string;
  anchorTo?: { node: string; anchor: string };
  style: Record<string, unknown>;
}

export interface TimelineEntry {
  beatStart: number;
  trigger: { kind: "at"; beat: number } | { kind: "on"; event: string };
  actions: Action[];
}

// ───────────────────────── 2.5 ComponentDefinition ✅ ─────────────────────────
export interface ComponentDefinition {
  id: string;
  consumes: string;
  defaultStyle: Record<string, unknown>;
  verbs: Verb[];
  anchors(data: unknown, rect: Rect, space?: SpaceNode, style?: Record<string, unknown>): Anchor[];
  render(data: unknown, style: Record<string, unknown>, rect: Rect, space?: SpaceNode): Drawable;
  measure?(data: unknown, constraint: SizeConstraint): SizeRequest;
}

export interface Anchor {
  name: string;
  point: Point;
}

export interface Drawable {
  ops: DrawOp[];
  bbox: Rect;
}

export type DrawOp =
  | { op: "rect"; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; cellId?: string }
  | { op: "line"; x1: number; y1: number; x2: number; y2: number; stroke?: string }
  | {
      op: "text";
      x: number;
      y: number;
      text: string;
      size?: number;
      fill?: string;
      cellId?: string;
      align?: "left" | "center" | "right";
      baseline?: "top" | "middle" | "bottom";
    }
  | { op: "path"; d: string; stroke?: string; fill?: string };

export interface ComponentRegistry {
  get(id: string): ComponentDefinition | undefined;
  all(): ComponentDefinition[];
}

// ───────────────────────── 2.7 LayoutResult ✅ ─────────────────────────
export interface LayoutResult {
  pass: boolean;
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}

export interface Diagnostic {
  type:
    | "overlap"
    | "out_of_canvas"
    /** Legacy surface only; no current producer. */
    | "annotation_far"
    | "too_dense"
    | "font_too_small"
    /** ✅ R3 layout solver: comparison nodes use incompatible spaces. */
    | "comparison_space_mismatch"
    /** ✅ R3 layout solver: comparison nodes consume incompatible artifact types/channels. */
    | "comparison_channel_incompatible"
    /** ✅ R3 layout solver: too many same-scene comparison nodes. */
    | "comparison_too_many"
    /** ✅ R3 layout solver: comparison nodes request incompatible sizes/aspects. */
    | "comparison_size_asymmetry"
    /** Legacy surface only; no current producer. */
    | "grid_cell_too_small"
    /** ✅ R3 layout solver: too many subject nodes for one scene. */
    | "too_many_subjects"
    /** ✅ R3 layout solver: adjacent frames require macro-layout switch. */
    | "layout_switch"
    /** ✅ R3 layout solver: anchored node target/anchor is missing. */
    | "anchor_missing";
  severity: "error" | "warning";
  elements: string[];
  suggestions: string[];
}

// ───────────────────────── 2.8 RenderResult ✅ ─────────────────────────
export interface RenderResult {
  frameCount: number;
  durationMs: number;
  lottie?: object;
  /** Legacy surface only; no current producer. */
  pngSequence?: Uint8Array[];
  keyframeParams?: object;
}
