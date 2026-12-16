---
id: TASK-159
title: Make Oxlint warnings fail the build
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:10:07Z'
updated_date: '2026-12-16T05:46:09Z'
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
- [ ] #1 bun run lint passes --deny-warnings
- [ ] #2 Each rule that was warn is now error or off, with the reason for off recorded in .oxlintrc.json
<!-- AC:END -->
