Module 04 — Hooks: Automatic TypeScript Validation
Objective
Confirm that a Claude Code `PostToolUse` hook automatically type-checks the web workspace after every
edit to `web/src`, and sends any TypeScript errors back to Claude without manual validation commands.
Claude Code execution lifecycle
Claude decides on a tool call (here, `Edit`).
Claude Code runs the tool and changes the file.
Matching `PostToolUse` hooks run with the event as JSON on stdin.
The hook's exit code and output decide what Claude sees next.
PostToolUse event and Edit/Write matcher
`PostToolUse` fires after a tool succeeds. The matcher `Edit|Write` limits the hook to the two
tools that change file contents; reads, searches and shell commands do not trigger it.
Hooks configuration in settings.json
`.claude/settings.json`:
```json
{ "hooks": { "PostToolUse": [ { "matcher": "Edit|Write", "hooks": [ {
  "type": "command",
  "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/validate-code.mjs\"",
  "timeout": 120 } ] } ] } }
```
`$CLAUDE_PROJECT_DIR` is quoted so that paths with spaces still work.
Validation script responsibilities
`.claude/hooks/validate-code.mjs`:
Reads the hook event, works out which file was edited and checks whether it is in scope.
Runs `npm exec -w web -- tsc --noEmit` (type check only; no files are emitted).
Reports the result. It never fixes code.
JSON input through stdin
The script reads all of stdin, parses it as JSON and takes `tool_input.file_path`. If the JSON is
invalid, that is an infrastructure error. If the path is missing, there is nothing to validate.
File scope and execution constraints
In scope: `.ts` / `.tsx` files under `web/src/`. Anything else exits `0` without running tsc.
The path is resolved against `CLAUDE_PROJECT_DIR` (then `cwd`) and made relative before the check.
tsc has an internal 90 s timeout, kept below the 120 s hook timeout.
The check covers the whole `web` project, not just the edited file.
Exit codes 0, 1 and 2
Code	Meaning	Effect
0	Check passed, or file out of scope	Claude continues normally
1	Infrastructure error (bad stdin, npm/tsc failed, timeout, signal)	Non-blocking; shown to the user, not treated as a code error
2	TypeScript errors (`error TS####` in output)	Blocking feedback: stderr is sent to Claude
Windows and macOS compatibility design
Written in Node (`.mjs`), not a shell script, so the same file runs on both systems.
`path.relative(...).split(path.sep).join('/')` normalizes Windows `\` separators before the scope check.
`shell: process.platform === 'win32'` lets `npm.cmd` resolve on Windows. `windowsHide` avoids console popups.
Flow
```mermaid
flowchart TD
  A[Claude calls Edit/Write] --> B[Tool modifies file]
  B --> C{PostToolUse matcher<br/>Edit or Write?}
  C -- no --> Z[No hook]
  C -- yes --> D[validate-code.mjs reads JSON from stdin]
  D --> E{web/src/*.ts or *.tsx?}
  E -- no --> X0[exit 0]
  E -- yes --> F[npm exec -w web -- tsc --noEmit]
  F --> G{Result}
  G -- passed --> X0
  G -- error TS#### --> X2[exit 2: stderr sent to Claude]
  G -- could not run --> X1[exit 1: non-blocking error]
  X2 --> H[Claude reports errors; the edit stays in place]
```
Controlled TypeScript error introduced
Before the exercise, an independent TypeScript validation exited with code `0`.
Then, using only `Edit`, line 20 of `web/src/search.ts` was changed:
```ts
const url = foldAscii(bookmark.url);          // original
const url: number = foldAscii(bookmark.url);  // controlled error
```
Actual automatic Hook execution
No TypeScript command was run by hand. The hook ran automatically after the `Edit` and returned a
blocking error:
```
[validate-code] TypeScript check FAILED after editing web/src/search.ts:
src/search.ts(20,9): error TS2322: Type 'string' is not assignable to type 'number'.
src/search.ts(25,42): error TS2339: Property 'includes' does not exist on type 'number'.
```
Detected errors TS2322 and TS2339
TS2322 (line 20): `foldAscii` returns `string`, which cannot be assigned to a `number` variable.
TS2339 (line 25): a knock-on error. `url.includes(...)` is not valid on `number`.
One injected change produced two diagnostics, because the check covers the whole project.
Application code restoration
The original line was restored with `Edit`. The hook ran again and reported no error. Its success
path writes a "check passed" line to stdout, but for exit `0` that output was not shown in the
conversation, so there was no explicit success message. A final, independent TypeScript validation
exited with code `0`, and no application code changes remain.
Important: PostToolUse detects, it does not prevent
`PostToolUse` runs after the tool has already changed the file. Exit code `2` tells Claude about the
problem, but it does not block or revert the edit: the broken line stayed on disk until it was
restored by hand. To stop a change before it happens, use a `PreToolUse` hook.
Lessons learned and limitations
Automatic feedback removes the need to remember to run `tsc` after each edit.
No message on success is easy to misread. Confirm important results with an independent run.
Only TypeScript type checking is automated. No unit, integration or E2E tests were run in this exercise.
Only `web/src` is covered. Server code and files outside that folder are not type-checked by this hook.
Checking the whole project on every edit adds latency, and it can report errors from files Claude did not touch.
Exit `1` is non-blocking, so infrastructure failures (missing npm, timeout) can go unnoticed by Claude.
