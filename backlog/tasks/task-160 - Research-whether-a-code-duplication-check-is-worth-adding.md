---
id: TASK-160
title: Research whether a code duplication check is worth adding
status: To Do
assignee: []
created_date: '2026-12-16T05:10:10Z'
labels:
  - tooling
  - research
dependencies: []
ordinal: 191000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
fallow dupes reports 4.9% duplication on 2026-12-16: 184 clone groups in 112 families, 3,690 duplicated lines. The project has no duplication threshold. Find out whether the clones are real shared logic or expected repetition (tests, transition tables, fixtures), and whether a gate would help or only add noise.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A short report lists the largest clone families and classifies each as worth extracting or expected
- [ ] #2 The report recommends a threshold and exclusions for fallow dupes, or recommends no gate, with the reason
<!-- AC:END -->
