/**
 * AI Builder Lesson 1 + 2 — OpenLabs sandbox operations.
 *
 * Extracted from the Lesson 1 /api/sandbox state machine so both the
 * whiteboard endpoint (worker/index.ts) and the MCP code tools
 * (worker/code-tools.ts) share one implementation.
 *
 * The token lives ONLY in the Workers secret OPENLABS_TOKEN.
 */
import type { Env } from "./env";

const OPENLABS_API = "https://openlabs.live/api/builder-sandbox/v1";
const CS_VERSION = "4.146.0";
const CS_DIR = `~/.local/lib/code-server-${CS_VERSION}-linux-amd64`;
// touched only after a fully successful download+untar, so an
// interrupted install retries cleanly on the next poll
const CS_READY_MARKER = `~/.local/lib/.code-server-${CS_VERSION}-installed`;
const PORT = 8080;

export { OPENLABS_API, CS_VERSION, CS_DIR, CS_READY_MARKER, PORT };

/** Call the OpenLabs sandbox API with the secret token. Throws .status-carrying Error. */
export async function olFetch(
  env: Env,
  path: string,
  init: RequestInit = {},
): Promise<any> {
  const res = await fetch(OPENLABS_API + path, {
    ...init,
    headers: {
      authorization: `Bearer ${env.OPENLABS_TOKEN}`,
      "content-type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const err = new Error(
      `openlabs ${res.status}: ${data?.error ?? ""} ${data?.message ?? text.slice(0, 200)}`,
    ) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Run a command inside the sandbox machine. */
export function exec(
  env: Env,
  command: string,
  opts: { timeout?: number; background?: boolean } = {},
): Promise<any> {
  return olFetch(env, "/sandbox/exec", {
    method: "POST",
    body: JSON.stringify({
      command,
      timeout: opts.timeout ?? 15,
      background: opts.background ?? false,
    }),
  });
}

/** POST /sandbox — create or resume the machine; 409 (still creating) is not an error. */
export async function safeStart(env: Env): Promise<void> {
  try {
    await olFetch(env, "/sandbox", { method: "POST" });
  } catch (e: any) {
    if (e?.status !== 409) throw e;
  }
}

/** Current machine state: "missing" | "stopped" | "starting" | "started" | … */
export async function machineState(env: Env): Promise<string | null> {
  try {
    const s = await olFetch(env, "/sandbox");
    return s?.sandbox?.state ?? null;
  } catch (e: any) {
    if (e?.status === 404) return "missing";
    throw e;
  }
}

/** Issue a fresh preview link (valid ~1h, iframe-embeddable). */
export async function previewUrl(env: Env): Promise<{ url: string; port: number; expiresAt: string }> {
  return olFetch(env, "/sandbox/preview", {
    method: "POST",
    body: JSON.stringify({ port: PORT }),
  });
}

export const INSTALL_CMD =
  `curl -fsSL -o /tmp/cs.tgz https://github.com/coder/code-server/releases/download/v${CS_VERSION}/code-server-${CS_VERSION}-linux-amd64.tar.gz` +
  ` && mkdir -p ~/.local/lib && tar -xzf /tmp/cs.tgz -C ~/.local/lib && touch ${CS_READY_MARKER}`;

export const START_CMD = `${CS_DIR}/bin/code-server --bind-addr 0.0.0.0:${PORT} --auth none ~`;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
