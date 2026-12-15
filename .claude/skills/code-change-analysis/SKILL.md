---
name: code-change-analysis
description: Analyzes the current branch's changes (staged, unstaged, untracked and commits not on main) and reports affected components, risks with severity, and recommended tests. Use before committing, opening a PR, or when asked what a change impacts.
allowed-tools: Read, Grep, Glob, Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git merge-base:*)
---
# Code change analysis

## Constraints
- Read-only. Never edit, create or delete files, and never run tests or builds.
- Never run commands that change the repository or working tree (commit, add, reset, checkout, stash, restore, rebase, merge, push, clean). Never pass `--output` to git.
- Project rules, layout and sources come from CLAUDE.md: read it, apply it, and cite it instead of restating it.
- Every claim cites evidence (path:line, diff hunk or commit hash). If you cannot verify something, say "unverified".

## Procedure
1. Read CLAUDE.md.
2. Collect every change:
   - `git status --short` (includes untracked files)
   - `git diff --cached` (staged)
   - `git diff` (unstaged)
   - `git log --oneline main..HEAD` and `git diff main...HEAD` (branch commits)
   For untracked files, Read them directly.
3. Group the changed files into components (contracts, server, web, tests, specs/tasks, agents/config, docs).
4. Consult extra sources only when relevant:
   - contracts/: when API code, shared types or contract files change.
   - specs/: when behavior covered by a spec changes; cite the acceptance criterion.
   - tests next to the code or in tests/e2e: to check whether the changed behavior is covered.
5. Grep for usages of changed symbols to find indirect impact.
6. Assign a severity to each risk:
   - Critical: breaks the contract, loses data, or breaks existing DB files.
   - High: violates a CLAUDE.md rule, or changes behavior with no test.
   - Medium: an edge case or test coverage is missing or partial.
   - Low: style, naming or docs.

## Report format
Always use exactly these sections, in this order. Write "None" in a section that has nothing.

### Summary
Scope (staged / unstaged / untracked / branch commits) and the change in one or two sentences.

### Affected components
| Component | Files | Change |

### Risks
| Severity | Risk | Evidence |

Order the rows from Critical to Low.

### Recommended tests
| Suite (server / web / e2e) | Scenario | Spec criterion or "none" |

### CLAUDE.md compliance
Each rule the change touches: OK or Violated, with evidence.

### Open questions
