/**
 * Shared types for Loki Desktop IPC bridge.
 *
 * The desktop preload (`desktop/src/preload/index.ts`) exposes
 * `window.fleetRunner`; both `FleetRunnerAutoMint` and `useDesktopConnection`
 * read from it. Centralizing the declaration here avoids the conflicting
 * `Window` augmentations the two components would otherwise produce.
 *
 * Every property is optional — older shipped builds of the desktop app may
 * be missing newer methods. Callers must defensively check before invoking.
 */
import type { InstallFormat } from "@/lib/machines/app-update";

export type PollerState = "idle" | "connecting" | "connected" | "error";

export type PollerStatus = {
  state: PollerState;
  baseUrl: string;
  lastPollAt: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
  tokenPrefix: string | null;
  commandsHandled: number;
  commandsRejected: number;
};

/** Result of the v0.6.0 `getInstalledCLIs` IPC scan. */
export type InstalledCLIs = {
  agents: Record<string, boolean>;
};

/** Single entry returned by the v0.6.0 `getLocalDevProjects` IPC walker. */
export type LocalDevProject = {
  name: string;
  path: string;
  mtimeMs: number;
  remoteUrl: string | null;
};

export type FleetRunnerBridge = {
  saveToken: (token: string) => Promise<{ ok: boolean; error?: string }>;
  saveMachineKey?: (machineId: string, machineKey: string) => Promise<void>;
  loadToken: () => Promise<string | null>;
  clearToken: () => Promise<{ ok: boolean; error?: string }>;
  /** Ask the browser for a yes, then open the signed-in page here. v0.8.99+. */
  connectInBrowser: () => Promise<{ ok: true } | { ok: false; error: string }>;
  getConfigDir: () => Promise<string>;
  getPollerStatus: () => Promise<PollerStatus>;
  onPollerStatus: (cb: (status: PollerStatus) => void) => () => void;
  /** Local prerequisite scan — true if the named binary is on the user's PATH.
   *  Added in Loki Desktop v0.6.0; older builds won't expose this method. */
  getInstalledCLIs: () => Promise<InstalledCLIs>;
  /** Cursor-style "recent local projects" — walks the user's dev folder
   *  roots (default ~/dev, ~/code, ~/Code, ~/Projects) for git repos and
   *  returns them sorted by recency. Used by the web app to surface
   *  an "Import these N local repos" CTA on /control. v0.6.0+. */
  getLocalDevProjects: () => Promise<{ projects: LocalDevProject[] }>;
  /** Capture a snapshot of an agent terminal's owned PTY buffer right now. Returns
   *  the screen content as plain text (ANSI stripped). v0.7.2+. */
  peekTab: (tab: string) => Promise<{ ok: true; content: string } | { ok: false; error: string }>;
  /** Reload the cloud web shell. Only the offline page uses this. v0.7.4+. */
  reloadWebShell: () => Promise<boolean>;
  /** Auto-update state — null until electron-updater detects something.
   *  Used by the UpdateBanner on /control to surface a "newer version
   *  available" banner with the exact upgrade path. v0.7.5+. */
  getUpdateState: () => Promise<UpdateState | null>;
  onUpdateState: (cb: (state: UpdateState | null) => void) => () => void;
  /** Install the downloaded update and open again; false when it did not. v0.7.5+. */
  quitAndInstall: () => Promise<boolean>;
  /** Open a window — a workbench pane of Loki's own, or the project's site —
   *  beside this one or on the other display. The web shell cannot
   *  `window.open` inside Loki Desktop (every new window goes to the default
   *  browser), so this is the only way a second window exists there. The
   *  main process places it from the real display list and brings an open
   *  one forward instead of opening it twice. v0.8.63+. */
  openWorkbenchWindow: (
    url: string,
    placement: "beside" | "other-screen",
  ) => Promise<{ ok: true; displays: number } | { ok: false; error?: string }>;
  /** Native Electron 43 WebContentsView multi-tab browser inside Loki Desktop. */
  browserTabs: DesktopBrowserTabsBridge;
  /** Persistent per-domain permission vault for agent browser access. */
  browserPermissions: DesktopBrowserPermissionsBridge;
  /** Auto-detected local dev servers (localhost:3000, :5173, etc.). */
  scanLocalDevPorts: () => Promise<DesktopLocalDevPort[]>;
  /** Read-only local git diff & file browser for right-pane Diff/Files tabs. */
  localWorkspace: DesktopLocalWorkspaceBridge;
  /** Native keyboard shortcuts forwarded from Electron main process. */
  onDesktopCommand: (cb: (command: DesktopCommand) => void) => () => void;
};

