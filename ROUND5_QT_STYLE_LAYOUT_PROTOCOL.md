# Onda Round5 Qt-style Layout Protocol

> Date: 2026-06-29
> Status: draft for human review. This document defines the next layout iteration before implementation.
> Scope: layout contracts, internal layout protocol, migration phases, and explicit non-goals.
> Related: `ROUND4_LAYOUT_SOLVER_CONTRACT.md`, `ROUND4_LAYOUT_SOLVER_DEVELOPMENT_PLAN.md`, `LAYOUT_ITERATION_AUDIT.md`.

## 1. Summary

Round5 should make Onda's layout system smarter by adopting the useful part of Qt's layout model:

1. bottom-up size requests from leaves and containers;
2. top-down space allocation from the canvas to children;
3. composable internal containers for row, column, grid, overlay, and semantic groups.

Round5 should not turn Onda into a generic Qt clone. The LLM-facing manifest remains role-based (`subject`, `companion(X)`, `comparison(X)`, `annotation(X)`, `overlay`). The solver still chooses among semantic candidates. The renderer still consumes the same `LayoutResult` shape.

The intended architecture is:

```text
Manifest roles + StageIR
  -> LayoutProblem
  -> candidate-specific internal LayoutBox tree
  -> bottom-up measure
  -> top-down allocate
  -> anchored placement and diagnostics
  -> score/select
  -> LayoutResult { pass, rects, diagnostics }
```

## 2. Why This Change

Current layout has a strong candidate/diagnostic skeleton, but the allocation layer is still too rule-heavy:

- `SizeRequest` only has `w/h/grow/aspect`.
- `subject-with-companion` still has a 30% fallback width.
- rows, columns, and grids still mostly split space equally.
- candidate generation directly creates final rects, so every new topology repeats allocation logic.

Qt's useful idea is not the names `QHBoxLayout` or `QGridLayout`; it is the two-pass contract:

- every item reports size intent;
- every container aggregates child intent;
- the root allocates actual geometry;
- children receive final rects according to policy.

For Onda this should become an internal solver protocol, not a new manifest language.

## 3. Design Principles

1. **Keep LLM input simple.** The model keeps writing semantic roles and data bindings, not layout trees or coordinates.
2. **Do not leak solver internals.** Internal containers, scores, candidate identities, and allocation traces do not enter `@onda/contracts`.
3. **Extend public contracts only additively.** Existing `SizeRequest` producers remain valid.
4. **Preserve renderer/orchestrator boundaries.** `LayoutResult` remains `{ pass, rects, diagnostics }`.
5. **Keep anchored nodes out of normal flow.** `indicator` and `annotation` stay in anchored placement, not row/column/grid flow layout.
6. **Prefer property tests over exact pixels.** Tests should assert relationships, containment, and selected topology before brittle exact coordinates.
7. **One migration slice at a time.** First prove the protocol on companion layout, then expand to comparison, grid, overlay, and component measures.

## 4. Public Contract Proposal

### 4.1 `ComponentDefinition.measure` Signature Stays Frozen

No signature change:

```ts
measure?(data: unknown, constraint: SizeConstraint): SizeRequest;
```

The change is only in what `SizeRequest` may express.

### 4.2 Additive `SizeRequest` Fields

Proposed public extension for the first Round5 implementation slice:

```ts
export type LayoutSizePolicy = "fixed" | "minimum" | "preferred" | "expanding";

export interface SizeRequest {
  w: number;
  h: number;
  grow?: number;
  aspect?: number;

  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  policyX?: LayoutSizePolicy;
  policyY?: LayoutSizePolicy;
}
```

Field semantics:

- `w/h`: preferred size under the given constraint. This keeps the existing meaning close to "preferred minimum".
- `minW/minH`: minimum useful size before the component should be considered dense. If omitted, layout uses a conservative normalized fallback based on `w/h`.
- `maxW/maxH`: maximum useful size. Omitted means no finite maximum.
- `policyX/policyY`: how the component behaves when the assigned slot is smaller or larger than the preferred size.
- `grow`: stretch factor for surplus space. If policy is `expanding` and `grow` is omitted, normalize to `1`.
- `aspect`: preferred `w / h`; layout may violate it to stay inside canvas and preserve semantic grouping.

Policy semantics:

| Policy | Meaning |
| --- | --- |
| `fixed` | Prefer exactly `w/h`; do not take surplus unless forced by enclosing layout. |
| `minimum` | Need at least `min`; may grow only if `grow > 0`. |
| `preferred` | Prefer `w/h`; may shrink to min and grow according to `grow`. |
| `expanding` | Prefer `w/h`, but actively consumes surplus. |

Legacy compatibility:

