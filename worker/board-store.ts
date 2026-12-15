/**
 * AI Builder Lesson 2 — BoardStore Durable Object.
 *
 * One object per board id (idFromName). Items live in the object's built-in
 * SQLite storage — the Cloudflare counterpart of the brief's Upstash store:
 * what the MCP writes here, the browser reliably reads back, because every
 * request for a board reaches this same single-threaded object.
 *
 * Internal HTTP API (called from the Worker's fetch handler):
 *   GET  /read          → { version, mode, items }
 *   POST /write         → { items: BoardItem[], mode? }   (upsert by id)
 *   POST /delete        → { ids: string[] }
 *   POST /clear         → {}
 */
import { DurableObject } from "cloudflare:workers";

import type { BoardItem, LayoutMode } from "./layout";

interface Row {
  id: string;
  type: string;
  text: string;
  props: string | null;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  points: string | null;
  wrapped: string | null;
  fontSize: number | null;
}

export class BoardStore extends DurableObject {
  private ready = false;

  private ensureSchema(): void {
    if (this.ready) return;
    const sql = this.ctx.storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      props TEXT,
      x REAL, y REAL, w REAL, h REAL,
      points TEXT, wrapped TEXT, fontSize REAL
    )`);
    sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);
    this.ready = true;
  }

  private meta(key: string): string | null {
    const rows = [
      ...this.ctx.storage.sql.exec("SELECT v FROM meta WHERE k = ?", key),
    ];
    const v = rows[0]?.v;
    return v == null ? null : String(v);
  }

  private setMeta(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v",
      key,
      value,
    );
  }

  private bumpVersion(): number {
    const v = Number(this.meta("version") ?? 0) + 1;
    this.setMeta("version", String(v));
    return v;
  }

  private rowToItem(row: Record<string, unknown>): BoardItem {
    const r = row as unknown as Row;
    return {
      id: String(r.id),
      type: r.type as BoardItem["type"],
      text: String(r.text ?? ""),
      props: r.props ? JSON.parse(r.props) : undefined,
      x: r.x ?? null,
      y: r.y ?? null,
      w: r.w ?? null,
      h: r.h ?? null,
      points: r.points ? JSON.parse(r.points) : null,
      wrapped: r.wrapped ?? null,
      fontSize: r.fontSize ?? null,
    };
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
      if (route === "GET /read") {
        const rows = [
          ...this.ctx.storage.sql.exec(
            "SELECT id, type, text, props, x, y, w, h, points, wrapped, fontSize FROM items ORDER BY rowid",
          ),
        ];
        return json({
          version: Number(this.meta("version") ?? 0),
          mode: (this.meta("mode") as LayoutMode | null) ?? "document",
          items: rows.map((r) => this.rowToItem(r)),
        });
      }

      if (route === "POST /write") {
        const body = (await request.json()) as {
          items: BoardItem[];
          mode?: LayoutMode;
        };
        for (const it of body.items) {
          this.ctx.storage.sql.exec(
            `INSERT INTO items (id, type, text, props, x, y, w, h, points, wrapped, fontSize)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               type = excluded.type, text = excluded.text, props = excluded.props,
               x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h,
               points = excluded.points, wrapped = excluded.wrapped,
               fontSize = excluded.fontSize`,
            String(it.id),
            String(it.type),
            String(it.text ?? ""),
            it.props ? JSON.stringify(it.props) : null,
            it.x ?? null,
            it.y ?? null,
            it.w ?? null,
            it.h ?? null,
            it.points ? JSON.stringify(it.points) : null,
            it.wrapped ?? null,
            it.fontSize ?? null,
          );
        }
        if (body.mode) this.setMeta("mode", body.mode);
        return json({ ok: true, version: this.bumpVersion() });
      }

      if (route === "POST /delete") {
        const body = (await request.json()) as { ids: string[] };
        for (const id of body.ids) {
          this.ctx.storage.sql.exec("DELETE FROM items WHERE id = ?", String(id));
        }
        return json({ ok: true, version: this.bumpVersion() });
      }

      if (route === "POST /clear") {
        this.ctx.storage.sql.exec("DELETE FROM items");
        return json({ ok: true, version: this.bumpVersion() });
      }

      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e) }, 500);
    }
  }
}
