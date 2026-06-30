import type { LayoutSizePolicy, SizeConstraint, SizeRequest } from "@onda/contracts";

export type BoxAlign = "start" | "center" | "end" | "stretch";

export interface NormalizedSizeRequest {
  preferredW: number;
  preferredH: number;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
  growX: number;
  growY: number;
  policyX: LayoutSizePolicy;
  policyY: LayoutSizePolicy;
  alignX: BoxAlign;
  alignY: BoxAlign;
  aspect?: number;
  hasMeasure: boolean;
}

const DEFAULT_PREFERRED = 1;
const DEFAULT_POLICY: LayoutSizePolicy = "preferred";

export function normalizeSizeRequest(
  request: SizeRequest | undefined,
  constraint: SizeConstraint = { maxW: Number.POSITIVE_INFINITY, maxH: Number.POSITIVE_INFINITY },
  hasMeasure = Boolean(request),
): NormalizedSizeRequest {
  const preferredW = positiveFinite(request?.w, DEFAULT_PREFERRED, constraint.maxW);
  const preferredH = positiveFinite(request?.h, DEFAULT_PREFERRED, constraint.maxH);
  const policyX = normalizePolicy(request?.policyX);
  const policyY = normalizePolicy(request?.policyY);
  const fixedX = policyX === "fixed";
  const fixedY = policyY === "fixed";
  const minW = fixedX ? preferredW : normalizeMin(request?.minW, preferredW, constraint.maxW);
  const minH = fixedY ? preferredH : normalizeMin(request?.minH, preferredH, constraint.maxH);
  const maxW = fixedX ? preferredW : normalizeMax(request?.maxW, minW, constraint.maxW);
  const maxH = fixedY ? preferredH : normalizeMax(request?.maxH, minH, constraint.maxH);
  const grow = finiteNonNegative(request?.grow, 0);
  const growX = fixedX ? 0 : policyX === "expanding" && grow === 0 ? 1 : grow;
  const growY = fixedY ? 0 : policyY === "expanding" && grow === 0 ? 1 : grow;
  const aspect = request?.aspect !== undefined && Number.isFinite(request.aspect) && request.aspect > 0 ? request.aspect : undefined;

  return {
    preferredW: clamp(preferredW, minW, maxW),
    preferredH: clamp(preferredH, minH, maxH),
    minW,
    minH,
    maxW,
    maxH,
    growX,
    growY,
    policyX,
    policyY,
    alignX: "stretch",
    alignY: "stretch",
    aspect,
    hasMeasure,
  };
}

export function toLegacySizeRequest(normalized: NormalizedSizeRequest): SizeRequest {
  const request: SizeRequest = {
    w: normalized.preferredW,
    h: normalized.preferredH,
  };
  const grow = Math.max(normalized.growX, normalized.growY);
  if (grow > 0) request.grow = grow;
  if (normalized.aspect !== undefined) request.aspect = normalized.aspect;
  if (normalized.minW !== normalized.preferredW) request.minW = normalized.minW;
  if (normalized.minH !== normalized.preferredH) request.minH = normalized.minH;
  if (normalized.maxW !== undefined) request.maxW = normalized.maxW;
  if (normalized.maxH !== undefined) request.maxH = normalized.maxH;
  if (normalized.policyX !== "preferred") request.policyX = normalized.policyX;
  if (normalized.policyY !== "preferred") request.policyY = normalized.policyY;
  return request;
}

function normalizePolicy(policy: LayoutSizePolicy | undefined): LayoutSizePolicy {
  return policy ?? DEFAULT_POLICY;
}

function normalizeMin(value: number | undefined, preferred: number, constraintMax: number): number {
  return positiveFinite(value, preferred, constraintMax);
}

function normalizeMax(value: number | undefined, min: number, constraintMax: number): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.max(min, Math.min(Math.max(min, constraintMax), value));
}

function positiveFinite(value: number | undefined, fallback: number, constraintMax: number): number {
  const upper = Number.isFinite(constraintMax) && constraintMax > 0 ? constraintMax : Number.POSITIVE_INFINITY;
  if (value === undefined || !Number.isFinite(value) || value <= 0) return Math.min(fallback, upper);
  return value;
}

function finiteNonNegative(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, min: number, max: number | undefined): number {
  return Math.max(min, max === undefined ? value : Math.min(max, value));
}
