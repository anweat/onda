import { describe, expect, it } from "vitest";
import { ondaGenerationTool, selectOrchestrationContext, type OndaLlmRequest } from "@onda/orchestrator";
import { createClaudeOndaClient } from "./client.js";

function request(): OndaLlmRequest {
  return {
    goal: "讲冒泡排序",
    attempt: 1,
    maxAttempts: 3,
    context: selectOrchestrationContext("讲冒泡排序"),
    tool: ondaGenerationTool,
    diagnostics: [],
    allowEmit: false,
  };
}

describe("createClaudeOndaClient", () => {
  it("posts a tool-use request and extracts the program input", async () => {
    let captured: { url: string; init: { headers: Record<string, string>; body: string } } | undefined;
    const client = createClaudeOndaClient({
      apiKey: "test-key",
      fetch: async (url, init) => {
        captured = { url, init };
        return {
          ok: true,
          status: 200,
          text: async () => "",
          json: async () => ({
            content: [
              { type: "text", text: "ok" },
              { type: "tool_use", name: "generate_onda_program", input: { mode: "emit", emitJs: "x", manifest: { items: [] } } },
            ],
          }),
        };
      },
    });

    const out = await client.callTool(request());

    expect(out).toMatchObject({ mode: "emit" });
    expect(captured?.url).toContain("anthropic.com");
    expect(captured?.init.headers["x-api-key"]).toBe("test-key");
    const body = JSON.parse(captured!.init.body) as Record<string, any>;
    expect(body.model).toBe("claude-opus-4-8");
    expect(body.tools[0].name).toBe("generate_onda_program");
    expect(body.tool_choice).toMatchObject({ type: "tool", name: "generate_onda_program" });
  });

  it("throws on a non-ok response", async () => {
    const client = createClaudeOndaClient({
      apiKey: "test-key",
      fetch: async () => ({ ok: false, status: 429, text: async () => "rate limited", json: async () => ({}) }),
    });

    await expect(client.callTool(request())).rejects.toThrow(/429/);
  });

  it("throws when no tool_use block is returned", async () => {
    const client = createClaudeOndaClient({
      apiKey: "test-key",
      fetch: async () => ({ ok: true, status: 200, text: async () => "", json: async () => ({ content: [{ type: "text", text: "no tool" }] }) }),
    });

    await expect(client.callTool(request())).rejects.toThrow(/tool_use/);
  });
});
