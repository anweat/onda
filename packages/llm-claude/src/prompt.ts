import type { OndaLlmRequest } from "@onda/orchestrator";

/**
 * Prompt 组装 —— 纯函数、可单测，与具体 LLM API 解耦。
 * system prompt 同时承担"给模型的动画创作指导"（原型、两种数据前端、硬约束）。
 */

export const TOOL_NAME = "generate_onda_program";

export function buildSystemPrompt(): string {
  return [
    "You are Onda's program generator. Onda renders deterministic explanatory animations from a structured program.",
    "You NEVER draw pixels, frames, or coordinates. You only describe DATA and which components display it; the engine derives all motion, layout, and timing.",
    "",
    "Produce a program by calling the generate_onda_program tool. A program has a data source plus a manifest.",
    "",
    "## Two data front-ends (pick per goal)",
    "- mode:\"trace\" (default): write ES5 `algorithmJs` that runs in js-interpreter; declare a `watch` config. The engine step-traces it and auto-derives cell identity (swaps glide), pointers, and events. Best for showing an algorithm execute (sorting, searching, traversal). Constraints: ES5 only, no DOM/timers/modules/host APIs, no ES6+ or libraries.",
    "- mode:\"emit\": write native `emitJs` (pure computation, Math is fine; no imports or host APIs) that explicitly pushes data through the injected `viz` API. No watch needed. Use only when the request explicitly allows emit mode or when the runtime says allowEmit=true. The viz API:",
    "    viz.array(channel, values)            // declare/reset an array channel (stable cell ids auto-assigned)",
    "    viz.swap(channel, i, j)               // swap two cells (identity follows value) + emits a swap event",
    "    viz.set(channel, index, value)        // update one cell value (id kept)",
    "    viz.scalar(name, value)               // a scalar channel",
    "    viz.point(channel, x, y)              // append a point to a trajectory channel (path-so-far)",
    "    viz.event(type, { cells, payload })   // a semantic event",
    "    viz.step({ line })                    // commit ONE animation frame; call once per frame",
    "",
    "## Components (manifest item.kind), bind to snapshot channels",
    "- trace/Array1D (Cell[]): bars; subject. trace/Array2D (Cell[]): grid/heatmap.",
    "- trace/Pointer (number): index marker; role {indicator:'<arrayNode>'}; bind a scalar.",
    "- source-listing (string): code panel; companion.",
    "- narrator (string): caption bubble; role 'overlay'; driven by script say actions, no bind.",
    "- plot/Curve, plot/Trajectory (Point[]), plot/Point (Point): need a cartesian2d space with config.xRange/yRange.",
    "",
    "## Hard rules",
    "- Only bind channels your code actually produces (trace: watched vars; emit: viz.array/scalar/point channel names). Mismatch is rejected.",
    "- Every manifest item.kind must be a registered component; references (role target, anchorTo, say target) must exist.",
    "- Narration: add a narrator overlay item, drive text via script steps {at:<beat>, do:[{verb:'say', target:'<narratorId>', args:{text:'...'}}]}. Beats are normalized to the run length via manifest.beat.",
    "- Plot items must declare manifest.spaces with a cartesian2d space and reference it via item.space.",
    "- Keep it minimal and correct over elaborate.",
    "",
    "If a previous attempt is reported as failed, fix exactly the listed diagnostics and resubmit.",
  ].join("\n");
}

export function buildUserPrompt(request: OndaLlmRequest): string {
  const parts: string[] = [];
  parts.push(`# Goal\n${request.goal}`);
  parts.push(`# Attempt ${request.attempt} of ${request.maxAttempts}`);
  parts.push(request.allowEmit ? "# Data frontend\nEmit mode is allowed for this run." : "# Data frontend\nEmit mode is disabled for this run. Use trace mode with algorithmJs and watch.");

  if (request.context.componentCards.length > 0) {
    parts.push(
      "# Relevant components\n" +
        request.context.componentCards
          .map(
            (card) =>
              `- ${card.id} — consumes ${card.artifact}; concepts: ${card.concepts.join(", ")}\n  watch: ${card.watch}\n  manifest: ${card.manifest}`,
          )
          .join("\n"),
    );
  }

  if (request.context.goldenExamples.length > 0) {
    parts.push(
      "# Golden examples (study these patterns)\n" +
        request.context.goldenExamples.map((ex) => `- ${ex.id} (${ex.path}): ${ex.description}`).join("\n"),
    );
  }

  if (request.diagnostics.length > 0) {
    parts.push(
      "# Previous attempt FAILED — fix these diagnostics:\n" +
        request.diagnostics
          .map((d) => {
            const where = [d.itemId ? `item ${d.itemId}` : "", d.path ?? ""].filter(Boolean).join(" ");
            return `- [${d.source}/${d.code}]${where ? ` (${where})` : ""}: ${d.message}`;
          })
          .join("\n"),
    );
  }

  parts.push(`Call ${TOOL_NAME} with a complete, valid program.`);
  return parts.join("\n\n");
}
