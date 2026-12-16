/**
 * AI Builder Lesson 2 — MCP font tools (Item 7: two agents, one font).
 *
 * The publisher agent reads the font agent's progress.jsonl and calls
 * font_publish here for every finished version. A new version keeps the
 * font's id (its "number"), so text on the board with that family switches
 * automatically once the frontend picks up the new version. Publishing
 * identical bytes is a no-op (same sha → the existing version comes back
 * with already: true) — re-running the publisher announces nothing twice.
 *
 * Both tools go through the same hooked() wrapper as everything else, so
 * every publish is in the call log the nightly report reads.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { makeHooked } from "./hooks";
import { fontStub } from "./font-store";
import type { Env } from "./env";

const fontIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  .describe("stable font id — a new version keeps it, only the version number grows");

const metricsSchema = z
  .object({
    unitsPerEm: z.number().int().positive().max(16384),
    ascender: z.number().int(),
    descender: z.number().int(),
    lineHeight: z.number().min(0.5).max(3),
  })
  .describe("font metrics the whiteboard needs to measure text (from the TTF build)");

const text = (t: string) => ({
  content: [{ type: "text" as const, text: t }],
});

export function registerFontTools(
  server: McpServer,
  env: Env,
  client: string,
): void {
  const hooked = makeHooked(env, client);

  server.registerTool(
    "font_publish",
    {
      title: "Publish a font version",
      description:
        "Publish a version of an agent-built font (TTF bytes, base64). The font id stays " +
        "the same across versions — a new version replaces the old one on the board and " +
        "text already using the family switches automatically. Publishing identical bytes " +
        "is a no-op (the current version is returned with already: true). Returns the " +
        "version number, sha and the public URL of the bytes.",
      inputSchema: {
        id: fontIdSchema,
        dataB64: z
          .string()
          .min(100)
          .max(2_900_000)
          .describe("the TTF file, base64-encoded"),
        note: z.string().max(200).optional().describe("what changed in this version"),
        metrics: metricsSchema.optional(),
      },
    },
    hooked(
      "font_publish",
      async ({ id, dataB64, note, metrics }) => {
        const res = await fontStub(env).fetch("https://font-store/publish", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id, dataB64, note, metrics }),
        });
        if (!res.ok) {
          const err = await res.text();
          return {
            ...text(`font store publish failed (${res.status}): ${err.slice(0, 300)}`),
            isError: true as const,
          };
        }
        return text(JSON.stringify(await res.json(), null, 2));
      },
    ),
  );

  server.registerTool(
    "font_list",
    {
      title: "List live fonts",
      description:
        "List the live agent-built fonts: id, current version, sha, bytes, publish time " +
        "and URL of every version. The publisher checks this before publishing, so it " +
        "never publishes or announces the same version twice.",
      inputSchema: {},
    },
    hooked(
      "font_list",
      async () => {
        const res = await fontStub(env).fetch("https://font-store/list");
        if (!res.ok) {
          return {
            ...text(`font store list failed (${res.status})`),
            isError: true as const,
          };
        }
        return text(JSON.stringify(await res.json(), null, 2));
      },
    ),
  );
}
