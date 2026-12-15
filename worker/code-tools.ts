/**
 * AI Builder Lesson 2 — MCP code tools (Items 3–4): write, open and run code
 * in the cloud VS Code. Plus the Item 6 monitoring tools (machine_status,
 * runs_recent).
 *
 * - editor_setup: brings the machine + code-server up (reusing the Lesson 1
 *   state machine), installs tmux, points VS Code's default terminal profile
 *   at tmux session "main" and creates the session detached.
 * - code_write: decodes base64 into a file under ~/project (absolute paths
 *   and ".." rejected server-side).
 * - code_open: opens the file in the browser VS Code window via code-server's
 *   own CLI (VSCODE_IPC_HOOK_CLI + --reuse-window).
 * - code_run: writes a small script, types it into the tmux session with
 *   send-keys (so a human watching the VS Code terminal sees every line),
 *   tees output to a log, writes the exit code to a file, polls for it.
 *   A before-hook (hooks.ts) refuses the call when the container CPU is busy.
 *
 * Quota note (CLAUDE.md rule 3/9): every call here talks to the sandbox API
 * and resets the 30-min auto-stop timer — the caller is expected to stop the
 * machine when a testing session ends.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import {
  CS_DIR,
  CS_READY_MARKER,
  INSTALL_CMD,
  PORT,
  START_CMD,
  exec,
  machineState,
  previewUrl,
  safeStart,
  sleep,
} from "./sandbox";
import { makeHooked, machineMetrics, recentRuns } from "./hooks";
import type { Env } from "./env";

const PROJECT_ROOT = "$HOME/project";
const RUNS_DIR = "$HOME/.mcp-runs";

const text = (t: string) => ({
  content: [{ type: "text" as const, text: t }],
});

const str = (v: any): string => String(v?.result ?? "").trim();

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Validate a relative path under ~/project. Returns null when unsafe. */
function safeRelPath(p: unknown): string | null {
  if (typeof p !== "string" || !p.length || p.length > 200) return null;
  if (p.startsWith("/") || p.endsWith("/")) return null;
  if (p.includes("\\") || p.includes("..")) return null;
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$/.test(p)) {
    return null;
  }
  return p;
}

interface SetupResult {
  phase: "ready" | "starting" | "installing" | "starting-server" | "error";
  detail: string;
  previewUrl?: string;
}

/**
 * Bring the editor up, waiting internally up to `budgetMs`. Returns the
 * current phase; callers re-invoke until phase === "ready" (cold start can
 * exceed one tool call's budget, and MCP clients time out).
 */
