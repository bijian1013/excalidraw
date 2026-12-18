# CLAUDE.md

## Project Structure

Excalidraw is a **monorepo** with a clear separation between the core library and the application:

- **`packages/excalidraw/`** - Main React component library published to npm as `@excalidraw/excalidraw`
- **`excalidraw-app/`** - Full-featured web application (excalidraw.com) that uses the library
- **`packages/`** - Core packages: `@excalidraw/common`, `@excalidraw/element`, `@excalidraw/history`, `@excalidraw/math`, `@excalidraw/utils`
- **`examples/`** - Integration examples (NextJS, browser script)

## Development Workflow

1. **Package Development**: Work in `packages/*` for editor features
2. **App Development**: Work in `excalidraw-app/` for app-specific features
3. **Testing**: Always run `pnpm test:update` before committing
4. **Type Safety**: Use `pnpm test:typecheck` to verify TypeScript

## Development Commands

```bash
pnpm test:typecheck  # TypeScript type checking
pnpm test:update     # Run all tests (with snapshot updates)
pnpm fix             # Auto-fix formatting and linting issues
```

## Architecture Notes

### Package System

- Uses pnpm workspaces for monorepo management
- Internal packages depend on each other via `workspace:*` and resolve to their sources through the `excalidraw-source` export condition (enabled in tsconfig, Vite, Vitest and the esbuild scripts); `publishConfig.exports` holds the published dist exports
- A package can't import itself by name: use relative imports inside a package
- Build system uses esbuild for packages, Vite for the app
- TypeScript throughout with strict configuration

## AI Builder Project Rules (VS Code on whiteboard assignment)

Rules recorded during the AI Builder Lesson 1 project so the agent does not repeat mistakes. Violating any of these breaks the assignment's security or acceptance requirements.

1. **Secrets:** `OPENLABS_TOKEN` (`plk_…`) lives only in the Cloudflare Workers secret and local `.dev.vars`. Never in frontend code, never in Git, never in the browser bundle. Same for GitHub PATs. Before every push, scan the diff for `plk_` / `github_pat_` strings.
2. **Local-only files (git-ignored, never commit):** `.dev.vars`, `.npmrc` (machine-specific registry override), `worker-bundle.mjs`, `worker-harness.mjs`, `dist-check/`.
3. **Sandbox machine quota:** one machine per student, 3 h/day (resets 08:00 Beijing), auto-stops after 30 min idle. Long-running commands (code-server install/start) must run with `background: true`; foreground execs wait max 120 s.
4. **Preview links expire (~1 h):** never persist the preview URL on the board. Store only "this is a VS Code element" in scene data and request a fresh link on open (restart the machine first if it stopped).
5. **Board persistence:** the app saves scene elements to localStorage key `excalidraw` (debounced, flushed on unload). A VS Code element must be regular scene data to survive refresh — do not build a separate storage.
6. **Deployment:** Cloudflare Workers, Git-connected. Build `pnpm build`, output `excalidraw-app/build`, config in `wrangler.jsonc`: `/api/*` runs the Worker (`worker/index.ts`), everything else is served as static assets. `*.workers.dev` is unreachable from mainland China — verify with a proxy and attach a screen recording to the submission.
7. **Windows dev quirk:** `wrangler dev` crashes under Git Bash (`ERR_IPC_CHANNEL_CLOSED`). Test worker logic locally by bundling with esbuild and running `worker-harness.mjs` in Node instead.
8. **Install registry quirk:** corporate npm mirror may 404 on `@excalidraw/*` packages; the local `.npmrc` (git-ignored) points pnpm at npmmirror for this machine only — do not commit it.
9. **Quota discipline:** the sandbox machine bills wall-clock time while `started` — even idle — and every API call (status/exec/preview) resets the 30-min auto-stop timer, so an agent that keeps polling keeps the meter running. After each testing session, run `python openlabs_sandbox.py stop` (script in `~/ai-builder`) immediately. Quota resets 08:00 Beijing.

## AI Builder Lesson 2 Rules (board MCP)

