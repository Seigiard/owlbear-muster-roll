---
id: TASK-162
title: Extract the duplicated production code that fallow dupes reports
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T08:48:24Z'
updated_date: '2026-12-16T12:04:10Z'
labels:
  - tooling
  - refactor
dependencies:
  - TASK-160
ordinal: 193000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-160 found 17 clone groups in production code (0.95%), held in the fallow dupes baseline. About seven are real shared logic, and a fix to one copy can miss the other: the two field lookups in src/core/formula-evaluate.ts resolve a field reference with the same code; the inline confirmation (fieldset, Escape cancels) is copied into preset-confirmation.tsx, wipe-actions.tsx and delete-confirmation.tsx; the refocus-when-enabled effect into snapshot-actions.tsx and wipe-actions.tsx; src/builder/file-access.ts holds a copy of its own readFile; src/core/preset.ts repeats the repeat-tab field list; src/builder/item-form.tsx repeats the visibility select (x4) and the repeat id and name fields (x3); src/ui/replica-client.ts repeats requestPresetDiff and requestSnapshotCheck. Small 5-8 line pairs and tools/mutants clones may stay. Behaviour stays the same.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each listed clone group is extracted into one shared function, component or hook, with behaviour unchanged under the existing suites
- [x] #2 The fallow dupes baseline loses the extracted groups, and the groups left are each named with the reason they stay
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Extract every real clone group per the spec at _bmad-output/implementation-artifacts/spec-task-162-extract-production-clones.md (owner chose all real duplicates: the 10 listed groups plus the 6 small groups of the same logic).
2. Re-save fallow-dupes-baseline.json; keep only reasoned groups, or delete it and its references when empty.
3. Verify with bun run lint:dupes, bun run check and bun run test:browser; review with code-review.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Extracted all 17 production clone groups fallow dupes reported (the 10 the task listed plus 7 small ones; owner chose full scope) into shared helpers: Confirmation, useRefocusButton, shownRepeatTabs and the repeat field walks in preset.ts, resolvedFieldLookup, the Builder's VisibilityInput/TitleInput/RepeatFields, sectionsInScope, requestErasedCounts; the preview cell lookup reuses findCell and file-access calls its own readFile. No group is left, so fallow-dupes-baseline.json is deleted and lint:dupes runs without a baseline. Behaviour unchanged: bun run check exit 0 (55/55 mutants killed) and bun run test:browser 606 passed on the reviewed tree; revmux round 1 (mixed, 6/6) 4 minor fixed, round 2 (final, 2/2) no findings. Spec: _bmad-output/implementation-artifacts/spec-task-162-extract-production-clones.md.
<!-- SECTION:FINAL_SUMMARY:END -->
