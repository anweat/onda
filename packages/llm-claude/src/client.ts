import { ondaGenerationSchema, type OndaLlmClient, type OndaLlmRequest } from "@onda/orchestrator";
import { TOOL_NAME, buildSystemPrompt, buildUserPrompt } from "./prompt.js";

/**
 * Claude 适配器 —— 裸 fetch 调 Anthropic Messages API（与 openai.ts 同风格，无 SDK 依赖）。
 * `fetch` 可注入，便于用 stub 单测，不需要真实 API key/网络。
 *
 * 调用形态按标准 Messages tool-use 写：tools[{name,description,input_schema}] + tool_choice:{type:"tool"}，
 * 从 content 里取 type==="tool_use" 的 block.input。建议在 `claude-api` 技能可用时复核一次细节。
 */

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/** 默认最新 Claude Opus；可换 claude-sonnet-4-6 / claude-haiku-4-5-20251001。 */
export const DEFAULT_CLAUDE_MODEL = "claude-opus-4-8";

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }>;

export interface ClaudeOndaClientOptions {
  apiKey?: string;
  model?: string;
  maxTokens?: number;
  fetch?: FetchLike;
}

export function createClaudeOndaClient(options: ClaudeOndaClientOptions = {}): OndaLlmClient {
  const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY ?? process.env.ONDA_ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ANTHROPIC_API_KEY or ONDA_ANTHROPIC_API_KEY for `onda generate`.");
  }

  const fetchFn = options.fetch ?? (globalThis as { fetch?: FetchLike }).fetch;
  if (!fetchFn) throw new Error("This Node.js runtime does not provide fetch; use Node 18+.");

  const model = options.model ?? process.env.ONDA_CLAUDE_MODEL ?? DEFAULT_CLAUDE_MODEL;
  const maxTokens = options.maxTokens ?? 8192;

  return {
    async callTool(request: OndaLlmRequest): Promise<unknown> {
      const body = JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: buildSystemPrompt(),
        tools: [
          {
            name: TOOL_NAME,
            description: request.tool.function.description,
            input_schema: ondaGenerationSchema,
          },
        ],
        tool_choice: { type: "tool", name: TOOL_NAME },
        messages: [{ role: "user", content: buildUserPrompt(request) }],
      });

      const response = await fetchFn(ANTHROPIC_MESSAGES_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body,
      });

      if (!response.ok) {
        throw new Error(`Anthropic Messages API failed (${response.status}): ${await response.text()}`);
      }

      return extractToolInput(await response.json());
    },
  };
}

function extractToolInput(response: unknown): unknown {
  if (!isRecord(response) || !Array.isArray(response.content)) {
    throw new Error("Anthropic response did not include a content array.");
  }
  const block = response.content.find(
    (item): item is Record<string, unknown> => isRecord(item) && item.type === "tool_use" && item.name === TOOL_NAME,
  );
  if (!block || block.input === undefined) {
    throw new Error(`Anthropic response did not include tool_use '${TOOL_NAME}'.`);
  }
  return block.input;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
