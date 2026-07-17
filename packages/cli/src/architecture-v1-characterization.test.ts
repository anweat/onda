import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderGeneration } from "@onda/orchestrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runPipeline, type PipelineResult } from "./index.js";
import {
  ARCHITECTURE_V1_FIXTURE_FILES,
  ARCHITECTURE_V1_SCENARIO_IDS,
  architectureV1FixtureCharacterization,
  createArchitectureV1Characterization,
  createArchitectureV1PngSelection,
  isArchitectureV1FixtureReviewGateEnabled,
  isArchitectureV1FixtureReviewed,
  isArchitectureV1FixtureUpdateEnabled,
  prepareArchitectureV1Fixture,
  selectArchitectureV1Scenario,
  type ArchitectureV1ScenarioId,
} from "./architecture-v1-characterization.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const fixturesRoot = path.join(projectRoot, "fixtures/architecture-v1");
const pngSummaryFile = "png-summary.json";
const pngFiles = ["first.png", "middle.png", "last.png"] as const;
const selectedScenario = selectArchitectureV1Scenario(process.env.ONDA_ARCH_V1_SCENARIO);
const updateFixtures = isArchitectureV1FixtureUpdateEnabled(process.env.ONDA_UPDATE_ARCH_V1_FIXTURES);
const enforcePhase1Review = isArchitectureV1FixtureReviewGateEnabled(process.env.ONDA_ENFORCE_ARCH_V1_FIXTURE_REVIEW);
const scenariosToRun = selectedScenario
  ? [selectedScenario]
  : ARCHITECTURE_V1_SCENARIO_IDS.filter((scenario) => existsSync(path.join(fixturesRoot, scenario)));
let tempRoot: string;

if (updateFixtures && !selectedScenario) {
  throw new Error("ONDA_UPDATE_ARCH_V1_FIXTURES=1 requires an exact ONDA_ARCH_V1_SCENARIO selector.");
}

