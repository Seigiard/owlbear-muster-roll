---
id: TASK-162
title: Extract the duplicated production code that fallow dupes reports
status: To Do
assignee: []
created_date: '2026-12-16T08:48:24Z'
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
- [ ] #1 Each listed clone group is extracted into one shared function, component or hook, with behaviour unchanged under the existing suites
- [ ] #2 The fallow dupes baseline loses the extracted groups, and the groups left are each named with the reason they stay
<!-- AC:END -->
