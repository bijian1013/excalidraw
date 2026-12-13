import clsx from "clsx";
import { useState } from "react";

import { KEYS, viewportCoordsToSceneCoords } from "@excalidraw/common";

import { newEmbeddableElement } from "@excalidraw/element";

import { trackEvent } from "../analytics";
import { useTunnels } from "../context/tunnels";
import { TOOLBAR_FOLD_ORDER } from "../hooks/useToolbarFolding";
import { t } from "../i18n";

import { useEditorInterface, useStylesPanelMode } from "./App.context";
import { HintViewer } from "./HintViewer";
import { IconButton } from "./IconButton";
import { Island } from "./Island";
import { LockButton } from "./LockButton";
import { PenModeButton } from "./PenModeButton";
import Stack from "./Stack";
import DropdownMenu from "./dropdownMenu/DropdownMenu";
import {
  drawShapeToolIcon,
  EmbedIcon,
  frameToolIcon,
  ImageIcon,
  LassoIcon,
  laserPointerToolIcon,
  bucketFillIcon,
  MagicIcon,
  mermaidLogoIcon,
  DotsIcon,
} from "./icons";
import {
  ArrowToolButton,
  DiamondToolButton,
  EllipseToolButton,
  EraserToolButton,
  FreedrawToolPopover,
  FreedrawToolButton,
  getToolLetter,
  getToolShortcut,
  HandToolButton,
  LassoToolButton,
  LineToolButton,
  RectangleToolButton,
  SelectionToolButton,
  SelectionToolPopover,
  StickyNoteToolButton,
  TextToolButton,
  TOOLS,
} from "./Tools";
import { isToolButtonDisabled } from "./toolButtons";

import type { FoldableToolType } from "../hooks/useToolbarFolding";

import type {
  AppClassProperties,
  AppProps,
  AppState,
  UIAppState,
} from "../types";

