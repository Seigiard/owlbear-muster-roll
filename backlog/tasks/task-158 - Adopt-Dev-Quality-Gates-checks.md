---
id: TASK-158
title: Adopt Dev Quality Gates checks
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:10:04Z'
updated_date: '2026-12-16T05:47:22Z'
labels:
  - tooling
dependencies: []
ordinal: 189000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The repository checks format, lint, types, tests, mutants and formal-model drift, but nothing checks dead code and unused dependencies, committed secrets, known vulnerabilities in bun.lock, GitHub Actions workflows, spelling, shell scripts or agent instruction files. Local checks and CI also list their commands separately, so they can drift apart. Source: https://github.com/mokevnin/dev-quality-gates (docs/adopt.md). The owner chose fallow over Knip and dependency-cruiser.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 bun run check runs every CI check and exits non-zero when any of them fails
- [x] #2 CI runs bun run check instead of separate check steps
- [x] #3 fallow, jactionlint, Betterleaks, OSV-Scanner, typos, ShellCheck and agnix each exit non-zero on a planted violation
- [x] #4 Tool versions are pinned in mise.toml, which CI reads
- [x] #5 Existing findings are fixed, or held in a baseline or a narrow exception with a reason
- [x] #6 OSV-Scanner also runs on a weekly schedule
- [x] #7 Dependabot opens update pull requests for npm and GitHub Actions with a cooldown
- [x] #8 CLAUDE.md names bun run check and the rule for exceptions
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. mise.toml pins jactionlint, betterleaks, osv-scanner, typos, shellcheck, agnix; CI installs them with mise-action.
2. One commit per tool: config, existing findings fixed or baselined, script in package.json.
3. bun run check aggregates every CI check; CI calls it; lefthook gets staged secrets and typos on commit, fallow/jactionlint/shellcheck on push.
4. OSV weekly workflow; Dependabot with cooldown.
5. Plant one violation per tool and confirm a non-zero exit.
6. CLAUDE.md check table names bun run check and the exception rule.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR https://github.com/Seigiard/owlbear-muster-roll/pull/123. Local bun run check exit 0 (1m42s), test:browser 606 passed. Each new check exits non-zero on a planted violation. Baseline: fallow-baseline.json, 248 findings. Exceptions: OSV GHSA-w5hq-g745-h8pq until 2027-06-16; Betterleaks generic-api-key on _bmad/_config/files-manifest.csv. src/ui/stub-rolling.ts is unused; the agent could not delete files in this worktree, so it stays in the baseline. Open: CI run and the Cloudflare preview build with mise.toml.

PR CI run 49725808061 on d98d120: Check passed in 2m14s running bun run check (mise-action installed the mise.toml tools); Workers Builds preview passed with mise.toml at the root. AC 6 and 7 wait for merge: GitHub runs schedules and Dependabot only from the default branch. jactionlint validates both files.

After merge (a12c9ff26e): Dependabot opened #124 (minor-and-patch group, 16 updates) and #125 (@babel/core 8) within two minutes; a manual dispatch of the Vulnerabilities workflow on master passed (run 49729240041).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds fallow, jactionlint, Betterleaks, OSV-Scanner, typos, ShellCheck and agnix behind one bun run check, which CI and lefthook share; tools are pinned in mise.toml. Existing findings: 6 of 7 vulnerabilities fixed by dependency bumps and overrides, uuid advisory excepted until 2027-06-16; 248 dead-code findings in fallow-baseline.json; actions pinned to SHAs. Verified: local bun run check and test:browser (606) green, PR CI green, each new check fails on a planted violation. Follow-ups: TASK-159 (Oxlint warnings), TASK-160 (duplication); remove unused src/ui/stub-rolling.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
