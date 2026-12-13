/**
 * AI Builder (Lesson 1) — cloud VS Code embed.
 *
 * Rendered by the library's `renderEmbeddable` prop for embeddable elements
 * marked with `customData.kind === "vscode"` (placed by the toolbar button).
 *
 * Key design points (see also the assignment brief and repo CLAUDE.md):
 * - The element persists only "this is a VS Code element" — never the live
 *   iframe URL, because OpenLabs preview links expire after ~1h.
 * - On every mount (initial placement, page refresh, undo/redo) we ask the
 *   backend `GET /api/sandbox` to advance/start the sandbox machine and hand
 *   us a fresh preview URL, then render the code-server iframe with it.
 * - The iframe is fully trusted (no `sandbox` attribute): code-server needs
 *   websockets, localStorage and clipboard to work. Only people who can open
 *   the deployed whiteboard (or the preview URL, valid 1h) can reach it —
 *   this is the known tradeoff of `--auth none`, documented in the task log.
 */
import { useEffect, useState } from "react";

import type { NonDeleted } from "@excalidraw/element/types";
import type { ExcalidrawEmbeddableElement } from "@excalidraw/element/types";

/** OpenLabs preview URLs look like https://8080-<random>.daytonaproxy01.net */
const VS_CODE_URL_RE = /^https:\/\/8080-[a-z0-9-]+\.daytonaproxy01\.net\/?$/i;
/** placeholder link stored on the element (the live URL is always fresh) */
const VS_CODE_PLACEHOLDER_RE = /^https:\/\/vscode\.local\/?$/i;

export const isVsCodeUrl = (url: string) =>
  VS_CODE_URL_RE.test(url) || VS_CODE_PLACEHOLDER_RE.test(url);

export const isVsCodeElement = (
  element: ExcalidrawEmbeddableElement | NonDeleted<ExcalidrawEmbeddableElement>,
) => (element.customData as { kind?: string } | undefined)?.kind === "vscode";

// module-level cache of the last preview link so that e.g. a page refresh
// (or a second VS Code element) doesn't have to re-fetch within its 1h TTL
let cachedPreview: { url: string; fetchedAt: number } | null = null;
const PREVIEW_TTL_MS = 50 * 60 * 1000;
const POLL_INTERVAL_MS = 2500;
const MAX_POLLS = 90; // ~3.5 min (machine cold start + code-server install)

type Status = "loading" | "ready" | "error";

export const VsCodeEmbed = ({
  element,
}: {
  element: NonDeleted<ExcalidrawEmbeddableElement>;
}) => {
  const cacheIsFresh =
    !!cachedPreview && Date.now() - cachedPreview.fetchedAt < PREVIEW_TTL_MS;

  const [status, setStatus] = useState<Status>(
    cacheIsFresh ? "ready" : "loading",
  );
  const [url, setUrl] = useState<string | null>(
    cacheIsFresh ? cachedPreview!.url : null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      alive = false;
      if (timer) {
        clearTimeout(timer);
      }
    };

    const pollOnce = async () => {
      if (!alive) {
        return;
      }
      if (
        cachedPreview &&
        Date.now() - cachedPreview.fetchedAt < PREVIEW_TTL_MS
      ) {
        setUrl(cachedPreview.url);
        setStatus("ready");
        return;
      }
      if (polls >= MAX_POLLS) {
        setStatus("error");
        setError("等待超时：云端机器迟迟未就绪（可刷新页面重试）");
        return;
      }
      try {
        const res = await fetch("/api/sandbox", { cache: "no-store" });
        const data = await res.json();
        if (!alive) {
          return;
        }
        if (data?.phase === "ready" && typeof data.url === "string") {
          cachedPreview = { url: data.url, fetchedAt: Date.now() };
          setUrl(data.url);
          setError(null);
          setStatus("ready");
          return;
        }
        if (data?.phase === "error") {
          setStatus("error");
          setError(String(data.detail ?? "未知错误").slice(0, 180));
        } else {
          // back to a normal phase ("starting" / "installing" / ...) — keep polling
          setStatus((prev) => (prev === "error" ? "loading" : prev));
        }
      } catch (e) {
        if (!alive) {
          return;
        }
        setStatus("error");
        setError(
          `接口请求失败：${String((e as Error)?.message ?? e).slice(0, 140)}`,
        );
      }
      polls += 1;
      timer = setTimeout(pollOnce, POLL_INTERVAL_MS);
    };

    pollOnce();
    return cleanup;
  }, [element.id]);

  if (status === "ready" && url) {
    return (
      <iframe
        src={url}
        title="VS Code (cloud)"
        style={{
          width: "100%",
          height: "100%",
          border: "none",
          display: "block",
          background: "#1e1e1e",
        }}
        allow="clipboard-read; clipboard-write; fullscreen"
      />
    );
  }

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        gap: 10,
        alignItems: "center",
        justifyContent: "center",
        background: "#1e1e1e",
        color: "#cccccc",
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        fontSize: 15,
        textAlign: "center",
        padding: 16,
        boxSizing: "border-box",
      }}
    >
      {status === "error" ? (
        <>
          <div>⚠️ 云端 VS Code 暂时不可用</div>
          <div style={{ fontSize: 11, opacity: 0.75, maxWidth: "80%" }}>
            {error}
          </div>
          <div style={{ fontSize: 11, opacity: 0.6 }}>
            自动重试中…（每天额度 3 小时，北京时间早 8 点重置）
          </div>
        </>
      ) : (
        <>
          <div style={{ fontSize: 16 }}>正在启动云端 VS Code…</div>
          <div style={{ fontSize: 11, opacity: 0.7 }}>
            首次约需 30 秒（唤醒云端机器 + 准备编辑器）；之后会自动出现，
            刷新页面无需重新创建
          </div>
        </>
      )}
    </div>
  );
};

export default VsCodeEmbed;
