---
id: TASK-163
title: Move the e2e helpers copied between test files into tests/support
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T08:48:27Z'
updated_date: '2026-12-16T15:47:29Z'
labels:
  - tooling
  - tests
dependencies:
  - TASK-160
ordinal: 194000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
fallow dupes finds helper functions copied between e2e files: postToWindow/postMessage (characters, field-edit, replica and support/room), openClient (pending x3), the preset upload helper (preset.e2e x3), and the open-client block in dice-extension. PR #126 had to edit four copies of one such helper. Preset literals at the top of e2e files and given/when step sequences are expected scenario text and stay. tests/ is outside the duplication gate, so nothing enforces this.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each helper copied between e2e files lives once in tests/support and the files import it
- [x] #2 bun run test:browser passes with the same number of tests
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Move every helper function copied between two or more e2e files into tests/support once, parameterised by what its copies differ in, per the spec at _bmad-output/implementation-artifacts/spec-task-163-move-e2e-helpers-to-support.md (owner kept it one task, about 34 e2e files).
2. Leave scenario literals and test steps in place; record look-alikes kept apart with a reason.
3. Verify with bun run check and bun run test:browser (606 tests); review with code-review.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Every helper function copied between two or more e2e files now lives once in tests/support (room.ts, file-access.ts and five new modules), parameterised by what its copies differed in; files with a fixed preset keep a one-line local wrapper, so test names, steps and assertions are unchanged. Look-alikes kept apart are listed in the spec. Owner added in the same PR: oxlint's import plugin with import/no-duplicates as an error, and the 14 duplicate imports on master merged. Verification: bun run check exit 0 (55/55 mutants killed) and bun run test:browser 606 passed on the reviewed tree; revmux round 1 (mixed, 6/6) 11 minor, 10 fixed and 1 deferred (gold/strength placement, in deferred-work.md); round 2 (final, 2/2) no findings. Spec: _bmad-output/implementation-artifacts/spec-task-163-move-e2e-helpers-to-support.md.
<!-- SECTION:FINAL_SUMMARY:END -->