async function editorSetup(env: Env, budgetMs = 75_000): Promise<SetupResult> {
  const deadline = Date.now() + budgetMs;

  // 1 — machine exists and is started
  let state = await machineState(env);
  if (state === "missing" || state === "deleted") {
    await safeStart(env);
    state = "creating";
  } else if (state === "stopped") {
    await safeStart(env); // resume; files are kept
  }
  while (state !== "started") {
    if (Date.now() > deadline) {
      return { phase: "starting", detail: `machine state: ${state} — call editor_setup again` };
    }
    await sleep(5000);
    state = (await machineState(env)) ?? "unknown";
    if (state === "error" || state === "build_failed" || state === "deleted") {
      return { phase: "error", detail: `machine state: ${state}` };
    }
  }

  // 2 — code-server installed?
  const installed = str(await exec(env, `test -f ${CS_READY_MARKER} && echo yes || echo no`));
  if (installed !== "yes") {
    await exec(env, INSTALL_CMD, { background: true });
    while (Date.now() < deadline) {
      await sleep(5000);
      if (str(await exec(env, `test -f ${CS_READY_MARKER} && echo yes || echo no`)) === "yes") {
        break;
      }
    }
    if (str(await exec(env, `test -f ${CS_READY_MARKER} && echo yes || echo no`)) !== "yes") {
      return { phase: "installing", detail: "code-server download in progress — call editor_setup again" };
    }
  }

  // 3 — code-server healthy on :8080?
  const health = async () =>
    str(
      await exec(
        env,
        `curl -s -o /dev/null -w '%{http_code}' --max-time 8 http://127.0.0.1:${PORT}`,
      ),
    );
  let code = await health();
  if (code !== "200" && code !== "301" && code !== "302") {
    await exec(env, START_CMD, { background: true });
    while (Date.now() < deadline) {
      await sleep(3000);
      code = await health();
      if (code === "200" || code === "301" || code === "302") break;
    }
    if (code !== "200" && code !== "301" && code !== "302") {
      return { phase: "starting-server", detail: `health code: ${code || "none"} — call editor_setup again` };
    }
  }

  // 4 — tmux present? (assignment §12: the image may not ship it)
  const hasTmux = str(
    await exec(env, `command -v tmux >/dev/null 2>&1 && echo yes || echo no`),
  );
  if (hasTmux !== "yes") {
    await exec(
      env,
      `sudo apt-get update -qq && sudo apt-get install -y tmux 2>&1 | tail -1`,
      { timeout: 90 },
    );
    if (
      str(await exec(env, `command -v tmux >/dev/null 2>&1 && echo yes || echo no`)) !==
      "yes"
    ) {
      return { phase: "error", detail: "tmux installation failed" };
    }
  }

  // 5 — VS Code default terminal = tmux session "main" (merge settings JSON)
  const settingsOk = str(
    await exec(
      env,
      `python3 - <<'PYEOF'
import json, os
p = os.path.expanduser("~/.local/share/code-server/User/settings.json")
os.makedirs(os.path.dirname(p), exist_ok=True)
try:
    s = json.load(open(p))
except Exception:
    s = {}
s["terminal.integrated.defaultProfile.linux"] = "tmux"
s["terminal.integrated.profiles.linux"] = {"tmux": {"path": "tmux", "args": ["new-session", "-A", "-s", "main"]}}
json.dump(s, open(p, "w"), indent=2)
print("settings-ok")
PYEOF`,
      { timeout: 20 },
    ),
  );

  // 6 — session "main" exists (detached, so code_run works before any
  // human opens a terminal; a terminal opened in VS Code attaches to it)
  await exec(
    env,
    `tmux has-session -t main 2>/dev/null || tmux new-session -d -s main -x 220 -y 50`,
  );

  // 7 — fresh preview link
  const preview = await previewUrl(env);
  return {
    phase: "ready",
    detail: `code-server ready${settingsOk === "settings-ok" ? ", terminal profile = tmux main" : ""}`,
    previewUrl: preview.url,
  };
}

// ---------------------------------------------------------------------------
// tool registration (every handler wrapped with the Item 6 hooks:
// before-hook CPU gate on code_run, after-hook call logging)
// ---------------------------------------------------------------------------

