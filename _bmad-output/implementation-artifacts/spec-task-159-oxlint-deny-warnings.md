---
title: 'TASK-159: Make Oxlint warnings fail the build'
type: 'chore'
created: '2026-12-16'
status: 'done'
route: 'dispatch'
review_loop_iteration: 2
context: ['{project-root}/CLAUDE.md']
baseline_commit: '6003f7ea6bb6a9be8892bdde96375f7b0c4add5d'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Oxlint exits 0 on warnings, so 359 warnings in 107 files (2026-12-16) never fail `bun run check` or CI, and new ones land unnoticed. Oxlint has no baseline.

**Approach:** Fix the warnings in the code, rule by rule, and make every rule that reports `warn` report `error`. Where a rule cannot hold, add one narrow override (files and rule) with its reason in `.oxlintrc.json`. One task, one PR (owner's decision).

## Boundaries & Constraints

**Always:** Behaviour stays the same: each fix is a refactor that existing tests cover. Every exception names its files and its rule and carries a reason. `bun run lint` passes `--deny-warnings`.

**Never:** No `oxlint-disable` comments without a reason on the same line. No rule turned off for the whole repository when an override for some files suffices. No test weakened, deleted or skipped to make a fix pass. No changes to the anti-slop rules in `tools/oxlint/anti-slop/`.

</frozen-after-approval>

## Code Map

- `.oxlintrc.json` -- `categories.suspicious` and `categories.perf` are `warn`; five `better-tailwindcss/*` rules and the `playwright/*` override block (around line 420) set `warn`. All become `error`.
- `package.json` -- `lint` script gains `--deny-warnings`, so a rule left at `warn` by a later edit still fails.
- `tsconfig.json` -- `lib` lacks `ES2023.Array`; add it for `toSorted`/`toReversed`. Owlbear runs in current browsers, and Vite's default target already covers them.
- `src/replica/failures.ts`, `*.test.ts` -- all 14 `no-underscore-dangle` hits are `_tag`, the tagged-error field of `better-result`.
- `src/platform/mock/room.ts`, `src/platform/mock/local-bus.ts`, `tests/support/room.ts` -- all 7 `require-post-message-target-origin` hits call `BroadcastChannel.postMessage`, which takes no target origin.
- `tools/mutants/`, `tests/**/*.e2e.ts`, `tests/support/` -- `no-await-in-loop` hits are deliberate sequential steps: one mutant at a time in one checkout, one browser action after another.
- Get the live list with `bunx oxlint --type-aware --format=json` and filter `severity == "warning"`.

## Tasks & Acceptance

**Execution:**
- [x] `src/**`, `tests/**`, `tools/**`, `scripts/**` -- `eslint(no-shadow)` (116): rename the inner binding to say what it holds -- a shadowed name hides which value a line reads.
- [x] same paths -- `unicorn(no-array-sort)` (72), `unicorn(no-array-reverse)` (5): use `toSorted`/`toReversed`; keep in-place `sort` only where the mutation is the point, with a reasoned disable -- in-place sort of a shared array is a silent mutation.
- [x] same paths -- `unicorn(consistent-function-scoping)` (38): hoist functions that capture nothing to module scope.
- [x] same paths -- `typescript(no-unsafe-type-assertion)` (32): replace with a type guard or a typed constructor; where TypeScript cannot express the type (a generic function overload cast), keep the assertion with a reasoned disable.
- [x] `src/**` -- `no-await-in-loop` (5 in `send-queue.ts`, `builder-page.tsx`, `room-copy.test.ts`): fix where order does not matter, else a reasoned disable.
- [x] remaining rules (playwright `no-conditional-in-test`, `prefer-to-have-count`, `no-force-option`, `expect-expect`; `oxc(no-map-spread)`, `typescript(consistent-return)`, `react(no-array-index-key)`, `unicorn(no-array-fill-with-reference-type)`, `no-unnecessary-type-assertion`, `prefer-array-find`, `no-unnecessary-type-parameters`, `jsx-no-constructed-context-values`, `exhaustive-effect-dependencies`) (44): fix each.
- [x] `.oxlintrc.json` -- `no-underscore-dangle` allows `_tag`; override turns `require-post-message-target-origin` off for the three BroadcastChannel files; override turns `no-await-in-loop` off for `tools/mutants/**`, `tests/**/*.e2e.ts`, `tests/support/**`; every `warn` becomes `error`. Each override has a `//`-style reason key or comment.
- [x] `tsconfig.json`, `package.json` -- as in the Code Map.

**Acceptance Criteria:**
- Given the branch, when `bun run lint` runs, then it exits 0 with `--deny-warnings` and reports no warnings.
- Given `.oxlintrc.json`, when it is read, then no rule or category is `warn`, and each override or `off` names its files and its reason.
- Given a planted shadowed variable in `src/core/formula.ts`, when `bun run lint` runs, then it exits non-zero.
- Given the branch, when `bun run check` and `bun run test:browser` run, then both pass.

## Implementation Notes

- Fixed in code, rule by rule; behaviour unchanged. Same-line reasoned disables remain only where a rule cannot hold: generic boundary casts (`no-unsafe-type-assertion`, e.g. the OBR adapter's JSON pass-through and the test reads of observed messages), index keys of ordered lists with no stable id (`react/no-array-index-key`), sequential sends in `send-queue.ts` and `builder-page.tsx` (`no-await-in-loop`), and the forced press on a disabled control in `tests/primitives.e2e.ts` (`playwright/no-force-option`).
- `react/react-in-jsx-scope` moved from a global `off` to a `**/*.tsx` override with its reason (automatic JSX runtime).
- `formal/*/coverage.txt` sync lines moved; the covered files changed only by refactors, and every `formal/*/check.sh` passed.

## Spec Change Log

## Review Triage Log

- Round 01-initial (revmux `mixed`, 6/6 sources): 1 major, 3 minor, all fixed. Major: two test readers parsed observed messages through key-stripping zod schemas, so part-size checks measured stripped messages; restored to unstripped typed reads. Minor: a test mutated the shared `PRESET` fixture; SAFETY markers left with no assertion below them (and an identity wrapper); a zod schema built only for `z.infer` in an e2e file.
- Round 02-after-fix (revmux `final`, 2/2 sources): no findings.

## Verification

**Commands:**
- `bun run lint` -- expected: exit 0, zero warnings (about 10 s).
- `bun run check` -- expected: exit 0 on the committed tree (about 2 min).
- `bun run test:browser` -- expected: all tests pass (about 4 min, outside the sandbox).