export type DomainPermission = "allow" | "read-only" | "ask" | "block";

export type DesktopCommand =
  | "new-tab"
  | "close-tab"
  | "focus-omnibox"
  | "toggle-browser-pane"
  | "toggle-terminal-tab"
  | "toggle-chat-dock";

export type DesktopLocalDevPort = {
  port: number;
  url: string;
  label: string;
};

export type DesktopBrowserTabInfo = {
  id: string;
  url: string;
  title: string;
  favicon: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  domain: string;
  permission: DomainPermission;
  consoleErrorCount: number;
  agentActive: boolean;
};

export type DesktopBrowserTabsSnapshot = {
  tabs: DesktopBrowserTabInfo[];
  activeId: string | null;
};

export type DesktopElementPickResult = {
  url: string;
  title: string;
  selector: string;
  tag: string;
  text: string;
  rect: { x: number; y: number; width: number; height: number };
  consoleErrors: string[];
  screenshotDataUrl?: string;
};

export type DesktopBrowserTabsBridge = {
  list: () => Promise<DesktopBrowserTabsSnapshot>;
  create: (url: string, activate?: boolean) => Promise<DesktopBrowserTabInfo | null>;
  activate: (id: string | null) => Promise<boolean>;
  close: (id: string) => Promise<boolean>;
  navigate: (id: string, url: string) => Promise<boolean>;
  goBack: (id: string) => Promise<boolean>;
  goForward: (id: string) => Promise<boolean>;
  reload: (id: string) => Promise<boolean>;
  toggleDevTools: (id: string) => Promise<boolean>;
  setBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<boolean>;
  setVisible: (visible: boolean) => Promise<boolean>;
  pickElement: (id: string) => Promise<DesktopElementPickResult | null>;
  inspect: (id: string) => Promise<unknown>;
  onChanged: (cb: (snapshot: DesktopBrowserTabsSnapshot) => void) => () => void;
};

export type DesktopBrowserPermissionsBridge = {
  get: (
    urlOrHost: string,
  ) => Promise<{ domain: string; permission: DomainPermission; source: "saved" | "default" }>;
  set: (
    urlOrHost: string,
    permission: DomainPermission,
  ) => Promise<{ domain: string; permission: DomainPermission; updatedAt: string }>;
  list: () => Promise<Array<{ domain: string; permission: DomainPermission; updatedAt: string }>>;
};

export type DesktopLocalGitDiff = {
  ok: boolean;
  repoPath: string;
  branch: string;
  statusLines: string[];
  diffStat: string;
  diff: string;
  truncated: boolean;
  error?: string;
};

export type DesktopLocalFileEntry = {
  name: string;
  path: string;
  kind: "file" | "dir";
};

export type DesktopLocalFilesList = {
  ok: boolean;
  repoPath: string;
  dir: string;
  entries: DesktopLocalFileEntry[];
  error?: string;
};

export type DesktopLocalFileRead = {
  ok: boolean;
  path: string;
  content: string;
  truncated: boolean;
  error?: string;
};

export type DesktopLocalWorkspaceBridge = {
  gitDiff: (repoPath: string) => Promise<DesktopLocalGitDiff>;
  listFiles: (repoPath: string, relDir?: string) => Promise<DesktopLocalFilesList>;
  readFile: (repoPath: string, relPath: string) => Promise<DesktopLocalFileRead>;
};

/** Result of the v0.7.5 update-state IPC. */
export type UpdateState = {
  phase?: "available" | "downloaded";
  newVersion?: string;
  currentVersion?: string;
  downloadedFile?: string | null;
  installFormat?: InstallFormat;
  /** This version installs it itself (0.8.99+). */
  canInstall?: boolean;
  error?: string;
};

/** Canonical bridge type exposed by Loki Desktop (`window.lokiDesktop`). */
export type LokiDesktopBridge = FleetRunnerBridge & {
  getMachineIdentity: () => Promise<{ machineId: string; hostname: string }>;
  /** True when this install already has the key pairing issued. */
  machinePaired?: () => Promise<boolean>;
};

/** Read the Loki Desktop preload bridge (supports both canonical and legacy aliases). */
export function getLokiDesktop(): Partial<LokiDesktopBridge> | undefined {
  if (typeof window === "undefined") return undefined;
  return window.lokiDesktop ?? window.fleetRunner;
}

declare global {
  interface Window {
    lokiDesktop?: Partial<LokiDesktopBridge>;
    /** @deprecated Compatibility alias for older Loki Desktop builds. */
    fleetRunner?: Partial<FleetRunnerBridge>;
  }
}

export {};