export function registerCodeTools(server: McpServer, env: Env, client: string): void {
  const hooked = makeHooked(env, client);

  server.registerTool(
    "editor_setup",
    {
      title: "Set up cloud editor",
      description:
        "Start the cloud machine and code-server (reuses Lesson 1 state machine), " +
        "installs tmux, sets the VS Code default terminal to tmux session \"main\" and " +
        "creates it. Returns phase; when not \"ready\", call it again until it is. " +
        "Call this BEFORE code_write / code_open / code_run.",
      inputSchema: {},
    },
    hooked(
      "editor_setup",
      async () => {
        const r = await editorSetup(env);
        return text(
          JSON.stringify(
            {
              phase: r.phase,
              detail: r.detail,
              ...(r.previewUrl ? { previewUrl: r.previewUrl, previewNote: "valid ~1h" } : {}),
            },
            null,
            2,
          ),
        );
      },
    ),
  );

  server.registerTool(
    "code_write",
    {
      title: "Write a file",
      description:
        "Write a file under ~/project in the cloud machine. content is base64. " +
        "Path must be relative (subdirectories ok), no absolute paths, no \"..\". " +
        "The file appears in the VS Code file tree.",
      inputSchema: {
        path: z.string().describe('relative path, e.g. "fib.py" or "demo/primes.py"'),
        contentBase64: z
          .string()
          .max(200_000)
          .describe("file content, base64-encoded (no line wrapping)"),
      },
    },
    hooked(
      "code_write",
      async ({ path, contentBase64 }) => {
        const rel = safeRelPath(path);
        if (!rel) {
          return text(
            JSON.stringify({ error: `unsafe path "${path}" — use a relative path under ~/project` }),
          );
        }
        if (!/^[A-Za-z0-9+/=]+$/.test(contentBase64 ?? "")) {
          return text(JSON.stringify({ error: "contentBase64 is not valid base64" }));
        }
        const out = await exec(
          env,
          `mkdir -p "$(dirname ${PROJECT_ROOT}/${rel})" && printf '%s' '${contentBase64}' | base64 -d > ${PROJECT_ROOT}/${rel} && wc -c < ${PROJECT_ROOT}/${rel}`,
          { timeout: 20 },
        );
        return text(
          JSON.stringify({ path: rel, bytes: Number(str(out)) || 0, ok: true }),
        );
      },
    ),
  );

  server.registerTool(
    "code_open",
    {
      title: "Open file in VS Code",
      description:
        "Open a file under ~/project in the browser VS Code window (reuses the " +
        "already-open window). Requires the user to have the VS Code open in the " +
        "whiteboard; otherwise returns opened:false with the reason.",
      inputSchema: {
        path: z.string().describe("relative path, same as given to code_write"),
      },
    },
    hooked(
      "code_open",
      async ({ path }) => {
        const rel = safeRelPath(path);
        if (!rel) {
          return text(JSON.stringify({ error: `unsafe path "${path}"` }));
        }
        const out = str(
          await exec(
            env,
            `SOCK=$(ls -t /tmp/vscode-ipc-*.sock 2>/dev/null | head -1); if [ -z "$SOCK" ]; then echo NO_WINDOW; else VSCODE_IPC_HOOK_CLI="$SOCK" ${CS_DIR}/bin/code-server --reuse-window ${PROJECT_ROOT}/${rel} >/dev/null 2>&1 && echo OPENED; fi`,
            { timeout: 30 },
          ),
        );
        if (out === "OPENED") {
          return text(JSON.stringify({ path: rel, opened: true }));
        }
        return text(
          JSON.stringify({
            path: rel,
            opened: false,
            reason:
              "no open VS Code window found — the user must open the VS Code element on the whiteboard first (or the browser tab was reloaded)",
          }),
        );
      },
    ),
  );

  server.registerTool(
    "code_run",
    {
      title: "Run code in VS Code terminal",
      description:
        "Run a shell command in the cloud machine's VS Code terminal (tmux session " +
        '"main"): a human watching the terminal sees every line live, and the tool ' +
        "returns the exit code and output. Before running, the server checks the " +
        "container CPU (cgroup v2) and refuses with a reason when it is busy. Long " +
        "commands are not waited for: they return finished:false with a runId " +
        "(check later with code_run runId=...). editor_setup must have run first.",
      inputSchema: {
        command: z.string().max(2000).describe("shell command to run"),
        timeoutSeconds: z
          .number()
          .int()
          .min(10)
          .max(300)
          .default(60)
          .describe("how long to wait for completion before returning finished:false"),
        runId: z
          .string()
          .optional()
          .describe("pass a previously returned runId to check its result instead of starting a new run"),
      },
    },
    hooked(
      "code_run",
      async ({ command, timeoutSeconds, runId }) => {
        if (runId) {
          return await checkRun(env, runId);
        }
        if (typeof command !== "string" || !command.trim()) {
          return text(JSON.stringify({ error: "empty command" }));
        }
        const id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);

        // the script: cd to ~/project (where code_write puts files), then run;
        // output teed to a log, exit code to a file
        const script = `cd $HOME/project 2>/dev/null || cd $HOME\n( ${command}\n ) 2>&1 | tee ${RUNS_DIR}/${id}.log\necho \${PIPESTATUS[0]} > ${RUNS_DIR}/${id}.exit\n`;
        const b64 = btoa(script);

        const prepared = await exec(
          env,
          `mkdir -p ${RUNS_DIR} && printf '%s' '${b64}' | base64 -d > ${RUNS_DIR}/${id}.sh && chmod +x ${RUNS_DIR}/${id}.sh && echo OK`,
          { timeout: 15 },
        );
        if (str(prepared) !== "OK") {
          return text(JSON.stringify({ error: "failed to stage the run script" }));
        }

        const hasTmux = str(
          await exec(env, `command -v tmux >/dev/null 2>&1 && echo yes || echo no`),
        );
        if (hasTmux !== "yes") {
          return text(
            JSON.stringify({ error: "tmux is not installed — call editor_setup first" }),
          );
        }
        // create the session detached if needed, then type the command in
        const sent = await exec(
          env,
          `tmux has-session -t main 2>/dev/null || tmux new-session -d -s main -x 220 -y 50; tmux send-keys -t main "bash ${RUNS_DIR}/${id}.sh" Enter && echo SENT`,
          { timeout: 15 },
        );
        if (str(sent) !== "SENT") {
          return text(JSON.stringify({ error: "failed to send keys to tmux session main" }));
        }

        // poll for the exit file
        const deadline = Date.now() + timeoutSeconds * 1000;
        while (Date.now() < deadline) {
          await sleep(2000);
          const done = str(
            await exec(env, `test -f ${RUNS_DIR}/${id}.exit && echo DONE || echo RUNNING`),
          );
          if (done === "DONE") {
            return await collectRun(env, id);
          }
        }
        return text(
          JSON.stringify({
            finished: false,
            runId: id,
            note: `still running after ${timeoutSeconds}s — check with code_run { runId: "${id}" }`,
          }),
        );
      },
    ),
  );

  // -----------------------------------------------------------------
  // Item 6: monitoring tools
  // -----------------------------------------------------------------

  server.registerTool(
    "machine_status",
    {
      title: "Machine status",
      description:
        "CPU and memory of the sandbox CONTAINER, read from cgroup v2 (NOT the host — " +
        "inside the container nproc/loadavg describe the whole 48-core host and would " +
        "raise false alarms). Returns available:false when the machine is off.",
      inputSchema: {},
    },
    hooked(
      "machine_status",
      async () => {
        const m = await machineMetrics(env);
        if (!m) {
          return text(
            JSON.stringify({
              available: false,
              note: "machine off or unreachable — call editor_setup first",
            }),
          );
        }
        return text(
          JSON.stringify(
            {
              available: true,
              cores: m.cores,
              cpuBusyPct: m.busy,
              memUsedMB: m.mem_cur,
              memMaxMB: m.mem_max,
              source: "cgroup v2 (container, not host)",
            },
            null,
            2,
          ),
        );
      },
    ),
  );

  server.registerTool(
    "runs_recent",
    {
      title: "Recent MCP calls",
      description:
        "The call log: the most recent MCP tool invocations (tool, client, ok, refused, " +
        "duration). Used by the nightly routine to summarize the day.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(2000)
          .default(100)
          .describe("how many entries (newest first)"),
      },
    },
    hooked(
      "runs_recent",
      async ({ limit }) => {
        const runs = await recentRuns(env, Number(limit) || 100);
        return text(JSON.stringify({ count: runs.length, runs }, null, 2));
      },
    ),
  );
}

async function checkRun(env: Env, id: string): Promise<{ content: Array<{ type: "text"; text: string }> }> {
  if (!/^[a-f0-9]{6,16}$/.test(id)) {
    return text(JSON.stringify({ error: "invalid runId" }));
  }
  const done = str(await exec(env, `test -f ${RUNS_DIR}/${id}.exit && echo DONE || echo RUNNING`));
  if (done !== "DONE") {
    return text(JSON.stringify({ finished: false, runId: id }));
  }
  return await collectRun(env, id);
}

async function collectRun(env: Env, id: string): Promise<{ content: Array<{ type: "text"; text: string }> }> {
  const exitCode = str(await exec(env, `cat ${RUNS_DIR}/${id}.exit`));
  const output = str(
    await exec(env, `tail -c 8000 ${RUNS_DIR}/${id}.log 2>/dev/null || true`),
  );
  return text(
    JSON.stringify({ runId: id, finished: true, exitCode: Number(exitCode) || 0, output }),
  );
}
