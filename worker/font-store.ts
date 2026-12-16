/**
 * AI Builder Lesson 2 — FontStore Durable Object (Item 7: two agents, one font).
 *
 * Holds the versions of the agent-built font family. The publisher agent
 * calls font_publish through the MCP server, which stores a new version here
 * (same font id → version number grows, the family "keeps its number" so
 * text already on the board switches to it). Re-publishing identical bytes
 * (same sha) returns the existing version with `already: true` — running
 * the publisher again never publishes or announces twice.
 *
 * Internal HTTP API (one object, name "global"):
 *   POST /publish          → { id, dataB64, note?, metrics? }   (TTF bytes)
 *   GET  /list             → { fonts: [{ id, versions: [...], current }] }
 *   GET  /info?id=X        → { id, current: { version, sha, bytes, ts, note, metrics, url } }
 *   GET  /font?id=X&ver=N  → the TTF bytes (ver omitted = latest)
 */
import { DurableObject } from "cloudflare:workers";

/** contract metrics the font agent must build the font with (Excalidraw needs
 * them for text measurement; the frontend registers them with the family) */
export const DEFAULT_FONT_METRICS = {
  unitsPerEm: 1000,
  ascender: 800,
  descender: -200,
  lineHeight: 1.25,
};

/** 2 MB of TTF is far beyond a 62-glyph font — refuse bigger payloads */
const MAX_BYTES = 2 * 1024 * 1024;

interface VersionRow {
  font_id: string;
  ver: number;
  data: ArrayBuffer;
  sha: string;
  bytes: number;
  ts: number;
  note: string | null;
  metrics: string | null;
}

const fontUrl = (id: string, ver: number) => `/api/font/${id}/v${ver}.ttf`;

const metricsOf = (row: VersionRow): Record<string, number> => {
  if (row.metrics) {
    try {
      return { ...DEFAULT_FONT_METRICS, ...JSON.parse(row.metrics) };
    } catch {
      /* fall through to defaults */
    }
  }
  return { ...DEFAULT_FONT_METRICS };
};

const versionJson = (row: VersionRow) => ({
  version: row.ver,
  sha: row.sha,
  bytes: row.bytes,
  ts: row.ts,
  note: row.note ?? undefined,
  metrics: metricsOf(row),
  url: fontUrl(row.font_id, row.ver),
});

export class FontStore extends DurableObject {
  private ready = false;

  private ensureSchema(): void {
    if (this.ready) return;
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS fonts (
      font_id TEXT NOT NULL,
      ver INTEGER NOT NULL,
      data BLOB NOT NULL,
      sha TEXT NOT NULL,
      bytes INTEGER NOT NULL,
      ts INTEGER NOT NULL,
      note TEXT,
      metrics TEXT,
      PRIMARY KEY (font_id, ver)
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
      if (route === "POST /publish") {
        const e = (await request.json()) as {
          id: string;
          dataB64: string;
          note?: string;
          metrics?: Record<string, number>;
        };
        const id = String(e.id);
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
          return json({ error: "bad font id" }, 400);
        }
        const bytes = Uint8Array.from(atob(String(e.dataB64)), (c) => c.charCodeAt(0));
        if (bytes.length < 100 || bytes.length > MAX_BYTES) {
          return json({ error: `font size out of range (${bytes.length} bytes)` }, 400);
        }
        const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
        const sha = [...new Uint8Array(digest)]
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");

        // same content as the current version → already published, nothing to do
        const latest = [
          ...this.ctx.storage.sql.exec(
            "SELECT font_id, ver, data, sha, bytes, ts, note, metrics FROM fonts WHERE font_id = ? ORDER BY ver DESC LIMIT 1",
            id,
          ),
        ][0] as VersionRow | undefined;
        if (latest && latest.sha === sha) {
          return json({ already: true, ...versionJson(latest) });
        }

        const ver = (latest?.ver ?? 0) + 1;
        const ts = Date.now();
        this.ctx.storage.sql.exec(
          "INSERT INTO fonts (font_id, ver, data, sha, bytes, ts, note, metrics) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          id,
          ver,
          bytes as unknown as Blob, // SQLite binds a typed array as a blob
          sha,
          bytes.length,
          ts,
          e.note ? String(e.note).slice(0, 200) : null,
          e.metrics ? JSON.stringify(e.metrics) : null,
        );
        const row = [
          ...this.ctx.storage.sql.exec(
            "SELECT font_id, ver, data, sha, bytes, ts, note, metrics FROM fonts WHERE font_id = ? AND ver = ?",
            id,
            ver,
          ),
        ][0] as VersionRow;
        return json({ already: false, ...versionJson(row) });
      }

      if (route === "GET /list") {
        const rows = [
          ...this.ctx.storage.sql.exec(
            "SELECT font_id, ver, data, sha, bytes, ts, note, metrics FROM fonts ORDER BY font_id, ver",
          ),
        ] as unknown as VersionRow[];
        const byId = new Map<string, VersionRow[]>();
        for (const r of rows) {
          const list = byId.get(r.font_id) ?? [];
          list.push(r);
          byId.set(r.font_id, list);
        }
        return json({
          fonts: [...byId.entries()].map(([id, versions]) => ({
            id,
            currentVersion: versions[versions.length - 1]?.ver ?? 0,
            current: versions[versions.length - 1]
              ? versionJson(versions[versions.length - 1])
              : null,
            versions: versions.map(versionJson),
          })),
        });
      }

      if (route === "GET /info") {
        const id = String(url.searchParams.get("id") ?? "");
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
          return json({ error: "bad font id" }, 400);
        }
        const latest = [
          ...this.ctx.storage.sql.exec(
            "SELECT font_id, ver, data, sha, bytes, ts, note, metrics FROM fonts WHERE font_id = ? ORDER BY ver DESC LIMIT 1",
            id,
          ),
        ][0] as VersionRow | undefined;
        if (!latest) return json({ error: "unknown font" }, 404);
        return json({ id, current: versionJson(latest) });
      }

      if (route === "GET /font") {
        const id = String(url.searchParams.get("id") ?? "");
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
          return json({ error: "bad font id" }, 400);
        }
        const verParam = url.searchParams.get("ver");
        const row = (
          [
            ...(verParam
              ? this.ctx.storage.sql.exec(
                  "SELECT font_id, ver, data, sha, bytes, ts, note, metrics FROM fonts WHERE font_id = ? AND ver = ?",
                  id,
                  Number(verParam),
                )
              : this.ctx.storage.sql.exec(
                  "SELECT font_id, ver, data, sha, bytes, ts, note, metrics FROM fonts WHERE font_id = ? ORDER BY ver DESC LIMIT 1",
                  id,
                )),
          ] as unknown as VersionRow[]
        )[0];
        if (!row) return json({ error: "unknown font version" }, 404);
        // versioned URLs are immutable → cache hard; "latest" is not
        const cache = verParam
          ? "public, max-age=31536000, immutable"
          : "no-store";
        return new Response(row.data as unknown as BodyInit, {
          headers: {
            "content-type": "font/ttf",
            "cache-control": cache,
          },
        });
      }

      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e) }, 500);
    }
  }
}

/** the single stub every route uses (all fonts live in one object) */
export function fontStub(env: { FONT_STORE: DurableObjectNamespace }): DurableObjectStub {
  return env.FONT_STORE.get(env.FONT_STORE.idFromName("global"));
}