- A request with only `w/h/grow/aspect` is valid.
- Missing policy defaults to `preferred`.
- Invalid numeric values (`NaN`, infinity, negative sizes) are normalized inside layout and should not escape as renderer coordinates.

Alignment is intentionally not public in the first slice. Internal boxes may choose `stretch`, `center`, or aspect-preserving placement per candidate, but components do not need to express alignment until a concrete component requires it.

Normalization precedence:

1. `w/h` are required preferred sizes. Invalid or non-positive values fall back to the current default request.
2. `minW/minH` default to the preferred size for legacy requests, preserving the current "preferred minimum" behavior.
3. `maxW/maxH` default to undefined. If provided below min, layout normalizes max up to min and may emit density diagnostics at integration level.
4. `fixed` policy treats min/preferred/max as the preferred size on that axis, regardless of provided min/max.
5. `expanding` policy does not change preferred size; it only changes how surplus is distributed.
6. Final rects must remain finite and inside the candidate's assigned area even when requests conflict.

### 4.3 No New Public Container Contract in Round5

Round5 should not add these fields to `StageNode`:

```ts
children?: string[];
layoutStrategy?: string;
```

Reasoning:

- A public container tree would become a new LLM-facing language before the internal protocol is proven.
- Renderer and orchestrator would need to learn which nodes render and which nodes are layout-only.
- The current role-to-layout inference is a key Onda advantage and should remain the default.

Round5 can revisit public containers only after internal containers have passed multiple examples and visual checks.

### 4.4 `LayoutResult` Remains Stable

No changes:

```ts
interface LayoutResult {
  pass: boolean;
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}
```

No candidate kind, score, box tree, allocation trace, or transition hint is added in Round5.

### 4.5 Diagnostics

Round5 should not rename existing diagnostics. It may activate currently reserved diagnostics only when producers and tests exist:

- `grid_cell_too_small`: allowed only after grid allocation compares normalized min sizes against final cells.
- `annotation_far`: not part of the Qt-style flow work; keep reserved.

If shortage is generic rather than grid-specific, continue using `too_dense`.

## 5. Internal Layout Protocol

These types are internal to `packages/layout`. Names are illustrative and may change during implementation. The first implementation does not need one class per box kind; a parameterized flex helper for row/column is acceptable if it satisfies the same protocol.

```ts
type Axis = "x" | "y";
type BoxKind = "leaf" | "row" | "column" | "grid" | "overlay" | "group";
type BoxAlign = "start" | "center" | "end" | "stretch";

interface NormalizedSizeRequest {
  preferredW: number;
  preferredH: number;
  minW: number;
  minH: number;
  maxW?: number;
  maxH?: number;
  growX: number;
  growY: number;
  policyX: LayoutSizePolicy;
  policyY: LayoutSizePolicy;
  alignX: BoxAlign;
  alignY: BoxAlign;
  aspect?: number;
  hasMeasure: boolean;
}

interface LayoutBox {
  kind: BoxKind;
  measure(constraint: SizeConstraint): NormalizedSizeRequest;
  allocate(rect: Rect): AllocationResult;
}

interface AllocationResult {
  rects: Record<string, Rect>;
  diagnostics: Diagnostic[];
}
```

Core box types:

- `LeafBox`: wraps one `StageNode` and its normalized component request.
- `RowBox` / row-mode `FlexBox`: distributes width across children, height by max child request.
- `ColumnBox` / column-mode `FlexBox`: distributes height across children, width by max child request.
- `GridBox`: distributes children across computed or enumerated tracks.
- `OverlayBox`: reserves bottom or top overlay space from overlay requests.
- `GroupBox`: semantic wrapper for `subject + comparison + companion` groups.

The internal protocol must stay deterministic: same problem, same candidate tree, same previous state means same allocation.

Caching is explicitly not part of the first implementation. Snapshot counts are small enough that correctness and debuggability matter more than dirty-region optimization. If allocator cost becomes visible, caching must be added behind tests proving unchanged output.

## 6. Candidate Integration

Qt-style containers do not replace candidate solving. They replace repeated allocation code inside candidates.

Candidate generation should move from "directly create rects" toward "build a candidate-specific box tree":

```text
Candidate: subject-with-companion-left
  Root ColumnBox
    Content RowBox
      Companion GroupBox
      Subject GroupBox
    OverlayBox

Candidate: subject-with-companion-top
  Root ColumnBox
    Companion GroupBox
    Subject GroupBox
    OverlayBox
```

The solver flow becomes:

1. build semantic groups from `StageNode.layoutRole` and `target`;
2. generate a small set of candidate box trees;
3. measure each tree bottom-up;
4. allocate each tree top-down into the canvas/content area;
5. place anchored nodes for that candidate;
6. run diagnostics and score;
7. select the best candidate and return plain `LayoutResult`.

