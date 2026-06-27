import { describe, expect, it } from "vitest";
import type { WatchConfig } from "@onda/contracts";
import { traceCode } from "./instrument.js";

const watch: WatchConfig = {
  variables: {
    arr: { component: "Array1D", identity: "by_value" },
    i: { component: "Pointer", into: "arr", label: "i" },
    j: { component: "Pointer", into: "arr", label: "j" },
  },
  sampling: { strategy: "on_write", targets: ["arr"] },
  scope: { entry: "bubbleSort" },
};

const bubbleSortCode = `
function bubbleSort(arr) {
  var n = arr.length;
  for (var i = 0; i < n; i++) {
    for (var j = 0; j < n - i - 1; j++) {
      if (arr[j] > arr[j + 1]) {
        var tmp = arr[j];
        arr[j] = arr[j + 1];
        arr[j + 1] = tmp;
      }
    }
  }
}

var arr = [3, 1, 2];
bubbleSort(arr);
`;

describe("traceCode", () => {
  it("executes bubble sort code and preserves cell identity through temp-variable swaps", () => {
    const log = traceCode(bubbleSortCode, watch);

    expect(log.length).toBeGreaterThan(3);
    expect(log.every((snapshot) => snapshot.line > 0)).toBe(true);
    expect(log[log.length - 1].cells.arr.map((cell) => cell.v)).toEqual([1, 2, 3]);

    const idOfValue3 = log[0].cells.arr.find((cell) => cell.v === 3)!.id;
    for (const snapshot of log) {
      expect(snapshot.cells.arr.find((cell) => cell.v === 3)?.id).toBe(idOfValue3);
    }

    const swaps = log.flatMap((snapshot) => snapshot.events).filter((event) => event.type === "swap");
    const compares = log.flatMap((snapshot) => snapshot.events).filter((event) => event.type === "compare");
    expect(swaps).toHaveLength(2);
    expect(compares.length).toBeGreaterThanOrEqual(3);
  });
});