describe("AV1-P0-T2 architecture characterization", () => {
  beforeAll(async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "onda-av1-characterization-"));
  });

  afterAll(async () => {
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  });

  it("requires the exact explicit fixture update opt-in", () => {
    expect(isArchitectureV1FixtureUpdateEnabled(undefined)).toBe(false);
    expect(isArchitectureV1FixtureUpdateEnabled("0")).toBe(false);
    expect(isArchitectureV1FixtureUpdateEnabled("true")).toBe(false);
    expect(isArchitectureV1FixtureUpdateEnabled("1")).toBe(true);
  });

  it("enables the Phase 1 fixture review gate only with the exact explicit opt-in", () => {
    expect(isArchitectureV1FixtureReviewGateEnabled(undefined)).toBe(false);
    expect(isArchitectureV1FixtureReviewGateEnabled("0")).toBe(false);
    expect(isArchitectureV1FixtureReviewGateEnabled("true")).toBe(false);
    expect(isArchitectureV1FixtureReviewGateEnabled("1")).toBe(true);
  });

  it("selects only exact registered scenarios", () => {
    expect(selectArchitectureV1Scenario(undefined)).toBeUndefined();
    expect(selectArchitectureV1Scenario("bubble-sort")).toBe("bubble-sort");
    expect(() => selectArchitectureV1Scenario("")).toThrow(/empty/i);
    expect(() => selectArchitectureV1Scenario("unknown")).toThrow(/unknown/i);
    expect(ARCHITECTURE_V1_SCENARIO_IDS).toHaveLength(8);
  });

  it("resets manual review after any content update", () => {
    const characterization = {
      schema: "onda-architecture-v1-characterization/1" as const,
      scenario: "review-gate-test",
      floatPrecision: 0.000001 as const,
      data: { version: 1 },
    };
    const pending = prepareArchitectureV1Fixture(characterization);
    const reviewed = { ...pending, reviewStatus: "reviewed" as const };
    const updatedAfterReview = prepareArchitectureV1Fixture({ ...characterization, data: { version: 2 } }, reviewed);

    expect(isArchitectureV1FixtureReviewed(pending)).toBe(false);
    expect(isArchitectureV1FixtureReviewed(reviewed)).toBe(true);
    expect(updatedAfterReview.reviewStatus).toBe("pending-manual-review");
    expect(architectureV1FixtureCharacterization(reviewed)).toEqual(characterization);
  });

  it("selects deterministic first, middle, and last PNG frames", () => {
    const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(32)]);
    const selection = createArchitectureV1PngSelection("bubble-sort", [png, png, png, png, png], 960, 540);
    expect(selection.indices).toEqual({ first: 0, middle: 2, last: 4 });
    expect(selection.summary.scenario).toBe("bubble-sort");
  });

  it("compares finite numbers with epsilon while keeping structure and order exact", () => {
    expectJsonWithinEpsilon(
      { rect: { x: 10.0000005 }, ids: ["a", "b"], pass: true },
      { rect: { x: 10 }, ids: ["a", "b"], pass: true },
      "epsilon-pass",
    );
    expect(() => expectJsonWithinEpsilon({ x: 10.000002 }, { x: 10 }, "epsilon-fail")).toThrow();
    expect(() => expectJsonWithinEpsilon({ ids: ["b", "a"] }, { ids: ["a", "b"] }, "order-fail")).toThrow();
  });

  it.each(scenariosToRun)("matches %s structure and PNG fixtures", async (scenario) => {
    const { result, pngFrames } = await runScenario(scenario);
    assertScenarioInvariants(scenario, result, pngFrames);

    const actual = createArchitectureV1Characterization(scenario, result);
    const pngSelection = createArchitectureV1PngSelection(
      scenario,
      pngFrames,
      result.stage.canvas.width,
      result.stage.canvas.height,
    );
    const fixtureRoot = path.join(fixturesRoot, scenario);

    if (updateFixtures) {
      await mkdir(path.join(fixtureRoot, "frames"), { recursive: true });
      for (const fixtureFile of ARCHITECTURE_V1_FIXTURE_FILES) {
        await writeJsonAtomic(fixturePath(fixtureRoot, fixtureFile), prepareArchitectureV1Fixture(actual[fixtureFile]));
      }
      await writeJsonAtomic(fixturePath(fixtureRoot, pngSummaryFile), prepareArchitectureV1Fixture(pngSelection.summary));
      await writeFileAtomic(path.join(fixtureRoot, "frames/first.png"), pngSelection.frames.first);
      await writeFileAtomic(path.join(fixtureRoot, "frames/middle.png"), pngSelection.frames.middle);
      await writeFileAtomic(path.join(fixtureRoot, "frames/last.png"), pngSelection.frames.last);
      return;
    }

    for (const fixtureFile of ARCHITECTURE_V1_FIXTURE_FILES) {
      const expectedFixture = JSON.parse(await readFile(fixturePath(fixtureRoot, fixtureFile), "utf8")) as unknown;
      const expected = architectureV1FixtureCharacterization(expectedFixture);
      expect(expected.scenario).toBe(scenario);
      expectJsonWithinEpsilon(actual[fixtureFile], expected, `${scenario}/${fixtureFile}`);
    }

    const expectedPngFixture = JSON.parse(await readFile(fixturePath(fixtureRoot, pngSummaryFile), "utf8")) as unknown;
    const expectedPng = architectureV1FixtureCharacterization(expectedPngFixture);
    expect(expectedPng.scenario).toBe(scenario);
    expectJsonWithinEpsilon(pngSelection.summary, expectedPng, `${scenario}/${pngSummaryFile}`);
    await expectPngEquals(path.join(fixtureRoot, "frames/first.png"), pngSelection.frames.first);
    await expectPngEquals(path.join(fixtureRoot, "frames/middle.png"), pngSelection.frames.middle);
    await expectPngEquals(path.join(fixtureRoot, "frames/last.png"), pngSelection.frames.last);
  }, 30_000);

  it("aggregates all missing, pending, and invalid fixtures for the Phase 1 review gate", async () => {
    if (!enforcePhase1Review) return;
    const findings = await collectReviewGateFindings();
    if (findings.length > 0) {
      throw new Error(
        `Architecture V1 Phase 1 fixture review gate rejected ${findings.length} item(s):\n${findings.join("\n")}`,
      );
    }
  });
});

