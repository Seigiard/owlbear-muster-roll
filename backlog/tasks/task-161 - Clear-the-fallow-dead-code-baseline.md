---
id: TASK-161
title: Clear the fallow dead-code baseline
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:27:42Z'
updated_date: '2026-12-16T10:35:51Z'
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
- [x] #1 Each baseline entry is removed from the code, or kept with a narrow fallow exception that states why
- [x] #2 fallow-baseline.json is deleted, or holds only entries with a recorded reason
- [x] #3 bun run check passes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Implement the spec _bmad-output/implementation-artifacts/spec-task-161-clear-dead-code-baseline.md through bmad-build: drop export from the 212 findings used in their own file, delete the 31 declarations used nowhere, resolve the 4 duplicate exports (merge isSheetSet, rename Cell/FieldValues/Diagnostic where distinct), delete fallow-baseline.json and its references, move the formal sync lines, verify with fallow dead-code --fail-on-issues, bun run check and test:browser.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Cleared all 247 findings: export dropped from 212 symbols used only in their own module, 31 dead declarations deleted, 4 duplicate export names resolved (isSheetSet deduplicated; transition Cell and replica Diagnostic made private; Map form renamed FieldValueMap). fallow-baseline.json deleted; lint:dead-code runs without --baseline. One reasoned exception: OBR adapter timing in .fallowrc.json ignoreExports (reached only through the production alias of @/platform/current). Verified: fallow dead-code --fail-on-issues exit 0, bun run check exit 0 (55/55 mutants), bun run test:browser 606 passed. Review: revmux round 1 three minor findings fixed, confirming round clean.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
fallow dead-code now runs with no baseline: every finding the baseline hid is gone from the code, and the one export fallow cannot trace (the OBR adapter's timing) carries a reasoned exception in .fallowrc.json. Behaviour is unchanged; bun run check and the browser suite pass.
<!-- SECTION:FINAL_SUMMARY:END -->
