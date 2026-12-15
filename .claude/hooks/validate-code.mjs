#!/usr/bin/env node
// PostToolUse hook: type-checks the web workspace after Claude edits or writes
// a .ts/.tsx file under web/src. Reports errors only; never fixes them.
//
// Exit codes:
//   0 - type check passed, or the edited file is out of scope
//   1 - infrastructure error (bad input, npm/tsc could not run, timeout)
//   2 - TypeScript errors found (details on stderr, fed back to Claude)

import path from 'node:path';
import { spawnSync } from 'node:child_process';

const TAG = '[validate-code]';
// Must stay below the hook timeout configured in .claude/settings.json (120 s).
const TSC_TIMEOUT_MS = 90_000;
const EXTENSIONS = new Set(['.ts', '.tsx']);

function fail(message) {
  process.stderr.write(`${TAG} Validation could not run: ${message}\n`);
  process.exit(1);
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

let event;
try {
  event = JSON.parse(await readStdin());
} catch (err) {
  fail(`invalid JSON on stdin (${err.message})`);
}

const filePath = event?.tool_input?.file_path;
if (typeof filePath !== 'string' || filePath.length === 0) {
  process.exit(0); // Nothing to validate.
}

const root = process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd();
const absolute = path.resolve(root, filePath);
// Normalize Windows separators so the scope check works on every OS.
const relative = path.relative(root, absolute).split(path.sep).join('/');

const inScope =
  relative.startsWith('web/src/') &&
  EXTENSIONS.has(path.extname(relative).toLowerCase());

if (!inScope) {
  process.exit(0);
}

const result = spawnSync('npm', ['exec', '-w', 'web', '--', 'tsc', '--noEmit'], {
  cwd: root,
  encoding: 'utf8',
  timeout: TSC_TIMEOUT_MS,
  // npm is npm.cmd on Windows and needs a shell to resolve.
  shell: process.platform === 'win32',
  windowsHide: true,
});

if (result.error) {
  if (result.error.code === 'ETIMEDOUT') {
    fail(`tsc timed out after ${TSC_TIMEOUT_MS / 1000}s`);
  }
  fail(result.error.message);
}
if (result.signal) {
  fail(`tsc was terminated by signal ${result.signal}`);
}

const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();

if (result.status === 0) {
  process.stdout.write(`${TAG} TypeScript check passed (${relative}).\n`);
  process.exit(0);
}

// tsc exits 1 or 2 when it reports diagnostics; treat "error TS" output as type errors.
if (/error TS\d+/.test(output)) {
  process.stderr.write(
    `${TAG} TypeScript check FAILED after editing ${relative}:\n${output}\n`,
  );
  process.exit(2);
}

fail(`tsc exited with code ${result.status}${output ? `:\n${output}` : ''}`);

