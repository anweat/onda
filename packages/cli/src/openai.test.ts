import { describe, expect, it } from "vitest";
import { ondaGenerationTool, selectOrchestrationContext, type OndaLlmRequest } from "@onda/orchestrator";
import { createOpenAIResponsesClient } from "./openai.js";

describe("createOpenAIResponsesClient", () => {
  it("calls the Responses API with an Onda tool schema and parses function arguments", async () => {
    const calls: Array<{ url: string; init: { method: string; headers: Record<string, string>; body: string } }> = [];
    const program = {
      algorithmJs: "var arr = [1, 2];",
      watch: { variables: { arr: { component: "trace/Array1D" } }, sampling: { strategy: "on_write", targets: ["arr"] } },
      manifest: { items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" }] },
    };
    const fetch = async (url: string, init: { method: string; headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        async text() {
          return "";
        },
        async json() {
          return {
            output: [
              {
                type: "function_call",
                name: "generate_onda_program",
                arguments: JSON.stringify(program),
              },
            ],
          };
        },
      };
    };

    const client = createOpenAIResponsesClient({ apiKey: "test-key", model: "gpt-test", reasoningEffort: "default", fetch });
    const result = await client.callTool(request());
    const body = JSON.parse(calls[0].init.body) as {
      model: string;
      tools: Array<{ type: string; name: string; strict: boolean }>;
      tool_choice: { type: string; name: string };
      reasoning?: unknown;
    };

    expect(result).toEqual(program);
    expect(calls[0].url).toBe("https://api.openai.com/v1/responses");
    expect(calls[0].init.headers.authorization).toBe("Bearer test-key");
    expect(body.model).toBe("gpt-test");
    expect(body.tools[0]).toMatchObject({ type: "function", name: "generate_onda_program", strict: true });
    expect(body.tool_choice).toEqual({ type: "function", name: "generate_onda_program" });
    expect(body.reasoning).toBeUndefined();
  });
});

function request(): OndaLlmRequest {
  return {
    goal: "讲冒泡排序",
    attempt: 1,
    maxAttempts: 2,
    context: selectOrchestrationContext("讲冒泡排序"),
    tool: ondaGenerationTool,
    diagnostics: [],
    allowEmit: false,
  };
}
