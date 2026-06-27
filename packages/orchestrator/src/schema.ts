const componentKinds = [
  "trace/Array1D",
  "trace/Array2D",
  "trace/Pointer",
  "source-listing",
  "narrator",
  "plot/Curve",
  "plot/Trajectory",
  "plot/Point",
] as const;

const verbs = ["appear", "disappear", "move", "morph", "highlight", "wait", "say", "focus"] as const;

export const ondaGenerationSchema = {
  type: "object",
  additionalProperties: false,
  required: ["algorithmJs", "watch", "manifest"],
  properties: {
    algorithmJs: {
      type: "string",
      description: "ES5 JavaScript algorithm code that can run in js-interpreter. Avoid DOM, timers, modules, and host APIs.",
    },
    watch: {
      type: "object",
      additionalProperties: false,
      required: ["variables", "sampling"],
      properties: {
        variables: {
          type: "object",
          minProperties: 1,
          additionalProperties: {
            type: "object",
            additionalProperties: false,
            required: ["component"],
            properties: {
              component: { type: "string", enum: componentKinds },
              identity: { type: "string", enum: ["by_value", "by_index"] },
              into: { type: "string" },
              x: { type: "string" },
              y: { type: "string" },
              label: { type: "string" },
              highlight_on: { type: "string" },
            },
          },
        },
        sampling: {
          type: "object",
          additionalProperties: false,
          required: ["strategy"],
          properties: {
            strategy: { type: "string", enum: ["on_write", "every_nth", "on_external_loop", "on_event", "adaptive"] },
            targets: { type: "array", items: { type: "string" } },
            n: { type: "integer", minimum: 1 },
            debounce_ms: { type: "number", minimum: 0 },
          },
        },
        scope: {
          type: "object",
          additionalProperties: false,
          properties: { entry: { type: "string" } },
        },
        assertions: { type: "array" },
      },
    },
    manifest: {
      type: "object",
      additionalProperties: false,
      required: ["items"],
      properties: {
        beat: { type: "number", minimum: 0 },
        spaces: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "adapter"],
            properties: {
              id: { type: "string" },
              adapter: { type: "string", enum: ["pixel", "cartesian2d", "geometry2d"] },
              config: { type: "object" },
            },
          },
        },
        items: {
          type: "array",
          minItems: 1,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "kind", "role"],
            properties: {
              id: { type: "string" },
              kind: { type: "string", enum: componentKinds },
              role: {
                oneOf: [
                  { type: "string", enum: ["subject", "overlay"] },
                  { type: "object", additionalProperties: false, required: ["companion"], properties: { companion: { type: "string" } } },
                  { type: "object", additionalProperties: false, required: ["comparison"], properties: { comparison: { type: "string" } } },
                  { type: "object", additionalProperties: false, required: ["annotation"], properties: { annotation: { type: "string" } } },
                  { type: "object", additionalProperties: false, required: ["indicator"], properties: { indicator: { type: "string" } } },
                ],
              },
              space: { type: "string" },
              target: { type: "string" },
              bind: { type: "string", description: "Snapshot channel reference, usually snapshot.<variable>." },
              style: { type: "object" },
            },
          },
        },
        script: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["do"],
            properties: {
              at: { type: "number", minimum: 0 },
              on: { type: "string" },
              do: {
                type: "array",
                minItems: 1,
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["verb"],
                  properties: {
                    verb: { type: "string", enum: verbs },
                    target: { type: "string" },
                    duration: { oneOf: [{ type: "number", minimum: 0 }, { type: "string", enum: ["auto"] }] },
                    args: { type: "object" },
                  },
                },
              },
            },
          },
        },
        emphasis: { type: "string" },
        canvas: {
          type: "object",
          additionalProperties: false,
          required: ["width", "height"],
          properties: {
            width: { type: "number", minimum: 1 },
            height: { type: "number", minimum: 1 },
            background: { type: "string" },
          },
        },
      },
    },
  },
} as const;

export const ondaGenerationTool = {
  type: "function",
  function: {
    name: "generate_onda_program",
    description: "Generate an Onda algorithm.js, watch config, and manifest for a deterministic animation.",
    parameters: ondaGenerationSchema,
  },
} as const;

export type OndaGenerationTool = typeof ondaGenerationTool;
