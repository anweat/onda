/**
 * Unstable contract drafts without a complete production producer/consumer path.
 *
 * These exports may change or disappear without a stable-API deprecation cycle.
 * Stable consumers must import from `@onda/contracts` instead.
 */
import type {
  Drawable,
  LayoutResult,
  Point,
  Rect,
  RenderResult,
  SizeConstraint,
  SizeRequest,
  StageIR,
  StageNode,
} from "./index.js";

export interface DataAssertion {
  check: string;
  on: "every_step" | "after_step";
  severity?: "error" | "warning";
}

export interface Geometry2dSpaceNode {
  id: string;
  adapter: "geometry2d";
  config?: Record<string, unknown>;
}

export type DormantDiagnosticType = "annotation_far" | "grid_cell_too_small";

export interface ExperimentalRenderResult extends RenderResult {
  pngSequence?: Uint8Array[];
}

export interface SpaceAdapter {
  measure(content: StageNode[], constraint: SizeConstraint): SizeRequest;
  frame(rect: Rect, content: StageNode[]): void;
  anchor(ref: string): Point;
}

export interface Frame {
  index: number;
  drawables: Record<string, Drawable>;
}

export interface RenderBackend {
  id: "lottie" | "canvas";
  emit(frames: Frame[], stage: StageIR, layout: LayoutResult | LayoutResult[]): RenderResult;
}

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

export * from "./experimental/diagnostic-v1.js";
export * from "./experimental/capability-v1.js";
export * from "./experimental/sampling-v1.js";
export * from "./experimental/anchor-v1.js";
export * from "./experimental/watch-v1.js";
export * from "./experimental/manifest-v1.js";
export * from "./experimental/export-v1.js";
export * from "./experimental/program-v1.js";
