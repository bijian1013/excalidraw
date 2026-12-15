/**
 * AI Builder Lesson 2, Item 5 — model helper for the phone-layout strategies.
 *
 * DeepSeek stands in for Jev (typesafe.ai is unreachable from mainland
 * China — same substitution pattern as Vercel→Cloudflare in Lesson 1). The
 * task log records this. Answers are cached in plan-cache.json by cache key
 * so each board version is asked only once (assignment §7: "answers are
 * cached by board version, the board pays only once per change").
 *
 * The API key is read from ../.dev.vars (git-ignored local file):
 *   DEEPSEEK_API_KEY=sk-...
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const LAB = dirname(fileURLToPath(import.meta.url));
const CACHE_PATH = join(LAB, "plan-cache.json");

function readKey() {
  try {
    for (const line of readFileSync(join(LAB, "..", ".dev.vars"), "utf-8").split(/\r?\n/)) {
      if (line.startsWith("DEEPSEEK_API_KEY=")) {
        return line.split("=").slice(1).join("=").trim();
      }
    }
  } catch {
    /* no .dev.vars */
  }
  return process.env.DEEPSEEK_API_KEY ?? "";
}

function loadCache() {
  try {
    return JSON.parse(readFileSync(CACHE_PATH, "utf-8"));
  } catch {
    return {};
  }
}

function saveCache(cache) {
  writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2));
}

/**
 * Ask the model one question, with a file cache. Returns "" when no key is
 * configured (strategies should fall back to heuristics and say so).
 */
export async function modelAsk(prompt, cacheKey) {
  const cache = loadCache();
  if (cacheKey && cache[cacheKey] !== undefined) {
    return cache[cacheKey];
  }
  const key = readKey();
  if (!key) {
    return "";
  }
  const res = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      temperature: 0,
      max_tokens: 700,
      messages: [
        {
          role: "system",
          content:
            "你是排版判断器（代替 Jev）。只输出要求的结果，不要解释，不要 Markdown。",
        },
        { role: "user", content: prompt },
      ],
    }),
  });
  const data = await res.json();
  const text = (data.choices?.[0]?.message?.content ?? "").trim();
  if (cacheKey) {
    cache[cacheKey] = text;
    saveCache(cache);
  }
  return text;
}

/** Extract a JSON array from a possibly-chatty model answer. */
export function parseJsonLoose(text) {
  if (!text) return null;
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}
