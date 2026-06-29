# Onda Round5 Qt-style Layout Test Plan

> Date: 2026-06-29
> Status: draft for human review. This is a test design, not implemented test code.
> Companion document: `ROUND5_QT_STYLE_LAYOUT_PROTOCOL.md`.

## 1. Test Strategy

Round5 should be implemented test-first. The first code batch after review should add failing tests for one narrow slice, then implementation should make them pass.

The test pyramid for this round:

1. small pure unit tests for size normalization and internal allocators;
2. layout integration tests for candidate selection and final rect properties;
3. CLI/example smoke tests for complex scenarios;
4. visual artifact review only after logic tests pass.

Avoid tests that assert exact pixel coordinates unless the coordinate is the behavior. Prefer relational assertions:

- node A is left of node B;
- rect is inside canvas;
- companion width is greater than its minimum and not a fixed 30% ratio;
- comparison column wins on narrow canvas;
- no overlap/out-of-canvas diagnostics.

## 2. Proposed Test Files

Likely files:

- `packages/layout/src/size-request.test.ts` for normalization behavior.
- `packages/layout/src/layout-box.test.ts` for row/column/grid allocation helpers.
- `packages/layout/src/layout.test.ts` for solver integration.
- `packages/components/src/builtin.test.ts` for component `measure()` improvements.
- `packages/cli/src/examples.test.ts` for complex smoke regression.

Do not add renderer tests in the first Round5 slice unless layout migration changes macro transitions.

## 3. Phase 1 Tests: SizeRequest Normalization

### Test: legacy request remains valid

Input:

```ts
{ w: 120, h: 80, grow: 0, aspect: 1.5 }
```

Expected:

- normalized preferred size is `120x80`;
- default policy is `preferred`;
- grow remains `0`;
- no diagnostic is produced only because optional fields are missing.

### Test: expanding policy gets default grow

Input:

```ts
{ w: 100, h: 50, policyX: "expanding" }
```

Expected:

- `growX` normalizes to at least `1`;
- `policyY` remains default `preferred`;
- preferred size remains `100x50`.

### Test: fixed policy clamps min and max to preferred

Input:

```ts
{ w: 80, h: 40, policyX: "fixed", policyY: "fixed" }
```

Expected:

- min, preferred, and max are effectively equal for both axes;
- row/column allocation cannot give it surplus on the fixed axis unless the enclosing layout has no other legal choice.

### Test: invalid numeric fields are normalized

Inputs include:

- `NaN`;
- `Infinity`;
- negative `minW`;
- `minW > maxW`;
- `w = 0`.

Expected:

- allocator never emits NaN or infinity coordinates;
- normalized values stay positive and bounded by the constraint;
- invalid request may produce `too_dense` only at integration level, not inside pure normalization unless the implementation explicitly models normalization warnings.

### Test: conflicting min and max are deterministic

Input:

```ts
{ w: 120, h: 80, minW: 180, maxW: 100 }
```

Expected:

- normalization resolves the conflict deterministically;
- final normalized min does not exceed final normalized max;
- allocator output remains finite;
- integration may emit density diagnostics, but never NaN or negative dimensions.

### Test: fixed policy overrides conflicting stretch fields

Input:

```ts
{ w: 120, h: 80, policyX: "fixed", grow: 10, minW: 40, maxW: 400 }
```

Expected:

- fixed axis remains effectively `120` preferred/min/max;
- grow does not cause the fixed axis to consume surplus while another child can grow.

## 4. Phase 2 Tests: Internal Box Allocation

### Test: RowBox distributes surplus by grow

Scenario:

- row width: `400`;
- gap: `16`;
- child A preferred width `100`, grow `0`;
- child B preferred width `100`, grow `1`;
- child C preferred width `100`, grow `3`.

Expected:

- all children are inside the row;
- B receives some surplus;
- C receives more surplus than B;
- A stays near preferred width.

### Test: RowBox respects max width before distributing remaining surplus

Scenario:

- child B is expanding with `maxW: 140`;
- child C is expanding with no max.

Expected:

- B width does not exceed `140`;
- remaining surplus goes to C.

### Test: ColumnBox handles shortage by shrinking preferred before violating min

Scenario:

- column height is smaller than sum of preferred heights but larger than sum of mins.

Expected:

- children shrink below preferred;
- no child goes below min;
- no `out_of_canvas`.

### Test: shortage below total minimum produces density diagnostic

Scenario:

- column height is smaller than sum of min heights.

Expected:

- allocation still returns finite rects inside the container;
- diagnostic includes `too_dense` or a more specific supported diagnostic;
- no negative height.

### Test: internal alignment controls used rect inside allocated slot

Scenario:

- allocated slot is wider than fixed child preferred width;
- internal candidate or box align is `center`.

Expected:

- child rect is centered inside its slot;
- child width remains preferred/fixed width.

This is a layout-internal test. Round5 does not expose `alignX/alignY` in public `SizeRequest` unless review changes that decision.

## 5. Phase 3 Tests: Companion Integration

