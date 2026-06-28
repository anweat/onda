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
import { generateProgram, renderValidatedGeneration, type GenerateProgramResult, type OndaLlmClient } from "@onda/orchestrator";
import { createClaudeOndaClient } from "@onda/llm-claude";
import { createOpenAIResponsesClient } from "./openai.js";

export interface PipelineResult {
  snapshots: SnapshotLog;
  stage: StageIR;
  layout: LayoutResult;
  layouts: LayoutResult[];
  render: RenderResult;
}

export interface RunPipelineOptions {
  encodeMp4?: boolean;
  interpolationFrames?: number;
  frameRate?: number;
}

export interface GeneratePipelineOptions extends RunPipelineOptions {
  maxRetries?: number;
  allowEmit?: boolean;
}

export interface GeneratePipelineResult {
  generation: Extract<GenerateProgramResult, { ok: true }>;
  pipeline: PipelineResult;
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
  const render = renderLottie(snapshots, stage, layouts, registry);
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
    writeJson(path.join(outDir, "layout_results.json"), layouts),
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

  return { snapshots, stage, layout, layouts, render };
}

export async function generatePipeline(
  goal: string,
  outDir: string,
  llmClient: OndaLlmClient,
  options: GeneratePipelineOptions = {},
): Promise<GeneratePipelineResult> {
  const generation = await generateProgram(goal, llmClient, { maxRetries: options.maxRetries, allowEmit: options.allowEmit });
  await mkdir(outDir, { recursive: true });

  if (!generation.ok) {
    await writeJson(path.join(outDir, "generation_attempts.json"), {
      ok: false,
      goal,
      diagnostics: generation.diagnostics,
      attempts: generation.attempts,
      context: generation.context,
    });
    throw new Error(`Generation failed after ${generation.attempts.length} attempt(s). See generation_attempts.json.`);
  }

  // 直接渲染已验证的 program（trace/emit 通吃），不再回写文件再 trace 一遍。
  const interpolationFrames = options.interpolationFrames ?? 4;
  const frameRate = options.frameRate ?? 12;
  const rendered = renderValidatedGeneration(generation.validation, { interpolationFrames });

  const program = generation.program as Record<string, unknown>;
  const sourceWrites: Promise<void>[] = [writeJson(path.join(outDir, "program.json"), program)];
  if (typeof program.emitJs === "string") {
    sourceWrites.push(writeFile(path.join(outDir, "emit.js"), program.emitJs, "utf8"));
  } else {
    sourceWrites.push(writeFile(path.join(outDir, "algorithm.js"), String(program.algorithmJs ?? ""), "utf8"));
    sourceWrites.push(writeJson(path.join(outDir, "watch.json"), program.watch));
  }
  sourceWrites.push(writeJson(path.join(outDir, "manifest.json"), program.manifest));

  const framesDir = path.join(outDir, "frames");
  await writePngFrames(framesDir, rendered.pngFrames);
  const mp4Result = options.encodeMp4 ? await tryEncodeMp4(framesDir, path.join(outDir, "animation.mp4"), frameRate) : undefined;

  await Promise.all([
    ...sourceWrites,
    writeJson(path.join(outDir, "snapshot_log.json"), generation.validation.snapshots),
    writeJson(path.join(outDir, "stage_ir.json"), generation.validation.stage),
    writeJson(path.join(outDir, "layout_result.json"), generation.validation.layouts[0]),
    writeJson(path.join(outDir, "layout_results.json"), generation.validation.layouts),
    writeJson(path.join(outDir, "animation.lottie.json"), rendered.render.lottie),
    writeJson(path.join(outDir, "generation_attempts.json"), {
      ok: true,
      goal,
      attempts: generation.attempts,
      context: generation.context,
      diagnostics: generation.validation.diagnostics,
    }),
    writeJson(path.join(outDir, "render_result.json"), {
      frameCount: rendered.render.frameCount,
      durationMs: rendered.render.durationMs,
      pngFrameCount: rendered.pngFrames.length,
      frameRate,
      interpolationFrames,
      ...(mp4Result?.ok ? { mp4: "animation.mp4" } : {}),
      ...(mp4Result && !mp4Result.ok ? { mp4Error: mp4Result.error } : {}),
      keyframeParams: rendered.render.keyframeParams,
    }),
  ]);

  const pipeline: PipelineResult = {
    snapshots: generation.validation.snapshots,
    stage: generation.validation.stage,
    layout: generation.validation.layouts[0],
    layouts: generation.validation.layouts,
    render: rendered.render,
  };
  return { generation, pipeline };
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

type ParsedArgs =
  | { command: "run"; inputDir: string; outDir: string; encodeMp4: boolean }
  | {
      command: "generate";
      goal: string;
      outDir: string;
      encodeMp4: boolean;
      provider: "claude" | "openai";
      model?: string;
      maxRetries: number;
      reasoningEffort?: string;
      allowEmit: boolean;
    };

function parseArgs(argv: string[]): ParsedArgs {
  if (argv[0] === "run" && argv[1]) {
    return {
      command: "run",
      inputDir: path.resolve(argv[1]),
      outDir: path.resolve(flagValue(argv, "--out") ?? "runs/latest"),
      encodeMp4: !hasFlag(argv, "--no-mp4"),
    };
  }

  if (argv[0] === "generate") {
    const optionStart = firstOptionIndex(argv, 1);
    const goal = argv.slice(1, optionStart).join(" ").trim();
    if (!goal) throw new Error(usage());
    const provider = flagValue(argv, "--provider") ?? "openai";
    if (provider !== "claude" && provider !== "openai") {
      throw new Error("--provider must be 'claude' or 'openai'.");
    }
    return {
      command: "generate",
      goal,
      outDir: path.resolve(flagValue(argv, "--out") ?? "runs/generated"),
      encodeMp4: !hasFlag(argv, "--no-mp4"),
      provider,
      model: flagValue(argv, "--model"),
      reasoningEffort: flagValue(argv, "--reasoning-effort"),
      maxRetries: numericFlag(argv, "--max-retries", 2),
      allowEmit: hasFlag(argv, "--allow-emit"),
    };
  }

  throw new Error(usage());
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === "run") {
    const result = await runPipeline(args.inputDir, args.outDir, { encodeMp4: args.encodeMp4 });
    process.stdout.write(
      `Onda run complete: ${result.snapshots.length} snapshots, ${result.render.frameCount} frames -> ${args.outDir}\n`,
    );
    return;
  }

  const client =
    args.provider === "openai"
      ? createOpenAIResponsesClient({ model: args.model, reasoningEffort: args.reasoningEffort })
      : createClaudeOndaClient({ model: args.model });
  const result = await generatePipeline(args.goal, args.outDir, client, {
    encodeMp4: args.encodeMp4,
    maxRetries: args.maxRetries,
    allowEmit: args.allowEmit,
  });
  process.stdout.write(
    `Onda generate complete: ${result.pipeline.snapshots.length} snapshots, ${result.pipeline.render.frameCount} frames -> ${args.outDir}\n`,
  );
}

function flagValue(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[index + 1] : undefined;
}

function numericFlag(argv: string[], flag: string, fallback: number): number {
  const value = flagValue(argv, flag);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`${flag} must be a non-negative integer.`);
  return parsed;
}

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

function firstOptionIndex(argv: string[], start: number): number {
  const index = argv.findIndex((arg, current) => current >= start && arg.startsWith("--"));
  return index === -1 ? argv.length : index;
}

function usage(): string {
  return [
    "Usage:",
    "  onda run <input-dir> --out <output-dir> [--no-mp4]",
    "  onda generate <goal> --out <output-dir> [--provider openai|claude] [--model <model>] [--max-retries <n>] [--reasoning-effort <effort>] [--allow-emit] [--no-mp4]",
  ].join("\n");
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const modulePath = path.resolve(fileURLToPath(import.meta.url));
if (entryPath === modulePath) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
