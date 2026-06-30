# Onda Round6 Layout Completion Plan

> Status: next-round planning note.
> Last verified against commit: `ee71e8a` (`fix: fail unusably dense layouts`).
> Sources: Round5 implementation, GLM review, Kimi review, DeepSeek V4 Pro review, local tests.

## 1. Current State

Round5 added the first real internal layout protocol:

- public `SizeRequest` now supports min/max and axis policies;
- layout-local normalization converts legacy and extended requests into `NormalizedSizeRequest`;
- `layout-box.ts` provides `leafBox`, `rowBox`, and `columnBox`;
- companion/main allocation now uses boxes;
- severe non-overlay density can mark `LayoutResult.pass = false`.

This is still not a complete layout solver. The core content paths remain partly rule-based:

- `layoutGrid()` still uses `ceil(sqrt(n))`;
- `layoutColumns()` and `layoutRows()` still split tracks equally;
- comparison and multi-subject candidates do not yet allocate from measured min/preferred/max requests;
- scoring weights are centralized but not yet calibrated by scenario-ranking tests;
- geometry and `SpaceAdapter` remain dormant contracts, not implemented capabilities.

## 2. Round6 Goal

Round6 should make `layout-box.ts` the primary allocation layer for all flow candidates, not only companion allocation.

The target flow is:

```text
semantic groups
  -> candidate box trees
  -> bottom-up measure
  -> top-down allocation
  -> anchored placement
  -> diagnostics and score
  -> stable LayoutResult
```

Do not expose box trees, candidate scores, or layout traces in `@onda/contracts`.

## 3. Required Work

### P0: Content Paths Must Use Boxes

Replace direct rect splitting in these paths with box-backed allocation:

- `layoutContentNodesWithFlow()`;
- `layoutColumns()`;
- `layoutRows()`;
- `layoutGrid()`;
- comparison row/column candidates;
- multi-subject row/stack/grid candidates.

Acceptance:

- a measured subject with `minW/minH` is not silently squeezed below min without `too_dense`;
- row/column/grid choices change when component requests change;
- existing complex examples still pass without `out_of_canvas`, `overlap`, or `anchor_missing`.

### P0: Measured Grid Track Selection

Grid should choose from candidate track counts instead of fixed `sqrt(n)`.

Minimum viable behavior:

- enumerate plausible column counts, for example `1..min(n, 4)` plus the old sqrt choice;
- compute cell min/preferred fit from child requests;
- score or diagnose cells that fall below min;
- activate `grid_cell_too_small` only if tests pin its semantics. Otherwise keep using `too_dense`.

### P0: Scenario-Ranking Tests For Scoring

The current weight table is still empirical. Round6 should add tests that define ranking semantics before adding more candidates:

- hard error beats every warning-only candidate;
- overflow should beat overlap when both are visually severe;
- severe density should beat a small, non-diagnostic overlap;
- layout switch penalty should not defeat a clearly usable stable layout;
- comparison incompatibility should not make a geometrically unusable layout pass.

Do this with direct `scoreCandidate()` fixtures so the tests are fast and explicit.

### P1: Built-in Component Measure Coverage

Round5 relies on `measure()`, but coverage is incomplete. Add or improve measures for:

- `source-listing`;
- `narrator`;
- `plot/Curve`;
- `plot/Trajectory`;
- `plot/Point`;
- `trace/Pointer` if anchored sizing becomes component-specific.

Acceptance:

- overlay narrator height follows text length or emits density;
- code/source panels request width and height from line count and max line length;
- plot-like components report aspect intent.

### P1: Candidate Trees Instead Of Direct Rect Builders

Keep semantic candidates, but make each candidate build a box tree:

```text
subject-with-companion-left
  row
    companion group
    main group

comparison-column
  column
    subject group
    comparison group
```

Acceptance:

- direct rect helpers remain only as temporary compatibility paths;
- new candidates should be expressed as box composition, not new ad hoc geometry math.

### P1: Documentation Governance

Before Round6 starts, mark status documents with their verified commit.

Rules:

- if a status/audit document predates the current branch by more than one round, treat it as historical;
- do not use `DESIGN.md` claims as implementation facts without checking code;
- dormant public contracts must be labelled dormant or experimental where they are declared.

### P2: Renderer Layout Switch Policy

Do not leak solver internals into `LayoutResult` yet. First use renderer-local rect deltas:

- small rect deltas: current lerp/FLIP;
- macro layout jumps: cut or fade;
- changed node set: fade in/out.

Acceptance:

- no linear lerp across large candidate topology changes;
- regression test with a forced layout switch.

## 4. Explicit Non-Goals For Round6

Round6 should not:

- implement full geometry;
- expose public container syntax to LLM manifests;
- add candidate metadata to `LayoutResult`;
- replace candidate scoring with Cassowary/Yoga;
- refactor renderer and layout in the same commit series.

## 5. Geometry And Dormant Contracts

Geometry is not a small layout cleanup. Treat it as a separate round unless the product priority changes.

Before implementing geometry, redesign or re-accept these contracts:

- `GeometrySpec`;
- `SpaceAdapter`;
- `RenderBackend`;
- `geometry2d` space semantics.

Until then, document them as dormant placeholders and do not add new dependencies on their current shapes.

## 6. Suggested Round6 Slices

1. Add scenario-ranking tests for scoring weights.
2. Convert row/column content allocation to boxes.
3. Convert comparison row/column allocation to boxes.
4. Add measured grid candidate enumeration.
5. Add component `measure()` coverage for source/narrator/plot.
6. Run full examples and visual artifacts.
7. External critical review before final commit.

Each slice should end with `pnpm test`, `pnpm build`, and an atomic commit.
