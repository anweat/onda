import { createHash } from "node:crypto";
import type { LayoutResult, SnapshotLog } from "@onda/contracts";
import type { PipelineResult } from "./index.js";

export const ARCHITECTURE_V1_SCENARIO_IDS = [
  "bubble-sort",
  "dual-array-compare",
  "emit-newton-sqrt",
  "function-morph",
  "gradient-descent",
  "heatmap-diffusion",
  "neural-propagation",
  "tiny-overlay",
] as const;

export type ArchitectureV1ScenarioId = (typeof ARCHITECTURE_V1_SCENARIO_IDS)[number];

export const ARCHITECTURE_V1_FIXTURE_FILES = [
  "snapshot-summary.json",
  "stage-ir.json",
  "layout-results.json",
  "lottie-summary.json",
] as const;

export type ArchitectureV1FixtureFile = (typeof ARCHITECTURE_V1_FIXTURE_FILES)[number];

type JsonObject = { [key: string]: JsonValue };
type JsonValue = null | boolean | number | string | JsonObject | JsonValue[];

interface CharacterizationEnvelope {
  schema: "onda-architecture-v1-characterization/1";
  scenario: string;
  floatPrecision: 0.000001;
  data: JsonValue;
}

type ArchitectureV1ReviewStatus = "pending-manual-review" | "reviewed";

interface ArchitectureV1FixtureEnvelope extends CharacterizationEnvelope {
  reviewStatus: ArchitectureV1ReviewStatus;
}

export interface ArchitectureV1PngSelection {
  indices: { first: number; middle: number; last: number };
  frames: { first: Buffer; middle: Buffer; last: Buffer };
  summary: CharacterizationEnvelope;
}

interface LottieLayer {
  ind?: unknown;
  ty?: unknown;
  nm?: unknown;
  ip?: unknown;
  op?: unknown;
  [key: string]: unknown;
}

interface LottieDocument {
  v?: unknown;
  fr?: unknown;
  w?: unknown;
  h?: unknown;
  ip?: unknown;
  op?: unknown;
  bg?: unknown;
  layers?: unknown;
}

interface KeyframeParams {
  cellPositions?: unknown;
  rectTracks?: unknown;
  textTracks?: unknown;
  lineTracks?: unknown;
  pathTracks?: unknown;
  unsupportedPaths?: unknown;
}

export function isArchitectureV1FixtureUpdateEnabled(value: string | undefined): boolean {
  return value === "1";
}

export function isArchitectureV1FixtureReviewGateEnabled(value: string | undefined): boolean {
  return value === "1";
}

export function selectArchitectureV1Scenario(value: string | undefined): ArchitectureV1ScenarioId | undefined {
  if (value === undefined) return undefined;
  if (value.length === 0) throw new Error("Architecture V1 scenario selector cannot be empty.");
  if (!ARCHITECTURE_V1_SCENARIO_IDS.includes(value as ArchitectureV1ScenarioId)) {
    throw new Error(`Unknown Architecture V1 scenario '${value}'.`);
  }
  return value as ArchitectureV1ScenarioId;
}

export function createArchitectureV1PngSelection(
  scenario: string,
  pngFrames: Buffer[],
  width: number,
  height: number,
): ArchitectureV1PngSelection {
  if (pngFrames.length === 0) throw new Error(`Scenario '${scenario}' produced no PNG frames.`);
  const indices = {
    first: 0,
    middle: Math.floor((pngFrames.length - 1) / 2),
    last: pngFrames.length - 1,
  };
  const frames = {
    first: requirePng(pngFrames[indices.first], scenario, indices.first),
    middle: requirePng(pngFrames[indices.middle], scenario, indices.middle),
    last: requirePng(pngFrames[indices.last], scenario, indices.last),
  };
  return {
    indices,
    frames,
    summary: envelope(scenario, normalizeJson({
      frameCount: pngFrames.length,
      width,
      height,
      indices,
      files: {
        first: { bytes: frames.first.length, sha256: sha256(frames.first) },
        middle: { bytes: frames.middle.length, sha256: sha256(frames.middle) },
        last: { bytes: frames.last.length, sha256: sha256(frames.last) },
      },
    })),
  };
}

