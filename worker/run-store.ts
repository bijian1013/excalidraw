/**
 * AI Builder Lesson 2 — RunStore Durable Object (Item 6).
 *
 * The after-hook of every MCP tool call appends one row here (tool, client,
 * ok / refused, duration). runs_recent reads it back; the nightly routine
 * computes the day's numbers from it. Kept separate from BoardStore so the
 * call log never mixes with board data.
 *
 * Internal HTTP API:
 *   POST /log                → { tool, client, ok, refused?, durationMs, detail? }
 *   GET  /recent?limit=N     → { runs: [...] }  (newest first)
 */
import { DurableObject } from "cloudflare:workers";

interface RunRow {
  id: number;
  ts: number;
  tool: string;
  client: string;
  ok: number;
  refused: number;
  duration_ms: number;
  detail: string | null;
}

const MAX_ROWS = 5000;

export class RunStore extends DurableObject {
  private ready = false;

  private ensureSchema(): void {
    if (this.ready) return;
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts INTEGER NOT NULL,
      tool TEXT NOT NULL,
      client TEXT NOT NULL,
      ok INTEGER NOT NULL DEFAULT 1,
      refused INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      detail TEXT
    )`);
    this.ready = true;
  }

  async fetch(request: Request): Promise<Response> {
    this.ensureSchema();
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    const json = (body: unknown, status = 200): Response =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });

    try {
      if (route === "POST /log") {
        const e = (await request.json()) as {
          tool: string;
          client: string;
          ok: boolean;
          refused?: boolean;
          durationMs: number;
          detail?: string;
        };
        this.ctx.storage.sql.exec(
          "INSERT INTO runs (ts, tool, client, ok, refused, duration_ms, detail) VALUES (?, ?, ?, ?, ?, ?, ?)",
          Date.now(),
          String(e.tool),
          String(e.client ?? "unknown"),
          e.ok ? 1 : 0,
          e.refused ? 1 : 0,
          Math.round(Number(e.durationMs) || 0),
          e.detail ? String(e.detail).slice(0, 300) : null,
        );
        // trim old rows so the object stays small
        this.ctx.storage.sql.exec(
          `DELETE FROM runs WHERE id <= (SELECT MAX(id) FROM runs) - ${MAX_ROWS}`,
        );
        return json({ ok: true });
      }

      if (route === "GET /recent") {
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 2000);
        const since = Number(url.searchParams.get("since") ?? 0);
        const rows = [
          ...this.ctx.storage.sql.exec(
            `SELECT id, ts, tool, client, ok, refused, duration_ms, detail
             FROM runs ${since ? "WHERE ts >= ?" : ""}
             ORDER BY id DESC LIMIT ?`,
            ...(since ? [since] : []),
            limit,
          ),
        ].map((r) => {
          const row = r as unknown as RunRow;
          return {
            id: row.id,
            ts: row.ts,
            tool: row.tool,
            client: row.client,
            ok: !!row.ok,
            refused: !!row.refused,
            durationMs: row.duration_ms,
            detail: row.detail ?? undefined,
          };
        });
        return json({ runs: rows });
      }

      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e) }, 500);
    }
  }
}
