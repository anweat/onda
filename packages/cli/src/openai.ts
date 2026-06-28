import type { OndaGenerationTool, OndaLlmClient, OndaLlmRequest } from "@onda/orchestrator";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const DEFAULT_OPENAI_MODEL = "gpt-5.5";

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }>;

export interface OpenAIResponsesClientOptions {
  apiKey?: string;
  model?: string;
  reasoningEffort?: string;
  fetch?: FetchLike;
}

export function createOpenAIResponsesClient(options: OpenAIResponsesClientOptions = {}): OndaLlmClient {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY ?? process.env.ONDA_OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing OPENAI_API_KEY or ONDA_OPENAI_API_KEY for `onda generate`.");
  }

  const fetchFn = options.fetch ?? (globalThis as { fetch?: FetchLike }).fetch;
  if (!fetchFn) throw new Error("This Node.js runtime does not provide fetch; use Node 18+.");

  const model = options.model ?? process.env.ONDA_OPENAI_MODEL ?? DEFAULT_OPENAI_MODEL;
  const reasoningEffort = options.reasoningEffort ?? process.env.ONDA_OPENAI_REASONING ?? "low";

  return {
    async callTool(request) {
      const body = JSON.stringify(buildResponsesRequest(request, model, reasoningEffort));
      const response = await fetchFn(OPENAI_RESPONSES_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body,
      });

      if (!response.ok) {
        throw new Error(`OpenAI Responses API failed (${response.status}): ${await response.text()}`);
      }

      return extractToolArguments(await response.json(), request.tool.function.name);
    },
  };
}

function buildResponsesRequest(request: OndaLlmRequest, model: string, reasoningEffort: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model,
    instructions: [
      "You generate deterministic Onda animation programs.",
      "Call the provided function tool exactly once.",
      "Return ES5 JavaScript runnable by js-interpreter: no DOM, timers, modules, imports, async, classes, or host APIs.",
      "Use emit mode only when allowEmit is true; otherwise produce trace mode with algorithmJs and watch.",
      "Keep loops finite and small enough for tracing.",
      "Ensure watch variables and manifest bindings name channels that the algorithm actually produces.",
      "Use the supplied component cards and golden examples as constraints, not as text to copy blindly.",
      "If diagnostics are provided, fix the referenced source/code/path/itemId issues in the next tool call.",
    ].join("\n"),
    input: JSON.stringify(
      {
        goal: request.goal,
        attempt: request.attempt,
        maxAttempts: request.maxAttempts,
        componentCards: request.context.componentCards,
        goldenExamples: request.context.goldenExamples,
        diagnostics: request.diagnostics,
        allowEmit: request.allowEmit,
      },
      null,
      2,
    ),
    tools: [toResponsesFunctionTool(request.tool)],
    tool_choice: { type: "function", name: request.tool.function.name },
    parallel_tool_calls: false,
    store: false,
  };

  if (reasoningEffort && reasoningEffort !== "default") {
    payload.reasoning = { effort: reasoningEffort };
  }

  return payload;
}

function toResponsesFunctionTool(tool: OndaGenerationTool): Record<string, unknown> {
  return {
    type: "function",
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
    strict: true,
  };
}

function extractToolArguments(response: unknown, toolName: string): unknown {
  if (!isRecord(response) || !Array.isArray(response.output)) {
    throw new Error("OpenAI response did not include an output array.");
  }

  const call = response.output.find(
    (item): item is Record<string, unknown> => isRecord(item) && item.type === "function_call" && item.name === toolName,
  );
  if (!call || typeof call.arguments !== "string") {
    throw new Error(`OpenAI response did not include function call '${toolName}'.`);
  }

  try {
    return JSON.parse(call.arguments);
  } catch (error) {
    throw new Error(`OpenAI function call '${toolName}' returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
