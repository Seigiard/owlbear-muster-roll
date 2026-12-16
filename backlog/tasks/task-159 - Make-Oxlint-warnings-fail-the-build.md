---
id: TASK-159
title: Make Oxlint warnings fail the build
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:10:07Z'
updated_date: '2026-12-16T08:15:56Z'
labels:
  - tooling
dependencies: []
ordinal: 190000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Oxlint exits 0 on warnings, so 359 warnings (2026-12-16: 116 no-shadow, 72 unicorn/no-array-sort, 38 consistent-function-scoping, 32 no-unsafe-type-assertion, 30 no-await-in-loop and others) do not fail CI. Oxlint has no baseline, so turning on --deny-warnings needs each warning fixed or its rule set to off or error on purpose. Deferred from the Dev Quality Gates adoption so that it does not change the project standards in the same change that adds checks.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 bun run lint passes --deny-warnings
- [x] #2 Each rule that was warn is now error or off, with the reason for off recorded in .oxlintrc.json
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed every Oxlint warning in code (behaviour unchanged), turned every warn rule and category into error, and added --deny-warnings to bun run lint. Narrow overrides with reasons: _tag allowed in no-underscore-dangle; require-post-message-target-origin off for the three BroadcastChannel files; no-await-in-loop off for tools/mutants, browser tests and test support. Verified on the final code tree: bun run check exit 0 (mutants 55/55), bun run test:browser 606 passed, a planted shadowed binding fails lint, all formal/*/check.sh pass. Review: revmux round 1 (1 major, 3 minor, fixed), confirming round clean.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Oxlint warnings now fail the build: bun run lint runs with --deny-warnings, no rule or category is warn, and the 359 warnings are fixed in code or covered by narrow, reasoned overrides and same-line disables. Behaviour is unchanged; bun run check and the browser suite pass.
<!-- SECTION:FINAL_SUMMARY:END -->
