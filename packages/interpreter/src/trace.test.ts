import { describe, it, expect } from "vitest";
import type { WatchConfig } from "@onda/contracts";
import { trace } from "./trace.js";
import type { RWOp } from "./rwop.js";

/**
 * M1 验收：冒泡排序 [3,1,2] 的读写流。
 * 核心断言——交换后 cell id 随值移动（身份稳定），而非随下标。
 */
const watch: WatchConfig = {
  variables: {
    arr: { component: "Array1D", role: "subject", identity: "by_value" } as never,
  },
  sampling: { strategy: "on_write", targets: ["arr"] },
};

const byIndexWatch: WatchConfig = {
  variables: {
    arr: { component: "Array1D", role: "subject", identity: "by_index" } as never,
  },
  sampling: { strategy: "on_write", targets: ["arr"] },
};

const trajectoryWatch: WatchConfig = {
  variables: {
    theta: { component: "plot/Point" },
    loss: { component: "plot/Point" },
    path: { component: "plot/Trajectory", x: "theta", y: "loss" },
  },
  sampling: { strategy: "on_write", targets: ["path"] },
};

// 手写冒泡排序 [3,1,2] 的 RWOp 流（compare = 两读一语句；swap = 两写一语句）。
function bubbleOps(): RWOp[] {
  const S = "bubbleSort";
  return [
    { kind: "init", container: "arr", values: [3, 1, 2], line: 1, scope: S },
    // i=0, j=0: compare arr[0]=3, arr[1]=1 → swap → [1,3,2]
    { kind: "read", container: "arr", index: 0, line: 4, stmt: 1 },
    { kind: "read", container: "arr", index: 1, line: 4, stmt: 1 },
    { kind: "write", container: "arr", index: 0, value: 1, line: 5, stmt: 2, scope: S },
    { kind: "write", container: "arr", index: 1, value: 3, line: 5, stmt: 2, scope: S },
    // i=0, j=1: compare arr[1]=3, arr[2]=2 → swap → [1,2,3]
    { kind: "read", container: "arr", index: 1, line: 4, stmt: 3 },
    { kind: "read", container: "arr", index: 2, line: 4, stmt: 3 },
    { kind: "write", container: "arr", index: 1, value: 2, line: 5, stmt: 4, scope: S },
    { kind: "write", container: "arr", index: 2, value: 3, line: 5, stmt: 4, scope: S },
    // i=1, j=0: compare arr[0]=1, arr[1]=2 → no swap
    { kind: "read", container: "arr", index: 0, line: 4, stmt: 5 },
    { kind: "read", container: "arr", index: 1, line: 4, stmt: 5 },
  ];
}

