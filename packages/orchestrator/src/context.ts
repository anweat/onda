export interface ComponentCard {
  id: string;
  artifact: "Cell[]" | "number" | "string" | "Point[]" | "Point";
  concepts: string[];
  watch: string;
  manifest: string;
}

export interface GoldenExample {
  id: string;
  path: string;
  concepts: string[];
  description: string;
}

export interface OrchestrationContext {
  componentCards: ComponentCard[];
  goldenExamples: GoldenExample[];
}

export const componentCards: ComponentCard[] = [
  {
    id: "trace/Array1D",
    artifact: "Cell[]",
    concepts: ["array", "sort", "swap", "compare", "sequence"],
    watch: "Bind an array variable with identity:'by_value' for moving values, or identity:'by_index' for fixed slots.",
    manifest: "Use as a subject with bind:'snapshot.<arrayVar>'. Pointers can anchor to element indexes.",
  },
  {
    id: "trace/Array2D",
    artifact: "Cell[]",
    concepts: ["array", "matrix", "grid", "heatmap", "table"],
    watch: "Bind a flat array with component:'trace/Array2D'. Use identity:'by_index' when cells represent fixed grid slots.",
    manifest: "Use as a subject with bind:'snapshot.<arrayVar>' and style.columns to define the grid width.",
  },
  {
    id: "trace/Pointer",
    artifact: "number",
    concepts: ["index", "pointer", "loop"],
    watch: "Bind a scalar index with component:'trace/Pointer' and into:'<arrayVar>'.",
    manifest: "Use role:{indicator:'<arrayNode>'} and bind:'snapshot.<indexVar>'.",
  },
  {
    id: "source-listing",
    artifact: "string",
    concepts: ["code", "source", "listing", "line", "highlight"],
    watch: "No watch binding required. CodeListing is normally fed by renderer-side source text or static data.",
    manifest: "Use as a companion when the animation should show source code beside the subject.",
  },
  {
    id: "narrator",
    artifact: "string",
    concepts: ["explain", "caption", "narration"],
    watch: "No watch binding required.",
    manifest: "Use role:'overlay'. Drive text through script actions: {verb:'say', target:'<narratorId>', args:{text:'...'}}.",
  },
  {
    id: "plot/Curve",
    artifact: "Point[]",
    concepts: ["plot", "curve", "function", "cartesian2d", "loss", "numeric"],
    watch: "Use when a Point[] channel is available, or provide static curve data through the rendering layer.",
    manifest: "Use a cartesian2d space and bind:'snapshot.<curveChannel>' for sampled function curves.",
  },
  {
    id: "plot/Trajectory",
    artifact: "Point[]",
    concepts: ["gradient", "loss", "curve", "trajectory", "numeric"],
    watch: "Bind a channel with x:'<xScalar>' and y:'<yScalar>' so snapshots accumulate a path-so-far.",
    manifest: "Use a cartesian2d space and bind:'snapshot.<pathChannel>'. Set style.cellId when multiple trajectories share a scene.",
  },
  {
    id: "plot/Point",
    artifact: "Point",
    concepts: ["point", "coordinate"],
    watch: "Use when a single point channel is available.",
    manifest: "Use a cartesian2d space and bind to the point channel.",
  },
];

export const goldenExamples: GoldenExample[] = [
  {
    id: "bubble-sort",
    path: "examples/bubble-sort",
    concepts: ["array", "sort", "swap", "compare", "pointer", "narration"],
    description: "Discrete identity example: array cells move by stable ids while pointer indicators track scalar indexes.",
  },
  {
    id: "gradient-descent",
    path: "examples/gradient-descent",
    concepts: ["gradient", "loss", "numeric", "trajectory", "cartesian2d"],
    description: "Continuous numeric example: scalar theta/loss pairs accumulate into a Point[] trajectory.",
  },
  {
    id: "emit-newton-sqrt",
    path: "examples/emit-newton-sqrt",
    concepts: ["numeric", "iteration", "newton", "emit", "trajectory", "curve"],
    description:
      "Emit-mode example: native JS drives frames via the viz API (viz.point/viz.step). Use mode:'emit' when an algorithm needs full JS or library calls that js-interpreter tracing can't handle.",
  },
];

export function selectOrchestrationContext(goal: string): OrchestrationContext {
  const tokens = expandConcepts(tokenize(goal));
  const score = (concepts: string[]): number => concepts.reduce((sum, concept) => sum + (tokens.has(concept) ? 1 : 0), 0);

  const selectedCards = componentCards.filter((card) => score(card.concepts) > 0);
  const selectedExamples = goldenExamples.filter((example) => score(example.concepts) > 0);

  return {
    componentCards: selectedCards.length > 0 ? selectedCards : componentCards,
    goldenExamples: selectedExamples.length > 0 ? selectedExamples : goldenExamples,
  };
}

function tokenize(goal: string): Set<string> {
  const lower = goal.toLowerCase();
  const aliases: Record<string, string[]> = {
    sort: ["sort", "sorting", "bubble", "冒泡", "排序"],
    array: ["array", "数组"],
    matrix: ["matrix", "2d", "grid", "heatmap", "矩阵", "二维", "网格", "热力"],
    pointer: ["pointer", "index", "指针", "下标"],
    code: ["code", "source", "listing", "源码", "代码", "高亮"],
    gradient: ["gradient", "descent", "梯度"],
    loss: ["loss", "损失"],
    curve: ["curve", "function", "plot", "曲线", "函数", "坐标"],
    trajectory: ["trajectory", "path", "轨迹"],
    numeric: ["numeric", "iterate", "iteration", "newton", "数值", "迭代", "牛顿", "收敛"],
    narration: ["narration", "caption", "explain", "讲解", "旁白", "字幕"],
  };
  const tokens = new Set<string>();
  for (const [canonical, words] of Object.entries(aliases)) {
    if (words.some((word) => lower.includes(word))) tokens.add(canonical);
  }
  for (const token of lower.split(/[^a-z0-9_]+/)) {
    if (token) tokens.add(token);
  }
  return tokens;
}

function expandConcepts(tokens: Set<string>): Set<string> {
  const expanded = new Set(tokens);
  if (expanded.has("sort")) {
    expanded.add("array");
    expanded.add("pointer");
    expanded.add("narration");
  }
  if (expanded.has("matrix")) {
    expanded.add("array");
  }
  if (expanded.has("gradient") || expanded.has("loss")) {
    expanded.add("numeric");
  }
  if (expanded.has("numeric")) {
    expanded.add("trajectory");
    expanded.add("curve");
    expanded.add("point");
    expanded.add("narration");
  }
  if (expanded.has("code")) {
    expanded.add("source");
    expanded.add("listing");
  }
  return expanded;
}
