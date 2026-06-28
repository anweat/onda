import { describe, expect, it } from "vitest";
import type { OndaLlmRequest } from "@onda/orchestrator";
import { ondaGenerationTool, selectOrchestrationContext } from "@onda/orchestrator";
import { buildSystemPrompt, buildUserPrompt } from "./prompt.js";

function request(overrides: Partial<OndaLlmRequest> = {}): OndaLlmRequest {
  return {
    goal: "讲冒泡排序，带数组和旁白",
    attempt: 1,
    maxAttempts: 3,
    context: selectOrchestrationContext("讲冒泡排序，带数组和旁白"),
    tool: ondaGenerationTool,
    diagnostics: [],
    allowEmit: false,
    ...overrides,
  };
}

describe("prompt", () => {
  it("system prompt encodes the no-pixels rule and both data front-ends", () => {
    const sys = buildSystemPrompt();
    expect(sys).toContain("NEVER draw pixels");
    expect(sys).toContain('mode:"trace"');
    expect(sys).toContain('mode:"emit"');
    expect(sys).toContain("viz.step");
  });

  it("user prompt disables emit unless the runner allows it", () => {
    expect(buildUserPrompt(request())).toContain("Emit mode is disabled");
    expect(buildUserPrompt(request({ allowEmit: true }))).toContain("Emit mode is allowed");
  });

  it("user prompt includes goal, relevant components, and golden examples", () => {
    const p = buildUserPrompt(request());
    expect(p).toContain("讲冒泡排序");
    expect(p).toContain("trace/Array1D");
    expect(p).toContain("bubble-sort");
  });

  it("user prompt surfaces prior diagnostics on retry", () => {
    const p = buildUserPrompt(
      request({
        attempt: 2,
        diagnostics: [
          { source: "manifest", code: "unknown_channel", severity: "error", itemId: "array", message: "binds snapshot.missing" },
        ],
      }),
    );
    expect(p).toContain("Previous attempt FAILED");
    expect(p).toContain("unknown_channel");
    expect(p).toContain("binds snapshot.missing");
  });
});
