/**
 * Onda 端口契约 —— 所有跨模块类型的单一来源。
 * 对应 ARCHITECTURE.md §二。改这里需要同步相关模块。
 * 标注：✅ 已实现 / 🟡 部分实现 / 🔶 未实现或 dormant。
 *
 * 约束：
 * - 本文件只定义跨模块边界；解释器内部读写流 `RWOp` 仍属于 @onda/interpreter 内部类型。
 * - 外部模块应消费 `SnapshotLog`，不要直接依赖低层 instrumentation 事件。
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
  /** 🔶 Dormant: 当前 trace/emit 管线尚未消费数据级断言。 */
  assertions?: DataAssertion[];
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
  /** 🔶 Unimplemented: 当前 trace 管线接受该值，但行为等同 on_write。 */
  | "on_external_loop"
  /** 🔶 Unimplemented: 当前 trace 管线接受该值，但行为等同 on_write。 */
  | "on_event"
  /** 🔶 Unimplemented: 当前 trace 管线接受该值，但行为等同 on_write。 */
  | "adaptive";

export interface SamplingSpec {
  /**
   * ✅ 当前有独立行为：on_write、every_nth。
   * 🔶 当前仅保留类型入口：on_external_loop、on_event、adaptive。
   */
  strategy: SamplingStrategy;
  targets?: string[];
  n?: number;
  debounce_ms?: number;
}

export interface DataAssertion {
  check: string;
  on: "every_step" | "after_step";
  severity?: "error" | "warning";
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
  /** ✅ pixel/cartesian2d 已使用；🔶 geometry2d 仅为远期契约。 */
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

// ───────────────────────── 2.6 SpaceAdapter 🔶 dormant ─────────────────────────
/**
 * Dormant / experimental contract.
 *
 * 当前没有实现类，也没有 layout/components/renderer 调用者；cartesian2d 投影目前由
 * SpaceNode.config + components/space.ts helper 完成。未来落地 SpaceAdapter 前应重新审阅
 * measure/frame/anchor 语义，不把当前接口视为冻结 API。
 */
export interface SpaceAdapter {
  measure(content: StageNode[], constraint: SizeConstraint): SizeRequest;
  frame(rect: Rect, content: StageNode[]): void;
  anchor(ref: string): Point;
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
    /** 🔶 dormant: reserved for anchors that resolve but are placed too far; currently no producer. */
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
    /** 🔶 R3 planned: grid cells are smaller than component requests; currently no producer. */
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
export interface Frame {
  /** 帧序号 */
  index: number;
  /** 该帧每个 node 的可绘制图元 */
  drawables: Record<string, Drawable>;
}

export interface RenderResult {
  frameCount: number;
  durationMs: number;
  lottie?: object;
  pngSequence?: Uint8Array[];
  keyframeParams?: object;
}

// ───────────────────────── 2.8b RenderBackend 🔶 dormant ─────────────────────────
/**
 * Dormant renderer abstraction.
 *
 * 当前 renderer 使用 `renderLottie()` / `renderPngFrames()` 这类直接函数，没有 RenderBackend
 * 实现类或调用者。该接口保留为未来后端抽象占位，不是当前已落地架构。
 */
export interface RenderBackend {
  id: "lottie" | "canvas";
  emit(frames: Frame[], stage: StageIR, layout: LayoutResult | LayoutResult[]): RenderResult;
}

// ───────────────────────── 2.9 GeometrySpec 🔶 dormant ─────────────────────────
/**
 * Dormant / experimental contract.
 *
 * Geometry engine is not implemented in the current repo. This shape is a placeholder for future
 * geometry-to-layout integration, not a stable producer/consumer contract.
 */
export interface GeometrySpec {
  points: Record<string, Point>;
  shapes: GeoShape[];
  anchors: Record<string, string>;
  freeParams: string[];
}

export interface GeoShape {
  kind: "segment" | "circle" | "polygon" | "vector";
  refs: string[];
}
