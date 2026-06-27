import { describe, expect, it } from "vitest";
import { componentCards, generateProgram, renderValidatedGeneration, selectOrchestrationContext, validateGeneration } from "./index.js";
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
