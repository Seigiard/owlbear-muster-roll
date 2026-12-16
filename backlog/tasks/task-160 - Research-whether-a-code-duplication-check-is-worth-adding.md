---
id: TASK-160
title: Research whether a code duplication check is worth adding
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:10:10Z'
updated_date: '2026-12-16T08:54:37Z'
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
- [x] #1 A short report lists the largest clone families and classifies each as worth extracting or expected
- [x] #2 The report recommends a threshold and exclusions for fallow dupes, or recommends no gate, with the reason
- [x] #3 bun run check fails on a new clone in production code and passes on the current tree
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Exclude tests/** and tools/mutants/** from fallow dupes in .fallowrc.json (e2e duplication is scenario text; tooling is not shipped).
2. Save the 17 current production clone groups as fallow-dupes-baseline.json.
3. Add lint:dupes (fallow dupes --baseline fallow-dupes-baseline.json --fail-on-issues) to bun run check and to the lefthook pre-push set, next to lint:dead-code.
4. Document the baseline in CLAUDE.md beside fallow-baseline.json; ignore the new baseline in oxfmt like the dead-code one.
5. Verify: clean tree passes, a planted clone fails, full check and browser suite pass.
6. Record the report (clone families and verdicts) in the task notes. Follow-ups: TASK-162 (production extraction), TASK-163 (e2e helpers).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Report (fallow dupes, master 4357c879, 2026-12-16).

Whole project: 4.87%, 174 clone groups, 3,423 duplicated lines. 88% of duplicated lines are in tests/*.e2e.ts and tests/support (unit tests *.test.* are skipped by fallow's defaults). Production code alone: 17 groups, 413 lines, 0.95%.

Production families, worth extracting (TASK-162): formula-evaluate.ts field lookups resolve a field reference with the same code (23 lines x2); inline confirmation copied into preset-confirmation, wipe-actions, delete-confirmation (18-19 lines x3); refocus-when-enabled effect in snapshot-actions and wipe-actions (15 x2); file-access.ts holds a copy of its own readFile (18 x2); preset.ts repeat-tab field list (11 x2, 7 x2); item-form.tsx visibility select (x4) and repeat id/name fields (x3); replica-client.ts requestPresetDiff/requestSnapshotCheck (10 x2).
Production, expected or too small: tools/mutants (tooling, 12 and 7 lines); 5-8 line pairs in preview-pane, document, token-links, preset-migrate, preview-pane/main.

Test families: preset literals at the top of e2e files (18 groups, 981 lines) and given/when step sequences are expected scenario text; helper functions copied between e2e files (postToWindow/postMessage x4, openClient x3, preset upload x3) are worth moving to tests/support (TASK-163; PR #126 had to edit four copies of one).

Recommendation taken: no percentage threshold (whole project fails even 1%, and a 5% limit lets a 90-line source copy through). Gate production code with a baseline instead: duplicates.ignore tests/** and tools/mutants/**, the 17 current groups in fallow-dupes-baseline.json, lint:dupes (--baseline --fail-on-issues) in bun run check and pre-push. Probed: a 3-line shift above existing clones passes, a planted copy of readFile fails, runtime about 0.1 s.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Duplication is gated in production code only. fallow dupes skips tests/** and tools/mutants/**, the 17 existing clone groups sit in fallow-dupes-baseline.json, and lint:dupes fails bun run check and pre-push on any new clone. No percentage threshold: e2e scenario text dominates the project figure. Verified: a planted clone fails lint:dupes, the clean tree passes, bun run check exit 0, bun run test:browser 606 passed. Follow-ups: TASK-162 (extract the production clones), TASK-163 (move copied e2e helpers to tests/support).
<!-- SECTION:FINAL_SUMMARY:END -->
