/**
 * AI Builder (Lesson 2) — MCP board sync.
 *
 * Polls the backend `GET /api/board` (public, read-only view of the
 * BoardStore Durable Object) and draws the semantic-layer items as Excalidraw
 * elements through the official skeleton API (`convertToExcalidrawElements`).
 *
 * Ownership rule (from the assignment brief): we own ONLY elements whose id
 * starts with `mcp_`, plus the label texts the conversion binds to those
 * elements. Everything else on the board is the user's and is never touched.
 *
 * Sizes and positions are computed on the server (the model never writes
 * coordinates); this component only maps items to skeletons, so the same
 * items can later be re-laid-out for a phone (Item 5).
 */
import { useCallback, useEffect, useRef } from "react";

import { convertToExcalidrawElements } from "@excalidraw/element";
import type { ExcalidrawElementSkeleton } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { Fonts } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

const MCP_PREFIX = "mcp_";
const POLL_MS = 1000;

/** Item 7 — the agent-built font: store id and the (never-changing) family.
 * The family is provider-qualified (reverse-DNS provider + family name), as
 * required by the Excalidraw font registry. */
const MCP_FONT_ID = "mcpfont";
const MCP_FONT_FAMILY = "live.openlabs:mcpfont";
const FONT_POLL_MS = 4000;

interface FontMetricsInfo {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  lineHeight: number;
}

type ItemType =
  | "heading"
  | "text"
  | "list"
  | "note"
  | "box"
  | "code"
  | "arrow";

interface BoardItem {
  id: string;
  type: ItemType;
  text: string;
  props?: {
    level?: number;
    from?: string;
    to?: string;
    label?: string;
    fontFamily?: string;
  } | null;
  x: number | null;
  y: number | null;
  w: number | null;
  h: number | null;
  points?: Array<[number, number]> | null;
  wrapped?: string | null;
  fontSize?: number | null;
}

interface BoardResponse {
  boardId: string;
  version: number;
  mode: string;
  items: BoardItem[];
}

const NOTE_FILL = "#ffec99";
const ARROW_COLOR = "#495057";

const ITEM_TYPES = new Set<ItemType>([
  "heading",
  "text",
  "list",
  "note",
  "box",
  "code",
  "arrow",
]);

/** Map the server's typed items to Excalidraw element skeletons. */
function itemsToSkeletons(items: BoardItem[]): ExcalidrawElementSkeleton[] {
  const valid = items.filter((it) => ITEM_TYPES.has(it.type));
  const solid = valid.filter(
    (it) => it.type !== "arrow" && it.x != null && it.y != null,
  );
  const solidIds = new Set(solid.map((it) => it.id));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const skeletons: any[] = [];

  for (const it of solid) {
    const id = `${MCP_PREFIX}${it.id}`;
    const text = it.wrapped || it.text || "";
    const fontSize = it.fontSize || 20;
    switch (it.type) {
      case "heading":
      case "text":
      case "list":
        skeletons.push({
          type: "text",
          id,
          x: it.x,
          y: it.y,
          text,
          fontSize,
          textAlign: "left",
          // agent-built font (Item 7): provider-qualified custom family,
          // registered/updated by the font poll below
          ...(it.props?.fontFamily ? { fontFamily: it.props.fontFamily } : {}),
        });
        break;
      case "code":
        skeletons.push({
          type: "text",
          id,
          x: it.x,
          y: it.y,
          text,
          fontSize: fontSize || 16,
          fontFamily: 3, // Cascadia (mono)
          textAlign: "left",
        });
        break;
      case "box":
      case "note": {
        const isNote = it.type === "note";
        skeletons.push({
          type: "rectangle",
          id,
          x: it.x,
          y: it.y,
          width: it.w ?? 160,
          height: it.h ?? 80,
          strokeWidth: 1,
          ...(isNote ? { fillColor: NOTE_FILL, fillStyle: "solid" } : {}),
          label: {
            text,
            fontSize,
            textAlign: "center",
            verticalAlign: "middle",
          },
        });
        break;
      }
      default:
        break;
    }
  }

  for (const it of valid) {
    if (it.type !== "arrow" || it.x == null || it.y == null) continue;
    const id = `${MCP_PREFIX}${it.id}`;
    const points =
      it.points && it.points.length >= 2
        ? it.points
        : ([[0, 0], [80, 0]] as Array<[number, number]>);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const skel: any = {
      type: "arrow",
      id,
      x: it.x,
      y: it.y,
      points,
      strokeColor: ARROW_COLOR,
      startArrowhead: null,
      endArrowhead: "arrow",
    };
    const from = it.props?.from;
    const to = it.props?.to;
    // bindings only when the referenced items are rendered as bindable shapes
    if (from && solidIds.has(from)) {
      skel.start = { id: `${MCP_PREFIX}${from}` };
    }
    if (to && solidIds.has(to)) {
      skel.end = { id: `${MCP_PREFIX}${to}` };
    }
    skeletons.push(skel);
  }

  return skeletons as ExcalidrawElementSkeleton[];
}

/**
 * The sync component. Invisible — it only keeps the mcp_* elements in the
 * scene in sync with the board store.
 */
