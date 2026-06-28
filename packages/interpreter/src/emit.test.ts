import { describe, expect, it } from "vitest";
import { traceEmit } from "./emit.js";

describe("traceEmit", () => {
  it("bubble sort via emit keeps cell identity through explicit swaps", () => {
    const emitJs = `
      var arr = [3, 1, 2];
      viz.array("arr", arr);
      viz.step({ line: 1 });
      var n = arr.length;
      for (var i = 0; i < n; i++) {
        for (var j = 0; j < n - 1 - i; j++) {
          viz.scalar("j", j);
          if (arr[j] > arr[j + 1]) {
            viz.event("compare", { payload: { i: j, j: j + 1 } });
            var t = arr[j];
            arr[j] = arr[j + 1];
            arr[j + 1] = t;
            viz.swap("arr", j, j + 1);
            viz.step({ line: 8 });
          }
        }
      }
    `;

    const log = traceEmit(emitJs, { scope: "bubbleSort" });

    expect(log[0].cells.arr.map((c) => c.v)).toEqual([3, 1, 2]);
    expect(log[log.length - 1].cells.arr.map((c) => c.v)).toEqual([1, 2, 3]);

    // 值 3 的 cell id 全程不变（身份随值移动）
    const idOfValue3 = log[0].cells.arr.find((c) => c.v === 3)!.id;
    for (const snap of log) {
      expect(snap.cells.arr.find((c) => c.v === 3)?.id).toBe(idOfValue3);
    }
    expect(log[log.length - 1].cells.arr[2].id).toBe(idOfValue3);

    const swaps = log.flatMap((s) => s.events).filter((e) => e.type === "swap");
    expect(swaps).toHaveLength(2);
    expect(log.every((s) => s.scope === "bubbleSort")).toBe(true);
  });

  it("gradient descent via emit accumulates a point trajectory", () => {
    const emitJs = `
      var theta = 2.5;
      var lr = 0.5;
      for (var k = 0; k < 3; k++) {
        var loss = theta * theta;
        viz.scalar("theta", theta);
        viz.point("path", theta, loss);
        viz.step();
        theta = theta - lr * (2 * theta);
      }
    `;

    const log = traceEmit(emitJs, { scope: "gd" });

    expect(log).toHaveLength(3);
    expect(log[0].points?.path).toEqual([{ x: 2.5, y: 6.25 }]);
    expect(log[2].points?.path).toHaveLength(3);
    // path-so-far：每帧点数单调增长
    expect(log.map((s) => s.points?.path?.length)).toEqual([1, 2, 3]);
  });

  it("rejects out-of-range index", () => {
    expect(() => traceEmit(`viz.array("a", [1, 2]); viz.swap("a", 0, 5); viz.step();`)).toThrow(/out of range/);
  });

  it("rejects swap on an undeclared channel", () => {
    expect(() => traceEmit(`viz.swap("ghost", 0, 1);`)).toThrow(/not declared/);
  });

  it("guards against runaway step counts", () => {
    expect(() => traceEmit(`viz.array("a", [1]); while (true) { viz.step(); }`, { maxSnapshots: 50 })).toThrow(/maxSnapshots/);
  });
});
