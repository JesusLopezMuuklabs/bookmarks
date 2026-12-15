Module 03 — Subagents: practical case
Goal
Two subagents in sequence on a controlled defect: `code-reviewer` finds it with evidence,
`test-engineer` turns the finding into a regression test.
Roles, tools and constraints
Agent	Tools	Key constraints (from `.claude/agents/*.md`)
code-reviewer	Read, Grep, Glob, Bash	Read-only; Bash only for read-only git; no tests; no other agents; every finding needs `path:line` evidence or is marked `unverified`
test-engineer	Read, Write, Edit, Bash, Grep, Glob	Writes tests only in /tests; api/web findings become task files for backend-dev/frontend-dev; never edits app code or weakens tests; marks still-present bugs as expected failures; no commit
Both ran on `claude-sonnet-5-5` in the background, each in an isolated context (own prompt + files
read), returning one final report to the main session.
Reused Skill
`code-reviewer` preloads `code-change-analysis` (scope, components, risks, recommended tests) and
appends its own findings table for test-engineer.
Controlled defect
Introduced in the working tree (not committed), `web/src/search.ts:20`:
```diff
-  const url = foldAscii(bookmark.url);
+  const url = foldAscii(bookmark.url.split("#")[0]);
```
The client drops the URL fragment, while the server searches the full URL (specs/search.md D21).
Real findings (code-reviewer, base `HEAD`)
ID	path:line	Reported severity	Summary	Level
F1	web/src/search.ts:20	should-fix (High)	Fragment ignored; bookmark matching `frag`/`#frag` wrongly hidden	web
F2	web/src/search.test.ts (no `#` case)	should-fix	No test covers fragment matching	web
F3	web/src/search.ts:20	nit	A query containing `#` can never match the URL (D4)	api
Open question raised: was dropping the fragment intentional (would need a PM/architect decision)?
Severity normalization
The skill rates risks High/Medium/Low; the agent's table uses blocker/should-fix/nit. The reviewer
mixed both (`should-fix (High)`). For hand-off we used the agent scale: High → should-fix,
Medium → should-fix, Low → nit. test-engineer skips `nit` and `unverified`, so only F1 was selected.
Finding transfer
The main session passed the F1 row verbatim to test-engineer, plus the feature name (`search`).
Because F1 is a web-level finding, the agent's rule says "write a task file for frontend-dev".
The user authorized a one-time exception: add the test directly in `web/src/search.test.ts`,
using `it.fails` (Vitest's equivalent of `test.fail()`), and run `npm run test:web` instead of E2E.
Generated test
```ts
// F1: the bug is still present (web/src/search.ts strips the URL fragment, but the server searches the full
// url, D21). `it.fails` passes while the bug exists and fails once it is fixed; then change it to `it`.
it.fails("F1: matches a term found only in the URL fragment", () => {
  const withFragment = bm("Docs", "https://a.com/p#frag");
  expect(matchesSearch(withFragment, "frag")).toBe(true);
  expect(matchesSearch(withFragment, "#frag")).toBe(true);
});
```
RED — defect present (real test-engineer output, `npm run test:web`)
```
 ✓ src/search.test.ts (13 tests) 5ms
 ✓ src/App.test.tsx (3 tests) 54ms
 ✓ src/Bookmarks.test.tsx (162 tests) 2122ms
 Test Files  3 passed (3)
      Tests  178 passed (178)
   Duration  3.04s
```
"Red" here is an expected failure: the F1 assertions fail against the buggy code, so `it.fails` passes.
GREEN — after restoring `search.ts`
Reported result: 178 passed, 0 failed, 7.10 s.
We restored `web/src/search.ts` and kept `web/src/search.test.ts` (F1 test stays in the suite).
> Verification note: when this doc was written, `git diff` still showed the defect in
> `web/src/search.ts` and the test still used `it.fails`. With the fix in place, `it.fails` fails,
> so 0 failures requires changing `it.fails` to `it`. Check both before committing.
Sequence
```mermaid
sequenceDiagram
    actor U as User
    participant M as Main session
    participant CR as code-reviewer (isolated)
    participant S as Skill code-change-analysis
    participant TE as test-engineer (isolated)
    U->>M: Introduce controlled defect in search.ts
    M->>CR: Analyze changes vs HEAD (read-only)
    CR->>S: Run skill (git diff, risks)
    S-->>CR: Report
    CR-->>M: Findings table F1–F3
    M->>M: Normalize severity, select F1
    M->>TE: F1 row verbatim + one-time exception
    TE->>TE: Add it.fails test, npm run test:web
    TE-->>M: 178 passed (RED as expected failure)
    U->>M: Restore search.ts, keep search.test.ts
    M-->>U: GREEN 178 passed, 0 failed, 7.10 s
```
Limits
Not run: server tests (`npm run test:server`) and E2E (`npm run test:e2e`).
Agent instructions are not a security sandbox: "read-only Bash" is a prompt rule; Bash can run anything.
