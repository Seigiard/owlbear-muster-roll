---
title: 'TASK-163: Move the e2e helpers copied between test files into tests/support'
type: 'refactor'
created: '2026-12-16'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '7567c80d40c59906bb7567528e4add9c4a159034'
context: ['{project-root}/CLAUDE.md', '{project-root}/GLOSSARY.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** E2E files carry their own copies of the same helper functions: opening a GM or player client, posting a message to the window, uploading a preset, waiting for a menu. A change to one helper means editing every copy, as PR #126 did four times for one of them. `tests/` is outside the duplication gate, so nothing stops new copies.

**Approach:** Move each helper function that two or more e2e files copy into `tests/support`, once, and make every file import it. A copy that differs only in a value (the preset text, the client params, the expected button) takes that value as a parameter. Scenario text stays where it is: preset and role literals at the top of a file, and the given/when/then steps inside a test. One task, one PR: the owner kept it whole although it touches about 34 e2e files (estimate 2 hours), because the change is mechanical and the browser suite checks it whole.

**Decision (owner, 2026-12-16, renegotiated during implementation):** the move split imports from one module across several statements, which no formatter merges. This PR also enables oxlint's `import` plugin with `import/no-duplicates` as an error and fixes every violation, the 14 that predate it in `src/` and `tests/` included. This replaces the earlier "no change under `src/`" boundary for import statements only.

## Boundaries & Constraints

**Always:** Every e2e test keeps its name, steps and assertions; `bun run test:browser` runs the same number of tests (606) and all pass. Browser helpers go to browser support (`tests/support/room.ts`, `tests/support/file-access.ts`, or a new module in `tests/support/` by concern); nothing browser-side goes into the Bun-only `tests/support/room-rig.ts`. A shared helper reads its inputs from parameters, never from a constant of one test file.

**Never:** No test weakened, deleted, skipped or renamed. No change under `src/` beyond merging duplicate imports. No move of scenario literals (`PRESET`, `GM`, `PLAYER` and the like) or of steps inside a `test(...)` body. No duplication gate added for `tests/`. No flag added to a shared helper only to serve one caller; two helpers that only look alike stay apart.

</frozen-after-approval>

## Code Map

- Find copies: `bunx fallow dupes -c <config> --format json` with a scratch config whose `duplicates.ignore` drops `tests/**` (the repo config ignores it); keep groups whose instances sit in top-level helper functions in two or more e2e files.
- Client openers: `openGm` in `dice-extension`, `preset-change`, `snapshot`, `wipe` and `openSecondGm` in `hidden-sheets` (window, seed, background, wait for a visible control); `openPlayer` in the same files; `openGm` in `owner`/`propose`, in `hidden-sheets`/`hidden-tabs`/`select-field` (`openSeededGm`), in `duplicate`; `openClient` in `pending`/`player`/`room-copy` (differ only in the preset text), in `access`/`owner`, in `cell-name`/`select-field`; `openLongTabClient`/`openUnseededClient` in `repeat-tab-context`/`repeat-tabs`. `tests/support/room.ts` already has `openClientWindow`, `openClientBackground`, `seedStorage`, `connectionIdOf`, `openGmClients`.
- Messaging: `postToWindow`/`postMessage` in `characters`, `field-edit`, `replica`, `duplicate`, `repeat-blocks`; `listenRemote` in `propose`/`sync`; `watchWire` in `field-edit`/`repeat-blocks`; `lastAclSet`/`lastCommand` in `access`/`owner`.
- Reads: `syncRead` exists in `tests/support/room.ts:541` and is copied in `liveness` (and as `projection` in `diagnostics`); `strength` in `pending`/`propose`.
- Navigation and UI: `clickOpen` in `hidden-tabs`/`navigation-v4`/`open`; `waitForMenu` in `link`/`open`; `openPicker` in `hidden-sheets`/`link`; `reloadOnNpcTab`/`reload`/`reloadRoom` in `characters`, `repeat-blocks`, `single-sheets`, `duplicate`; `openBuilderPreview` in `repeat-tab-context`/`repeat-tabs`/`repeat-tab-dice`; `collectPageErrors` in `smoke` vs an inline copy in `replica`.
- Files: `uploadFile`/`uploadPreset` in `preset`/`single-sheets`/`templates`; `downloadBuilderSnapshot` in `repeat-tab-context`/`repeat-tabs`; `openFile`/`openSnapshot` in `builder`/`builder-snapshot`.
- Likely look-alikes to judge, not force: `countField`/`nameFields`, `focusedBlockValue`/`region`, `accessPanel`/`ownerRadio`, `npcRow`/`repeatBlock`, `sentDuplicates`/`fixture`, `forgedRoll`, `openWindowAndBackground`/`openEmptyRoom`, `playerOpenTokens`/`sheetTab`.
- Out of scope: clones inside one support module (`machine-check.ts`, `file-access.ts`, `room-copy-observer.ts`, `port-contract-live/factory.ts`) and clones inside one e2e file.

## Tasks & Acceptance

**Execution:**
- [x] `tests/support/*.ts` -- add each shared helper once, parameterised by what its copies differ in -- one source per helper.
- [x] `tests/*.e2e.ts` -- delete the local copies, import the shared helper, drop imports left unused -- every caller uses the one helper.
- [x] `.oxlintrc.json`, files it reports -- add the `import` plugin and `import/no-duplicates: error`; merge each duplicate import -- one import statement per module.

**Acceptance Criteria:**
- Given the branch, when the scratch-config `fallow dupes` runs over `tests/`, then no group has instances in top-level helper functions of two or more e2e files, except look-alikes listed with a reason in Implementation Notes.
- Given the branch, when `bun run test:browser` runs, then 606 tests run and all pass.
- Given the branch, when `bun run lint` runs, then `import/no-duplicates` is on and reports nothing.
- Given the branch, when `bun run check` runs, then it exits 0.

## Implementation Notes

- Shared helpers now live in `tests/support/room.ts` (client openers `openClient`, `openClientWithPreset`, `openSeededGm`, `openClientBackgroundWithVisibleTabs`, `openRoomNpcTab`, `openEmptyRoom`, `reloadClient`; messaging `simulateBackgroundMessage`, `listenRemote`, `watchWire`, `postRejection`, `lastCommandAfterWatch`, `shownNotifications`; reads `readProjection`, `strength`), `tests/support/file-access.ts` (`uploadFile`), and five new modules: `access-controls.ts`, `builder.ts`, `context-menu.ts`, `repeat-blocks.ts`, `sheet-tabs.ts`. Files with a fixed preset keep a one-line local `openClient` that binds it, so test bodies stay as they were.
- Look-alikes kept apart: `collectPageErrors` (smoke) vs an inline listener in a replica test body, and `openV4Room` (navigation-v4) vs a post-import poll in a snapshot test body, because the spec keeps test-body steps in place; `watchWire` in preset.e2e records message types, not payloads; `repeatBlock` in tabs.e2e scopes to the sheet body; `syncRead` retries every 50 ms and stays apart from the one-shot `readProjection`.
- `.oxlintrc.json` enables the `import` plugin: `no-duplicates` is an error, its correctness rules run and pass, and `no-named-as-default`, `no-named-as-default-member` and `no-unassigned-import` are off with reasons. The 14 duplicate imports on master were merged with `oxlint --fix`; `src/platform/mock/index.test.ts` keeps one line-level exception, because tsconfig maps `@/platform/current` to that adapter.

## Spec Change Log

## Review Triage Log

- Round 01-initial (revmux `mixed`, 6/6): 11 minor. Fixed directly: orphaned and misplaced helper comments; forwarding wrappers and a second opener form; a single-caller export; room-copy test bodies restored; `syncRead` restored and `readProjection` made one-shot on `UI_CHANNEL`; the oxlint comment now names which import rules run; this spec's boundary and look-alike list. Deferred: `gold` and `strength` locators sit in different support modules (placement only); test-body helper renames `repeatBlock`/`npcRow` to `block` and `lastAclSet` to `lastCommand` kept, same locator and assertion.
- Round 02-after-fix (revmux `final`, 2/2): no findings.

## Verification

**Commands:**
- scratch-config `bunx fallow dupes` over `tests/` -- expected: only listed look-alikes remain (under 1 min).
- `bun run lint && bun run typecheck` -- expected: exit 0 (about 1 min).
- `bun run check` -- expected: exit 0 on the committed tree (about 3 min).
- `bun run test:browser` -- expected: 606 passed (about 4 min, outside the sandbox).
