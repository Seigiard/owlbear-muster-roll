---
title: 'TASK-161: Clear the fallow dead-code baseline'
type: 'refactor'
created: '2026-12-16'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: 'b49ef12c4d3ceda0cf3fdc80cb3a522d2aa215ac'
context: ['{project-root}/CLAUDE.md', '{project-root}/GLOSSARY.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `fallow-baseline.json` hides 247 dead-code findings that predate the fallow check: 57 unused exports, 186 unused types and 4 duplicate exports. Each is code a reader still reads, and a baseline entry can mask a reuse mistake.

**Approach:** Clear every finding in code: drop `export` where the symbol is used in its own file, delete declarations used nowhere, and resolve each duplicate export by merging true duplicates and renaming distinct concepts. Then delete `fallow-baseline.json` and run `fallow dead-code` without a baseline. One task, one PR: the owner kept it whole although it touches 87 source files (estimate 1.5 hours), because the change is mechanical.

## Boundaries & Constraints

**Always:** Behaviour stays the same: every change is a refactor the existing suites cover. A finding that must stay gets a narrow fallow exception (`// fallow-ignore-next-line <rule> -- <reason>` or a `.fallowrc.json` entry with a comment) that states why. `bun run lint` (with `--deny-warnings`) stays clean, so a declaration left unused after its `export` goes is deleted, not kept.

**Never:** No test weakened, deleted or skipped. No change to `tools/oxlint/anti-slop/`. No new runtime behaviour, schema change or preset-format change. No blanket fallow ignore of a rule or a directory. No rename of a GLOSSARY term without the glossary changing in the same commit.

</frozen-after-approval>

## Code Map

- Live list: `bunx fallow dead-code --no-baseline --format json` (`unused_exports`, `unused_types`, `duplicate_exports`). `bunx fallow fix --dry-run` previews the safe `remove-export` edits; `--yes --no-create-config` applies them.
- 212 findings are used inside their own file: only the `export` keyword goes. Largest files: `src/core/ui-messages.ts` (18), `src/platform/ports.ts` (15), `src/builder/document.ts` (13), `src/replica/catch-up.ts` (11).
- 31 findings are used nowhere and are deleted, with anything only they used: `findTemplate`/`findTab`/`findSection` (`src/builder/document.ts`), `fieldPatchTargetSchema` (`src/core/field-patch.ts`), `presetChildKind`/`presetKeys` (`src/core/preset-registry.ts`), `sectionFirstField`/`hasField` (`src/core/preset.ts`), `sidebarSheetId`/`previewSidebarEntries` (`src/ui/shell/sidebar-entries.ts`), `CONTENT_CLASS` (`src/ui/shell/window-shell.tsx`), `RepData` (`src/core/records.ts`), `RejectReason` (`src/core/room-messages.ts`), seven message types in `src/core/ui-messages.ts`, eight `FileAccess*`/`File*`/`StorageResultFailure` types in `src/platform/ports.ts` (the live copies are in `src/core/file-access.ts`), `Effect`/`LivenessPhase` (`src/replica/catch-up.ts`), `BaselineInput` (`tools/mutants/probe/baseline.ts`).
- Duplicate exports: `isSheetSet` in `src/core/preset.ts:152` and `src/core/sheets.ts:64` is one function twice: keep one, point importers at it. `Cell` (`src/core/records.ts` data cell vs `src/replica/machine.ts` transition-table cell), `FieldValues` (`src/core/records.ts` zod object vs `src/core/sheet-values.ts` Map), `Diagnostic` (`src/core/ui-messages.ts` vs `src/replica/failures.ts`): rename the non-domain one (for example `TransitionCell`, `FieldValueMap`), or have one import the other when the shapes are the same.
- Formal coverage: 15 files in scope are covered by `formal/*/coverage.txt` (catch-up, room-copy, edit-delivery, generation-adoption). The orchestrator runs each model's `check.sh` and moves its `sync` line after implementation; children do not touch `formal/`.

## Tasks & Acceptance

**Execution:**
- [x] `src/**`, `tools/**` -- apply fallow's `remove-export` fixes, then delete each declaration oxlint reports unused -- removes the 212 export-only findings.
- [x] same paths -- delete the 31 declarations used nowhere -- they are dead code.
- [x] `src/core/preset.ts`, `src/core/sheets.ts`, `src/replica/machine.ts`, `src/core/sheet-values.ts`, `src/core/ui-messages.ts`, `src/replica/failures.ts` and importers -- resolve the 4 duplicate exports as in the Code Map -- one name, one meaning.
- [x] `fallow-baseline.json`, `package.json`, `.oxfmtrc.json`, `CLAUDE.md` -- delete the baseline, drop `--baseline fallow-baseline.json` from `lint:dead-code`, remove its oxfmt ignore and its CLAUDE.md sentence -- nothing is left to hide.

**Acceptance Criteria:**
- Given the branch, when `bunx fallow dead-code --fail-on-issues` runs with no baseline, then it exits 0.
- Given the branch, when `fallow-baseline.json` is looked for, then it does not exist, and any fallow exception in the code or config states its reason.
- Given the branch, when `bun run check` and `bun run test:browser` run, then both pass.

## Implementation Notes

- `fallow fix` removed the export-only findings; declarations left unused were deleted, as were the 31 used nowhere.
- Duplicate exports: `isSheetSet` kept in `src/core/sheets.ts` (the `src/core/preset.ts` copy removed); the transition-table `Cell` and the replica `Diagnostic` became module-private; the Map form of field values is now `FieldValueMap` (`src/core/sheet-values.ts`), leaving `FieldValues` to the record schema. No GLOSSARY term changed.
- One exception remains: `timing` in `src/platform/obr/index.ts`, exempted in `.fallowrc.json` `ignoreExports`, because a production build reaches the adapter only through the `@/platform/current` alias that tsconfig maps to the mock.
- `formal/*/coverage.txt` sync lines moved to the code commit; the covered files changed only by removed exports and declarations.

## Spec Change Log

## Review Triage Log

- Round 01-initial (revmux `mixed`, 6/6): low — CLAUDE.md dupes-baseline sentence lost its antecedent; fixed. low — `fieldPatchTargetSchema`'s comment was left above another schema; moved to `FieldPatchTarget`. low — the OBR `timing` exception was inline with a wrong reason, against CLAUDE.md's config rule; moved to `.fallowrc.json` with the alias reason.
- Round 02-after-fix (revmux `final`, 2/2): no findings. Carry-over layer: no open decision, unresolved finding, deferral or corrected criterion.

## Verification

**Commands:**
- `bunx fallow dead-code --fail-on-issues` -- expected: exit 0, no findings (under 1 min).
- `bun run lint && bun run typecheck` -- expected: exit 0 (about 1 min).
- `bun run check` -- expected: exit 0 on the committed tree (about 3 min).
- `bun run test:browser` -- expected: all pass (about 4 min, outside the sandbox).
- `formal/drift.sh` after the orchestrator moves the four `sync` lines -- expected: exit 0 (under 1 min).
- `formal/<area>/check.sh` for the four areas -- expected: exit 0 (about 25 min in total): runs in CI, because the PR touches `formal/`; locally only on the human's yes.
