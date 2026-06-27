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
    concepts: ["array", "sort", "swap", "compare"],
    watch: "Bind an array variable with identity:'by_value' for moving values, or identity:'by_index' for fixed slots.",
    manifest: "Use as a subject with bind:'snapshot.<arrayVar>'. Pointers can anchor to element indexes.",
  },
  {
    id: "trace/Pointer",
    artifact: "number",
    concepts: ["index", "pointer", "loop"],
    watch: "Bind a scalar index with component:'trace/Pointer' and into:'<arrayVar>'.",
    manifest: "Use role:{indicator:'<arrayNode>'} and bind:'snapshot.<indexVar>'.",
  },
  {
    id: "narrator",
    artifact: "string",
    concepts: ["explain", "caption", "narration"],
    watch: "No watch binding required.",
    manifest: "Use role:'overlay'. Drive text through script actions: {verb:'say', target:'<narratorId>', args:{text:'...'}}.",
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
];

export function selectOrchestrationContext(goal: string): OrchestrationContext {
  const tokens = tokenize(goal);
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
    pointer: ["pointer", "index", "指针", "下标"],
    gradient: ["gradient", "descent", "梯度"],
    loss: ["loss", "损失"],
    trajectory: ["trajectory", "path", "轨迹"],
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
