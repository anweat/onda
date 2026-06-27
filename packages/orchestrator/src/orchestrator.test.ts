import { describe, expect, it } from "vitest";
import { selectOrchestrationContext, validateGeneration } from "./index.js";

describe("orchestrator", () => {
  it("validates a generated bubble-sort slice end to end", () => {
    const result = validateGeneration({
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
    });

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
    const context = selectOrchestrationContext("讲冒泡排序，带数组指针和旁白");

    expect(context.componentCards.map((card) => card.id)).toEqual(expect.arrayContaining(["trace/Array1D", "trace/Pointer", "narrator"]));
    expect(context.goldenExamples.map((example) => example.id)).toContain("bubble-sort");
  });
});
