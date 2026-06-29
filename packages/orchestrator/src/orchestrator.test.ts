import { describe, expect, it } from "vitest";
import { componentCards, generateProgram, ondaGenerationSchema, renderValidatedGeneration, selectOrchestrationContext, validateGeneration } from "./index.js";
import type { GeneratedOndaProgram, GenerationDiagnostic, OndaLlmClient, OndaLlmRequest } from "./index.js";

describe("orchestrator", () => {
  it("validates a generated bubble-sort slice end to end", () => {
    const result = validateGeneration(validBubbleProgram());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.snapshots.length).toBeGreaterThan(1);
      expect(result.stage.nodes.map((node) => node.id)).toContain("array");
      expect(result.layouts).toHaveLength(result.snapshots.length);
    }
  });

  it("returns structured diagnostics for manifest/channel mistakes", () => {
    const result = validateGeneration({
      algorithmJs: "var arr = [1, 2];",
      watch: {
        variables: { arr: { component: "trace/Array1D" } },
        sampling: { strategy: "on_write", targets: ["arr"] },
      },
      manifest: {
        items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.missing" }],
      },
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ source: "manifest", code: "unknown_channel", itemId: "array" }),
    );
  });

  it("selects component cards and examples by concept", () => {
    const context = selectOrchestrationContext("冒泡排序");

    expect(context.componentCards.map((card) => card.id)).toEqual(expect.arrayContaining(["trace/Array1D", "trace/Pointer", "narrator"]));
    expect(context.goldenExamples.map((example) => example.id)).toContain("bubble-sort");
  });

  it("has cards for all builtin components", () => {
    expect(componentCards.map((card) => card.id).sort()).toEqual(
      [
        "narrator",
        "plot/Curve",
        "plot/Point",
        "plot/Trajectory",
        "source-listing",
        "trace/Array1D",
        "trace/Array2D",
        "trace/Pointer",
      ].sort(),
    );
  });

  it("retries LLM tool calls with validation diagnostics", async () => {
    const requests: OndaLlmRequest[] = [];
    const diagnosticsSeenByRetry: GenerationDiagnostic[][] = [];
    const client: OndaLlmClient = {
      async callTool(request) {
        requests.push(request);
        diagnosticsSeenByRetry.push(request.diagnostics);
        return request.attempt === 1
          ? {
              ...validBubbleProgram(),
              manifest: {
                items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.missing" }],
              },
            }
          : validBubbleProgram();
      },
    };

    const result = await generateProgram("讲冒泡排序", client, { maxRetries: 1 });

    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(2);
    expect(diagnosticsSeenByRetry[1]).toContainEqual(expect.objectContaining({ code: "unknown_channel" }));
    expect(result.attempts).toHaveLength(1);
    expect(requests[0].allowEmit).toBe(false);
  });

  it("renders a validated program to in-memory artifacts", () => {
    const validation = validateGeneration(validBubbleProgram());

    expect(validation.ok).toBe(true);
    if (!validation.ok) return;

    const result = renderValidatedGeneration(validation, { interpolationFrames: 2 });

    expect(result.render.lottie).toBeDefined();
    expect(result.pngFrames.length).toBeGreaterThan(validation.snapshots.length);
    expect(Buffer.isBuffer(result.pngFrames[0])).toBe(true);
  });

  it("validates an explicitly allowed emit-mode program end to end", () => {
    const result = validateGeneration(
      {
        mode: "emit",
        emitJs: `
        var arr = [3, 1, 2];
        viz.array("arr", arr);
        viz.step();
        for (var p = 0; p < 2; p++) {
          for (var q = 0; q < 2 - p; q++) {
            if (arr[q] > arr[q + 1]) {
              var t = arr[q]; arr[q] = arr[q + 1]; arr[q + 1] = t;
              viz.swap("arr", q, q + 1);
              viz.step();
            }
          }
        }
      `,
        manifest: {
          items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" }],
        },
      },
      { allowEmit: true },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.snapshots.length).toBeGreaterThan(1);
      expect(result.snapshots[result.snapshots.length - 1].cells.arr.map((c) => c.v)).toEqual([1, 2, 3]);
    }
  });

  it("reports a shape diagnostic when emit mode lacks emitJs", () => {
    const result = validateGeneration(
      {
        mode: "emit",
        manifest: { items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" }] },
      },
      { allowEmit: true },
    );

    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ source: "shape", code: "missing_emit" }));
  });

  it("warns when on-event timeline hooks are missing or fire multiple times", () => {
    const baseProgram = {
      mode: "emit" as const,
      emitJs: `
        viz.array("arr", [1]);
        viz.event("tick");
        viz.step();
        viz.event("tick");
        viz.step();
      `,
      manifest: {
        items: [
          { id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" },
          { id: "narrator", kind: "narrator", role: "overlay" },
        ],
        script: [
          { on: "tick", do: [{ verb: "say", target: "narrator", args: { text: "Tick." } }] },
          { on: "missing", do: [{ verb: "say", target: "narrator", args: { text: "Missing." } }] },
        ],
      },
    };

    const result = validateGeneration(baseProgram, { allowEmit: true });

    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: "manifest", code: "event_multiple_matches", severity: "warning", path: "script[0].on" }),
        expect.objectContaining({ source: "manifest", code: "event_not_found", severity: "warning", path: "script[1].on" }),
      ]),
    );
  });

  it("accepts single-match, scoped, and at timeline hooks without event warnings", () => {
    const result = validateGeneration(
      {
        mode: "emit",
        emitJs: `
          viz.array("arr", [1]);
          viz.event("hit");
          viz.step();
          viz.event("scoped");
          viz.step();
        `,
        manifest: {
          items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" }],
          script: [
            { on: "hit", do: [{ verb: "focus", target: "array" }] },
            { on: "main.scoped", do: [{ verb: "focus", target: "array" }] },
            { at: 0, do: [{ verb: "focus", target: "array" }] },
          ],
        },
      },
      { allowEmit: true },
    );

    expect(result.ok).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.code.startsWith("event_"))).toEqual([]);
  });

  it("validates trace-mode scoped on-event hooks", () => {
    const program = validBubbleProgram();
    program.manifest.script = [
      { on: "swap", do: [{ verb: "focus", target: "array" }] },
      { on: "global.swap", do: [{ verb: "focus", target: "array" }] },
      { on: "other.swap", do: [{ verb: "focus", target: "array" }] },
    ];

    const result = validateGeneration(program);

    expect(result.ok).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.code.startsWith("event_"))).toEqual([
      expect.objectContaining({ source: "manifest", code: "event_not_found", severity: "warning", path: "script[2].on" }),
    ]);
  });

  it("warns when trace-mode on-event hooks match multiple snapshots", () => {
    const program = validBubbleProgram() as Extract<GeneratedOndaProgram, { algorithmJs: string }>;
    program.algorithmJs = `
function bubbleSort(arr) {
  var i = 0;
  if (arr[0] > arr[1]) {
    var first = arr[0];
    arr[0] = arr[1];
    arr[1] = first;
  }
  if (arr[1] > arr[2]) {
    var second = arr[1];
    arr[1] = arr[2];
    arr[2] = second;
  }
}
bubbleSort([3, 1, 2]);
`;
    program.manifest.script = [{ on: "global.swap", do: [{ verb: "focus", target: "array" }] }];

    const result = validateGeneration(program);

    expect(result.ok).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.code.startsWith("event_"))).toEqual([
      expect.objectContaining({ source: "manifest", code: "event_multiple_matches", severity: "warning", path: "script[0].on" }),
    ]);
  });

  it("does not execute emit mode unless explicitly allowed", () => {
    const result = validateGeneration({
      mode: "emit",
      emitJs: `throw new Error("should not run");`,
      manifest: { items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" }] },
    });

    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ source: "shape", code: "emit_not_allowed" }));
  });

  it("rejects programs that mix trace and emit frontends", () => {
    const result = validateGeneration(
      {
        mode: "emit",
        emitJs: `viz.array("arr", [1]); viz.step();`,
        algorithmJs: "var arr = [1];",
        watch: { variables: { arr: { component: "trace/Array1D" } }, sampling: { strategy: "on_write" } },
        manifest: { items: [{ id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" }] },
      },
      { allowEmit: true },
    );

    expect(result.ok).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ source: "shape", code: "mixed_data_frontends" }));
  });

  it("constrains the generation schema to trace or emit shapes", () => {
    expect(ondaGenerationSchema.oneOf).toHaveLength(2);
    expect(ondaGenerationSchema.oneOf[0]).toMatchObject({ required: ["algorithmJs", "watch", "manifest"] });
    expect(ondaGenerationSchema.oneOf[1]).toMatchObject({ required: ["mode", "emitJs", "manifest"] });
  });
});

function validBubbleProgram(): GeneratedOndaProgram {
  return {
    algorithmJs: `
function bubbleSort(arr) {
  var i = 0;
  if (arr[0] > arr[1]) {
    var tmp = arr[0];
    arr[0] = arr[1];
    arr[1] = tmp;
  }
}
bubbleSort([2, 1]);
`,
    watch: {
      variables: {
        arr: { component: "trace/Array1D", identity: "by_value" },
        i: { component: "trace/Pointer", into: "arr", label: "i" },
      },
      sampling: { strategy: "on_write", targets: ["arr"] },
    },
    manifest: {
      beat: 2,
      items: [
        { id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" },
        { id: "ptr_i", kind: "trace/Pointer", role: { indicator: "array" }, bind: "snapshot.i", style: { label: "i" } },
        { id: "narrator", kind: "narrator", role: "overlay" },
      ],
      script: [{ at: 0, do: [{ verb: "say", target: "narrator", args: { text: "Compare adjacent values." } }] }],
    },
  };
}
