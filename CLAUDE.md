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
pnpm fix             # Auto-fix formatting and linting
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
2. **Local-only files (git-ignored, never commit):** `.dev.vars`, `.npmrc` (machine-specific registry override), `worker-bundle.mjs`, `worker-harness.mjs`, `worker-local-server.mjs`, `vscode-button-test.mjs`, `vscode-debug.mjs`, `vscode-local-test-*.png`, `dist-check/`.
3. **Sandbox machine quota:** one machine per student, 3 h/day (resets 08:00 Beijing), auto-stops after 30 min idle. Long-running commands (code-server install/start) must run with `background: true`; foreground execs wait max 120 s.
4. **Preview links expire (~1 h):** never persist the preview URL on the board. Store only "this is a VS Code element" in scene data and request a fresh link on open (restart the machine first if it stopped).
5. **Board persistence:** the app saves scene elements to localStorage key `excalidraw` (debounced, flushed on unload). A VS Code element must be regular scene data to survive refresh — do not build a separate storage.
6. **Deployment:** Cloudflare Workers, Git-connected. Build `pnpm build`, output `excalidraw-app/build`, config in `wrangler.jsonc`: `/api/*` runs the Worker (`worker/index.ts`), everything else is served as static assets. `*.workers.dev` is unreachable from mainland China — verify with a proxy and attach a screen recording to the submission.
7. **Windows dev quirk:** `wrangler dev` crashes under Git Bash (`ERR_IPC_CHANNEL_CLOSED`). Test worker logic locally by bundling with esbuild and running `worker-harness.mjs` in Node instead.
8. **Install registry quirk:** corporate npm mirror may 404 on `@excalidraw/*` packages; the local `.npmrc` (git-ignored) points pnpm at npmmirror for this machine only — do not commit it.
9. **Quota discipline:** the sandbox machine bills wall-clock time while `started` — even idle — and every API call (status/exec/preview) resets the 30-min auto-stop timer, so an agent that keeps polling keeps the meter running. After each testing session, run `python openlabs_sandbox.py stop` (script in `~/ai-builder`) immediately. Quota resets 08:00 Beijing.