### Test: measured companion is not allocated by fixed 30 percent fallback

Scenario:

- canvas width `1000`;
- subject array has expanding policy;
- companion source-listing or synthetic component requests width `260`;

Expected:

- companion width is close to its request or bounded by policy;
- companion width changes when the companion request changes, proving allocation is not a fixed 30% fallback;
- subject receives remaining usable width;
- no overlap or out-of-canvas diagnostics.

### Test: old and new companion paths can be compared during migration

Scenario:

- same subject-with-companion manifest;
- run legacy direct allocation helper and new box allocation helper in a layout unit test while both exist.

Expected:

- both return finite rects inside the content area;
- the new path differs only where measure policy is expected to affect allocation;
- this comparison can be deleted after box allocation becomes the only path.

### Test: narrow canvas selects top companion candidate

Scenario:

- canvas is narrow and tall;
- left/right companion candidates would make subject dense;
- top companion candidate keeps both usable.

Expected:

- selected layout places companion above subject;
- result does not emit `out_of_canvas` or `overlap`;
- if candidate identity remains internal, assert relative rect positions rather than candidate name.

### Test: companion remains bound to its target group

Scenario:

- subject A has companion A;
- subject B has no companion or has companion B.

Expected:

- companion A is allocated near A, not as a global sidebar for all subjects;
- unrelated subject B is not squeezed by companion A beyond group allocation.

## 6. Phase 4 Tests: Comparison and Grid

### Test: comparison row wins on wide canvas

Scenario:

- one subject and one comparison with compatible measures;
- wide canvas.

Expected:

- rects are side by side;
- sizes are compatible within tolerance;
- no comparison diagnostics.

### Test: comparison column wins on narrow canvas

Scenario:

- same nodes as above;
- narrow/tall canvas.

Expected:

- comparison is below or above subject;
- row candidate would be dense or overflow, but selected result avoids that.

### Test: unrelated comparison groups do not affect each other's sizing diagnostics

Scenario:

- `A + comparison(A)`;
- `B + comparison(B)`;
- A pair has asymmetric measure, B pair is compatible.

Expected:

- size asymmetry diagnostic names only A group elements;
- B group is not incorrectly included.

### Test: grid cells respect minimum size or report density

Scenario:

- many subjects with minimum requests larger than equal grid cells.

Expected:

- either grid chooses more suitable tracks or emits `grid_cell_too_small` if that diagnostic is activated;
- if `grid_cell_too_small` remains reserved, emits `too_dense`;
- no silent overlap.

## 7. Phase 5 Tests: Overlay and Component Measure Coverage

### Test: narrator overlay height follows measure for longer text

Scenario:

- overlay narrator with short text;
- overlay narrator with long text.

Expected:

- long text overlay gets larger height or emits density diagnostic;
- content area remains non-negative;
- no overlap with subject.

### Test: unmeasured component uses conservative default request

Scenario:

- a fake component without `measure()`;
- placed as subject or companion.

Expected:

- rect is finite and visible;
- node is not squeezed to `1x1`;
- no crash.

### Test: component render bbox does not exceed allocated layout rect without coverage

Scenario:

- Array1D labels render below cells.

Expected:

- either component measure accounts for label extent, or the test records the known risk as pending implementation;
- layout diagnostics should eventually see the true occupied bbox, not only allocated rect.

This test may be deferred if bbox/measure semantics are handled in a separate component contract round.

## 8. Regression Smoke Tests

Run existing complex examples after every integration migration phase, not only at the end:

- `examples/neural-propagation`;
- `examples/function-morph`;
- `examples/heatmap-diffusion`;
- `examples/dual-array-compare`;
- `examples/tiny-overlay`;
- `examples/gradient-descent`;
- `examples/bubble-sort`;
- `examples/emit-newton-sqrt`.

Assertions should include:

- pipeline runs;
- PNG frames are produced;
- no `out_of_canvas`;
- no `overlap`;
- no `anchor_missing`;
- no unexpected `layout_switch` for stable examples.

## 9. Boundary Fixtures

Add or keep fixtures for:

- tiny canvas with overlay;
- extremely wide canvas;
- extremely tall canvas;
- many subjects;
- multiple comparison groups;
- companion with large requested width;
- companion with fixed policy;
- expanding subject with fixed companion;
- component with invalid measure return in a test-only fake registry.

## 10. Acceptance Gate Before Implementation

Before implementation begins, review should confirm:

- public `SizeRequest` fields are acceptable;
- no public container tree is introduced;
- companion is the first migration target;
- test files and expected assertions are approved;
- first implementation batch will add Phase 1 failing tests before code changes; Phase 2 follows as a separate slice.

## 11. Acceptance Gate After Each Implementation Batch

Each batch should end with:

- targeted tests passing;
- `pnpm build` passing;
- `pnpm test` passing unless the batch intentionally commits failing tests for review, which should be avoided after implementation starts;
- relevant complex example smoke tests passing for any migrated layout path;
- one git commit per logical slice;
- external model critique before finalizing substantial behavior changes.