const ExtraToolsDropdown = ({
  app,
  activeTool,
  setAppState,
  UIOptions,
  foldedTools,
}: {
  app: AppClassProperties;
  activeTool: UIAppState["activeTool"];
  setAppState: React.Component<any, AppState>["setState"];
  UIOptions: AppProps["UIOptions"];
  /** toolbar tools that didn't fit the toolbar, in toolbar order */
  foldedTools: readonly FoldableToolType[];
}) => {
  const [isExtraToolsMenuOpen, setIsExtraToolsMenuOpen] = useState(false);
  const isFullStylesPanel = useStylesPanelMode() === "full";
  const { TTDDialogTriggerTunnel } = useTunnels();

  const imageToolSelected = activeTool.type === "image";
  const frameToolSelected = activeTool.type === "frame";
  const drawShapeToolSelected = activeTool.type === "autoshape";
  const laserToolSelected = activeTool.type === "laser";
  const bucketFillToolSelected = activeTool.type === "bucketfill";
  const lassoToolSelected =
    isFullStylesPanel &&
    activeTool.type === "lasso" &&
    app.state.preferredSelectionTool.type !== "lasso";
  const embeddableToolSelected = activeTool.type === "embeddable";
  const foldedToolSelected = foldedTools.find(
    (type) => activeTool.type === type,
  );

  return (
    <DropdownMenu open={isExtraToolsMenuOpen}>
      <DropdownMenu.Trigger
        className={clsx("App-toolbar__extra-tools-trigger", {
          "App-toolbar__extra-tools-trigger--selected":
            !!foldedToolSelected ||
            imageToolSelected ||
            frameToolSelected ||
            embeddableToolSelected ||
            (isFullStylesPanel && drawShapeToolSelected) ||
            lassoToolSelected ||
            bucketFillToolSelected ||
            // in collab we're already highlighting the laser button
            // outside toolbar, so let's not highlight extra-tools button
            // on top of it
            (laserToolSelected && !app.props.isCollaborating),
        })}
        onToggle={() => {
          setIsExtraToolsMenuOpen(!isExtraToolsMenuOpen);
          setAppState({ openMenu: null, openPopup: null });
        }}
        title={t("toolBar.extraTools")}
      >
        {foldedToolSelected
          ? TOOLS[foldedToolSelected].icon
          : imageToolSelected
          ? ImageIcon
          : frameToolSelected
          ? frameToolIcon
          : embeddableToolSelected
          ? EmbedIcon
          : isFullStylesPanel && drawShapeToolSelected
          ? drawShapeToolIcon
          : laserToolSelected && !app.props.isCollaborating
          ? laserPointerToolIcon
          : lassoToolSelected
          ? LassoIcon
          : bucketFillToolSelected
          ? bucketFillIcon
          : DotsIcon}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        onClickOutside={() => setIsExtraToolsMenuOpen(false)}
        onSelect={() => setIsExtraToolsMenuOpen(false)}
        className="App-toolbar__extra-tools-dropdown"
      >
        {foldedTools.map((type) => (
          <DropdownMenu.Item
            key={type}
            onSelect={() => {
              if (app.state.activeTool.type !== type) {
                trackEvent("toolbar", type, "ui");
                app.setActiveTool({ type });
              }
            }}
            icon={<>{TOOLS[type].icon}</>}
            shortcut={getToolLetter(type) || TOOLS[type].numericKey}
            data-testid={`toolbar-${type}`}
            selected={activeTool.type === type}
            disabled={isToolButtonDisabled(app, type)}
          >
            {t(`toolBar.${type}`)}
          </DropdownMenu.Item>
        ))}
        {foldedTools.length > 0 && <DropdownMenu.Separator />}
        {UIOptions.tools?.image !== false && (
          <DropdownMenu.Item
            onSelect={() => app.setActiveTool({ type: "image" })}
            icon={ImageIcon}
            shortcut={KEYS["9"]}
            data-testid="toolbar-image"
            selected={imageToolSelected}
            disabled={isToolButtonDisabled(app, "image")}
          >
            {t("toolBar.image")}
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Item
          onSelect={() => app.setActiveTool({ type: "frame" })}
          icon={frameToolIcon}
          shortcut={KEYS.F.toLocaleUpperCase()}
          data-testid="toolbar-frame"
          selected={frameToolSelected}
          disabled={isToolButtonDisabled(app, "frame")}
        >
          {t("toolBar.frame")}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          onSelect={() => app.setActiveTool({ type: "embeddable" })}
          icon={EmbedIcon}
          data-testid="toolbar-embeddable"
          selected={embeddableToolSelected}
          disabled={isToolButtonDisabled(app, "embeddable")}
        >
          {t("toolBar.embeddable")}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          onSelect={() => app.setActiveTool({ type: "autoshape" })}
          icon={drawShapeToolIcon}
          shortcut={getToolShortcut("autoshape")}
          data-testid="toolbar-autoshape"
          selected={drawShapeToolSelected}
          disabled={isToolButtonDisabled(app, "autoshape")}
        >
          {t("toolBar.autoshape")}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          onSelect={() => app.setActiveTool({ type: "laser" })}
          icon={laserPointerToolIcon}
          data-testid="toolbar-laser"
          selected={laserToolSelected}
          shortcut={KEYS.K.toLocaleUpperCase()}
          disabled={isToolButtonDisabled(app, "laser")}
        >
          {t("toolBar.laser")}
        </DropdownMenu.Item>
        <DropdownMenu.Item
          onSelect={() => app.setActiveTool({ type: "bucketfill" })}
          icon={bucketFillIcon}
          data-testid="toolbar-bucketfill"
          selected={bucketFillToolSelected}
          shortcut={KEYS.B.toLocaleUpperCase()}
          disabled={isToolButtonDisabled(app, "bucketfill")}
        >
          {t("toolBar.bucketfill")}
        </DropdownMenu.Item>
        {isFullStylesPanel && (
          <DropdownMenu.Item
            onSelect={() => app.setActiveTool({ type: "lasso" })}
            icon={LassoIcon}
            data-testid="toolbar-lasso"
            selected={lassoToolSelected}
            disabled={isToolButtonDisabled(app, "lasso")}
          >
            {t("toolBar.lasso")}
          </DropdownMenu.Item>
        )}
        <div style={{ margin: "6px 0", fontSize: 14, fontWeight: 600 }}>
          Generate
        </div>
        {app.props.aiEnabled !== false && <TTDDialogTriggerTunnel.Out />}
        <DropdownMenu.Item
          onSelect={() => app.setOpenDialog({ name: "ttd", tab: "mermaid" })}
          icon={mermaidLogoIcon}
          data-testid="toolbar-embeddable"
        >
          {t("toolBar.mermaidToExcalidraw")}
        </DropdownMenu.Item>
        {app.props.aiEnabled !== false && app.plugins.diagramToCode && (
          <DropdownMenu.Item
            onSelect={() => app.onMagicframeToolSelect()}
            icon={MagicIcon}
            data-testid="toolbar-magicframe"
            badge={<DropdownMenu.Item.Badge>AI</DropdownMenu.Item.Badge>}
            disabled={isToolButtonDisabled(app, "magicframe")}
          >
            {t("toolBar.magicframe")}
          </DropdownMenu.Item>
        )}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

// --- AI Builder (Lesson 1): cloud VS Code toolbar button ---------------------
// Places a cloud-hosted code-server (VS Code) onto the canvas as an
// "embeddable" element. The element records only that it IS a VS Code embed
// (customData.kind + a placeholder link) — the live iframe URL is fetched
// from the app backend (/api/sandbox) at render time, because OpenLabs
// preview links expire after ~1h. See excalidraw-app/components/VsCodeEmbed.

const VS_CODE_PLACEHOLDER_LINK = "https://vscode.local/";
const VS_CODE_DEFAULT_WIDTH = 960;
const VS_CODE_DEFAULT_HEIGHT = 560;

const VsCodeIcon = (
  <svg viewBox="0 0 24 24" width={20} height={20} aria-hidden="true">
    <path
      fill="#007ACC"
      d="M23.15 2.587 18.21.21a1.494 1.494 0 0 0-1.705.29l-9.46 8.63-4.12-3.128a.999.999 0 0 0-1.276.057L.327 7.261A1 1 0 0 0 .325 8.74L3.899 12 .325 15.26a1 1 0 0 0 .002 1.479L1.65 17.94a.999.999 0 0 0 1.276.057l4.12-3.128 9.46 8.63a1.492 1.492 0 0 0 1.704.29l4.942-2.377A1.5 1.5 0 0 0 24 19.89V4.11a1.5 1.5 0 0 0-.85-1.523zM17.5 8.385v7.27L12 12l5.5-3.615z"
    />
  </svg>
);

const insertVsCodeElement = (app: AppClassProperties) => {
  const { x: centerSceneX, y: centerSceneY } = viewportCoordsToSceneCoords(
    { clientX: app.state.width / 2, clientY: app.state.height / 2 },
    app.state,
  );

  // build the element fully-formed (customData + editor size + placeholder
  // link) so no post-insert mutation is needed — the element data records
  // only "this is a VS Code element", never the live (expiring) URL
  const element = newEmbeddableElement({
    type: "embeddable",
    x: centerSceneX - VS_CODE_DEFAULT_WIDTH / 2,
    y: centerSceneY - VS_CODE_DEFAULT_HEIGHT / 2,
    strokeColor: "transparent",
    backgroundColor: "transparent",
    width: VS_CODE_DEFAULT_WIDTH,
    height: VS_CODE_DEFAULT_HEIGHT,
    link: VS_CODE_PLACEHOLDER_LINK,
    customData: { kind: "vscode" },
  });

  // `insertNewElement` is public on the App class (same call
  // `insertEmbeddableElement` uses internally), it just isn't part of the
  // exported AppClassProperties interface yet
  (
    app as unknown as {
      insertNewElement: (element: ReturnType<typeof newEmbeddableElement>) => void;
    }
  ).insertNewElement(element);

  // select the element and make the embeddable interactive right away, so
  // the editor is usable without an extra click
  app.setAppState({
    selectedElementIds: { [element.id]: true },
    activeEmbeddable: { element, state: "active" },
  });
};

const VsCodeToolButton = ({ app }: { app: AppClassProperties }) => (
  <IconButton
    type="button"
    icon={VsCodeIcon}
    title="VS Code — 在画布上放置云端 VS Code 编辑器"
    aria-label="VS Code"
    data-testid="toolbar-vscode"
    onClick={() => insertVsCodeElement(app)}
  />
);

/** the main (desktop/tablet) toolbar island */
export const Toolbar = ({
  app,
  appState,
  setAppState,
  UIOptions,
  onPenModeToggle,
  onLockToggle,
  heading,
  foldedCount = 0,
}: {
  app: AppClassProperties;
  appState: UIAppState;
  setAppState: React.Component<any, AppState>["setState"];
  UIOptions: AppProps["UIOptions"];
  onPenModeToggle: AppClassProperties["togglePenMode"];
  onLockToggle: () => void;
  heading: React.ReactNode;
  /**
   * how many tools (in `TOOLBAR_FOLD_ORDER`) didn't fit the toolbar's column
   * and render in the extra-tools dropdown instead (see `useToolbarFolding`)
   */
  foldedCount?: number;
}) => {
  const editorInterface = useEditorInterface();
  const isCompactStylesPanel = useStylesPanelMode() === "compact";

  const activeTool = appState.activeTool;
  const toolProps = { app, activeTool };

  const folded = new Set<FoldableToolType>(
    TOOLBAR_FOLD_ORDER.slice(0, foldedCount),
  );
  // in toolbar order
  const foldedTools = [...TOOLBAR_FOLD_ORDER]
    .reverse()
    .filter((type) => folded.has(type));
  const shows = (type: FoldableToolType) => !folded.has(type);

  return (
    <Island
      padding={1}
      className={clsx("App-toolbar", {
        "zen-mode": appState.zenModeEnabled,
        "App-toolbar--compact": isCompactStylesPanel,
      })}
      data-viewport-ui="top"
    >
      <HintViewer
        appState={appState}
        isMobile={editorInterface.formFactor === "phone"}
        editorInterface={editorInterface}
        app={app}
      />
      {heading}
      <Stack.Row gap={isCompactStylesPanel ? 0.5 : 1}>
        {/* in compact UI the pen mode button is rendered as a separate
            floating button below the compact actions menu */}
        {!isCompactStylesPanel && (
          <PenModeButton
            checked={appState.penMode}
            onChange={() => onPenModeToggle(null)}
            title={t("toolBar.penMode")}
            penDetected={appState.penDetected}
          />
        )}
        {app.props.activeTool == null && (
          <>
            <LockButton
              checked={appState.activeTool.locked}
              onChange={onLockToggle}
              title={t("toolBar.lock")}
              // the active tool — including its lock state — is host-controlled
              disabled={app.props.activeTool != null}
            />

            <div
              className="App-toolbar__divider"
              style={{ marginRight: "0.25rem" }}
            />
          </>
        )}

        <HandToolButton {...toolProps} hideKeyBinding />
        {isCompactStylesPanel ? (
          <SelectionToolPopover {...toolProps} setAppState={setAppState} />
        ) : appState.preferredSelectionTool.type === "lasso" ? (
          <LassoToolButton {...toolProps} />
        ) : (
          <SelectionToolButton {...toolProps} />
        )}
        {shows("rectangle") && <RectangleToolButton {...toolProps} />}
        {shows("diamond") && <DiamondToolButton {...toolProps} />}
        {shows("ellipse") && <EllipseToolButton {...toolProps} />}
        {shows("arrow") && <ArrowToolButton {...toolProps} />}
        {shows("line") && <LineToolButton {...toolProps} />}
        {shows("freedraw") &&
          (isCompactStylesPanel ? (
            <FreedrawToolPopover {...toolProps} />
          ) : (
            <FreedrawToolButton {...toolProps} />
          ))}
        {shows("text") && <TextToolButton {...toolProps} />}
        {shows("stickynote") && <StickyNoteToolButton {...toolProps} />}
        {shows("eraser") && <EraserToolButton {...toolProps} />}

        {/* AI Builder (Lesson 1): cloud VS Code */}
        <VsCodeToolButton app={app} />

        <div
          className="App-toolbar__divider"
          style={{ marginLeft: "0.25rem" }}
        />

        <ExtraToolsDropdown
          app={app}
          activeTool={activeTool}
          setAppState={setAppState}
          UIOptions={UIOptions}
          foldedTools={foldedTools}
        />
      </Stack.Row>
    </Island>
  );
};
