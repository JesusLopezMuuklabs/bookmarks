# Bookmarks app

## Stack (verified)
- npm workspaces: `server`, `web` (package.json).
- server: Express 4 + better-sqlite3 11 + zod 4, run with tsx; port 3001 (PORT); DB file from DB_PATH (default data.db).
- web: React 18 + Vite 5; dev proxy sends /bookmarks and /health to :3001.
- Node 22 required: better-sqlite3 11 does not build on Node 26 (`nvm use 22`, then `npm rebuild better-sqlite3`).
- Tests: Vitest (server: supertest; web: jsdom + Testing Library); Playwright E2E in /tests/e2e.

## Layout
/specs feature specs (PM-owned)
/contracts openapi.yaml + types.ts (architect-owned)
/tasks one brief per task, numbered, from tasks/TEMPLATE.md
/server/src, /web/src code, with *.test.ts(x) next to it
/tests/e2e Playwright specs, helpers, fixtures

## Commands
npm run dev | npm run test:server | npm run test:web | npm test
npm run test:e2e (first time on a machine: npm run e2e:install)
Type-check web: npm exec -w web -- tsc --noEmit

## Rules
- Run the relevant tests before saying a task is done. Paste the result.
- Never change files in /contracts unless you are the architect.
- If a spec or contract is unclear, write the question to tasks/blocked.md and stop.
- Small commits with clear messages; never commit failing tests.
- Keep contracts/types.ts in sync with openapi.yaml (nothing checks this automatically).
- No migration files: schema changes go in server/src/db.ts and must work on existing DB files.

## Automation
- PostToolUse hook (.claude/settings.json → .claude/hooks/validate-code.mjs) type-checks
  web after Edit/Write on web/src/*.ts(x). Exit 2 = TS errors fed back; it does not revert edits.

## Read when needed
- API contract and version history: contracts/openapi.yaml (info.description)
- Task format: tasks/TEMPLATE.md
- UI decisions: tasks/ui-decisions.md
- Agent roles and pipeline: .claude/agents/*.md
- E2E setup (servers, serial run, reports): tests/e2e/playwright.config.ts
- Pre-upgrade DB fixtures: tests/e2e/fixtures/

## Known gaps
- No lint/format config, no CI, no .nvmrc/engines pin.
