---
id: TASK-158
title: Adopt Dev Quality Gates checks
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:10:04Z'
updated_date: '2026-12-16T05:10:19Z'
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
- [ ] #1 bun run check runs every CI check and exits non-zero when any of them fails
- [ ] #2 CI runs bun run check instead of separate check steps
- [ ] #3 fallow, jactionlint, Betterleaks, OSV-Scanner, typos, ShellCheck and agnix each exit non-zero on a planted violation
- [ ] #4 Tool versions are pinned in mise.toml, which CI reads
- [ ] #5 Existing findings are fixed, or held in a baseline or a narrow exception with a reason
- [ ] #6 OSV-Scanner also runs on a weekly schedule
- [ ] #7 Dependabot opens update pull requests for npm and GitHub Actions with a cooldown
- [ ] #8 CLAUDE.md names bun run check and the rule for exceptions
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