This preserves Round4's candidate solver while making the allocation layer reusable.

## 7. Anchored Nodes

`annotation` and `indicator` should remain outside flow containers.

Rules:

- Flow containers allocate only non-anchored content: subject, comparison, companion, overlay.
- Anchored placement runs after candidate flow allocation, using target anchors from component `anchors()`.
- Anchored overflow, overlap, distance, and previous-direction stickiness still affect candidate score.
- Anchored direction state remains internal `LayoutSolveState`; it is not added to `LayoutResult`.

This keeps pointer/annotation semantics close to animation needs instead of forcing them into UI-like layout flow.

## 8. Migration Plan

### Phase 0: Review Artifacts

Deliverables:

- this protocol document;
- `ROUND5_QT_STYLE_LAYOUT_TEST_PLAN.md`;
- no implementation code.

Exit criteria:

- human review agrees on public contract fields, internal-only container boundary, and first implementation slice.

### Phase 1: SizeRequest Normalization

Deliverables:

- additive `SizeRequest` fields in contracts;
- layout-local normalization helper;
- unit tests for legacy and extended requests.

Exit criteria:

- existing components continue to work unchanged;
- no public layout tree is introduced.
- no existing candidate is migrated yet, so Phase 1 should not change layout outputs except for explicit test-only normalization calls.

### Phase 2: Internal Box Allocator

Deliverables:

- `LeafBox`, `RowBox`, `ColumnBox` or equivalent internal helpers;
- pure allocator unit tests;
- no integration migration yet.

Exit criteria:

- row/column surplus, shortage, fixed, expanding, max clamp, and alignment behavior are covered.

### Phase 3: Companion Candidate Migration

Deliverables:

- migrate `subject-with-companion-left/right/top` to internal boxes;
- remove or demote the 30% companion fallback for measured companions;
- integration tests proving companion size follows measure/policy.

Exit criteria:

- source-listing or synthetic companion gets width from measure rather than fixed ratio;
- old complex examples still pass.
- legacy direct-rect companion allocation remains available until the box-based candidate is proven by tests, giving a simple rollback path during implementation.

### Phase 4: Comparison and Grid Migration

Deliverables:

- comparison row/column candidates use boxes;
- multi-subject grid uses measured track sizing;
- optional `grid_cell_too_small` producer if behavior is well-defined.

Exit criteria:

- row/column choice still works;
- measured grid cells do not silently squeeze below min without diagnostics.

### Phase 5: Overlay and Component Measure Coverage

Deliverables:

- overlay height derives from overlay request when possible;
- add or improve `measure()` for narrator, source-listing, and plot-like components if needed.

Exit criteria:

- long narrator text either receives more overlay height or emits a clear density diagnostic.

### Phase 6: Renderer Risk Review

Round5 should not bundle renderer transition changes unless box migration creates visible macro-layout jumps.

If needed, handle renderer in a separate slice using existing `LayoutResult` rect deltas, not solver internals.

## 9. Rollback and Compatibility

Round5 migration should be opt-in per internal candidate path, not all-or-nothing:

- Phase 1 only adds types and normalization helpers.
- Phase 2 only tests pure internal allocation.
- Phase 3 migrates companion candidates while keeping old direct allocation available until tests and examples pass.
- Later phases migrate comparison, grid, and overlay independently.

No public `layoutVersion` field is proposed. A public version flag would expand the model-visible contract and force future compatibility support. The safer rollback mechanism is internal: each candidate can keep its old rect-building path until the new box path is proven and committed.

## 10. Non-goals

Round5 does not:

- introduce Yoga, Cassowary, Kiwi, Simplex, or a general constraint solver;
- expose row/column/grid/container syntax to LLM manifest;
- add `children` or `layoutStrategy` to `StageNode`;
- add candidate metadata to `LayoutResult`;
- change renderer public input;
- implement geometry;
- make anchored nodes part of normal row/column/grid flow;
- solve text wrapping or font metrics perfectly.

## 11. Review Questions

Please review these before implementation:

1. Should the initial policy enum stay minimal (`fixed/minimum/preferred/expanding`), or include Qt-like `maximum` / `minimumExpanding` now?
2. Should `w/h` continue to mean "preferred minimum", or should docs rename the concept internally to `preferredW/preferredH` while preserving external field names?
3. Should alignment remain internal for Round5, as proposed, or does a current component need public `alignX/alignY`?
4. Should `grid_cell_too_small` be activated in Phase 4, or should Round5 continue using only `too_dense`?
5. Is companion migration the right first integration slice, or should overlay be first because it is more isolated?
