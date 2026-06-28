import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Manifest, WatchConfig } from "@onda/contracts";
import type { OndaLlmClient } from "@onda/orchestrator";
import { generatePipeline, runPipeline } from "./index.js";

describe("runPipeline", () => {
  it("writes MVP pipeline artifacts for a bubble-sort fixture", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "onda-pipeline-"));
    const input = path.join(root, "input");
    const output = path.join(root, "out");
    await mkdir(input, { recursive: true });

    await writeFile(path.join(input, "algorithm.js"), bubbleSortCode, "utf8");
    await writeJson(path.join(input, "watch.json"), watch);
    await writeJson(path.join(input, "manifest.json"), manifest);

    const result = await runPipeline(input, output);
    const lottie = JSON.parse(await readFile(path.join(output, "animation.lottie.json"), "utf8")) as {
      layers: Array<{ nm: string }>;
    };
    const renderResult = JSON.parse(await readFile(path.join(output, "render_result.json"), "utf8")) as {
      mp4?: string;
    };
    const layoutResults = JSON.parse(await readFile(path.join(output, "layout_results.json"), "utf8")) as unknown[];

    expect(result.snapshots.length).toBeGreaterThan(1);
    expect(result.layout.pass).toBe(true);
    expect(result.layouts).toHaveLength(result.snapshots.length);
    expect(layoutResults).toHaveLength(result.snapshots.length);
    expect(lottie.layers.map((layer) => layer.nm)).toEqual(expect.arrayContaining(["c0", "c1", "c2", "c0:text"]));
    expect(renderResult.mp4).toBeUndefined();
  });

  it("writes generated program files and pipeline artifacts from an LLM client", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "onda-generate-"));
    const output = path.join(root, "out");
    const client: OndaLlmClient = {
      async callTool() {
        return {
          algorithmJs: bubbleSortCode,
          watch,
          manifest,
        };
      },
    };

    const result = await generatePipeline("讲冒泡排序", output, client, { maxRetries: 0 });
    const attempts = JSON.parse(await readFile(path.join(output, "generation_attempts.json"), "utf8")) as { ok: boolean };
    const layout = JSON.parse(await readFile(path.join(output, "layout_result.json"), "utf8")) as { pass: boolean };
    const layouts = JSON.parse(await readFile(path.join(output, "layout_results.json"), "utf8")) as unknown[];
    const renderResult = JSON.parse(await readFile(path.join(output, "render_result.json"), "utf8")) as {
      mp4?: string;
      keyframeParams?: unknown;
    };

    expect(result.pipeline.snapshots.length).toBeGreaterThan(1);
    expect(result.pipeline.layouts).toHaveLength(result.pipeline.snapshots.length);
    expect(attempts.ok).toBe(true);
    expect(layout.pass).toBe(true);
    expect(layouts).toHaveLength(result.pipeline.snapshots.length);
    expect(await readFile(path.join(output, "algorithm.js"), "utf8")).toContain("bubbleSort");
    expect(renderResult.mp4).toBeUndefined();
    expect(renderResult.keyframeParams).toBeDefined();
  });
});

const watch: WatchConfig = {
  variables: {
    arr: { component: "Array1D", identity: "by_value" },
    i: { component: "Pointer", into: "arr", label: "i" },
  },
  sampling: { strategy: "on_write", targets: ["arr"] },
};

const manifest: Manifest = {
  items: [
    { id: "array", kind: "trace/Array1D", role: "subject", bind: "snapshot.arr" },
    { id: "ptr_i", kind: "trace/Pointer", role: { indicator: "array" }, bind: "snapshot.i", style: { label: "i" } },
  ],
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

async function writeJson(file: string, value: unknown): Promise<void> {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
