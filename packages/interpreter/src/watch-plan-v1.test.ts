import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import type { WatchConfig } from "@onda/contracts";
import type { WatchConfigV1 } from "@onda/contracts/experimental";
import { traceCode, traceCodeOps } from "./instrument.js";
import { executeTraceSourceV1 } from "./execute-trace-v1.js";
import {
  importLegacyTraceWatchPlan,
  importTraceWatchPlanV1,
} from "./watch-plan.js";

const swapSource = `
var arr = [2, 1];
var tmp = arr[0];
arr[0] = arr[1];
arr[1] = tmp;
`;

describe("FND-1 interpreter-private watch plan", () => {
  it("FND-WATCH-001 maps minimal V1 watch directly to an executable SnapshotLog", () => {
    const outcome = executeTraceSourceV1(swapSource, {
      variables: { arr: {} },
      sampling: { strategy: "on_write", targets: ["arr"] },
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshots.at(-1)?.cells.arr.map((cell) => cell.v)).toEqual([1, 2]);
  });

  it("FND-WATCH-002 materializes identity defaults and preserves by_index semantics", () => {
    const defaultPlan = importTraceWatchPlanV1({
      variables: { arr: {} },
      sampling: { strategy: "on_write", targets: ["arr"] },
    });
    const byIndex = executeTraceSourceV1(swapSource, {
      variables: { arr: { identity: "by_index" } },
      sampling: { strategy: "on_write", targets: ["arr"] },
    });

    expect(defaultPlan).toEqual({
      ok: true,
      plan: {
        variables: { arr: { identity: "by_value" } },
        sampling: { kind: "on_write", targets: ["arr"] },
        scope: { entry: "global" },
      },
    });
    expect(byIndex.ok).toBe(true);
    if (!byIndex.ok) return;
    expect(byIndex.snapshots.at(-1)?.cells.arr.map((cell) => cell.id)).toEqual(
      byIndex.snapshots[0].cells.arr.map((cell) => cell.id),
    );
  });

  it("FND-WATCH-003 preserves x/y point bindings through the private plan", () => {
    const source = `
var theta = 2;
var loss = 4;
theta = 1;
loss = 1;
`;
    const outcome = executeTraceSourceV1(source, {
      variables: {
        theta: {},
        loss: {},
        path: { x: "theta", y: "loss" },
      },
      sampling: { strategy: "on_write", targets: ["path"] },
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshots.map((snapshot) => snapshot.points?.path)).toEqual([
      [{ x: 2, y: 4 }],
      [
        { x: 2, y: 4 },
        { x: 1, y: 1 },
      ],
    ]);
  });

  it("FND-WATCH-004 preserves every_nth and explicit target order", () => {
    const v1: WatchConfigV1 = {
      variables: { left: {}, right: {} },
      sampling: { strategy: "every_nth", n: 2, targets: ["right", "left"] },
    };
    const imported = importTraceWatchPlanV1(v1);

    expect(imported).toEqual({
      ok: true,
      plan: {
        variables: {
          left: { identity: "by_value" },
          right: { identity: "by_value" },
        },
        sampling: { kind: "every_nth", n: 2, targets: ["right", "left"] },
        scope: { entry: "global" },
      },
    });

    const source = `
var left = [0];
var right = [0];
left[0] = 1;
right[0] = 1;
left[0] = 2;
`;
    const legacySnapshots = traceCode(source, {
      variables: {
        left: { component: "Array1D" },
        right: { component: "Array1D" },
      },
      sampling: { strategy: "every_nth", n: 2, targets: ["right", "left"] },
    });
    const outcome = executeTraceSourceV1(source, v1);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshots).toEqual(legacySnapshots);
  });

  it("FND-WATCH-005 materializes global scope and propagates an explicit entry", () => {
    const defaultScope = importTraceWatchPlanV1({
      variables: { arr: {} },
      sampling: { strategy: "on_write", targets: ["arr"] },
    });
    const explicit = executeTraceSourceV1("var arr = [1]; arr[0] = 2;", {
      variables: { arr: {} },
      sampling: { strategy: "on_write", targets: ["arr"] },
      scope: { entry: "sort" },
    });

    expect(defaultScope.ok && defaultScope.plan.scope).toEqual({ entry: "global" });
    expect(explicit.ok).toBe(true);
    if (!explicit.ok) return;
    expect(explicit.snapshots.every((snapshot) => snapshot.scope === "sort")).toBe(true);
  });

  it("FND-WATCH-006 excludes legacy renderer glue and assertions from the plan", () => {
    const lean: WatchConfig = {
      variables: { arr: { component: "Array1D" } },
      sampling: { strategy: "on_write", targets: ["arr"] },
    };
    const withGlue: WatchConfig = {
      variables: {
        arr: {
          component: "Array1D",
          into: "stage",
          label: "values",
          highlight_on: "write",
        },
      },
      sampling: { strategy: "on_write", targets: ["arr"] },
      assertions: [{ check: "arr.length > 0", on: "every_step" }],
    };

    expect(importLegacyTraceWatchPlan(withGlue)).toEqual({
      variables: { arr: { identity: "by_value" } },
      sampling: { kind: "on_write", targets: ["arr"] },
      scope: { entry: "global" },
    });
    expect(traceCode(swapSource, withGlue)).toEqual(traceCode(swapSource, lean));
  });

  it("FND-WATCH-007 distinguishes V1 omitted targets from legacy omitted targets", () => {
    const v1 = importTraceWatchPlanV1({
      variables: { second: {}, first: {} },
      sampling: { strategy: "on_write" },
    });
    const legacy = importLegacyTraceWatchPlan({
      variables: {
        second: { component: "Scalar" },
        first: { component: "Scalar" },
      },
      sampling: { strategy: "on_write" },
    });

    expect(v1.ok && v1.plan.sampling.targets).toEqual(["second", "first"]);
    expect(legacy.sampling.targets).toEqual([]);

    const scalarSource = `
var second = 0;
var first = 0;
second = 1;
`;
    const omittedV1 = executeTraceSourceV1(scalarSource, {
      variables: { second: {}, first: {} },
      sampling: { strategy: "on_write" },
    });
    const explicitAllV1 = executeTraceSourceV1(scalarSource, {
      variables: { second: {}, first: {} },
      sampling: { strategy: "on_write", targets: ["second", "first"] },
    });
    const omittedLegacy = traceCode(scalarSource, {
      variables: {
        second: { component: "Scalar" },
        first: { component: "Scalar" },
      },
      sampling: { strategy: "on_write" },
    });

    expect(omittedV1).toEqual(explicitAllV1);
    expect(omittedV1.ok && omittedV1.snapshots.length).toBeGreaterThan(0);
    expect(omittedLegacy).toEqual([]);
  });

  it("FND-WATCH-008 rejects unknown V1 sampling without legacy fallback", () => {
    const unsupported = executeTraceSourceV1("var arr = [1]; arr[0] = 2;", {
      variables: { arr: {} },
      sampling: { strategy: "adaptive" },
    } as unknown as WatchConfigV1);

    expect(unsupported).toEqual({
      ok: false,
      failure: {
        kind: "interpreter_error",
        message: "Unsupported V1 sampling strategy 'adaptive'.",
      },
    });
  });

  it("FND-WATCH-008 keeps the private consumer out of root exports and reverse dependencies", () => {
    const packageJson = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as {
      exports?: Record<string, unknown>;
      dependencies?: Record<string, string>;
    };
    const indexSource = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    const productionImports = readdirSync(new URL(".", import.meta.url))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
      .flatMap((name) => {
        const source = readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
        return [...source.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map((match) => match[1]);
      });

    expect(indexSource).not.toMatch(/\bexecuteTraceSourceV1\b|\bTraceWatchPlan\b/);
    expect(packageJson.exports?.["./experimental"]).toBeUndefined();
    expect(Object.keys(packageJson.dependencies ?? {})).not.toEqual(
      expect.arrayContaining(["@onda/orchestrator", "@onda/cli"]),
    );
    expect(productionImports).not.toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^@onda\/(?:orchestrator|cli)(?:\/|$)/),
      ]),
    );
  });

  it("returns a typed step_limit outcome", () => {
    const outcome = executeTraceSourceV1("while (true) {}", {
      variables: { counter: {} },
      sampling: { strategy: "on_write" },
    });

    expect(outcome).toEqual({
      ok: false,
      failure: {
        kind: "step_limit",
        message: "Interpreter exceeded 100000 steps.",
      },
    });
  });

  it("matches legacy SnapshotLog field-for-field for the expressible subset", () => {
    const legacy: WatchConfig = {
      variables: { arr: { component: "Array1D", identity: "by_value" } },
      sampling: { strategy: "on_write", targets: ["arr"] },
      scope: { entry: "sort" },
    };
    const v1: WatchConfigV1 = {
      variables: { arr: { identity: "by_value" } },
      sampling: { strategy: "on_write", targets: ["arr"] },
      scope: { entry: "sort" },
    };

    const legacySnapshots = traceCode(swapSource, legacy);
    const outcome = executeTraceSourceV1(swapSource, v1);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshots).toEqual(legacySnapshots);
  });

  it("characterizes legacy traceCodeOps field-for-field before V1 promotion", () => {
    const source = `var arr = [2, 1];
var i = 0;
var tmp = arr[0];
arr[0] = arr[1];
arr[1] = tmp;
i = 1;`;

    expect(traceCodeOps(source, {
      variables: {
        arr: { component: "Array1D", identity: "by_value" },
        i: {
          component: "Pointer",
          into: "arr",
          label: "i",
          highlight_on: "write",
        },
      },
      sampling: { strategy: "on_write", targets: ["arr", "i"] },
      scope: { entry: "sort" },
      assertions: [{ check: "arr.length > 0", on: "every_step" }],
    })).toEqual([
      { kind: "init", container: "arr", values: [2, 1], line: 1, scope: "sort" },
      { kind: "scalar", name: "i", value: 0, line: 2, stmt: 1, scope: "sort" },
      { kind: "read", container: "arr", index: 0, line: 3, stmt: 2 },
      { kind: "read", container: "arr", index: 1, line: 4, stmt: 3 },
      {
        kind: "write",
        container: "arr",
        index: 0,
        value: 1,
        line: 4,
        stmt: 3,
        scope: "sort",
      },
      {
        kind: "write",
        container: "arr",
        index: 1,
        value: 2,
        line: 5,
        stmt: 3,
        scope: "sort",
      },
      { kind: "scalar", name: "i", value: 1, line: 6, stmt: 5, scope: "sort" },
    ]);
  });
});
