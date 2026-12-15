/**
 * AI Builder Lesson 2 — server-side hooks around every MCP tool (Item 6).
 *
 * Two kinds (assignment §8.1):
 * - a before-hook that may refuse the call: before code_run we measure the
 *   CONTAINER's CPU via cgroup v2 (never the host — inside the sandbox nproc/
 *   /proc/loadavg describe the whole 48-core host and would refuse everything)
 *   and refuse when it is busy, with a reason the model reads;
 * - an after-hook that records every call (tool, client, ok/refused, duration)
 *   into the RunStore Durable Object. They apply to every client, including
 *   the on-board chat box, because all of them go through this one door.
 */
import { exec } from "./sandbox";
import type { Env } from "./env";

export interface RunLogEntry {
  tool: string;
  client: string;
  ok: boolean;
  durationMs: number;
  refused?: boolean;
  detail?: string;
}

const str = (v: any): string => String(v?.result ?? "").trim();

export async function logRun(env: Env, entry: RunLogEntry): Promise<void> {
  try {
    const stub = env.RUN_STORE.get(env.RUN_STORE.idFromName("global"));
    await stub.fetch("https://run-store/log", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(entry),
    });
  } catch {
    // logging must never break the tool call itself
  }
}

export async function recentRuns(env: Env, limit: number): Promise<unknown[]> {
  const stub = env.RUN_STORE.get(env.RUN_STORE.idFromName("global"));
  const res = await stub.fetch(`https://run-store/recent?limit=${limit}`);
  if (!res.ok) throw new Error(`run store read failed (${res.status})`);
  const data = (await res.json()) as { runs: unknown[] };
  return data.runs;
}

/** The cgroup v2 reading command (single exec, ~1s). */
const CGROUP_CMD = `Q=$(cat /sys/fs/cgroup/cpu.max 2>/dev/null); MAX=${"${Q%% *}"}; PER=${"${Q##* }"}; if [ -z "$MAX" ] || [ "$MAX" = "max" ]; then echo -1; exit 0; fi; U1=$(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/cpu.stat 2>/dev/null); U2=$(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/cpu.stat 2>/dev/null); sleep 1; U2=$(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/cpu.stat 2>/dev/null); awk -v u1=$U1 -v u2=$U2 -v max=$MAX -v per=$PER 'BEGIN{printf "%.1f", (u2-u1)*per*100/(max*1000000)}'`;

/**
 * Container CPU busy percentage from cgroup v2, or null when it cannot be
 * measured (machine off, unlimited quota). -1 means "quota unlimited".
 */
export async function cpuBusyPct(env: Env): Promise<number | null> {
  try {
    const out = str(await exec(env, CGROUP_CMD, { timeout: 10 }));
    const n = Number(out);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null; // machine off or unreachable — the tool itself will fail
  }
}

/** Full container metrics for machine_status. */
export async function machineMetrics(env: Env): Promise<Record<string, number> | null> {
  try {
    const out = str(
      await exec(
        env,
        `Q=$(cat /sys/fs/cgroup/cpu.max 2>/dev/null); MAX=${"${Q%% *}"}; PER=${"${Q##* }"}; U1=$(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/cpu.stat 2>/dev/null); U2=$(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/cpu.stat 2>/dev/null); sleep 1; U2=$(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/cpu.stat 2>/dev/null); MEMMAX=$(cat /sys/fs/cgroup/memory.max 2>/dev/null); MEMCUR=$(cat /sys/fs/cgroup/memory.current 2>/dev/null); awk -v u1=$U1 -v u2=$U2 -v max=$MAX -v per=$PER -v memmax=$MEMMAX -v memcur=$MEMCUR 'BEGIN{ if (max=="max"||max==""){cores=-1; busy=-1} else {cores=max/per; busy=(u2-u1)*per*100/(max*1000000)}; printf "cores=%.2f busy=%.1f mem_cur=%.0f mem_max=%.0f", cores, busy, memcur/1048576, memmax/1048576 }'`,
        { timeout: 10 },
      ),
    );
    const m: Record<string, number> = {};
    for (const part of out.split(/\s+/)) {
      const [k, v] = part.split("=");
      if (k && v !== undefined && Number.isFinite(Number(v))) {
        m[k] = Number(v);
      }
    }
    return Object.keys(m).length ? m : null;
  } catch {
    return null;
  }
}

/**
 * Wrap a tool handler with the hooks. `client` is captured per request (each
 * request builds a fresh tool set in stateless mode, so no cross-request
 * state leaks).
 */
export function makeHooked(env: Env, client: string) {
  return (name: string, fn: (args: any) => Promise<any>) => {
    return async (args: any) => {
      const started = Date.now();

      // before-hook: CPU gate on new runs only (checking a runId is cheap)
      if (name === "code_run" && !(args as { runId?: string })?.runId) {
        const pct = await cpuBusyPct(env);
        if (pct != null && pct >= 0 && pct > 80) {
          await logRun(env, {
            tool: name,
            client,
            ok: false,
            refused: true,
            durationMs: Date.now() - started,
            detail: `cpu ${pct}%`,
          });
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  refused: true,
                  reason: `容器 CPU 忙碌（${pct}%，cgroup v2 容器指标）——先等一会让任务结束，或先停掉手头的重活再运行。`,
                }),
              },
            ],
            isError: true,
          };
        }
      }

      let result: any;
      let ok = true;
      try {
        result = await fn(args);
        ok = !(result as { isError?: boolean })?.isError;
      } catch (e) {
        ok = false;
        await logRun(env, {
          tool: name,
          client,
          ok,
          durationMs: Date.now() - started,
          detail: String(e).slice(0, 200),
        });
        throw e;
      }
      await logRun(env, {
        tool: name,
        client,
        ok,
        durationMs: Date.now() - started,
        detail: JSON.stringify(args ?? {}).slice(0, 150),
      });
      return result;
    };
  };
}
