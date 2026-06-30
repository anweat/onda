import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { renderGeneration } from "@onda/orchestrator";
import { runPipeline } from "./index.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("example smoke regressions", () => {
  it("keeps the bubble-sort example renderable with array, pointer, and narrator layers", async () => {
    const output = await tempOut("onda-example-bubble-");
    const result = await runPipeline(path.join(projectRoot, "examples/bubble-sort"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);
    const frameNames = (await readdir(path.join(output, "frames"))).sort();
    const writtenSnapshots = await readJson<unknown[]>(path.join(output, "snapshot_log.json"));
    const writtenStage = await readJson<{ nodes: unknown[] }>(path.join(output, "stage_ir.json"));
    const writtenLayouts = await readJson<unknown[]>(path.join(output, "layout_results.json"));

    expect(result.snapshots.length).toBeGreaterThan(2);
    expect(result.stage.nodes.map((node) => node.id)).toEqual(["array", "ptr_i", "guide"]);
    expect(result.layouts).toHaveLength(result.snapshots.length);
    expect(writtenSnapshots).toHaveLength(result.snapshots.length);
    expect(writtenStage.nodes).toHaveLength(result.stage.nodes.length);
    expect(writtenLayouts).toHaveLength(result.snapshots.length);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["c0", "c0:text", "ptr_i:path:0", "ptr_i:text:1", "guide:text:1"]));
    expect(renderResult.keyframeParams.rectTracks.c0.length).toBeGreaterThan(1);
    expect(frameNames.length).toBe(renderResult.pngFrameCount);
    expect(frameNames.length).toBeGreaterThan(0);
    await expectPngHeader(path.join(output, "frames", frameNames[0]));
  });

  it("keeps the gradient-descent example renderable with trajectory data", async () => {
    const output = await tempOut("onda-example-gradient-");
    const result = await runPipeline(path.join(projectRoot, "examples/gradient-descent"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);

    expect(result.snapshots.length).toBeGreaterThan(2);
    expect(result.stage.spaces).toEqual(expect.arrayContaining([expect.objectContaining({ adapter: "cartesian2d" })]));
    expect(result.stage.nodes.map((node) => node.id)).toEqual(["trajectory", "guide"]);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["trajectory_head", "trajectory:line:0", "guide:text:1"]));
    expect(renderResult.keyframeParams.lineTracks["trajectory:line:0"].length).toBeGreaterThan(0);
    expect(renderResult.pngFrameCount).toBeGreaterThan(result.snapshots.length);
  });

  it("keeps the dual-array comparison example renderable with grouped roles", async () => {
    const output = await tempOut("onda-example-dual-array-");
    const result = await runPipeline(path.join(projectRoot, "examples/dual-array-compare"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);
    const frameNames = (await readdir(path.join(output, "frames"))).sort();
    const diagnostics = result.layouts.flatMap((layout) => layout.diagnostics.map((diagnostic) => diagnostic.type));
    const nodeIds = result.stage.nodes.map((node) => node.id);
    const cellTrackCount = Object.keys(renderResult.keyframeParams.rectTracks).filter((track) => /^c\d+$/.test(track)).length;

    expect(result.snapshots.length).toBeGreaterThanOrEqual(4);
    expect(nodeIds).toEqual(expect.arrayContaining(["left", "right", "scratch", "ptr_i", "ptr_j", "guide"]));
    expect(nodeIds).toHaveLength(6);
    expect(result.stage.nodes.find((node) => node.id === "right")).toMatchObject({ layoutRole: "comparison", target: "left" });
    expect(result.stage.nodes.find((node) => node.id === "scratch")).toMatchObject({ layoutRole: "companion", target: "left" });
    expect(result.layouts.every((layout) => layout.pass)).toBe(true);
    expect(diagnostics).not.toContain("out_of_canvas");
    expect(diagnostics).not.toContain("overlap");
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["ptr_i:path:0", "ptr_j:path:0", "ptr_j:text:1", "guide:text:1"]));
    expect(cellTrackCount).toBeGreaterThanOrEqual(12);
    expect(renderResult.keyframeParams.pathTracks["ptr_i:path:0"].length).toBeGreaterThan(0);
    expect(renderResult.keyframeParams.pathTracks["ptr_j:path:0"].length).toBeGreaterThan(0);
    expect(renderResult.keyframeParams.textTracks["guide:text:1"].length).toBeGreaterThan(0);
    expect(frameNames.length).toBe(renderResult.pngFrameCount);
    await expectPngHeader(path.join(output, "frames", frameNames[0]));
  });

  it("keeps the tiny-overlay boundary example inside the canvas", async () => {
    const output = await tempOut("onda-example-tiny-overlay-");
    const result = await runPipeline(path.join(projectRoot, "examples/tiny-overlay"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);
    const frameNames = (await readdir(path.join(output, "frames"))).sort();
    const diagnostics = result.layouts.flatMap((layout) => layout.diagnostics.map((diagnostic) => diagnostic.type));
    const nodeIds = result.stage.nodes.map((node) => node.id);

    expect(result.stage.canvas).toMatchObject({ width: 100, height: 100 });
    expect(nodeIds).toEqual(expect.arrayContaining(["array", "guide"]));
    expect(nodeIds).toHaveLength(2);
    expect(result.layouts.every((layout) => layout.pass)).toBe(true);
    expect(diagnostics).not.toContain("out_of_canvas");
    expect(diagnostics).not.toContain("overlap");
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["guide:rect:0", "guide:text:1"]));
    expect(Object.keys(renderResult.keyframeParams.rectTracks)).toEqual(expect.arrayContaining(["guide:rect:0"]));
    expect(renderResult.keyframeParams.textTracks["guide:text:1"].length).toBeGreaterThan(0);
    expect(frameNames.length).toBe(renderResult.pngFrameCount);
    expect(renderResult.pngFrameCount).toBeGreaterThan(0);
    await expectPngHeader(path.join(output, "frames", frameNames[0]));
  });

  it("keeps the neural propagation example renderable with activation, weight, and pointer tracks", async () => {
    const output = await tempOut("onda-example-neural-");
    const result = await runPipeline(path.join(projectRoot, "examples/neural-propagation"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);
    const frameNames = (await readdir(path.join(output, "frames"))).sort();
    const diagnostics = result.layouts.flatMap((layout) => layout.diagnostics.map((diagnostic) => diagnostic.type));
    const nodeIds = result.stage.nodes.map((node) => node.id);
    const cellTrackCount = Object.keys(renderResult.keyframeParams.rectTracks).filter((track) => /^c\d+$/.test(track)).length;

    expect(result.snapshots.length).toBeGreaterThanOrEqual(4);
    expect(nodeIds).toEqual(expect.arrayContaining(["activations", "weights", "layer", "guide"]));
    expect(nodeIds).toHaveLength(4);
    expect(result.stage.nodes.find((node) => node.id === "weights")).toMatchObject({ layoutRole: "companion", target: "activations" });
    expect(result.stage.nodes.find((node) => node.id === "layer")).toMatchObject({ layoutRole: "indicator" });
    expect(result.layouts.every((layout) => layout.pass)).toBe(true);
    expect(diagnostics).not.toContain("out_of_canvas");
    expect(diagnostics).not.toContain("overlap");
    expect(diagnostics).not.toContain("anchor_missing");
    expect(diagnostics).not.toContain("layout_switch");
    expect(cellTrackCount).toBe(13);
    expect(renderResult.keyframeParams.pathTracks["layer:path:0"].length).toBeGreaterThan(0);
    expect(renderResult.keyframeParams.textTracks["guide:text:1"].length).toBeGreaterThan(0);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["layer:path:0", "layer:text:1", "guide:text:1"]));
    expect(frameNames.length).toBe(renderResult.pngFrameCount);
    await expectPngHeader(path.join(output, "frames", frameNames[0]));
  });

  it("keeps the morphing function plot example renderable with curve and trajectory overlays", async () => {
    const output = await tempOut("onda-example-function-morph-");
    const result = await runPipeline(path.join(projectRoot, "examples/function-morph"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);
    const frameNames = (await readdir(path.join(output, "frames"))).sort();
    const diagnostics = result.layouts.flatMap((layout) => layout.diagnostics.map((diagnostic) => diagnostic.type));
    const nodeIds = result.stage.nodes.map((node) => node.id);

    expect(result.snapshots.length).toBeGreaterThanOrEqual(8);
    expect(result.stage.spaces).toEqual(expect.arrayContaining([expect.objectContaining({ id: "plot", adapter: "cartesian2d" })]));
    expect(nodeIds).toEqual(expect.arrayContaining(["curve", "path", "coefficients", "guide"]));
    expect(nodeIds).toHaveLength(4);
    expect(result.stage.nodes.find((node) => node.id === "path")).toMatchObject({ layoutRole: "comparison", target: "curve" });
    expect(result.stage.nodes.find((node) => node.id === "coefficients")).toMatchObject({ layoutRole: "companion", target: "curve" });
    expect(result.layouts.every((layout) => layout.pass)).toBe(true);
    expect(diagnostics).not.toContain("out_of_canvas");
    expect(diagnostics).not.toContain("overlap");
    expect(diagnostics).not.toContain("anchor_missing");
    expect(diagnostics).not.toContain("layout_switch");
    expect(renderResult.keyframeParams.lineTracks["curve:line:0"].length).toBeGreaterThan(0);
    expect(renderResult.keyframeParams.lineTracks["path:line:0"].length).toBeGreaterThan(0);
    expect(renderResult.keyframeParams.rectTracks.probe_head.length).toBeGreaterThan(0);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["curve:line:0", "path:line:0", "probe_head", "guide:text:1"]));
    expect(frameNames.length).toBe(renderResult.pngFrameCount);
    expect(renderResult.pngFrameCount).toBeGreaterThan(result.snapshots.length);
    await expectPngHeader(path.join(output, "frames", frameNames[0]));
  }, 15_000);

  it("keeps the heatmap diffusion example renderable with before and delta matrices", async () => {
    const output = await tempOut("onda-example-heatmap-");
    const result = await runPipeline(path.join(projectRoot, "examples/heatmap-diffusion"), output, { interpolationFrames: 1 });
    const lottie = await readLottie(output);
    const renderResult = await readRenderResult(output);
    const frameNames = (await readdir(path.join(output, "frames"))).sort();
    const diagnostics = result.layouts.flatMap((layout) => layout.diagnostics.map((diagnostic) => diagnostic.type));
    const nodeIds = result.stage.nodes.map((node) => node.id);
    const cellTrackCount = Object.keys(renderResult.keyframeParams.rectTracks).filter((track) => /^c\d+$/.test(track)).length;

    expect(result.snapshots.length).toBeGreaterThanOrEqual(6);
    expect(nodeIds).toEqual(expect.arrayContaining(["heatmap", "previous", "delta", "active", "guide"]));
    expect(nodeIds).toHaveLength(5);
    expect(result.stage.nodes.find((node) => node.id === "previous")).toMatchObject({ layoutRole: "comparison", target: "heatmap" });
    expect(result.stage.nodes.find((node) => node.id === "delta")).toMatchObject({ layoutRole: "companion", target: "heatmap" });
    expect(result.stage.nodes.find((node) => node.id === "active")).toMatchObject({ layoutRole: "annotation" });
    expect(result.layouts.every((layout) => layout.pass)).toBe(true);
    expect(diagnostics).not.toContain("out_of_canvas");
    expect(diagnostics).not.toContain("overlap");
    expect(diagnostics).not.toContain("anchor_missing");
    expect(diagnostics).not.toContain("layout_switch");
    expect(cellTrackCount).toBe(27);
    expect(renderResult.keyframeParams.pathTracks["active:path:0"].length).toBeGreaterThan(0);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["active:path:0", "active:text:1", "guide:text:1"]));
    expect(frameNames.length).toBe(renderResult.pngFrameCount);
    await expectPngHeader(path.join(output, "frames", frameNames[0]));
  });

  it("keeps the emit Newton sqrt example renderable through orchestrator validation", async () => {
    const program = JSON.parse(await readFile(path.join(projectRoot, "examples/emit-newton-sqrt/program.json"), "utf8")) as unknown;
    const result = renderGeneration(program, { allowEmit: true, interpolationFrames: 1 });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const lottie = result.render.lottie as { layers: Array<{ nm: string }> };
    const keyframes = result.render.keyframeParams as {
      rectTracks: Record<string, unknown[]>;
      lineTracks: Record<string, unknown[]>;
      textTracks: Record<string, unknown[]>;
    };

    expect(result.validation.snapshots.length).toBeGreaterThan(2);
    expect(result.validation.stage.nodes.map((node) => node.id)).toEqual(["traj", "guide"]);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["trajectory_head", "traj:line:0", "guide:text:1"]));
    expect(keyframes.rectTracks.trajectory_head.length).toBeGreaterThan(1);
    expect(keyframes.lineTracks["traj:line:0"].length).toBeGreaterThan(0);
    expect(keyframes.textTracks["guide:text:1"].length).toBeGreaterThan(0);
    expect(result.pngFrames.length).toBeGreaterThan(result.validation.snapshots.length);
    expect([...result.pngFrames[0].subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });
});

async function tempOut(prefix: string): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  tempRoots.push(root);
  return path.join(root, "out");
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}

async function readLottie(output: string): Promise<{ layers: Array<{ nm: string }> }> {
  return JSON.parse(await readFile(path.join(output, "animation.lottie.json"), "utf8")) as { layers: Array<{ nm: string }> };
}

async function readRenderResult(output: string): Promise<{
  pngFrameCount: number;
  keyframeParams: {
    rectTracks: Record<string, unknown[]>;
    lineTracks: Record<string, unknown[]>;
    textTracks: Record<string, unknown[]>;
    pathTracks: Record<string, unknown[]>;
  };
}> {
  return JSON.parse(await readFile(path.join(output, "render_result.json"), "utf8")) as {
    pngFrameCount: number;
    keyframeParams: {
      rectTracks: Record<string, unknown[]>;
      lineTracks: Record<string, unknown[]>;
      textTracks: Record<string, unknown[]>;
      pathTracks: Record<string, unknown[]>;
    };
  };
}

async function expectPngHeader(file: string): Promise<void> {
  const buffer = await readFile(file);
  expect([...buffer.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(buffer.length).toBeGreaterThan(100);
}