async function runScenario(scenario: ArchitectureV1ScenarioId): Promise<{ result: PipelineResult; pngFrames: Buffer[] }> {
  if (scenario === "emit-newton-sqrt") {
    const program = JSON.parse(await readFile(path.join(projectRoot, "examples", scenario, "program.json"), "utf8")) as unknown;
    const generated = renderGeneration(program, { allowEmit: true, interpolationFrames: 1 });
    if (!generated.ok) throw new Error(`Emit scenario failed: ${JSON.stringify(generated.diagnostics)}`);
    const layout = generated.validation.layouts[0];
    if (!layout) throw new Error("Emit scenario produced no layouts.");
    return {
      result: {
        snapshots: generated.validation.snapshots,
        stage: generated.validation.stage,
        layout,
        layouts: generated.validation.layouts,
        render: generated.render,
      },
      pngFrames: generated.pngFrames,
    };
  }

  const output = path.join(tempRoot, scenario, "out");
  const result = await runPipeline(path.join(projectRoot, "examples", scenario), output, { interpolationFrames: 1 });
  const frameDirectory = path.join(output, "frames");
  const frameNames = (await readdir(frameDirectory)).filter((name) => name.endsWith(".png")).sort();
  return { result, pngFrames: await Promise.all(frameNames.map((name) => readFile(path.join(frameDirectory, name)))) };
}

function assertScenarioInvariants(scenario: ArchitectureV1ScenarioId, result: PipelineResult, pngFrames: Buffer[]): void {
  const ids = result.stage.nodes.map((node) => node.id);
  const diagnostics = result.layouts.flatMap((layout) => layout.diagnostics.map((diagnostic) => diagnostic.type));
  const keyframes = result.render.keyframeParams as {
    rectTracks: Record<string, unknown[]>;
    lineTracks: Record<string, unknown[]>;
    textTracks: Record<string, unknown[]>;
    pathTracks: Record<string, unknown[]>;
  };
  const cellTrackCount = Object.keys(keyframes.rectTracks).filter((track) => /^c\d+$/.test(track)).length;

  expect(pngFrames.length, `${scenario} must produce PNG frames`).toBeGreaterThan(0);
  expect(result.layouts).toHaveLength(result.snapshots.length);

  switch (scenario) {
    case "bubble-sort":
      expect(ids).toEqual(["array", "ptr_i", "guide"]);
      expect(keyframes.rectTracks.c0.length).toBeGreaterThan(1);
      break;
    case "gradient-descent":
      expect(ids).toEqual(["trajectory", "guide"]);
      expect(result.stage.spaces).toEqual(expect.arrayContaining([expect.objectContaining({ adapter: "cartesian2d" })]));
      expect(keyframes.lineTracks["trajectory:line:0"].length).toBeGreaterThan(0);
      break;
    case "dual-array-compare":
      expect(ids).toHaveLength(6);
      expect(ids).toEqual(expect.arrayContaining(["left", "right", "scratch", "ptr_i", "ptr_j", "guide"]));
      expect(result.stage.nodes.find((node) => node.id === "right")).toMatchObject({ layoutRole: "comparison", target: "left" });
      expect(result.stage.nodes.find((node) => node.id === "scratch")).toMatchObject({ layoutRole: "companion", target: "left" });
      expect(cellTrackCount).toBeGreaterThanOrEqual(12);
      break;
    case "emit-newton-sqrt":
      expect(ids).toEqual(["traj", "guide"]);
      expect(keyframes.rectTracks.trajectory_head.length).toBeGreaterThan(1);
      expect(keyframes.lineTracks["traj:line:0"].length).toBeGreaterThan(0);
      break;
    case "function-morph":
      expect(ids).toHaveLength(4);
      expect(ids).toEqual(expect.arrayContaining(["curve", "path", "coefficients", "guide"]));
      expect(keyframes.lineTracks["curve:line:0"].length).toBeGreaterThan(0);
      expect(keyframes.lineTracks["path:line:0"].length).toBeGreaterThan(0);
      expect(keyframes.rectTracks.probe_head.length).toBeGreaterThan(0);
      break;
    case "heatmap-diffusion":
      expect(ids).toHaveLength(5);
      expect(ids).toEqual(expect.arrayContaining(["heatmap", "previous", "delta", "active", "guide"]));
      expect(result.stage.nodes.find((node) => node.id === "previous")).toMatchObject({ layoutRole: "comparison", target: "heatmap" });
      expect(result.stage.nodes.find((node) => node.id === "delta")).toMatchObject({ layoutRole: "companion", target: "heatmap" });
      expect(result.stage.nodes.find((node) => node.id === "active")).toMatchObject({ layoutRole: "annotation" });
      expect(cellTrackCount).toBe(27);
      break;
    case "neural-propagation":
      expect(ids).toHaveLength(4);
      expect(ids).toEqual(expect.arrayContaining(["activations", "weights", "layer", "guide"]));
      expect(result.stage.nodes.find((node) => node.id === "weights")).toMatchObject({ layoutRole: "companion", target: "activations" });
      expect(result.stage.nodes.find((node) => node.id === "layer")).toMatchObject({ layoutRole: "indicator" });
      expect(cellTrackCount).toBe(13);
      break;
    case "tiny-overlay":
      expect(result.stage.canvas).toMatchObject({ width: 100, height: 100 });
      expect(ids).toEqual(expect.arrayContaining(["array", "guide"]));
      expect(ids).toHaveLength(2);
      break;
  }

  expect(result.layouts.every((layout) => layout.pass), `${scenario} layouts must pass`).toBe(true);
  expect(diagnostics, `${scenario} must stay in canvas`).not.toContain("out_of_canvas");
  expect(diagnostics, `${scenario} must not overlap`).not.toContain("overlap");
}