10. **MCP key:** `MCP_KEY` lives in the Workers secret, local `.dev.vars`, `~/ai-builder/mcp-key.txt` (local memo) and the local Claude Code user config (`~/.claude.json`). Never in frontend code, never in Git, never in chat where avoidable. Scan diffs for the key value before pushing (it starts with `Z4XDf`).
11. **SDK transport:** on Workers use `WebStandardStreamableHTTPServerTransport` from `@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js` (NOT `streamableHttp.js` — that one is Express-only and fails with `headersSent` of undefined). Stateless mode: fresh server+transport per request, `sessionIdGenerator: undefined`, `enableJsonResponse: true`. MCP clients must send `accept: application/json, text/event-stream`.
12. **Windows curl + Chinese:** passing non-ASCII JSON inline via `-d '…'` through Git Bash to Windows curl.exe corrupts it to GBK mojibake. Send UTF-8 request bodies with `--data-binary @file.json` (Write the file first). Server-side JSON/UTF-8 handling is correct; only the test tooling needs this workaround.
13. **compatibility_date** is pinned to `2026-10-01` because the locally installed wrangler's workerd binary only supports dates up to 2026-10-19; raising it breaks local `wrangler dev` (we use nothing newer than SQLite Durable Objects, which need ≥ 2024-04-03).
14. **Durable Object migration is one-way:** after deploying a version with `new_sqlite_classes`, you cannot roll back past it. Fix forward (edit + redeploy) instead of relying on rollback.
15. **Board element ownership:** the frontend only replaces elements whose id starts with `mcp_` (plus label texts bound to those containers — random ids, cleaned by the containerId check). Human-drawn elements are never touched. `convertToExcalidrawElements` must be called with `regenerateIds: false` to keep stable ids. This fork's imperative API has **no `scrollToContent`** — use `setViewport({ target, fit, animation, offsets })`.
16. **Deployment for Lesson 2:** direct `npx wrangler deploy` (OAuth login on this machine) — the GitHub MCP push path stays for milestone syncs only. Worker secrets: `MCP_KEY`, `OPENLABS_TOKEN`. The Durable Object's SQLite state persists across deploys.
17. **A Worker cannot fetch its own forwarded public URL** (workers.dev self-fetch returns 404 non-JSON; the openlabs.live forwarder rewrites the host). When server-side code needs our own /api/mcp, dispatch in-process: `new McpClient("https://board.internal/api/mcp", env.MCP_KEY, (req) => handleMcp(req, env))` — same door (auth, tools, hooks), no network detour. Real HTTP (default dispatcher) is only for external callers (GitHub Actions routine).
18. **Chat box (Item 1) security:** /api/chat fails closed — unset CHAT_PASSWORD or DEEPSEEK_API_KEY → 503, wrong `x-chat-password` → 401, browser may only send user/assistant text (≤24 msgs, ≤4000 chars each), system prompt + tool messages are server-built. Tool loop capped at 12 steps. Model key and password live only in Workers secrets. After Day 5 this endpoint can reach code_run — keep the password non-trivial.
19. **GitHub sync channel:** github.com (git smart-HTTP) is intermittently GFW-blocked while api.github.com stays reachable. When `git push` times out, use `python C:\Users\alexbi\ai-builder\api-push.py` (Git Data API: blobs → tree → commit → ref; PAT read from ~/.claude.json, never printed; commit message from a temp file passed as the script's expectations — edit the script's file list source if needed). After an API push, local and remote have identical trees but different SHAs; when git works again, realign with `git fetch && git reset origin/master`. Always run the secret scan (rule 1/10) before any push, API or git.
20. **Shell quoting on this machine:** complex bash one-liners with Chinese text or multiline strings break the Git Bash eval wrapper — write scripts to files (Temp) and run them instead of inline commands. Verify real exit codes with `${PIPESTATUS[0]}` after pipes.
21. **Workflow files can't go through the API push:** GitHub requires the PAT to have "Workflows" permission for `.github/workflows/*` (the Lesson 1 PAT only has Contents). Push code via `api-push.py`, then have the STUDENT create workflow files via the web UI (direct URL: `github.com/<repo>/new/master?filename=.github/workflows/<name>.yml`). Repo Secrets and manual workflow dispatch also go through the student's browser (the PAT lacks Actions/Secrets write). The repo is public — run status and report files are readable via unauthenticated API.

22. **Parallel agent sessions + shared notes (Lesson 2 Item 5):** when orchestrating N background Agent sessions that must learn from each other, put the append-only notes file OUTSIDE the repo (C:\Users\alexbi\ai-builder\phone-lab\notes.txt) so sessions can append with plain file writes; the final copy into the repo must be byte-identical (cmp) — the assignment requires notes.txt submitted UNEDITED. Each session must end with findings + a result entry + at least one real "borrowed S#N:" mark; if a session's result admits no substantial borrowing, resume that agent (SendMessage) for a targeted borrowing round instead of editing the notes yourself. Verify borrowing by grepping the marks, never by trust.

23. **Claude Code plugin distribution (Lesson 2 Item 2):** `.mcp.json` substitution syntax is `${user_config.VAR}` only — url AND header values (the `${VAR}` form means env vars; `{{config.VAR}}` does not exist; when docs agents disagree, grep the claude.exe binary for the regex). `userConfig` must be declared in the **marketplace.json plugin entry** (not just plugin.json) or `--config` values never land in settings.json. The plugin cache is version-pinned — bump `version` in both manifests to make clients re-fetch. Verify the classmate flow from the GitHub repo (`claude plugin marketplace add bijian1013/excalidraw`), never from a local path. Never print resolved config values — they contain the key.

24. **Third-party CLI MCP clients:** Codex needs `startup_readiness = "connection"` + `startup_timeout_sec = 90` for remote MCP (otherwise a startup race makes the model bypass the bridge and hand-roll JSON-RPC); DeepSeek serves the OpenAI Responses protocol at api.deepseek.com/v1 (`wire_api = "responses"` — "chat" was removed in Codex 0.177); TOML top-level `model`/`model_provider` must precede any `[table]` header. Kimi's MCP user-agent is bare "node" — label it with an `x-mcp-client: kimi` header (the server prefers that header over UA sniffing). Model keys live in env vars (codex `env_key` / `bearer_token_env_var`), never in config.toml or mcp.json — except Kimi's mcp.json which has no env-var support, so it stays local-only and git-ignored.

25. **Verifier probes hit the server as a distinct client:** write SDK probe scripts (Client + StreamableHTTPClientTransport, Bearer key read from .dev.vars into memory, never printed) under `.wrangler/` (git-ignored, gives node_modules resolution) with a unique `x-mcp-client` tag ("verify") so runs_recent distinguishes my verification traffic from the student's claude-code / codex / kimi traffic — the log is the shared source of truth for "three clients connected". Node 22 quirk: `import { sleep } from "node:timers/promises"` fails on this machine — wrap setTimeout in a Promise instead. CHAT_PASSWORD is Worker-secret-only (not in .dev.vars), so the /api/chat positive flow is browser-testable only, by design.
