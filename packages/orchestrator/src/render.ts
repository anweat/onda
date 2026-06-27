import type { RenderResult } from "@onda/contracts";
import { createBuiltinRegistry } from "@onda/components";
import { renderLottie, renderPngFrames, type CanvasRenderOptions } from "@onda/renderer";
import type { GenerationDiagnostic, GenerationValidationResult } from "./validation.js";
import { validateGeneration } from "./validation.js";

export interface GenerationRenderOptions extends CanvasRenderOptions {}

export type GenerationRenderResult =
  | {
      ok: true;
      validation: Extract<GenerationValidationResult, { ok: true }>;
      render: RenderResult;
      pngFrames: Buffer[];
    }
  | {
      ok: false;
      diagnostics: GenerationDiagnostic[];
      validation: GenerationValidationResult;
    };

export function renderGeneration(input: unknown, options: GenerationRenderOptions = {}): GenerationRenderResult {
  const validation = validateGeneration(input);
  if (!validation.ok) return { ok: false, diagnostics: validation.diagnostics, validation };

  return renderValidatedGeneration(validation, options);
}

export function renderValidatedGeneration(
  validation: Extract<GenerationValidationResult, { ok: true }>,
  options: GenerationRenderOptions = {},
): Extract<GenerationRenderResult, { ok: true }> {
  const registry = createBuiltinRegistry();
  const render = renderLottie(validation.snapshots, validation.stage, validation.layouts[0], registry);
  const pngFrames = renderPngFrames(validation.snapshots, validation.stage, validation.layouts, registry, options);

  return {
    ok: true,
    validation,
    render,
    pngFrames,
  };
}
