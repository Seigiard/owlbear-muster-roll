---
id: TASK-161
title: Clear the fallow dead-code baseline
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:27:42Z'
updated_date: '2026-12-16T09:35:02Z'
labels:
  - tooling
dependencies: []
ordinal: 192000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
fallow-baseline.json holds 248 dead-code findings that predate the fallow check (2026-12-16): 1 unused file (src/ui/stub-rolling.ts), 57 unused exports, 186 unused types and 4 duplicate exports (Cell, Diagnostic, FieldValues, isSheetSet exported from two modules each). The baseline hides them so new dead code fails CI, but each entry is code that readers still have to read and that can mask a reuse mistake. Some exports may be kept on purpose, for example types a test or a type test reads; fallow reports those as unused too.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each baseline entry is removed from the code, or kept with a narrow fallow exception that states why
- [ ] #2 fallow-baseline.json is deleted, or holds only entries with a recorded reason
- [ ] #3 bun run check passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Implement the spec _bmad-output/implementation-artifacts/spec-task-161-clear-dead-code-baseline.md through bmad-build: drop export from the 212 findings used in their own file, delete the 31 declarations used nowhere, resolve the 4 duplicate exports (merge isSheetSet, rename Cell/FieldValues/Diagnostic where distinct), delete fallow-baseline.json and its references, move the formal sync lines, verify with fallow dead-code --fail-on-issues, bun run check and test:browser.
<!-- SECTION:PLAN:END -->