export function prepareArchitectureV1Fixture(
  characterization: CharacterizationEnvelope,
  _existingFixture?: unknown,
): ArchitectureV1FixtureEnvelope {
  return {
    schema: characterization.schema,
    scenario: characterization.scenario,
    reviewStatus: "pending-manual-review",
    floatPrecision: characterization.floatPrecision,
    data: characterization.data,
  };
}

export function architectureV1FixtureCharacterization(value: unknown): CharacterizationEnvelope {
  if (!isRecord(value) || value.schema !== "onda-architecture-v1-characterization/1") {
    throw new Error("Architecture V1 fixture has an invalid schema.");
  }
  if (typeof value.scenario !== "string" || value.floatPrecision !== 0.000001 || !isReviewStatus(value.reviewStatus)) {
    throw new Error("Architecture V1 fixture has invalid metadata.");
  }
  return {
    schema: value.schema,
    scenario: value.scenario,
    floatPrecision: value.floatPrecision,
    data: normalizeJson(value.data, "preserve"),
  };
}

export function isArchitectureV1FixtureReviewed(value: unknown): boolean {
  return isRecord(value)
    && value.schema === "onda-architecture-v1-characterization/1"
    && value.reviewStatus === "reviewed";
}

export function createArchitectureV1Characterization(
  scenario: string,
  result: PipelineResult,
): Record<ArchitectureV1FixtureFile, CharacterizationEnvelope> {
  return {
    "snapshot-summary.json": envelope(scenario, summarizeSnapshots(result.snapshots)),
    "stage-ir.json": envelope(scenario, normalizeJson(result.stage)),
    "layout-results.json": envelope(scenario, summarizeLayouts(result.layouts)),
    "lottie-summary.json": envelope(scenario, summarizeLottie(result.render)),
  };
}

function envelope(scenario: string, data: JsonValue): CharacterizationEnvelope {
  return {
    schema: "onda-architecture-v1-characterization/1",
    scenario,
    floatPrecision: 0.000001,
    data,
  };
}

function summarizeSnapshots(snapshots: SnapshotLog): JsonValue {
  return normalizeJson({
    snapshotCount: snapshots.length,
    snapshots: snapshots.map((snapshot) => ({
      step: snapshot.step,
      line: snapshot.line,
      scope: snapshot.scope,
      cells: snapshot.cells,
      scalars: snapshot.scalars,
      ...(snapshot.points ? { points: snapshot.points } : {}),
      events: snapshot.events,
    })),
  });
}

function summarizeLayouts(layouts: LayoutResult[]): JsonValue {
  return normalizeJson({
    layoutCount: layouts.length,
    layouts: layouts.map((layout, frame) => ({
      frame,
      pass: layout.pass,
      rects: layout.rects,
      diagnostics: layout.diagnostics,
    })),
  }, "preserve");
}

function summarizeLottie(render: PipelineResult["render"]): JsonValue {
  const lottie = isRecord(render.lottie) ? (render.lottie as LottieDocument) : {};
  const layers = Array.isArray(lottie.layers) ? lottie.layers.filter(isRecord) as LottieLayer[] : [];
  const keyframes = isRecord(render.keyframeParams) ? (render.keyframeParams as KeyframeParams) : {};

  return normalizeJson({
    render: {
      frameCount: render.frameCount,
      durationMs: render.durationMs,
    },
    document: {
      version: lottie.v,
      frameRate: lottie.fr,
      width: lottie.w,
      height: lottie.h,
      inPoint: lottie.ip,
      outPoint: lottie.op,
      background: lottie.bg,
    },
    layers: layers.map((layer, order) => ({
      order,
      index: layer.ind,
      type: layer.ty,
      name: layer.nm,
      inPoint: layer.ip,
      outPoint: layer.op,
      keyframeTimes: collectKeyframeTimes(layer),
    })),
    tracks: {
      cellPositions: summarizeTrackMap(keyframes.cellPositions),
      rect: summarizeTrackMap(keyframes.rectTracks),
      text: summarizeTrackMap(keyframes.textTracks),
      line: summarizeTrackMap(keyframes.lineTracks),
      path: summarizeTrackMap(keyframes.pathTracks),
    },
    unsupportedPaths: summarizeUnsupportedPaths(keyframes.unsupportedPaths, keyframes.pathTracks),
  });
}