async function collectReviewGateFindings(): Promise<string[]> {
  const findings: string[] = [];
  for (const scenario of ARCHITECTURE_V1_SCENARIO_IDS) {
    const fixtureRoot = path.join(fixturesRoot, scenario);
    for (const file of [...ARCHITECTURE_V1_FIXTURE_FILES, pngSummaryFile]) {
      const filePath = fixturePath(fixtureRoot, file);
      try {
        const value = JSON.parse(await readFile(filePath, "utf8")) as unknown;
        const characterization = architectureV1FixtureCharacterization(value);
        if (characterization.scenario !== scenario) findings.push(`invalid ${scenario}/${file}: scenario mismatch`);
        if (!isArchitectureV1FixtureReviewed(value)) findings.push(`pending ${scenario}/${file}`);
      } catch (error) {
        findings.push(`${isMissingFile(error) ? "missing" : "invalid"} ${scenario}/${file}`);
      }
    }
    for (const pngFile of pngFiles) {
      try {
        const buffer = await readFile(path.join(fixtureRoot, "frames", pngFile));
        if (buffer.length < 8 || !buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
          findings.push(`invalid ${scenario}/frames/${pngFile}`);
        }
      } catch (error) {
        findings.push(`${isMissingFile(error) ? "missing" : "invalid"} ${scenario}/frames/${pngFile}`);
      }
    }
  }
  return findings.sort();
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await writeFileAtomic(file, Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8"));
}

async function writeFileAtomic(file: string, value: Buffer): Promise<void> {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, value);
  await rename(temporary, file);
}

async function expectPngEquals(file: string, actual: Buffer): Promise<void> {
  const expected = await readFile(file);
  expect(expected.subarray(0, 8), `${file} PNG signature differs`).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(actual.equals(expected), `${file} PNG bytes differ`).toBe(true);
}

function fixturePath(fixtureRoot: string, file: string): string {
  return path.join(fixtureRoot, file);
}

function isMissingFile(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function expectJsonWithinEpsilon(actual: unknown, expected: unknown, location: string): void {
  if (typeof actual === "number" && typeof expected === "number") {
    expect(Number.isFinite(actual), `${location} actual number must be finite`).toBe(true);
    expect(Number.isFinite(expected), `${location} expected number must be finite`).toBe(true);
    expect(Math.abs(actual - expected), `${location} numeric difference exceeds 1e-6`).toBeLessThanOrEqual(0.000001);
    return;
  }
  if (Array.isArray(actual) || Array.isArray(expected)) {
    expect(Array.isArray(actual), `${location} actual value must be an array`).toBe(true);
    expect(Array.isArray(expected), `${location} expected value must be an array`).toBe(true);
    if (!Array.isArray(actual) || !Array.isArray(expected)) return;
    expect(actual.length, `${location} array length differs`).toBe(expected.length);
    actual.forEach((item, index) => expectJsonWithinEpsilon(item, expected[index], `${location}[${index}]`));
    return;
  }
  if (isRecord(actual) || isRecord(expected)) {
    expect(isRecord(actual), `${location} actual value must be an object`).toBe(true);
    expect(isRecord(expected), `${location} expected value must be an object`).toBe(true);
    if (!isRecord(actual) || !isRecord(expected)) return;
    const actualKeys = Object.keys(actual);
    const expectedKeys = Object.keys(expected);
    expect(actualKeys, `${location} object keys or key order differ`).toEqual(expectedKeys);
    actualKeys.forEach((key) => expectJsonWithinEpsilon(actual[key], expected[key], `${location}.${key}`));
    return;
  }
  expect(actual, `${location} differs`).toBe(expected);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
