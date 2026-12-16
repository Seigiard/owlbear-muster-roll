---
id: TASK-163
title: Move the e2e helpers copied between test files into tests/support
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T08:48:27Z'
updated_date: '2026-12-16T12:19:38Z'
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
- [ ] #1 Each helper copied between e2e files lives once in tests/support and the files import it
- [ ] #2 bun run test:browser passes with the same number of tests
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Move every helper function copied between two or more e2e files into tests/support once, parameterised by what its copies differ in, per the spec at _bmad-output/implementation-artifacts/spec-task-163-move-e2e-helpers-to-support.md (owner kept it one task, about 34 e2e files).
2. Leave scenario literals and test steps in place; record look-alikes kept apart with a reason.
3. Verify with bun run check and bun run test:browser (606 tests); review with code-review.
<!-- SECTION:PLAN:END -->