function summarizeTrackMap(value: unknown): JsonValue[] {
  if (!isRecord(value)) return [];
  return Object.keys(value)
    .sort(compareStrings)
    .map((id) => {
      const frames = Array.isArray(value[id]) ? value[id] : [];
      return normalizeJson({
        id,
        samples: frames.map(normalizeTrackSample),
      }) as JsonObject;
    });
}

function summarizeUnsupportedPaths(unsupportedValue: unknown, pathTracksValue: unknown): JsonValue[] {
  if (!Array.isArray(unsupportedValue)) return [];
  const pathTracks = isRecord(pathTracksValue) ? pathTracksValue : {};

  return unsupportedValue.map((unsupported, occurrence) => {
    const sample = normalizeJson(normalizeTrackSample(unsupported));
    const signature = JSON.stringify(sample);
    const trackIds = Object.keys(pathTracks)
      .sort(compareStrings)
      .filter((trackId) => {
        const frames = Array.isArray(pathTracks[trackId]) ? pathTracks[trackId] : [];
        return frames.some((frame) => JSON.stringify(normalizeJson(normalizeTrackSample(frame))) === signature);
      });
    return normalizeJson({ occurrence, trackIds, sample }) as JsonObject;
  });
}

function normalizeTrackSample(value: unknown): unknown {
  if (!isRecord(value) || typeof value.d !== "string") return value;
  return { ...value, d: normalizePathNumbers(value.d) };
}

function normalizePathNumbers(pathData: string): string {
  return pathData.replace(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi, (token) => String(roundFloat(Number(token))));
}

function collectKeyframeTimes(value: unknown): number[] {
  const times = new Set<number>();
  visit(value);
  return [...times].sort((left, right) => left - right);

  function visit(current: unknown): void {
    if (Array.isArray(current)) {
      current.forEach(visit);
      return;
    }
    if (!isRecord(current)) return;
    if (typeof current.t === "number" && Number.isFinite(current.t)) times.add(roundFloat(current.t));
    Object.values(current).forEach(visit);
  }
}

function normalizeJson(value: unknown, numbers: "round" | "preserve" = "round"): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Characterization data contains a non-finite number: ${String(value)}`);
    if (numbers === "preserve") return Object.is(value, -0) ? 0 : value;
    return roundFloat(value);
  }
  if (Array.isArray(value)) return value.map((item) => normalizeJson(item, numbers));
  if (!isRecord(value)) {
    if (value === undefined) return null;
    throw new Error(`Characterization data contains a non-JSON value: ${String(value)}`);
  }

  const normalized: JsonObject = {};
  for (const key of Object.keys(value).sort(compareStrings)) {
    if (value[key] !== undefined) normalized[key] = normalizeJson(value[key], numbers);
  }
  return normalized;
}

function roundFloat(value: number): number {
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isReviewStatus(value: unknown): value is ArchitectureV1ReviewStatus {
  return value === "pending-manual-review" || value === "reviewed";
}

function requirePng(value: Buffer | undefined, scenario: string, index: number): Buffer {
  if (!value || value.length < 8 || !value.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error(`Scenario '${scenario}' frame ${index} is not a valid PNG.`);
  }
  return value;
}

function sha256(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}
