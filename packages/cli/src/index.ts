#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LayoutResult, Manifest, RenderResult, SnapshotLog, StageIR, WatchConfig } from "@onda/contracts";
import { trace, traceCode, type RWOp } from "@onda/interpreter";
import { compileManifest } from "@onda/manifest";
import { createBuiltinRegistry } from "@onda/components";
import { layoutStage } from "@onda/layout";
import { renderLottie, renderPngFrames } from "@onda/renderer";

export interface PipelineResult {
  snapshots: SnapshotLog;
  stage: StageIR;
  layout: LayoutResult;
  render: RenderResult;
}

export interface RunPipelineOptions {
  encodeMp4?: boolean;
  interpolationFrames?: number;
  frameRate?: number;
}

export async function runPipeline(inputDir: string, outDir: string, options: RunPipelineOptions = {}): Promise<PipelineResult> {
  const [watch, manifest] = await Promise.all([
    readJson<WatchConfig>(path.join(inputDir, "watch.json")),
    readJson<Manifest>(path.join(inputDir, "manifest.json")),
  ]);

  const snapshots = await readSnapshots(inputDir, watch);
  if (snapshots.length === 0) {
    throw new Error("Pipeline produced no snapshots.");
  }

  const registry = createBuiltinRegistry();
  const stage = compileManifest(manifest);
  const layouts = snapshots.map((snapshot) => layoutStage(stage, registry, snapshot));
  const layout = layouts[0];
  const render = renderLottie(snapshots, stage, layout, registry);
  const frameRate = options.frameRate ?? 12;
  const interpolationFrames = options.interpolationFrames ?? 4;
  const pngFrames = renderPngFrames(snapshots, stage, layouts, registry, { interpolationFrames });

  await mkdir(outDir, { recursive: true });
  const framesDir = path.join(outDir, "frames");
  await writePngFrames(framesDir, pngFrames);
  const mp4Result = options.encodeMp4 ? await tryEncodeMp4(framesDir, path.join(outDir, "animation.mp4"), frameRate) : undefined;

  await Promise.all([
    writeJson(path.join(outDir, "snapshot_log.json"), snapshots),
    writeJson(path.join(outDir, "stage_ir.json"), stage),
    writeJson(path.join(outDir, "layout_result.json"), layout),
    writeJson(path.join(outDir, "animation.lottie.json"), render.lottie),
    writeJson(path.join(outDir, "render_result.json"), {
      frameCount: render.frameCount,
      durationMs: render.durationMs,
      pngFrameCount: pngFrames.length,
      frameRate,
      interpolationFrames,
      ...(mp4Result?.ok ? { mp4: "animation.mp4" } : {}),
      ...(mp4Result && !mp4Result.ok ? { mp4Error: mp4Result.error } : {}),
      keyframeParams: render.keyframeParams,
    }),
  ]);

  return { snapshots, stage, layout, render };
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, "utf8")) as T;
}

async function readSnapshots(inputDir: string, watch: WatchConfig): Promise<SnapshotLog> {
  const algorithmFile = path.join(inputDir, "algorithm.js");
  try {
    const code = await readFile(algorithmFile, "utf8");
    return traceCode(code, watch);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }

  const ops = await readJson<RWOp[]>(path.join(inputDir, "ops.json"));
  return trace(ops, watch);
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "ENOENT";
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function writePngFrames(framesDir: string, frames: Buffer[]): Promise<void> {
  await mkdir(framesDir, { recursive: true });
  await Promise.all(
    frames.map((frame, index) => writeFile(path.join(framesDir, `frame_${String(index).padStart(4, "0")}.png`), frame)),
  );
}

async function encodeMp4(framesDir: string, outputFile: string, frameRate: number): Promise<void> {
  const inputPattern = path.join(framesDir, "frame_%04d.png");
  await runProcess("ffmpeg", [
    "-y",
    "-framerate",
    String(frameRate),
    "-i",
    inputPattern,
    "-c:v",
    "mpeg4",
    "-pix_fmt",
    "yuv420p",
    outputFile,
  ]);
}

async function tryEncodeMp4(framesDir: string, outputFile: string, frameRate: number): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await encodeMp4(framesDir, outputFile, frameRate);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function runProcess(command: string, args: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${command} exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

function parseArgs(argv: string[]): { inputDir: string; outDir: string } {
  if (argv[0] !== "run" || !argv[1]) {
    throw new Error("Usage: onda run <input-dir> --out <output-dir>");
  }

  const outFlag = argv.indexOf("--out");
  return {
    inputDir: path.resolve(argv[1]),
    outDir: path.resolve(outFlag >= 0 && argv[outFlag + 1] ? argv[outFlag + 1] : "runs/latest"),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const result = await runPipeline(args.inputDir, args.outDir, { encodeMp4: true });
  process.stdout.write(
    `Onda run complete: ${result.snapshots.length} snapshots, ${result.render.frameCount} frames -> ${args.outDir}\n`,
  );
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const modulePath = path.resolve(fileURLToPath(import.meta.url));
if (entryPath === modulePath) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
