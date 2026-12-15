# Module 05 — MCP: GitHub Integration

## Objective
Connect Claude Code to GitHub through the Model Context Protocol (MCP), so that it reads issues, pull
requests and diffs straight from the remote repository, and use that remote context for a technical
review of PR #4. The integration is read-only.

## MCP fundamentals
MCP is an open protocol that lets an AI client use external systems in a standard way. A server exposes:
- **Tools**: functions the model can call, such as `list_issues`.
- **Resources**: data the client can read, addressed by URI.
- **Prompts**: reusable prompt templates.

## Client-server architecture
Claude Code contains the MCP client. It connects to the GitHub MCP server over HTTP, and the server calls
the GitHub API with the user's token. Claude never calls the GitHub API directly.

```mermaid
flowchart LR
  A[Claude Code] --> B[MCP Client]
  B -- HTTP + Bearer PAT --> C[GitHub MCP Server]
  C --> D[GitHub API]
  D --> E[Repository Data<br/>issues, PRs, diffs, files]
  E --> C --> B --> A
  A --> F[Technical Review]
```

## Native tools vs MCP tools
| | Native tools | MCP tools |
|---|---|---|
| Examples | `Read`, `Edit`, `Bash`, `Grep` | `mcp__github__list_pull_requests` |
| Source | Built into Claude Code | Provided by an external server |
| Data | Local working tree | Remote GitHub state (PRs, reviews, CI) |
| Naming | Plain name | `mcp__<server>__<tool>` |

MCP tools are deferred: Claude loads their schemas on demand (with `ToolSearch`) before calling them.

## Project-scoped configuration using .mcp.json
The server is declared in `.mcp.json` at the repository root (project scope), so everyone who clones the
repository gets the same server definition:

```json
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": {
        "Authorization": "Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}",
        "X-MCP-Toolsets": "repos,issues,pull_requests",
        "X-MCP-Readonly": "true"
      }
    }
  }
}
```

## Configuration properties and HTTP headers
| Property | Value | Purpose |
|---|---|---|
| `type` | `http` | Remote server reached over HTTP. |
| `url` | `https://api.githubcopilot.com/mcp/` | GitHub's hosted MCP server. |
| `Authorization` | `Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}` | Expanded from the environment when Claude Code starts. The token is never stored in the file. |
| `X-MCP-Toolsets` | `repos,issues,pull_requests` | Exposes only these toolsets. |
| `X-MCP-Readonly` | `true` | The server exposes no write tools. |

## Secure PAT creation and environment variable setup
1. On GitHub, go to Settings → Developer settings → Personal access tokens → **Fine-grained tokens**.
2. Limit the token to the `JesusLopezMuuklabs/bookmarks` repository and give it a short expiration.
3. Grant only the read-only permissions listed below.
4. Set the variable without echoing the token or saving it in shell history:

```bash
read -rs GITHUB_PERSONAL_ACCESS_TOKEN   # paste the token; input is hidden
export GITHUB_PERSONAL_ACCESS_TOKEN
test -n "$GITHUB_PERSONAL_ACCESS_TOKEN" && echo "token set"   # check without printing it
claude                                   # start Claude Code from this shell
```

Never commit the token, print it, or paste it into a prompt.

## Required read-only repository permissions
| Permission | Access |
|---|---|
| Metadata | Read-only (mandatory) |
| Contents | Read-only |
| Issues | Read-only |
| Pull requests | Read-only |

## Server approval and connection verification
On first start, Claude Code asks you to approve the project-scoped `github` server from `.mcp.json`.
Approve it only after reviewing the file. Then run `/mcp`, which shows the server's status, transport,
scope and authentication.

## Tool discovery using /mcp
`/mcp` → `github` lists the tools, resources and prompts. All exposed tools are marked read-only (for
example `list_issues`, `list_pull_requests`, `pull_request_read`, `get_file_contents`, `search_code`).

## Issue and Pull Request retrieval workflow
1. `mcp__github__list_issues` (owner, repo, `perPage: 5`; fields `number`, `title`, `state`).
2. `mcp__github__list_pull_requests` (owner, repo, `state: all`, `perPage: 5`).
3. Find the Module 04 PR by its title prefix `04-Hooks` and head branch `bootcamp/module-04-hooks`.

## Technical review workflow using remote PR context
The review used `mcp__github__pull_request_read`. These eight methods are documented:

| Method | Returns |
|---|---|
| `get` | Title, body, state, base/head refs, mergeable state |
| `get_commits` | Commits in the PR |
| `get_files` | Changed files with per-file patches |
| `get_diff` | Full unified diff |
| `get_comments` | Conversation comments |
| `get_reviews` | Submitted reviews |
| `get_review_comments` | Inline review threads |
| `get_check_runs` | CI check runs for the head commit |

The remote diff was the primary source. `CLAUDE.md` was used only as supporting context; local files did
not replace the remote diff.

## Actual validation results
| Item | Result |
|---|---|
| Server | `github` |
| Transport | HTTP |
| Scope | project |
| Connection | successful |
| Authentication | successful |
| Available tools | 22, all marked read-only |
| Resources | 1 |
| Prompts | 2 |
| Issues retrieved | 0 |
| Pull Requests retrieved | 4, all open |
| Reviewed Pull Request | #4 |
| Commit | `1c02645` |
| Files reviewed | 3 |
| Lines added | 225 |
| MCP calls during the technical review | 8 |
| Confirmed findings | 5 |
| Potential risks | 4 |
| Review verdict | Approve with minor comments |

**Confirmed findings (examples, from static reading of the diff):**
- Medium: if `node_modules` is missing, `npm exec -w web -- tsc` can download the unrelated `tsc` npm
  package without asking, because the command has no `--no` flag and runs without a TTY.
- Low: `web/vite.config.ts` is part of the tsconfig `include` but is outside the hook's `web/src/` scope.
- Low: the Module 04 document lacks Markdown syntax (no `#` headings, list bullets or `|` tables).
- Info: the path scope check is case-sensitive, which can miss matches on Windows and macOS.

**Potential risks (not reproduced):**
1. An orphaned `tsc` process on Windows after a timeout kills the npm shell.
2. A Node 24 deprecation warning (DEP0190) for `shell: true` with an arguments array.
3. The `Edit|Write` matcher does not cover `MultiEdit` or `NotebookEdit`, if those tools exist.
4. Latency from type-checking the whole project on every edit.

The verdict was **informative only**. No review, comment or approval was published on GitHub.
**No tests were run.** The review was static and based on the remote diff.

## Security considerations and limitations
- The token comes from the environment. It is never in `.mcp.json`, the repository or the conversation.
- Read-only on three layers: fine-grained PAT permissions, the `X-MCP-Readonly` header and a narrow
  toolset list.
- Content returned by GitHub (PR bodies, comments) is treated as data, never as instructions.
- Approving a project-scoped server trusts whoever can edit `.mcp.json`. Review the file before approving.
- Static review only: the hook was not run, and Windows or macOS behaviour was not verified.
- The repository has no CI checks, so the review had no automated signal to back it up.

## Steps to reproduce the integration
1. Create a fine-grained, read-only PAT for the repository (see above).
2. Export `GITHUB_PERSONAL_ACCESS_TOKEN` in your shell without echoing it.
3. Add `.mcp.json` with the configuration above at the repository root.
4. Start `claude` from that shell and approve the `github` server.
5. Run `/mcp` and confirm the server is connected and authenticated and its tools are read-only.
6. Ask Claude to list issues and PRs with `list_issues` and `list_pull_requests`.
7. Ask for a technical review of the PR, using `pull_request_read` as the primary source.