export const McpBoardSync = ({
  excalidrawAPI,
}: {
  excalidrawAPI: ExcalidrawImperativeAPI;
}) => {
  const lastVersionRef = useRef<number | null>(null);
  const ownedIdsRef = useRef<Set<string>>(new Set());
  const forceRef = useRef(false);
  const busyRef = useRef(false);

  const render = useCallback(
    (data: BoardResponse, shouldScroll: boolean) => {
      const skeletons = itemsToSkeletons(data.items);
      const converted = convertToExcalidrawElements(skeletons, {
        regenerateIds: false,
      }) as ExcalidrawElement[];

      // ids we own after this render (containers/arrows + their bound labels)
      const owned = new Set<string>();
      for (const el of converted) {
        owned.add(el.id);
        for (const bound of el.boundElements ?? []) {
          owned.add(bound.id);
        }
      }

      const current = excalidrawAPI.getSceneElements();
      const keep = current.filter((el) => {
        // our elements (and any previous version of them) are replaced
        if (el.id.startsWith(MCP_PREFIX)) return false;
        // old bound labels of mcp containers (random ids from earlier renders)
        if (
          el.type === "text" &&
          (el as { containerId?: string | null }).containerId?.startsWith?.(
            MCP_PREFIX,
          )
        ) {
          return false;
        }
        // human-drawn elements stay
        return true;
      });

      excalidrawAPI.updateScene({
        elements: [...keep, ...converted],
      });
      ownedIdsRef.current = owned;

      if (shouldScroll) {
        const own = converted.filter((el) => el.id.startsWith(MCP_PREFIX));
        // never navigate the viewport on an empty set
        if (own.length) {
          excalidrawAPI.setViewport({
            target: own,
            fit: "scale-down",
            animation: { duration: 300 },
            offsets: { ui: true },
          });
        }
      }
    },
    [excalidrawAPI],
  );

  useEffect(() => {
    let stopped = false;

    const poll = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        const res = await fetch(`/api/board?board=main`, { cache: "no-store" });
        if (res.ok && !stopped) {
          const data = (await res.json()) as BoardResponse;
          const versionChanged = data.version !== lastVersionRef.current;
          if (!versionChanged && !forceRef.current) {
            // self-heal: if our elements were wiped (undo/restore race),
            // re-render even at the same version
            const present = new Set(
              excalidrawAPI.getSceneElements().map((e) => e.id),
            );
            let intact = true;
            for (const id of ownedIdsRef.current) {
              if (!present.has(id)) {
                intact = false;
                break;
              }
            }
            if (intact) return;
          }
          if (stopped) return;
          lastVersionRef.current = data.version;
          forceRef.current = false;
          render(data, versionChanged);
        }
      } catch {
        // transient network error — retry on the next tick
      } finally {
        busyRef.current = false;
      }
    };

    const timer = window.setInterval(poll, POLL_MS);
    void poll();

    // fonts load lazily: re-render once they're ready so nothing renders
    // with fallback metrics (assignment §12 pitfall)
    document.fonts?.ready?.then(() => {
      forceRef.current = true;
    });

    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [excalidrawAPI, render]);

  // Item 7 — the agent-built font. Poll the current version; a NEW version
  // keeps the same family (the font "keeps its number"), so we swap the
  // FontFace under that family and force a re-render: text already on the
  // board switches to the new glyphs with no board write involved.
  useEffect(() => {
    let stopped = false;
    let appliedVersion = 0;
    const family = MCP_FONT_FAMILY;

    const apply = async (version: number, url: string, metrics: FontMetricsInfo) => {
      // the registry treats non-http URIs as package-asset paths (resolved
      // against a CDN base), so always hand it an ABSOLUTE url
      const abs = new URL(url, window.location.origin).href;
      const registered = Fonts.registered.get(family) as
        | { fontFaces?: Array<{ fontFace?: FontFace; cssFamily?: string }> }
        | undefined;
      const face = registered?.fontFaces?.[0];
      if (!face) {
        // first version: register the custom family (installs the FontFace
        // and announces the change, so late-arriving text re-measures)
        Fonts.registerCustomFont(
          family,
          {
            metrics: {
              unitsPerEm: metrics.unitsPerEm,
              ascender: metrics.ascender,
              descender: metrics.descender,
              lineHeight: metrics.lineHeight,
            },
          },
          { uri: abs },
        );
      } else if (face.cssFamily && face.fontFace) {
        // new version, same number: drop the old face, load the new bytes
        // under the SAME css family, then re-render the board with the
        // new metrics
        try {
          document.fonts?.delete(face.fontFace);
        } catch {
          /* not loaded yet — nothing to delete */
        }
        const next = new FontFace(face.cssFamily, `url(${abs})`);
        await next.load();
        document.fonts?.add(next);
      }
      appliedVersion = version;
      forceRef.current = true; // board poll re-renders with the new glyphs
    };

    const pollFont = async () => {
      try {
        const res = await fetch(`/api/font/${MCP_FONT_ID}/info`, {
          cache: "no-store",
        });
        if (!res.ok || stopped) return;
        const data = (await res.json()) as {
          current?: {
            version: number;
            url: string;
            metrics?: FontMetricsInfo;
          };
        };
        const cur = data.current;
        if (cur && cur.version > appliedVersion) {
          await apply(
            cur.version,
            cur.url,
            cur.metrics ?? {
              unitsPerEm: 1000,
              ascender: 800,
              descender: -200,
              lineHeight: 1.25,
            },
          );
        }
      } catch {
        // transient network error — retry on the next tick
      }
    };

    const fontTimer = window.setInterval(pollFont, FONT_POLL_MS);
    void pollFont();

    return () => {
      stopped = true;
      window.clearInterval(fontTimer);
    };
  }, [excalidrawAPI]);

  return null;
};
