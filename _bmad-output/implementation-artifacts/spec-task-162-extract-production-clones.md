---
title: 'TASK-162: Extract the duplicated production code that fallow dupes reports'
type: 'refactor'
created: '2026-12-16'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '52627906a91fbc2b7865fcea00d9430899c9f12a'
context: ['{project-root}/CLAUDE.md', '{project-root}/GLOSSARY.md', '{project-root}/docs/adr/0002-navigation-uses-pure-transitions-with-react-rendering.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** `fallow-dupes-baseline.json` holds 17 clone groups in production code. Several are one piece of logic in two or more places, so a fix to one copy can miss the others: the field lookups in the dice formulas, the inline confirmation used by three screens, the Builder's item forms.

**Approach:** Extract each shared piece into one function, component or hook next to its callers, and point every copy at it. Then re-save the dupes baseline so it holds only what stays, each with its reason. Behaviour stays the same.

**Decision (owner, 2026-12-16): scope is all real duplicates.** That is the 10 baseline groups the task names, plus the 6 small groups that are the same logic. The seventh small group (`templateSchema` vs `structureTemplate`) is extracted when it derives cleanly; otherwise it stays with its reason. A group that turns out to be a coincidental token match stays with its reason, too. When no group is left, the baseline file and its references go.

## Boundaries & Constraints

**Always:** Behaviour, markup, accessible names, classes and keyboard handling stay identical: the existing unit and browser suites are the oracle. New UI pieces use `clsx`/`cva` per CLAUDE.md, and interface text stays in `src/copy.ts`. Each group left in the baseline gets its reason in `.fallowrc.json` (`duplicates.ignoredClones` with a comment) or in the spec's Implementation Notes.

**Never:** No test weakened, deleted or skipped. No preset-format, schema or wire change. No new dependency. No `fallow-ignore` comment without a reason. No extraction that adds a flag or branch only to serve one caller.

</frozen-after-approval>

## Code Map

- `bunx fallow dupes --format json` lists groups with fingerprints and line ranges; `bun run lint:dupes` is the gate.
- `src/core/formula-evaluate.ts:251-273` vs `356-378` -- `DiceFieldLookup` and `FieldLookup` resolve a field reference to a cell with identical code; extract the reference-to-cell step, keep each lookup's own cell filter.
- `src/ui/settings/preset-confirmation.tsx:24-41`, `src/ui/settings/wipe-actions.tsx:132-150`, `src/ui/sheet/delete-confirmation.tsx:19-37` -- one inline confirmation (fieldset `aria-labelledby`, Escape cancels with `stopPropagation`, same classes, same reasoned a11y disable); one component taking the text and the buttons.
- `src/ui/settings/snapshot-actions.tsx:127-141`, `src/ui/settings/wipe-actions.tsx:91-105` -- the "refocus the button once it is enabled, unless focus moved" effect; one hook.
- `src/builder/file-access.ts:92-109` -- inline `read` duplicates `readFile` at `185-197`; call it.
- `src/core/preset.ts:715-725` vs `744-754` -- fields of a repeat tab (non-repeat rows of non-repeat sections); one helper beside `sectionFields` (`preset.ts:323`). `105-111` vs `114-120` -- `templateSchema` and `structureTemplate` differ only in `tabs.min(1)`.
- `src/builder/item-form.tsx` -- visibility select x4 (`436`, `501`, `633`, `723`), repeat id + name-field inputs x3 (`531`, `663`, `753`), title input x2 (`490`, `598`); small form components in the same file.
- `src/ui/replica-client.ts:478-500` -- `requestPresetDiff` and `requestSnapshotCheck` differ only in the message type; one private helper.
- Repeat-tab and repeat-section field lists, the same "non-repeat rows of non-repeat sections" walk: `src/core/preset.ts:715-725`/`744-754`, `src/core/preset-migrate.ts:299-305` (tab) and `318-323` (section, which `sectionFields` already covers), `src/core/token-links.ts:304-317` (token cells via `rowCells`, paired with their section). Prefer one walk in `preset.ts` that the three files share; each caller keeps its own cell filter.
- `src/builder/preview-pane.tsx:390-398` and `src/ui/main.tsx:793-801` -- shown repeat tabs, one per repeat id; one helper taking the shown-test predicate. `preview-pane.tsx:330-337` vs `553-559` -- the cell at a located `cell` path; one helper (or reuse one if `src/builder/document.ts` has it).
- `src/builder/document.ts:412-418` vs `483-489` -- check whether it is shared logic or a token match on similar signatures before extracting.
- No file in scope is covered by `formal/*/coverage.txt`.

## Tasks & Acceptance

**Execution:**
- [x] each file in the Code Map -- extract the shared piece and point every copy at it -- one source per behaviour.
- [x] `fallow-dupes-baseline.json`, `.fallowrc.json` -- re-save the baseline (`bunx fallow dupes --save-baseline fallow-dupes-baseline.json`); give each group left its reason, or delete the baseline and its references (`package.json` `lint:dupes`, `.oxfmtrc.json`, `CLAUDE.md`) when none is left -- the gate holds only reasoned exceptions.

**Acceptance Criteria:**
- Given the branch, when `bun run lint:dupes` runs, then it exits 0 and every extracted group is absent from the baseline.
- Given the baseline or `.fallowrc.json`, when it is read, then each clone group left has a stated reason.
- Given the branch, when `bun run check` and `bun run test:browser` run, then both pass.

## Implementation Notes

- All 17 groups are extracted, so no reasoned exception was needed: `fallow dupes` reports `clone_groups: []`, `fallow-dupes-baseline.json` is deleted, and `lint:dupes` runs without `--baseline` (its `.oxfmtrc.json` entry and `CLAUDE.md` sentence removed).
- New shared pieces: `Confirmation` (`src/ui/confirmation.tsx`), `useRefocusButton` (`src/ui/settings/use-refocus-button.ts`), `shownRepeatTabs` and the field walks `nonRepeatSectionFields`/`nonRepeatRowsFields`/`nonRepeatRows` with a shared `templateFields` (`src/core/preset.ts`), `resolvedFieldLookup` (`src/core/formula-evaluate.ts`), `VisibilityInput`/`TitleInput`/`RepeatFields` (`src/builder/item-form.tsx`), `sectionsInScope` (`src/builder/document.ts`), `requestErasedCounts` (`src/ui/replica-client.ts`). The preview cell lookup reuses `findCell`, and `file-access.ts` calls its own `readFile`.
- The `templateSchema`/`structureTemplate` pair derived cleanly from one `templateFields` object; the `document.ts` pair was shared logic (the sections in scope), not a token match.

## Spec Change Log

## Review Triage Log

- Round 01-initial (revmux `mixed`, 6/6): four minor, all fixed directly — `RepeatFields.validIds` renamed `takenIds`; the new preview cell helper replaced by the existing `findCell`; the preset field walks share one row and field filter, each with a line on which sections it takes; the refocus hook's lost reasons restored.
- Round 02-after-fix (revmux `final`, 2/2): no findings. Carry-over layer: no open decision, unresolved finding, deferral or corrected criterion.

## Verification

**Commands:**
- `bun run lint:dupes` and `bunx fallow dupes --format json` -- expected: exit 0; only reasoned groups left (under 1 min).
- `bun run lint && bun run typecheck` -- expected: exit 0 (about 1 min).
- `bun run check` -- expected: exit 0 on the committed tree (about 3 min).
- `bun run test:browser` -- expected: all pass (about 4 min, outside the sandbox).
