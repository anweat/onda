import { describe, expect, it } from "vitest";
import type { ComponentDefinition, Rect, Snapshot, StageIR } from "@onda/contracts";
import { createBuiltinRegistry } from "@onda/components";
import { buildLayoutProblem, generateCandidates, layoutStage, layoutStageSequence, scoreCandidate, selectBestCandidate, solveLayoutProblem } from "./layout.js";

describe("layoutStage", () => {
  const stage: StageIR = {
    canvas: { width: 960, height: 540, background: "#111827" },
    spaces: [{ id: "stage", adapter: "pixel" }],
    nodes: [
      { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
      { id: "code", component: "source-listing", space: "stage", channel: "source", layoutRole: "companion", style: {} },
      {
        id: "ptr_i",
        component: "trace/Pointer",
        space: "stage",
        channel: "i",
        layoutRole: "indicator",
        anchorTo: { node: "array", anchor: "default" },
        style: {},
      },
    ],
    timeline: [],
  };
  const snapshot: Snapshot = {
    step: 0,
    line: 1,
    scope: "bubbleSort",
    cells: { arr: [{ id: "c0", v: 3 }, { id: "c1", v: 1 }, { id: "c2", v: 2 }] },
    scalars: { i: 1 },
    events: [],
  };

  it("lays out companion, subject, and a scalar-driven pointer anchor", () => {
    const result = layoutStage(stage, createBuiltinRegistry(), snapshot);

    expect(result.pass).toBe(true);
    expect(result.rects.code.x).toBe(32);
    expect(result.rects.array.x).toBeGreaterThan(result.rects.code.x + result.rects.code.w);
    expect(result.rects.ptr_i.x).toBeGreaterThan(result.rects.array.x);
    expect(result.rects.ptr_i.y).toBeLessThan(result.rects.array.y + 40);
  });

  it("lays out comparison nodes side by side with the subject", () => {
    const comparisonStage: StageIR = {
      canvas: { width: 960, height: 540, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [
        { id: "left", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
        { id: "right", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "comparison", style: {} },
      ],
      timeline: [],
    };
    const comparisonSnapshot: Snapshot = {
      step: 0,
      line: 1,
      scope: "s",
      cells: { a: [{ id: "a0", v: 1 }], b: [{ id: "b0", v: 2 }] },
      scalars: {},
      events: [],
    };
    const result = layoutStage(
      comparisonStage,
      createBuiltinRegistry(),
      comparisonSnapshot,
    );
    const problem = buildLayoutProblem(comparisonStage, createBuiltinRegistry(), comparisonSnapshot);
    const candidates = generateCandidates(problem);

    expect(result.pass).toBe(true);
    expect(result.rects.left.w).toBe(result.rects.right.w);
    expect(result.rects.right.x).toBeGreaterThan(result.rects.left.x + result.rects.left.w);
    expect(candidates.map((candidate) => candidate.kind)).toEqual(expect.arrayContaining(["comparison-row", "comparison-column"]));
    expect(result.diagnostics.some((diagnostic) => diagnostic.type.startsWith("comparison_"))).toBe(false);
  });

  it("reports incompatible comparison data channels and spaces", () => {
    const comparisonStage: StageIR = {
      canvas: { width: 960, height: 540, background: "#111827" },
      spaces: [
        { id: "cells", adapter: "pixel" },
        { id: "plot", adapter: "cartesian2d", config: { xRange: [0, 1], yRange: [0, 1] } },
      ],
      nodes: [
        { id: "array", component: "trace/Array1D", space: "cells", channel: "a", layoutRole: "subject", style: {} },
        { id: "path", component: "plot/Trajectory", space: "plot", channel: "p", layoutRole: "comparison", style: {} },
      ],
      timeline: [],
    };
    const comparisonSnapshot: Snapshot = {
      step: 0,
      line: 1,
      scope: "s",
      cells: { a: [{ id: "a0", v: 1 }] },
      points: { p: [{ x: 0, y: 0 }] },
      scalars: {},
      events: [],
    };
    const registry = createBuiltinRegistry();
    const result = layoutStage(comparisonStage, registry, comparisonSnapshot);
    const problem = buildLayoutProblem(comparisonStage, registry, comparisonSnapshot);
    const score = scoreCandidate(problem, generateCandidates(problem)[0], registry, comparisonSnapshot);

    expect(result.pass).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "comparison_channel_incompatible", elements: ["array", "path"] }),
        expect.objectContaining({ type: "comparison_space_mismatch", elements: ["array", "path"] }),
      ]),
    );
    expect(score.penalties).toEqual(expect.arrayContaining(["comparison_channel_incompatible", "comparison_space_mismatch"]));
  });

  it("reports comparison groups with too many comparison nodes", () => {
    const nodes: StageIR["nodes"] = [
      { id: "base", component: "trace/Array1D", space: "stage", channel: "base", layoutRole: "subject", style: {} },
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `cmp${index}`,
        component: "trace/Array1D",
        space: "stage",
        channel: `cmp${index}`,
        layoutRole: "comparison" as const,
        style: {},
      })),
    ];
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes,
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "comparison_too_many", elements: ["cmp3"] }),
      ]),
    );
  });

  it("reports comparison size asymmetry for incompatible measured components", () => {
    const compactComponent: ComponentDefinition = {
      id: "test/Compact",
      consumes: "Vector",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 80, aspect: 1.5 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const wideComponent: ComponentDefinition = {
      id: "test/Wide",
      consumes: "Vector",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 520, h: 80, aspect: 6.5 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === compactComponent.id ? compactComponent : id === wideComponent.id ? wideComponent : undefined),
      all: () => [compactComponent, wideComponent],
    };
    const result = layoutStage(
      {
        canvas: { width: 1280, height: 720, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "compact", component: compactComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "wide", component: wideComponent.id, space: "stage", layoutRole: "comparison", style: {} },
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "comparison_size_asymmetry", elements: ["compact", "wide"] })]),
    );
  });

  it("groups targeted comparisons with their own subjects", () => {
    const registry = createBuiltinRegistry();
    const problem = buildLayoutProblem(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "a", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "a_cmp", component: "trace/Array1D", space: "stage", channel: "aCmp", layoutRole: "comparison", target: "a", style: {} },
          { id: "b", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "subject", style: {} },
          { id: "b_cmp", component: "trace/Array1D", space: "stage", channel: "bCmp", layoutRole: "comparison", target: "b", style: {} },
        ],
        timeline: [],
      },
      registry,
    );
    const result = solveLayoutProblem(problem, registry);
    const rowCandidate = generateCandidates(problem).find((candidate) => candidate.kind === "comparison-row");

    expect(result.pass).toBe(true);
    expect(rowCandidate?.rects.a_cmp.x).toBeGreaterThan((rowCandidate?.rects.a.x ?? 0) + (rowCandidate?.rects.a.w ?? 0));
    expect(result.rects.a_cmp.x).toBeLessThan(result.rects.b.x);
    expect(result.rects.b_cmp.x).toBeGreaterThan(result.rects.a_cmp.x);
  });

  it("diagnoses comparison compatibility within each target group", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [
          { id: "cells", adapter: "pixel" },
          { id: "plot", adapter: "cartesian2d", config: { xRange: [0, 1], yRange: [0, 1] } },
        ],
        nodes: [
          { id: "array", component: "trace/Array1D", space: "cells", channel: "a", layoutRole: "subject", style: {} },
          { id: "array_cmp", component: "trace/Array1D", space: "cells", channel: "aCmp", layoutRole: "comparison", target: "array", style: {} },
          { id: "path", component: "plot/Trajectory", space: "plot", channel: "p", layoutRole: "subject", style: {} },
          { id: "path_cmp", component: "plot/Trajectory", space: "plot", channel: "pCmp", layoutRole: "comparison", target: "path", style: {} },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("comparison_channel_incompatible");
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("comparison_space_mismatch");
  });

  it("keeps untargeted comparisons from polluting targeted comparison diagnostics", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [
          { id: "cells", adapter: "pixel" },
          { id: "plot", adapter: "cartesian2d", config: { xRange: [0, 1], yRange: [0, 1] } },
        ],
        nodes: [
          { id: "array", component: "trace/Array1D", space: "cells", channel: "a", layoutRole: "subject", style: {} },
          { id: "array_cmp", component: "trace/Array1D", space: "cells", channel: "aCmp", layoutRole: "comparison", target: "array", style: {} },
          { id: "plot_cmp", component: "plot/Trajectory", space: "plot", channel: "pCmp", layoutRole: "comparison", style: {} },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("comparison_channel_incompatible");
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("comparison_space_mismatch");
    expect(result.rects.plot_cmp.x).toBeGreaterThan(result.rects.array_cmp.x);
  });

  it("binds targeted companions to their own subject groups", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "a", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "a_code", component: "source-listing", space: "stage", channel: "aSource", layoutRole: "companion", target: "a", style: {} },
          { id: "b", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "subject", style: {} },
          { id: "b_code", component: "source-listing", space: "stage", channel: "bSource", layoutRole: "companion", target: "b", style: {} },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(result.pass).toBe(true);
    expect(companionIsNotBelow(result.rects.a_code, result.rects.a)).toBe(true);
    expect(companionIsNotBelow(result.rects.b_code, result.rects.b)).toBe(true);
    expect(result.rects.b_code.x).toBeGreaterThan(result.rects.a.x + result.rects.a.w);
  });

  it("classifies the current hard-coded layout route as a candidate kind", () => {
    const registry = createBuiltinRegistry();
    const stageForNodes = (nodes: StageIR["nodes"]): StageIR => ({
      canvas: { width: 960, height: 540, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes,
      timeline: [],
    });

    expect(
      generateCandidates(
        buildLayoutProblem(
          stageForNodes([{ id: "only", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} }]),
          registry,
        ),
      )[0].kind,
    ).toBe("single-subject");
    expect(generateCandidates(buildLayoutProblem(stage, registry, snapshot))[0].kind).toBe("subject-with-companion");
    const twoSubjectStage = stageForNodes([
      { id: "a", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
      { id: "b", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "subject", style: {} },
    ]);
    const twoSubjectCandidates = generateCandidates(buildLayoutProblem(twoSubjectStage, registry));
    expect(twoSubjectCandidates.map((candidate) => candidate.kind)).toEqual(["multi-subject-grid"]);
    expect(layoutStage(twoSubjectStage, registry).diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("too_many_subjects");
    const multiSubjectCandidates = generateCandidates(
      buildLayoutProblem(
        stageForNodes([
          { id: "a", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "b", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "subject", style: {} },
          { id: "c", component: "trace/Array1D", space: "stage", channel: "c", layoutRole: "subject", style: {} },
        ]),
        registry,
      ),
    );
    expect(multiSubjectCandidates.map((candidate) => candidate.kind)).toEqual([
      "multi-subject-grid",
      "multi-subject-row",
      "multi-subject-stack",
    ]);
    expect(
      generateCandidates(
        buildLayoutProblem(
          stageForNodes([{ id: "caption", component: "narrator", space: "stage", channel: "text", layoutRole: "overlay", style: {} }]),
          registry,
        ),
      )[0].kind,
    ).toBe("overlay-bottom");
  });

  it("generates multiple candidates for primary solver topologies", () => {
    const registry = createBuiltinRegistry();
    const stageForNodes = (nodes: StageIR["nodes"], canvas = { width: 960, height: 540, background: "#111827" }): StageIR => ({
      canvas,
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes,
      timeline: [],
    });

    const singleKinds = generateCandidates(
      buildLayoutProblem(stageForNodes([{ id: "only", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} }]), registry),
    ).map((candidate) => candidate.kind);
    const companionKinds = generateCandidates(
      buildLayoutProblem(
        stageForNodes([
          { id: "array", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "code", component: "source-listing", space: "stage", channel: "source", layoutRole: "companion", target: "array", style: {} },
        ]),
        registry,
      ),
    ).map((candidate) => candidate.kind);
    const comparisonKinds = generateCandidates(
      buildLayoutProblem(
        stageForNodes([
          { id: "left", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "right", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "comparison", target: "left", style: {} },
        ]),
        registry,
      ),
    ).map((candidate) => candidate.kind);

    expect(singleKinds).toEqual(expect.arrayContaining(["single-subject", "single-subject-centered"]));
    expect(companionKinds).toEqual(
      expect.arrayContaining(["subject-with-companion", "subject-with-companion-right", "subject-with-companion-top"]),
    );
    expect(comparisonKinds).toEqual(expect.arrayContaining(["comparison-row", "comparison-column"]));
  });

  it("selects a column comparison candidate on narrow tall canvases", () => {
    const measuredComponent: ComponentDefinition = {
      id: "test/WidePanel",
      consumes: "Vector",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 240, h: 120, aspect: 2 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === measuredComponent.id ? measuredComponent : undefined), all: () => [measuredComponent] };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 360, height: 640, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "base", component: measuredComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "cmp", component: measuredComponent.id, space: "stage", layoutRole: "comparison", target: "base", style: {} },
        ],
        timeline: [],
      },
      registry,
    );
    const scored = generateCandidates(problem).map((candidate) => ({ candidate, score: scoreCandidate(problem, candidate, registry) }));
    const selected = selectBestCandidate(scored);

    expect(selected.kind).toBe("comparison-column");
    expect(selected.rects.cmp.y).toBeGreaterThan(selected.rects.base.y + selected.rects.base.h);
  });

  it("allocates comparison rows from measured requests instead of equal columns", () => {
    const compactComponent: ComponentDefinition = {
      id: "test/CompactMeasured",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 160, h: 120, minW: 140, minH: 100 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const wideComponent: ComponentDefinition = {
      id: "test/WideMeasured",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 440, h: 120, minW: 360, minH: 100 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === compactComponent.id ? compactComponent : id === wideComponent.id ? wideComponent : undefined),
      all: () => [compactComponent, wideComponent],
    };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 760, height: 360, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "compact", component: compactComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "wide", component: wideComponent.id, space: "stage", layoutRole: "comparison", target: "compact", style: {} },
        ],
        timeline: [],
      },
      registry,
    );
    const rowCandidate = generateCandidates(problem).find((candidate) => candidate.kind === "comparison-row")!;

    expect(rowCandidate.rects.wide.w).toBeGreaterThan(rowCandidate.rects.compact.w);
    expect(rowCandidate.rects.wide.w).toBeGreaterThanOrEqual(360);
    expect(rowCandidate.rects.compact.w).toBeGreaterThanOrEqual(140);
  });

  it("chooses measured grid tracks that keep short wide scenes usable", () => {
    const panelComponent: ComponentDefinition = {
      id: "test/MeasuredPanel",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 240, h: 120, minW: 200, minH: 110 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === panelComponent.id ? panelComponent : undefined), all: () => [panelComponent] };
    const result = layoutStage(
      {
        canvas: { width: 1080, height: 240, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: ["a", "b", "c"].map((id) => ({ id, component: panelComponent.id, space: "stage", layoutRole: "subject" as const, style: {} })),
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("too_dense");
    expect(result.rects.a.y).toBe(result.rects.b.y);
    expect(result.rects.b.y).toBe(result.rects.c.y);
    expect(result.rects.c.x).toBeGreaterThan(result.rects.b.x + result.rects.b.w);
  });

  it("sizes top companion candidates for multi-row companion grids", () => {
    const companionComponent: ComponentDefinition = {
      id: "test/CompanionPanel",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 100 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const subjectComponent: ComponentDefinition = {
      id: "test/SubjectPanel",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 240, h: 160 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === companionComponent.id ? companionComponent : id === subjectComponent.id ? subjectComponent : undefined),
      all: () => [companionComponent, subjectComponent],
    };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 960, height: 720, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "c0", component: companionComponent.id, space: "stage", layoutRole: "companion", target: "subject", style: {} },
          { id: "c1", component: companionComponent.id, space: "stage", layoutRole: "companion", target: "subject", style: {} },
          { id: "c2", component: companionComponent.id, space: "stage", layoutRole: "companion", target: "subject", style: {} },
        ],
        timeline: [],
      },
      registry,
    );
    const topCandidate = generateCandidates(problem).find((candidate) => candidate.kind === "subject-with-companion-top");

    expect(topCandidate?.rects.c0.h).toBeGreaterThanOrEqual(100);
    expect(topCandidate?.rects.c1.h).toBeGreaterThanOrEqual(100);
    expect(topCandidate?.rects.c2.h).toBeGreaterThanOrEqual(100);
  });

  it("allocates measured companion width from its request instead of a fixed ratio", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/FlexibleSubject",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 320, h: 180, policyX: "expanding", grow: 1 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const companionComponent = (width: number): ComponentDefinition => ({
      id: "test/MeasuredCompanion",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: width, h: 120, policyX: "fixed" }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    });
    const stage: StageIR = {
      canvas: { width: 1000, height: 560, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [
        { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
        { id: "notes", component: "test/MeasuredCompanion", space: "stage", layoutRole: "companion", target: "subject", style: {} },
      ],
      timeline: [],
    };
    const candidateFor = (width: number) => {
      const companion = companionComponent(width);
      const registry = {
        get: (id: string) => (id === subjectComponent.id ? subjectComponent : id === companion.id ? companion : undefined),
        all: () => [subjectComponent, companion],
      };
      const problem = buildLayoutProblem(stage, registry);
      const candidate = generateCandidates(problem).find((item) => item.kind === "subject-with-companion");
      expect(candidate).toBeDefined();
      return candidate!;
    };

    const narrow = candidateFor(180);
    const wide = candidateFor(300);

    expect(narrow.rects.notes.w).toBeCloseTo(180);
    expect(narrow.rects.notes.w).toBeLessThan(230);
    expect(wide.rects.notes.w).toBeCloseTo(300);
    expect(wide.rects.notes.w).toBeGreaterThan(narrow.rects.notes.w);
    expect(narrow.rects.subject.x).toBeGreaterThan(narrow.rects.notes.x + narrow.rects.notes.w);
  });

  it("keeps the legacy companion fallback for unmeasured components", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/FlexibleSubject",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 320, h: 180, policyX: "expanding", grow: 1 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const companionComponent: ComponentDefinition = {
      id: "test/UnmeasuredCompanion",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === subjectComponent.id ? subjectComponent : id === companionComponent.id ? companionComponent : undefined),
      all: () => [subjectComponent, companionComponent],
    };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 1000, height: 560, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "notes", component: companionComponent.id, space: "stage", layoutRole: "companion", target: "subject", style: {} },
        ],
        timeline: [],
      },
      registry,
    );
    const candidate = generateCandidates(problem).find((item) => item.kind === "subject-with-companion");

    expect(candidate?.rects.notes.w).toBeCloseTo(Math.floor(problem.contentArea.w * 0.3));
  });

  it("selects an aspect-preserving single subject candidate when it scores better", () => {
    const aspectComponent: ComponentDefinition = {
      id: "test/AspectPanel",
      consumes: "Vector",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 320, h: 160, aspect: 2 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === aspectComponent.id ? aspectComponent : undefined), all: () => [aspectComponent] };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 640, height: 640, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "panel", component: aspectComponent.id, space: "stage", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      registry,
    );
    const scored = generateCandidates(problem).map((candidate) => ({ candidate, score: scoreCandidate(problem, candidate, registry) }));

    expect(selectBestCandidate(scored).kind).toBe("single-subject-centered");
  });

  it("uses anchored placement risk when selecting between layout candidates", () => {
    const anchoredSubject: ComponentDefinition = {
      id: "test/AnchoredSubject",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: (_data, rect) => [{ name: "top", point: { x: rect.x + rect.w / 2, y: rect.y } }],
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const pointer: ComponentDefinition = {
      id: "test/Pointer",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === anchoredSubject.id ? anchoredSubject : id === pointer.id ? pointer : undefined),
      all: () => [anchoredSubject, pointer],
    };
    const result = layoutStage(
      {
        canvas: { width: 540, height: 960, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: anchoredSubject.id, space: "stage", layoutRole: "subject", style: {} },
          {
            id: "pointer",
            component: pointer.id,
            space: "stage",
            layoutRole: "indicator",
            anchorTo: { node: "subject", anchor: "top" },
            style: {},
          },
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.subject.y).toBeGreaterThan(32);
    expect(result.rects.pointer.y + result.rects.pointer.h).toBeLessThanOrEqual(result.rects.subject.y);
  });

  it("lays out snapshot sequences while preserving single-frame behavior", () => {
    const registry = createBuiltinRegistry();
    const snapshots = [
      snapshot,
      { ...snapshot, step: 1, scalars: { i: 2 } },
    ];
    const sequenced = layoutStageSequence(stage, registry, snapshots);
    const independent = snapshots.map((item) => layoutStage(stage, registry, item));

    expect(sequenced).toHaveLength(2);
    expect(sequenced).toEqual(independent);
  });

  it("builds problem nodes with registry metadata and scores candidate diagnostics", () => {
    const registry = createBuiltinRegistry();
    const problem = buildLayoutProblem(stage, registry, snapshot);
    const arrayNode = problem.nodes.find((item) => item.node.id === "array");
    const badCandidate = {
      kind: "bad",
      reason: "test",
      rects: { array: { x: -10, y: 0, w: 10, h: 10 } },
    };
    const score = scoreCandidate(problem, badCandidate, registry, snapshot);

    expect(arrayNode).toMatchObject({ componentId: "trace/Array1D", consumes: "Cell[]", hasMeasure: true });
    expect(score.total).toBeGreaterThan(0);
    expect(score.penalties).toContain("out_of_canvas");
    expect(selectBestCandidate([])).toMatchObject({ kind: "empty", rects: {} });
  });

  it("penalizes layout candidate switches when previous solve state is supplied", () => {
    const registry = createBuiltinRegistry();
    const currentKind = generateCandidates(buildLayoutProblem(stage, registry, snapshot))[0].kind;
    const previousResult = layoutStage(stage, registry, snapshot);
    const switchedProblem = buildLayoutProblem(stage, registry, snapshot, { candidateKind: "multi-subject-grid", result: previousResult });
    const stableProblem = buildLayoutProblem(stage, registry, snapshot, { candidateKind: currentKind, result: previousResult });
    const candidate = generateCandidates(switchedProblem)[0];

    const switchedScore = scoreCandidate(switchedProblem, candidate, registry, snapshot);
    const stableScore = scoreCandidate(stableProblem, candidate, registry, snapshot);
    const solved = solveLayoutProblem(switchedProblem, registry, snapshot);

    expect(candidate.kind).toBe(currentKind);
    expect(switchedScore.penalties).toContain("layout_switch");
    expect(stableScore.penalties).not.toContain("layout_switch");
    expect(switchedScore.total).toBeGreaterThan(stableScore.total);
    expect(solved.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "layout_switch" })]));
    expect(solved.diagnostics.find((diagnostic) => diagnostic.type === "layout_switch")?.elements).toContain("ptr_i");
  });

  it("uses measure requests for scoring while defaulting unmeasured components", () => {
    const measuredComponent: ComponentDefinition = {
      id: "test/Measured",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 300, h: 180 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const unmeasuredComponent: ComponentDefinition = {
      id: "test/Unmeasured",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === measuredComponent.id ? measuredComponent : id === unmeasuredComponent.id ? unmeasuredComponent : undefined),
      all: () => [measuredComponent, unmeasuredComponent],
    };
    const measuredStage: StageIR = {
      canvas: { width: 640, height: 360, background: "#111827" },
      spaces: [{ id: "stage", adapter: "pixel" }],
      nodes: [{ id: "panel", component: measuredComponent.id, space: "stage", layoutRole: "subject", style: {} }],
      timeline: [],
    };
    const measuredProblem = buildLayoutProblem(measuredStage, registry);
    const cramped = { kind: "cramped", reason: "test", rects: { panel: { x: 32, y: 32, w: 80, h: 40 } } };
    const roomy = { kind: "roomy", reason: "test", rects: { panel: { x: 32, y: 32, w: 360, h: 220 } } };
    const selected = selectBestCandidate([
      { candidate: cramped, score: scoreCandidate(measuredProblem, cramped, registry) },
      { candidate: roomy, score: scoreCandidate(measuredProblem, roomy, registry) },
    ]);

    expect(measuredProblem.nodes[0].requested).toMatchObject({ w: 300, h: 180 });
    expect(selected.kind).toBe("roomy");

    const unmeasuredProblem = buildLayoutProblem(
      {
        ...measuredStage,
        nodes: [{ id: "plain", component: unmeasuredComponent.id, space: "stage", layoutRole: "subject", style: {} }],
      },
      registry,
    );
    const unmeasuredScore = scoreCandidate(
      unmeasuredProblem,
      { kind: "plain", reason: "test", rects: { plain: { x: 32, y: 32, w: 10, h: 10 } } },
      registry,
    );

    expect(unmeasuredProblem.nodes[0]).toMatchObject({ requested: { w: 1, h: 1 }, hasMeasure: false });
    expect(Number.isNaN(unmeasuredScore.total)).toBe(false);
  });

  it("keeps measure scoring finite for aspect and invalid size requests", () => {
    const aspectComponent: ComponentDefinition = {
      id: "test/Aspect",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 60, aspect: 2 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const invalidComponent: ComponentDefinition = {
      id: "test/InvalidMeasure",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: Number.NaN, h: -12, aspect: 0, grow: Number.NaN }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === aspectComponent.id ? aspectComponent : id === invalidComponent.id ? invalidComponent : undefined),
      all: () => [aspectComponent, invalidComponent],
    };
    const aspectProblem = buildLayoutProblem(
      {
        canvas: { width: 640, height: 360, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "plot", component: aspectComponent.id, space: "stage", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      registry,
    );
    const fittingScore = scoreCandidate(aspectProblem, { kind: "fit", reason: "test", rects: { plot: { x: 32, y: 32, w: 240, h: 120 } } }, registry);
    const distortedScore = scoreCandidate(
      aspectProblem,
      { kind: "distorted", reason: "test", rects: { plot: { x: 32, y: 32, w: 240, h: 60 } } },
      registry,
    );
    const zeroHeightScore = scoreCandidate(
      aspectProblem,
      { kind: "zero-height", reason: "test", rects: { plot: { x: 32, y: 32, w: 240, h: 0 } } },
      registry,
    );

    expect(fittingScore.total).toBeLessThan(distortedScore.total);
    expect(Number.isNaN(zeroHeightScore.total)).toBe(false);

    const invalidProblem = buildLayoutProblem(
      {
        canvas: { width: 640, height: 360, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "bad", component: invalidComponent.id, space: "stage", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      registry,
    );

    expect(invalidProblem.nodes[0].requested).toEqual({ w: 1, h: 1 });
  });

  it("documents the phase 2 scoring tradeoff between small overlap and severe density loss", () => {
    const measuredComponent: ComponentDefinition = {
      id: "test/MeasuredPair",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 160, h: 100 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === measuredComponent.id ? measuredComponent : undefined),
      all: () => [measuredComponent],
    };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 640, height: 360, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "left", component: measuredComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "right", component: measuredComponent.id, space: "stage", layoutRole: "comparison", style: {} },
        ],
        timeline: [],
      },
      registry,
    );
    const minorOverlap = scoreCandidate(
      problem,
      {
        kind: "minor-overlap",
        reason: "test",
        rects: {
          left: { x: 32, y: 32, w: 160, h: 100 },
          right: { x: 150, y: 32, w: 160, h: 100 },
        },
      },
      registry,
    );
    const severeDensityLoss = scoreCandidate(
      problem,
      {
        kind: "dense",
        reason: "test",
        rects: {
          left: { x: 32, y: 32, w: 80, h: 50 },
          right: { x: 220, y: 32, w: 80, h: 50 },
        },
      },
      registry,
    );

    expect(minorOverlap.total).toBeLessThan(severeDensityLoss.total);
    expect(minorOverlap.penalties).not.toContain("overlap");
    expect(severeDensityLoss.penalties).toContain("too_dense");
  });

  it("places multiple subjects in a grid instead of overlapping full canvas", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "a", component: "trace/Array1D", space: "stage", channel: "a", layoutRole: "subject", style: {} },
          { id: "b", component: "trace/Array1D", space: "stage", channel: "b", layoutRole: "subject", style: {} },
          { id: "c", component: "trace/Array1D", space: "stage", channel: "c", layoutRole: "subject", style: {} },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(result.pass).toBe(true);
    expect(new Set(Object.values(result.rects).map((rect) => `${rect.x},${rect.y}`)).size).toBe(3);
    expect(result.rects.a.w).toBeLessThan(960 - 64);
    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "too_many_subjects", elements: ["a", "b", "c"] })]));
  });

  it("does not produce negative grid sizes on very small canvases", () => {
    const result = layoutStage(
      {
        canvas: { width: 120, height: 120, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: Array.from({ length: 12 }, (_, index) => ({
          id: `n${index}`,
          component: "trace/Array1D",
          space: "stage",
          channel: `c${index}`,
          layoutRole: "subject" as const,
          style: {},
        })),
        timeline: [],
      },
      createBuiltinRegistry(),
    );

    expect(Object.values(result.rects).every((rect) => rect.w > 0 && rect.h > 0)).toBe(true);
  });

  it("uses component measure requests to report dense layouts", () => {
    let measured = false;
    const largeComponent: ComponentDefinition = {
      id: "test/Large",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => {
        measured = true;
        return { w: 2000, h: 2000 };
      },
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === largeComponent.id ? largeComponent : undefined), all: () => [largeComponent] };
    const result = layoutStage(
      {
        canvas: { width: 320, height: 180, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "huge", component: largeComponent.id, space: "stage", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      registry,
    );

    expect(measured).toBe(true);
    expect(result.pass).toBe(false);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "too_dense", severity: "warning", elements: ["huge"] })]),
    );
  });

  it("diagnoses measured minimum size violations even when preferred size fits", () => {
    const component: ComponentDefinition = {
      id: "test/MinimumPanel",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 80, minW: 300, minH: 180 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === component.id ? component : undefined), all: () => [component] };
    const result = layoutStage(
      {
        canvas: { width: 260, height: 180, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "panel", component: component.id, space: "stage", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      registry,
    );

    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "too_dense", elements: ["panel"] })]));
  });

  it("allocates overlay height from component measure requests", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/SubjectForOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 240, h: 160 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const overlayComponent: ComponentDefinition = {
      id: "test/TallOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 480, h: 180 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === subjectComponent.id ? subjectComponent : id === overlayComponent.id ? overlayComponent : undefined),
      all: () => [subjectComponent, overlayComponent],
    };
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "narration", component: overlayComponent.id, space: "stage", layoutRole: "overlay", style: {} },
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.narration.h).toBeGreaterThanOrEqual(180);
    expect(result.rects.subject.y + result.rects.subject.h + 24).toBeLessThanOrEqual(result.rects.narration.y);
  });

  it("allocates stacked height for multiple overlay nodes", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/SubjectForMultipleOverlays",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 240, h: 120 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const firstOverlay: ComponentDefinition = {
      id: "test/FirstOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 480, h: 60 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const secondOverlay: ComponentDefinition = {
      id: "test/SecondOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 480, h: 80 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) =>
        id === subjectComponent.id ? subjectComponent : id === firstOverlay.id ? firstOverlay : id === secondOverlay.id ? secondOverlay : undefined,
      all: () => [subjectComponent, firstOverlay, secondOverlay],
    };
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "caption", component: firstOverlay.id, space: "stage", layoutRole: "overlay", style: {} },
          { id: "legend", component: secondOverlay.id, space: "stage", layoutRole: "overlay", style: {} },
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.caption.h).toBeGreaterThanOrEqual(60);
    expect(result.rects.legend.h).toBeGreaterThanOrEqual(80);
    expect(result.rects.caption.y + result.rects.caption.h + 24).toBeLessThanOrEqual(result.rects.legend.y);
    expect(result.rects.subject.y + result.rects.subject.h + 24).toBeLessThanOrEqual(result.rects.caption.y);
  });

  it("stacks multiple unmeasured overlay nodes using fallback height", () => {
    const overlayComponent = (id: string): ComponentDefinition => ({
      id,
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    });
    const overlays = [overlayComponent("test/OverlayA"), overlayComponent("test/OverlayB"), overlayComponent("test/OverlayC")];
    const registry = { get: (id: string) => overlays.find((component) => component.id === id), all: () => overlays };
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: overlays.map((component, index) => ({
          id: `overlay_${index}`,
          component: component.id,
          space: "stage",
          layoutRole: "overlay" as const,
          style: {},
        })),
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.overlay_0.y + result.rects.overlay_0.h + 24).toBeLessThanOrEqual(result.rects.overlay_1.y);
    expect(result.rects.overlay_1.y + result.rects.overlay_1.h + 24).toBeLessThanOrEqual(result.rects.overlay_2.y);
    expect(result.rects.overlay_2.y + result.rects.overlay_2.h).toBeLessThanOrEqual(540);
  });

  it("keeps multiple oversized overlays stacked within the capped overlay band", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/SubjectForCappedOverlays",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 80 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const overlayComponent = (id: string): ComponentDefinition => ({
      id,
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 480, h: 220 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    });
    const overlays = [overlayComponent("test/CappedOverlayA"), overlayComponent("test/CappedOverlayB"), overlayComponent("test/CappedOverlayC")];
    const registry = {
      get: (id: string) => (id === subjectComponent.id ? subjectComponent : overlays.find((component) => component.id === id)),
      all: () => [subjectComponent, ...overlays],
    };
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          ...overlays.map((component, index) => ({
            id: `overlay_${index}`,
            component: component.id,
            space: "stage",
            layoutRole: "overlay" as const,
            style: {},
          })),
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("overlap");
    expect(result.rects.subject.y + result.rects.subject.h).toBeLessThanOrEqual(result.rects.overlay_0.y);
    expect(result.rects.overlay_0.y + result.rects.overlay_0.h).toBeLessThanOrEqual(result.rects.overlay_1.y);
    expect(result.rects.overlay_1.y + result.rects.overlay_1.h).toBeLessThanOrEqual(result.rects.overlay_2.y);
    expect(result.rects.overlay_2.y + result.rects.overlay_2.h).toBeLessThanOrEqual(540);
  });

  it("keeps vertical margins for several compact measured overlays", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/SubjectForCompactOverlays",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 80 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const overlayComponent = (id: string): ComponentDefinition => ({
      id,
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 240, h: 20 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    });
    const overlays = Array.from({ length: 5 }, (_, index) => overlayComponent(`test/CompactOverlay${index}`));
    const registry = {
      get: (id: string) => (id === subjectComponent.id ? subjectComponent : overlays.find((component) => component.id === id)),
      all: () => [subjectComponent, ...overlays],
    };
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          ...overlays.map((component, index) => ({
            id: `overlay_${index}`,
            component: component.id,
            space: "stage",
            layoutRole: "overlay" as const,
            style: {},
          })),
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.subject.y).toBeGreaterThanOrEqual(32);
    expect(result.rects.overlay_0.y).toBeGreaterThanOrEqual(32);
    expect(result.rects.overlay_4.y + result.rects.overlay_4.h).toBeLessThanOrEqual(540 - 32);
  });

  it("measures overlay problem nodes against the overlay area", () => {
    const overlayComponent: ComponentDefinition = {
      id: "test/ConstrainedOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: (_data, constraint) => ({ w: constraint.maxW, h: constraint.maxH }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === overlayComponent.id ? overlayComponent : undefined), all: () => [overlayComponent] };
    const problem = buildLayoutProblem(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "narration", component: overlayComponent.id, space: "stage", layoutRole: "overlay", style: {} }],
        timeline: [],
      },
      registry,
    );

    expect(problem.nodes[0].requested.h).toBe(problem.overlayArea.h);
  });

  it("falls back near the target when an anchor is missing", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
          {
            id: "ptr",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "indicator",
            anchorTo: { node: "array", anchor: "missing" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "anchor_missing", elements: ["ptr", "array"] })]));
    expect(result.rects.ptr.x).toBeGreaterThan(result.rects.array.x);
    expect(result.rects.ptr.y).toBeGreaterThanOrEqual(32);
  });

  it("falls back away from the fixed top-left corner when an anchored target is missing", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          {
            id: "ptr",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "indicator",
            anchorTo: { node: "missing", anchor: "default" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "anchor_missing", elements: ["ptr", "missing"] })]));
    expect(result.rects.ptr).not.toMatchObject({ x: 32, y: 32 });
    expect(result.rects.ptr.x).toBeGreaterThan(800);
  });

  it("greedily places multiple anchored nodes around the same anchor without overlap", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
          {
            id: "ptr_a",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "indicator",
            anchorTo: { node: "array", anchor: "element_1" },
            style: {},
          },
          {
            id: "ptr_b",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "annotation",
            anchorTo: { node: "array", anchor: "element_1" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    const overlapW = Math.max(0, Math.min(result.rects.ptr_a.x + result.rects.ptr_a.w, result.rects.ptr_b.x + result.rects.ptr_b.w) - Math.max(result.rects.ptr_a.x, result.rects.ptr_b.x));
    const overlapH = Math.max(0, Math.min(result.rects.ptr_a.y + result.rects.ptr_a.h, result.rects.ptr_b.y + result.rects.ptr_b.h) - Math.max(result.rects.ptr_a.y, result.rects.ptr_b.y));

    expect(result.pass).toBe(true);
    expect(overlapW === 0 || overlapH === 0).toBe(true);
  });

  it("sizes anchored annotations from their component measure instead of pointer defaults", () => {
    const result = layoutStage(
      {
        canvas: { width: 960, height: 540, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
          {
            id: "note",
            component: "narrator",
            space: "stage",
            layoutRole: "annotation",
            anchorTo: { node: "array", anchor: "element_1" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.note.w).toBeGreaterThan(56);
    expect(result.rects.note.h).toBeGreaterThan(44);
    expect(result.rects.note.x).toBeGreaterThanOrEqual(0);
    expect(result.rects.note.y).toBeGreaterThanOrEqual(0);
    expect(result.rects.note.x + result.rects.note.w).toBeLessThanOrEqual(960);
    expect(result.rects.note.y + result.rects.note.h).toBeLessThanOrEqual(540);
  });

  it("adapts a mixed model scene with grouped, ungrouped, anchored, and overlay content", () => {
    const registry = createBuiltinRegistry();
    const stage: StageIR = {
      canvas: { width: 1280, height: 720, background: "#111827" },
      spaces: [
        { id: "stage", adapter: "pixel" },
        { id: "plot", adapter: "cartesian2d", config: { xRange: [0, 5], yRange: [0, 25] } },
      ],
      nodes: [
        { id: "left", component: "trace/Array1D", space: "stage", channel: "left", layoutRole: "subject", style: {} },
        { id: "left_cmp", component: "trace/Array1D", space: "stage", channel: "leftNext", layoutRole: "comparison", target: "left", style: {} },
        { id: "left_code", component: "source-listing", space: "stage", channel: "code", layoutRole: "companion", target: "left", style: {} },
        { id: "trajectory", component: "plot/Trajectory", space: "plot", channel: "path", layoutRole: "subject", style: { cellId: "path_head" } },
        { id: "trajectory_ref", component: "plot/Trajectory", space: "plot", channel: "reference", layoutRole: "comparison", target: "trajectory", style: {} },
        { id: "orphan_cmp", component: "trace/Array1D", space: "stage", channel: "orphan", layoutRole: "comparison", target: "missing_subject", style: {} },
        {
          id: "ptr_i",
          component: "trace/Pointer",
          space: "stage",
          channel: "i",
          layoutRole: "indicator",
          anchorTo: { node: "left", anchor: "default" },
          style: { label: "i" },
        },
        {
          id: "latest",
          component: "trace/Pointer",
          space: "plot",
          layoutRole: "annotation",
          anchorTo: { node: "trajectory", anchor: "latest" },
          style: { label: "latest" },
        },
        { id: "guide", component: "narrator", space: "stage", layoutRole: "overlay", style: {} },
      ],
      timeline: [],
    };
    const snapshot: Snapshot = {
      step: 0,
      line: 1,
      scope: "mixed",
      cells: {
        left: [{ id: "l0", v: 8 }, { id: "l1", v: 3 }, { id: "l2", v: 5 }, { id: "l3", v: 1 }],
        leftNext: [{ id: "n0", v: 3 }, { id: "n1", v: 5 }, { id: "n2", v: 8 }, { id: "n3", v: 1 }],
        orphan: [{ id: "o0", v: 2 }, { id: "o1", v: 7 }],
      },
      points: {
        path: [{ x: 0, y: 24 }, { x: 1, y: 16 }, { x: 2, y: 9 }],
        reference: [{ x: 0, y: 20 }, { x: 1, y: 12 }, { x: 2, y: 8 }],
      },
      scalars: { i: 2 },
      events: [],
    };

    const result = layoutStage(stage, registry, snapshot);

    expect(result.pass).toBe(true);
    expect(Object.keys(result.rects).sort()).toEqual(stage.nodes.map((node) => node.id).sort());
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("overlap");
    const leftGroup = boundingRect([result.rects.left, result.rects.left_cmp]);
    const companionIsNotBelowTargetGroup =
      result.rects.left_code.x + result.rects.left_code.w <= leftGroup.x ||
      result.rects.left_code.x >= leftGroup.x + leftGroup.w ||
      result.rects.left_code.y + result.rects.left_code.h <= leftGroup.y;
    expect(result.rects.left_cmp.x).toBeGreaterThan(result.rects.left.x);
    expect(companionIsNotBelowTargetGroup).toBe(true);
    expect(disjoint(result.rects.left_code, result.rects.left)).toBe(true);
    expect(disjoint(result.rects.left_code, result.rects.left_cmp)).toBe(true);
    expect(result.rects.trajectory_ref.x).toBeGreaterThan(result.rects.trajectory.x);
    expect(result.rects.orphan_cmp.y + result.rects.orphan_cmp.h).toBeLessThanOrEqual(result.rects.guide.y);
    expect(disjoint(result.rects.ptr_i, result.rects.latest)).toBe(true);
  });

  it("keeps fallback anchored nodes inside canvases that are smaller than the preferred margins", () => {
    const result = layoutStage(
      {
        canvas: { width: 80, height: 80, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          {
            id: "ptr",
            component: "trace/Pointer",
            space: "stage",
            channel: "i",
            layoutRole: "indicator",
            anchorTo: { node: "missing", anchor: "default" },
            style: {},
          },
        ],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ type: "anchor_missing", elements: ["ptr", "missing"] })]));
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.rects.ptr.x).toBeGreaterThanOrEqual(0);
    expect(result.rects.ptr.x + result.rects.ptr.w).toBeLessThanOrEqual(80);
    expect(result.rects.ptr.y).toBeGreaterThanOrEqual(0);
    expect(result.rects.ptr.y + result.rects.ptr.h).toBeLessThanOrEqual(80);
  });

  it("uses the full canvas width when preferred horizontal margins would erase content", () => {
    const result = layoutStage(
      {
        canvas: { width: 48, height: 96, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.rects.array.x).toBe(0);
    expect(result.rects.array.w).toBe(48);
  });

  it("uses the full canvas at the exact preferred-margin boundary", () => {
    const result = layoutStage(
      {
        canvas: { width: 64, height: 64, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} }],
        timeline: [],
      },
      createBuiltinRegistry(),
      snapshot,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.rects.array).toMatchObject({ x: 0, y: 0, w: 64, h: 64 });
  });

  it("keeps content and overlay in bounds on extreme aspect ratio canvases", () => {
    const registry = createBuiltinRegistry();
    for (const canvas of [
      { width: 1000, height: 50 },
      { width: 50, height: 1000 },
    ]) {
      const result = layoutStage(
        {
          canvas: { ...canvas, background: "#111827" },
          spaces: [{ id: "stage", adapter: "pixel" }],
          nodes: [
            { id: "array", component: "trace/Array1D", space: "stage", channel: "arr", layoutRole: "subject", style: {} },
            { id: "guide", component: "narrator", space: "stage", layoutRole: "overlay", style: {} },
          ],
          timeline: [],
        },
        registry,
        snapshot,
      );

      expect(result.pass).toBe(true);
      expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
      expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("overlap");
      expect(result.rects.array.y + result.rects.array.h).toBeLessThanOrEqual(result.rects.guide.y);
      for (const rect of Object.values(result.rects)) {
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.y).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.w).toBeLessThanOrEqual(canvas.width);
        expect(rect.y + rect.h).toBeLessThanOrEqual(canvas.height);
      }
    }
  });

  it("clamps oversized overlay requests while leaving a valid content band", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/TinySubject",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 40, h: 30 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const overlayComponent: ComponentDefinition = {
      id: "test/OversizedOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 1000, h: 1000 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === subjectComponent.id ? subjectComponent : id === overlayComponent.id ? overlayComponent : undefined),
      all: () => [subjectComponent, overlayComponent],
    };
    const result = layoutStage(
      {
        canvas: { width: 220, height: 160, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "overlay", component: overlayComponent.id, space: "stage", layoutRole: "overlay", style: {} },
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.rects.overlay.h).toBeLessThanOrEqual(72);
    expect(result.rects.subject.h).toBeGreaterThan(0);
    expect(result.rects.subject.y + result.rects.subject.h).toBeLessThanOrEqual(result.rects.overlay.y);
  });

  it("keeps oversized overlays below content on very short canvases", () => {
    const subjectComponent: ComponentDefinition = {
      id: "test/ShortSubject",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 20, h: 20 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const overlayComponent: ComponentDefinition = {
      id: "test/ShortOverlay",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 100, h: 200 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = {
      get: (id: string) => (id === subjectComponent.id ? subjectComponent : id === overlayComponent.id ? overlayComponent : undefined),
      all: () => [subjectComponent, overlayComponent],
    };
    const result = layoutStage(
      {
        canvas: { width: 100, height: 100, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [
          { id: "subject", component: subjectComponent.id, space: "stage", layoutRole: "subject", style: {} },
          { id: "overlay", component: overlayComponent.id, space: "stage", layoutRole: "overlay", style: {} },
        ],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("overlap");
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.rects.subject.y + result.rects.subject.h).toBeLessThanOrEqual(result.rects.overlay.y);
    expect(result.rects.overlay.x).toBe(0);
    expect(result.rects.overlay.w).toBe(100);
    expect(result.rects.overlay.y + result.rects.overlay.h).toBeLessThanOrEqual(100);
  });

  it("allows an overlay-only tiny scene to use the available vertical band", () => {
    const overlayComponent: ComponentDefinition = {
      id: "test/OverlayOnly",
      consumes: "unknown",
      defaultStyle: {},
      verbs: ["appear"],
      anchors: () => [],
      measure: () => ({ w: 120, h: 80 }),
      render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
    };
    const registry = { get: (id: string) => (id === overlayComponent.id ? overlayComponent : undefined), all: () => [overlayComponent] };
    const result = layoutStage(
      {
        canvas: { width: 72, height: 72, background: "#111827" },
        spaces: [{ id: "stage", adapter: "pixel" }],
        nodes: [{ id: "overlay", component: overlayComponent.id, space: "stage", layoutRole: "overlay", style: {} }],
        timeline: [],
      },
      registry,
    );

    expect(result.pass).toBe(true);
    expect(result.diagnostics.map((diagnostic) => diagnostic.type)).not.toContain("out_of_canvas");
    expect(result.rects.overlay.x).toBe(0);
    expect(result.rects.overlay.w).toBe(72);
    expect(result.rects.overlay.y + result.rects.overlay.h).toBeLessThanOrEqual(72);
  });
});

describe("scoreCandidate ranking semantics", () => {
  const measuredComponent = (id: string, request = { w: 200, h: 120 }): ComponentDefinition => ({
    id,
    consumes: "unknown",
    defaultStyle: {},
    verbs: ["appear"],
    anchors: () => [],
    measure: () => request,
    render: (_data, _style, rect) => ({ bbox: rect, ops: [] }),
  });

  const stageFor = (components: string[], canvas = { width: 640, height: 360, background: "#111827" }): StageIR => ({
    canvas,
    spaces: [{ id: "stage", adapter: "pixel" }],
    nodes: components.map((component, index) => ({
      id: `n${index}`,
      component,
      space: "stage",
      layoutRole: index === 0 ? "subject" : "comparison",
      style: {},
    })),
    timeline: [],
  });

  it("ranks hard canvas errors worse than warning-only candidates", () => {
    const component = measuredComponent("test/Panel");
    const registry = { get: (id: string) => (id === component.id ? component : undefined), all: () => [component] };
    const problem = buildLayoutProblem(stageFor([component.id, component.id]), registry);

    const warningOnly = scoreCandidate(
      problem,
      {
        kind: "overlap-warning",
        reason: "Fixture overlap.",
        rects: {
          n0: { x: 40, y: 40, w: 200, h: 120 },
          n1: { x: 80, y: 60, w: 200, h: 120 },
        },
      },
      registry,
    );
    const hardError = scoreCandidate(
      problem,
      {
        kind: "overflow-error",
        reason: "Fixture overflow.",
        rects: {
          n0: { x: 40, y: 40, w: 200, h: 120 },
          n1: { x: 620, y: 40, w: 200, h: 120 },
        },
      },
      registry,
    );

    expect(hardError.penalties).toContain("out_of_canvas");
    expect(hardError.total).toBeGreaterThan(warningOnly.total);
  });

  it("ranks severe overflow worse than severe overlap", () => {
    const component = measuredComponent("test/Panel");
    const registry = { get: (id: string) => (id === component.id ? component : undefined), all: () => [component] };
    const problem = buildLayoutProblem(stageFor([component.id, component.id]), registry);

    const severeOverlap = scoreCandidate(
      problem,
      {
        kind: "severe-overlap",
        reason: "Fixture overlap.",
        rects: {
          n0: { x: 40, y: 40, w: 220, h: 140 },
          n1: { x: 40, y: 40, w: 220, h: 140 },
        },
      },
      registry,
    );
    const severeOverflow = scoreCandidate(
      problem,
      {
        kind: "severe-overflow",
        reason: "Fixture overflow.",
        rects: {
          n0: { x: 40, y: 40, w: 220, h: 140 },
          n1: { x: 520, y: 280, w: 220, h: 140 },
        },
      },
      registry,
    );

    expect(severeOverlap.penalties).toContain("overlap");
    expect(severeOverflow.penalties).toContain("out_of_canvas");
    expect(severeOverflow.total).toBeGreaterThan(severeOverlap.total);
  });

  it("ranks severe density worse than a small non-diagnostic overlap", () => {
    const component = measuredComponent("test/LargePanel", { w: 500, h: 300 });
    const registry = { get: (id: string) => (id === component.id ? component : undefined), all: () => [component] };
    const problem = buildLayoutProblem(stageFor([component.id, component.id], { width: 1600, height: 900, background: "#111827" }), registry);

    const smallOverlap = scoreCandidate(
      problem,
      {
        kind: "small-overlap",
        reason: "Fixture small overlap.",
        rects: {
          n0: { x: 40, y: 40, w: 500, h: 300 },
          n1: { x: 520, y: 40, w: 500, h: 300 },
        },
      },
      registry,
    );
    const severeDensity = scoreCandidate(
      problem,
      {
        kind: "severe-density",
        reason: "Fixture density.",
        rects: {
          n0: { x: 40, y: 40, w: 200, h: 120 },
          n1: { x: 280, y: 40, w: 200, h: 120 },
        },
      },
      registry,
    );

    expect(smallOverlap.penalties).not.toContain("overlap");
    expect(smallOverlap.penalties).not.toContain("too_dense");
    expect(severeDensity.penalties).toContain("too_dense");
    expect(severeDensity.total).toBeGreaterThan(smallOverlap.total);
  });

  it("does not let layout switch penalty defeat a clearly usable switched layout", () => {
    const component = measuredComponent("test/LargePanel", { w: 900, h: 500 });
    const registry = { get: (id: string) => (id === component.id ? component : undefined), all: () => [component] };
    const stage = stageFor([component.id], { width: 1280, height: 720, background: "#111827" });
    const previous = {
      candidateKind: "stable-kind",
      result: { pass: true, rects: { n0: { x: 32, y: 32, w: 100, h: 80 } }, diagnostics: [] },
    };
    const problem = buildLayoutProblem(stage, registry, undefined, previous);

    const stableButDense = scoreCandidate(
      problem,
      {
        kind: "stable-kind",
        reason: "Fixture stable dense layout.",
        rects: { n0: { x: 32, y: 32, w: 100, h: 80 } },
      },
      registry,
    );
    const switchedUsable = scoreCandidate(
      problem,
      {
        kind: "switched-kind",
        reason: "Fixture switched usable layout.",
        rects: { n0: { x: 80, y: 80, w: 900, h: 500 } },
      },
      registry,
    );

    expect(switchedUsable.penalties).toContain("layout_switch");
    expect(stableButDense.penalties).toContain("too_dense");
    expect(switchedUsable.total).toBeLessThan(stableButDense.total);
  });

  it("ranks geometrically unusable comparison layouts worse than compatibility warnings", () => {
    const subject = measuredComponent("test/ArrayLike", { w: 240, h: 120 });
    const comparison = { ...measuredComponent("test/PlotLike", { w: 240, h: 120 }), consumes: "Point[]" };
    const incompatibleRegistry = {
      get: (id: string) => (id === subject.id ? subject : id === comparison.id ? comparison : undefined),
      all: () => [subject, comparison],
    };
    const incompatibleProblem = buildLayoutProblem(stageFor([subject.id, comparison.id]), incompatibleRegistry);
    const compatibleComparison = measuredComponent("test/CompatiblePlotLike", { w: 240, h: 120 });
    const compatibleRegistry = {
      get: (id: string) => (id === subject.id ? subject : id === compatibleComparison.id ? compatibleComparison : undefined),
      all: () => [subject, compatibleComparison],
    };
    const compatibleProblem = buildLayoutProblem(stageFor([subject.id, compatibleComparison.id]), compatibleRegistry);

    const incompatibleButUsable = scoreCandidate(
      incompatibleProblem,
      {
        kind: "incompatible-usable",
        reason: "Fixture compatibility warnings.",
        rects: {
          n0: { x: 40, y: 40, w: 240, h: 120 },
          n1: { x: 320, y: 40, w: 240, h: 120 },
        },
      },
      incompatibleRegistry,
    );
    const compatibleButOverflowing = scoreCandidate(
      compatibleProblem,
      {
        kind: "compatible-overflowing",
        reason: "Fixture unusable geometry.",
        rects: {
          n0: { x: 40, y: 40, w: 240, h: 120 },
          n1: { x: 620, y: 330, w: 240, h: 120 },
        },
      },
      compatibleRegistry,
    );

    expect(incompatibleButUsable.penalties).toContain("comparison_channel_incompatible");
    expect(compatibleButOverflowing.penalties).not.toContain("comparison_channel_incompatible");
    expect(compatibleButOverflowing.penalties).toContain("out_of_canvas");
    expect(compatibleButOverflowing.total).toBeGreaterThan(incompatibleButUsable.total);
  });
});

function disjoint(a: Rect, b: Rect): boolean {
  const overlapW = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const overlapH = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return overlapW === 0 || overlapH === 0;
}

function companionIsNotBelow(companion: Rect, target: Rect): boolean {
  return (
    companion.x + companion.w <= target.x ||
    companion.x >= target.x + target.w ||
    companion.y + companion.h <= target.y
  );
}

function boundingRect(rects: Rect[]): Rect {
  const x1 = Math.min(...rects.map((rect) => rect.x));
  const y1 = Math.min(...rects.map((rect) => rect.y));
  const x2 = Math.max(...rects.map((rect) => rect.x + rect.w));
  const y2 = Math.max(...rects.map((rect) => rect.y + rect.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