describe("trace — 身份追踪与事件提升", () => {
  const log = trace(bubbleOps(), watch);

  it("落出初始帧 + 每个比较/交换语句一帧", () => {
    // init(1) + 2 compare-with-swap(2) + 1 compare-no-swap(1) ... 实际：
    // frame0 init / frame1 compare j0 / frame2 swap j0 / frame3 compare j1 / frame4 swap j1 / frame5 compare i1j0
    expect(log).toHaveLength(6);
    expect(log[0].cells.arr.map((c) => c.v)).toEqual([3, 1, 2]);
  });

  it("最终数组已排序", () => {
    const last = log[log.length - 1];
    expect(last.cells.arr.map((c) => c.v)).toEqual([1, 2, 3]);
  });

  it("cell id 随值移动：值 3 的 cell 全程同一个 id", () => {
    const idOfValue3 = log[0].cells.arr.find((c) => c.v === 3)!.id;
    for (const snap of log) {
      const cellWith3 = snap.cells.arr.find((c) => c.v === 3);
      expect(cellWith3?.id).toBe(idOfValue3);
    }
    // 值 3 最终落在下标 2
    const last = log[log.length - 1];
    expect(last.cells.arr[2].id).toBe(idOfValue3);
  });

  it("身份不随下标走：下标 0 在交换后换了 cell id", () => {
    const idAt0Frame0 = log[0].cells.arr[0].id; // 值 3 的 id
    const idAt0Last = log[log.length - 1].cells.arr[0].id; // 值 1 的 id
    expect(idAt0Last).not.toBe(idAt0Frame0);
  });

  it("提升出 2 个 swap、3 个 compare 事件", () => {
    const swaps = log.flatMap((s) => s.events).filter((e) => e.type === "swap");
    const compares = log.flatMap((s) => s.events).filter((e) => e.type === "compare");
    expect(swaps).toHaveLength(2);
    expect(compares).toHaveLength(3);
  });

  it("swap 事件引用的两个 cell id 是真正交换的那两个", () => {
    const firstSwap = log.flatMap((s) => s.events).find((e) => e.type === "swap")!;
    // 第一次交换的是值 3(c?) 和值 1(c?)；两个 id 不同且都存在
    expect(firstSwap.cells).toHaveLength(2);
    expect(firstSwap.cells![0]).not.toBe(firstSwap.cells![1]);
  });

  it("同一语句内已经识别为 swap 时不再额外提升 compare", () => {
    const ops: RWOp[] = [
      { kind: "init", container: "arr", values: [2, 1], line: 1, scope: "swapExpr" },
      { kind: "read", container: "arr", index: 1, line: 2, stmt: 1 },
      { kind: "read", container: "arr", index: 0, line: 2, stmt: 1 },
      { kind: "write", container: "arr", index: 0, value: 1, line: 2, stmt: 1, scope: "swapExpr" },
      { kind: "write", container: "arr", index: 1, value: 2, line: 2, stmt: 1, scope: "swapExpr" },
    ];

    const events = trace(ops, watch).flatMap((snapshot) => snapshot.events);

    expect(events.map((event) => event.type)).toEqual(["swap"]);
  });

  it("groups consecutive watched container initializations into one complete initial frame", () => {
    const ops: RWOp[] = [
      { kind: "init", container: "left", values: [1, 2], line: 1, scope: "dual" },
      { kind: "init", container: "right", values: [3, 4], line: 2, scope: "dual" },
      { kind: "init", container: "scratch", values: [0, 0], line: 3, scope: "dual" },
      { kind: "write", container: "left", index: 0, value: 5, line: 4, stmt: 1, scope: "dual" },
    ];
    const log = trace(ops, {
      variables: {
        left: { component: "Array1D", identity: "by_value" },
        right: { component: "Array1D", identity: "by_value" },
        scratch: { component: "Array2D", identity: "by_index" },
      },
      sampling: { strategy: "on_write", targets: ["left", "right", "scratch"] },
    });

    expect(log[0].cells.left.map((cell) => cell.v)).toEqual([1, 2]);
    expect(log[0].cells.right.map((cell) => cell.v)).toEqual([3, 4]);
    expect(log[0].cells.scratch.map((cell) => cell.v)).toEqual([0, 0]);
    expect(log[0]).toMatchObject({ line: 1, scope: "dual", step: 0 });
    expect(log).toHaveLength(2);
  });

  it("does not group container initializations across intervening writes", () => {
    const ops: RWOp[] = [
      { kind: "init", container: "left", values: [1, 2], line: 1, scope: "staggered" },
      { kind: "write", container: "left", index: 0, value: 5, line: 2, stmt: 1, scope: "staggered" },
      { kind: "init", container: "right", values: [3, 4], line: 3, scope: "staggered" },
    ];
    const log = trace(ops, {
      variables: {
        left: { component: "Array1D", identity: "by_value" },
        right: { component: "Array1D", identity: "by_value" },
      },
      sampling: { strategy: "on_write", targets: ["left", "right"] },
    });

    expect(log).toHaveLength(3);
    expect(log[0].cells.right).toBeUndefined();
    expect(log[1].cells.left[0].v).toBe(5);
    expect(log[2].cells.right.map((cell) => cell.v)).toEqual([3, 4]);
  });

  it("does not group consecutive container initializations across scope boundaries", () => {
    const ops: RWOp[] = [
      { kind: "init", container: "left", values: [1, 2], line: 1, scope: "outer" },
      { kind: "init", container: "right", values: [3, 4], line: 2, scope: "inner" },
    ];
    const log = trace(ops, {
      variables: {
        left: { component: "Array1D", identity: "by_value" },
        right: { component: "Array1D", identity: "by_value" },
      },
      sampling: { strategy: "on_write", targets: ["left", "right"] },
    });

    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ line: 1, scope: "outer" });
    expect(log[0].cells.right).toBeUndefined();
    expect(log[1]).toMatchObject({ line: 2, scope: "inner" });
    expect(log[1].cells.left.map((cell) => cell.v)).toEqual([1, 2]);
    expect(log[1].cells.right.map((cell) => cell.v)).toEqual([3, 4]);
  });

  it("by_index 身份绑定槽位：swap 只交换值，不交换 cell id", () => {
    const log = trace(bubbleOps(), byIndexWatch);
    const initialIds = log[0].cells.arr.map((cell) => cell.id);
    const last = log[log.length - 1];

    expect(last.cells.arr.map((cell) => cell.id)).toEqual(initialIds);
    expect(last.cells.arr.map((cell) => cell.v)).toEqual([1, 2, 3]);
    expect(last.cells.arr[0].id).toBe(log[0].cells.arr[0].id);
  });

  it("累积由两个标量配成的点类轨迹 artifact", () => {
    const ops: RWOp[] = [
      { kind: "scalar", name: "theta", value: 2, line: 1, stmt: 1, scope: "gradientDescent" },
      { kind: "scalar", name: "loss", value: 4, line: 1, stmt: 1, scope: "gradientDescent" },
      { kind: "scalar", name: "theta", value: 1, line: 2, stmt: 2, scope: "gradientDescent" },
      { kind: "scalar", name: "loss", value: 1, line: 2, stmt: 2, scope: "gradientDescent" },
    ];

    const log = trace(ops, trajectoryWatch);

    expect(log.map((snapshot) => snapshot.points?.path)).toEqual([
      [{ x: 2, y: 4 }],
      [
        { x: 2, y: 4 },
        { x: 1, y: 1 },
      ],
    ]);
  });

  it("every_nth sampling keeps every nth sampled trajectory point and the final point", () => {
    const ops: RWOp[] = [
      { kind: "scalar", name: "theta", value: 3, line: 1, stmt: 1, scope: "gradientDescent" },
      { kind: "scalar", name: "loss", value: 9, line: 1, stmt: 1, scope: "gradientDescent" },
      { kind: "scalar", name: "theta", value: 2, line: 2, stmt: 2, scope: "gradientDescent" },
      { kind: "scalar", name: "loss", value: 4, line: 2, stmt: 2, scope: "gradientDescent" },
      { kind: "scalar", name: "theta", value: 1, line: 3, stmt: 3, scope: "gradientDescent" },
      { kind: "scalar", name: "loss", value: 1, line: 3, stmt: 3, scope: "gradientDescent" },
    ];

    const log = trace(ops, { ...trajectoryWatch, sampling: { strategy: "every_nth", targets: ["path"], n: 2 } });

    expect(log).toHaveLength(2);
    expect(log[0].points?.path).toEqual([
      { x: 3, y: 9 },
      { x: 2, y: 4 },
    ]);
    expect(log[1].points?.path).toEqual([
      { x: 3, y: 9 },
      { x: 2, y: 4 },
      { x: 1, y: 1 },
    ]);
  });
});
