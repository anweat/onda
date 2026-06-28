import type { GeneratedOndaProgram, GenerationDiagnostic, GenerationValidationResult } from "./validation.js";
import type { OrchestrationContext } from "./context.js";
import { selectOrchestrationContext } from "./context.js";
import { ondaGenerationTool, type OndaGenerationTool } from "./schema.js";
import { validateGeneration } from "./validation.js";

export interface OndaLlmRequest {
  goal: string;
  attempt: number;
  maxAttempts: number;
  context: OrchestrationContext;
  tool: OndaGenerationTool;
  diagnostics: GenerationDiagnostic[];
  allowEmit: boolean;
}

export interface OndaLlmClient {
  callTool(request: OndaLlmRequest): Promise<unknown>;
}

export interface GenerateProgramOptions {
  maxRetries?: number;
  context?: OrchestrationContext;
  allowEmit?: boolean;
}

export interface GenerationAttempt {
  attempt: number;
  diagnostics: GenerationDiagnostic[];
}

export type GenerateProgramResult =
  | {
      ok: true;
      program: GeneratedOndaProgram;
      validation: Extract<GenerationValidationResult, { ok: true }>;
      attempts: GenerationAttempt[];
      context: OrchestrationContext;
    }
  | {
      ok: false;
      diagnostics: GenerationDiagnostic[];
      attempts: GenerationAttempt[];
      context: OrchestrationContext;
      lastValidation?: GenerationValidationResult;
    };

export async function generateProgram(
  goal: string,
  llmClient: OndaLlmClient,
  options: GenerateProgramOptions = {},
): Promise<GenerateProgramResult> {
  const context = options.context ?? selectOrchestrationContext(goal);
  const maxAttempts = Math.max(1, (options.maxRetries ?? 2) + 1);
  const attempts: GenerationAttempt[] = [];
  let diagnostics: GenerationDiagnostic[] = [];
  let lastValidation: GenerationValidationResult | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidate = await llmClient.callTool({
      goal,
      attempt,
      maxAttempts,
      context,
      tool: ondaGenerationTool,
      diagnostics,
      allowEmit: options.allowEmit ?? false,
    });
    const validation = validateGeneration(candidate, { allowEmit: options.allowEmit ?? false });
    lastValidation = validation;

    if (validation.ok) {
      return {
        ok: true,
        program: candidate as GeneratedOndaProgram,
        validation,
        attempts,
        context,
      };
    }

    diagnostics = validation.diagnostics;
    attempts.push({ attempt, diagnostics });
  }

  return {
    ok: false,
    diagnostics,
    attempts,
    context,
    lastValidation,
  };
}
