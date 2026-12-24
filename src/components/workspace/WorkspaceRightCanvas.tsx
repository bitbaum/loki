"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Code2,
  Crosshair,
  ExternalLink,
  FileCode2,
  FolderKanban,
  GitCompareArrows,
  Globe,
  MessageSquarePlus,
  Plus,
  RotateCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SquareTerminal,
  X,
} from "lucide-react";
import type {
  DesktopBrowserTabInfo,
  DesktopElementPickResult,
  DesktopLocalDevPort,
  DomainPermission,
} from "@/components/desktop/types";
import { ScreenPane } from "@/components/screen/ScreenPane";
import { DiffTabPane, FilesTabPane } from "./WorkspaceLocalPanes";
import type { FixTarget } from "@/lib/browser-fix";
import { LOKI_SCREENS } from "@/config/screen-registry";
import { LOKI_PREFILL_EVENT } from "@/lib/client-events";
import { postJson } from "@/lib/api/fetch";
import { deviceTimeZone } from "@/lib/device-time-zone";

type WorkspaceTab =
  | { id: string; kind: "new-tab"; title: string }
  | { id: string; kind: "browser-native"; desktopTabId: string; title: string; url: string }
  | { id: string; kind: "browser-cloud"; title: string }
  | { id: string; kind: "terminal"; title: string }
  | { id: string; kind: "diff"; title: string }
  | { id: string; kind: "files"; title: string }
  | { id: string; kind: "side-chat"; title: string };

const PERMISSION_LABELS: Record<DomainPermission, string> = {
  allow: "Agent allowed",
  "read-only": "Agent read-only",
  ask: "Ask before acting",
  block: "Agent blocked",
};

function looksLikeUrl(raw: string): boolean {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return false;
  return (
    /^https?:\/\//i.test(s) ||
    /^localhost(:\d+)?(\/|$)/i.test(s) ||
    /^127\.0\.0\.1(:\d+)?(\/|$)/.test(s) ||
    /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)
  );
}

/**
 * Unified Multi-Tab Right Canvas for Loki Desktop & Loki Web.
 *
 * - In Loki Desktop (Electron 43): mounts real 60 fps `WebContentsView` browser
 *   tabs synced to the viewport box via ResizeObserver, with persistent logins,
 *   per-domain permission shields, DevTools, auto-detected localhost servers,
 *   and Click-to-Fix element capture.
 * - In Loki Web (Browser): keeps the exact same tabbed canvas, using Loki's
 *   Cloud Browser / Computer Screen / Own Browser (`ScreenPane`) inside browser tabs.
 */
export function WorkspaceRightCanvas({
  terminalSlot,
  fix,
  overlayPaused = false,
  onClose,
  initialMode = "new-tab",
  onElementPicked,
}: {
  /** Optional rendered terminal mirror slot (passed from TerminalWideShell so /loki stays xterm-free). */
  terminalSlot?: ReactNode;
  fix?: FixTarget;
  /** Hide native WebContentsView while Command Palette or dialogs are open. */
  overlayPaused?: boolean;
  onClose?: () => void;
  initialMode?: "new-tab" | "browser" | "terminal";
  onElementPicked?: (pick: DesktopElementPickResult) => void;
}) {
  const router = useRouter();
  const hasNativeTabs = typeof window !== "undefined" && Boolean(window.fleetRunner?.browserTabs);
  const terminalEnabled = Boolean(terminalSlot);

  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => {
    if (initialMode === "terminal" && terminalEnabled) {
      return [{ id: "term-1", kind: "terminal", title: "Terminal" }];
    }
    if (initialMode === "browser" && !hasNativeTabs) {
      return [{ id: "cloud-browser", kind: "browser-cloud", title: "Browser" }];
    }
    return [{ id: "new-1", kind: "new-tab", title: "New tab" }];
  });
  const [activeId, setActiveId] = useState<string>(() => tabs[0]?.id ?? "new-1");
  const [desktopTabs, setDesktopTabs] = useState<DesktopBrowserTabInfo[]>([]);
  const [localPorts, setLocalPorts] = useState<DesktopLocalDevPort[]>([]);
  const [omnibox, setOmnibox] = useState("");
  const [permMenuOpen, setPermMenuOpen] = useState(false);
  const [picking, setPicking] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const omniboxRef = useRef<HTMLInputElement>(null);
  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0] ?? null;
  const activeDesktopTab =
    activeTab?.kind === "browser-native"
      ? (desktopTabs.find((d) => d.id === activeTab.desktopTabId) ?? null)
      : null;

  useEffect(() => {
    const api = window.fleetRunner?.browserTabs;
    if (!api) return;
    let alive = true;
    void api.list().then((snap) => {
      if (alive && snap) setDesktopTabs(snap.tabs);
    });
    const unsub = api.onChanged((snap) => {
      setDesktopTabs(snap.tabs);
      setTabs((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.kind !== "browser-native") return t;
          const info = snap.tabs.find((d) => d.id === t.desktopTabId);
          if (!info) return t;
          if (t.title !== info.title || t.url !== info.url) {
            changed = true;
            return { ...t, title: info.title || info.domain || info.url, url: info.url };
          }
          return t;
        });
        const known = new Set(
          next.filter((t) => t.kind === "browser-native").map((t) => t.desktopTabId),
        );
        for (const info of snap.tabs) {
          if (!known.has(info.id)) {
            changed = true;
            next.push({
              id: `dt-${info.id}`,
              kind: "browser-native",
              desktopTabId: info.id,
              title: info.title || info.domain || info.url,
              url: info.url,
            });
          }
        }
        return changed ? next : prev;
      });
    });

    const scan = window.fleetRunner?.scanLocalDevPorts;
    if (scan) {
      void scan().then((ports) => {
        if (alive && Array.isArray(ports)) setLocalPorts(ports);
      });
    }
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    const api = window.fleetRunner?.browserTabs;
    if (!api) return;
    const isNativeBrowser = activeTab?.kind === "browser-native";
    const showNative = isNativeBrowser && !overlayPaused && !permMenuOpen;

    if (!isNativeBrowser) {
      void api.setVisible(false);
      return;
    }

    void api.activate(activeTab.desktopTabId);
    const pushBounds = () => {
      const el = viewportRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      void api.setBounds({ x: r.left, y: r.top, width: r.width, height: r.height });
      void api.setVisible(showNative && r.width >= 40 && r.height >= 40);
    };

    pushBounds();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(pushBounds) : null;
    if (ro && viewportRef.current) ro.observe(viewportRef.current);
    window.addEventListener("resize", pushBounds);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", pushBounds);
      void api.setVisible(false);
    };
  }, [activeTab, overlayPaused, permMenuOpen]);

  useEffect(() => () => void window.fleetRunner?.browserTabs?.setVisible(false), []);

  const openNewTab = useCallback(() => {
    const id = `new-${Date.now()}`;
    setTabs((prev) => [...prev, { id, kind: "new-tab", title: "New tab" }]);
    setActiveId(id);
    setTimeout(() => omniboxRef.current?.focus(), 20);
  }, []);

  const openUrlTab = useCallback(async (url: string) => {
    const api = window.fleetRunner?.browserTabs;
    if (api) {
      const created = await api.create(url, true);
      if (created) {
        const tabId = `dt-${created.id}`;
        setTabs((prev) => {
          const withoutBlank = prev.length === 1 && prev[0]?.kind === "new-tab" ? [] : prev;
          if (withoutBlank.some((t) => t.id === tabId)) return withoutBlank;
          return [
            ...withoutBlank,
            {
              id: tabId,
              kind: "browser-native",
              desktopTabId: created.id,
              title: created.title || created.domain || created.url,
              url: created.url,
            },
          ];
        });
        setActiveId(tabId);
        return;
      }
    }
    setTabs((prev) => {
      if (prev.some((t) => t.kind === "browser-cloud")) return prev;
      return [...prev, { id: "cloud-browser", kind: "browser-cloud", title: "Browser" }];
    });
    setActiveId("cloud-browser");
  }, []);

  const openKindTab = useCallback(
    (kind: "terminal" | "side-chat" | "browser-cloud" | "diff" | "files") => {
      const existing = tabs.find((t) => t.kind === kind);
      if (existing) {
        setActiveId(existing.id);
        return;
      }
      const id = `${kind}-${Date.now()}`;
      const title =
        kind === "terminal"
          ? "Terminal"
          : kind === "side-chat"
            ? "Side chat"
            : kind === "diff"
              ? "Diff"
              : kind === "files"
                ? "Files"
                : "Browser";
      setTabs((prev) => [...prev, { id, kind, title }]);
      setActiveId(id);
    },
    [tabs],
  );

  const closeTab = useCallback(
    (tab: WorkspaceTab) => {
      if (tab.kind === "browser-native") {
        void window.fleetRunner?.browserTabs?.close(tab.desktopTabId);
      }
      setTabs((prev) => {
        const next = prev.filter((t) => t.id !== tab.id);
        if (next.length === 0) {
          const fresh: WorkspaceTab = {
            id: `new-${Date.now()}`,
            kind: "new-tab",
            title: "New tab",
          };
          setActiveId(fresh.id);
          return [fresh];
        }
        if (activeId === tab.id) setActiveId(next[next.length - 1]!.id);
        return next;
      });
    },
    [activeId],
  );

  useEffect(() => {
    const sub = window.fleetRunner?.onDesktopCommand;
    if (!sub) return;
    return sub((cmd) => {
      if (cmd === "new-tab") openNewTab();
      else if (cmd === "close-tab" && activeTab) closeTab(activeTab);
      else if (cmd === "focus-omnibox") {
        if (activeTab?.kind === "new-tab") omniboxRef.current?.focus();
        else openNewTab();
      } else if (cmd === "toggle-terminal-tab" && terminalEnabled) {
        openKindTab("terminal");
      }
    });
  }, [activeTab, closeTab, openKindTab, openNewTab, terminalEnabled]);

  const handlePickElement = async () => {
    if (!activeDesktopTab || picking) return;
    const api = window.fleetRunner?.browserTabs;
    if (!api) return;
    setPicking(true);
    try {
      const picked = await api.pickElement(activeDesktopTab.id);
      if (!picked) return;
      if (onElementPicked) return onElementPicked(picked);
      const prompt = [
        `Fix this element on ${picked.url}:`,
        `Selector: ${picked.selector} (<${picked.tag}>${picked.text ? ` "${picked.text}"` : ""})`,
        picked.consoleErrors.length > 0
          ? `Console errors:\n- ${picked.consoleErrors.slice(-3).join("\n- ")}`
          : null,
      ]
        .filter(Boolean)
        .join("\n");
      if (fix) await fix.send(prompt);
      else window.dispatchEvent(new CustomEvent(LOKI_PREFILL_EVENT, { detail: { text: prompt } }));
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-page text-text-primary">
      <div className="flex items-center gap-1 border-b border-border-subtle px-2 py-1.5">
        <div
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Workspace tabs"
        >
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab?.id;
            const dInfo =
              tab.kind === "browser-native"
                ? desktopTabs.find((d) => d.id === tab.desktopTabId)
                : null;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveId(tab.id)}
                className={`group flex max-w-44 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition ${
                  isActive
                    ? "bg-surface-raised text-text-primary shadow-xs"
                    : "text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
                }`}
              >
                {tab.kind === "terminal" ? (
                  <SquareTerminal className="h-3.5 w-3.5 shrink-0 opacity-75" />
                ) : tab.kind === "side-chat" ? (
                  <MessageSquarePlus className="h-3.5 w-3.5 shrink-0 opacity-75" />
                ) : tab.kind === "diff" ? (
                  <GitCompareArrows className="h-3.5 w-3.5 shrink-0 opacity-75" />
                ) : tab.kind === "files" ? (
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-75" />
                ) : (
                  <Globe className="h-3.5 w-3.5 shrink-0 opacity-75" />
                )}
                <span className="truncate">{tab.title}</span>
                {dInfo?.agentActive && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent-primary"
                    title="Agent active in this tab"
                  />
                )}
                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab);
                  }}
                  className="ms-0.5 rounded p-0.5 opacity-0 transition hover:bg-surface-overlay group-hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={openNewTab}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
            title="New tab (Ctrl+T)"
            aria-label="New tab"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {activeDesktopTab && window.fleetRunner?.openWorkbenchWindow && (
          <button
            type="button"
            onClick={() =>
              void window.fleetRunner?.openWorkbenchWindow?.(activeDesktopTab.url, "other-screen")
            }
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
            title="Pop out to another monitor"
            aria-label="Pop out tab"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
            title="Hide right pane"
            aria-label="Hide right pane"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {activeTab?.kind === "new-tab" && (
        <WorkspaceNewTabView
          omnibox={omnibox}
          setOmnibox={setOmnibox}
          omniboxRef={omniboxRef}
          localPorts={localPorts}
          hasNativeTabs={hasNativeTabs}
          terminalEnabled={terminalEnabled}
          onOpenUrl={(url) => void openUrlTab(url)}
          onOpenKind={openKindTab}
          onNavigate={(href) => router.push(href)}
        />
      )}

      {activeTab?.kind === "browser-native" && activeDesktopTab && (
        <div className="flex min-h-0 flex-1 flex-col">
          <NativeBrowserToolbar
            key={`${activeDesktopTab.id}:${activeDesktopTab.url}`}
            tab={activeDesktopTab}
            permMenuOpen={permMenuOpen}
            setPermMenuOpen={setPermMenuOpen}
            picking={picking}
            onPickElement={() => void handlePickElement()}
          />
          <div
            ref={viewportRef}
            className="relative flex min-h-0 flex-1 items-center justify-center bg-surface-base text-xs text-text-tertiary"
          >
            {overlayPaused || permMenuOpen ? "Browser paused while menu is open" : null}
          </div>
        </div>
      )}

      {activeTab?.kind === "browser-cloud" && (
        <div className="min-h-0 flex-1 p-2">
          <ScreenPane fix={fix} />
        </div>
      )}

      {activeTab?.kind === "terminal" && terminalSlot && (
        <div className="min-h-0 flex-1">{terminalSlot}</div>
      )}

      {activeTab?.kind === "diff" && <DiffTabPane fix={fix} />}

      {activeTab?.kind === "files" && <FilesTabPane />}

      {activeTab?.kind === "side-chat" && <SideChatPane />}
    </div>
  );
}

function WorkspaceNewTabView({
  omnibox,
  setOmnibox,
  omniboxRef,
  localPorts,
  hasNativeTabs,
  terminalEnabled,
  onOpenUrl,
  onOpenKind,
  onNavigate,
}: {
  omnibox: string;
  setOmnibox: (v: string) => void;
  omniboxRef: React.RefObject<HTMLInputElement | null>;
  localPorts: readonly DesktopLocalDevPort[];
  hasNativeTabs: boolean;
  terminalEnabled: boolean;
  onOpenUrl: (url: string) => void;
  onOpenKind: (kind: "terminal" | "side-chat" | "browser-cloud" | "diff" | "files") => void;
  onNavigate: (href: string) => void;
}) {
  const filteredScreens = omnibox.trim()
    ? LOKI_SCREENS.filter(
        (s) =>
          s.label.toLowerCase().includes(omnibox.toLowerCase()) ||
          s.whenToUse.toLowerCase().includes(omnibox.toLowerCase()) ||
          s.keywords.some((k) => k.includes(omnibox.toLowerCase())),
      )
    : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = omnibox.trim();
    if (!val) return;
    if (looksLikeUrl(val)) {
      setOmnibox("");
      onOpenUrl(val);
      return;
    }
    const matched = filteredScreens[0];
    if (matched) {
      setOmnibox("");
      onNavigate(matched.href);
      return;
    }
    setOmnibox("");
    onOpenUrl(val);
  };

  return (
    <div className="flex flex-1 flex-col justify-center overflow-y-auto px-6 py-8">
      <div className="mx-auto w-full max-w-md space-y-6">
        <form onSubmit={handleSubmit} className="relative">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-tertiary" />
          <input
            ref={omniboxRef}
            type="text"
            value={omnibox}
            onChange={(e) => setOmnibox(e.target.value)}
            placeholder="Search screens or enter a URL…"
            aria-label="Search screens or enter a URL"
            className="w-full rounded-xl border border-border-subtle bg-surface-raised py-2.5 pe-4 ps-10 text-sm text-text-primary placeholder:text-text-tertiary focus:border-accent-primary focus:outline-none"
          />
        </form>

        {filteredScreens.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-text-tertiary">Jump to screen</p>
            {filteredScreens.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onNavigate(s.href)}
                className="flex w-full flex-col rounded-lg border border-border-subtle bg-surface-raised/60 px-3 py-2 text-start hover:bg-surface-overlay"
              >
                <span className="text-sm font-medium text-text-primary">{s.label}</span>
                <span className="text-xs text-text-secondary">{s.whenToUse}</span>
              </button>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-medium text-text-tertiary">Open</p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onOpenKind("side-chat")}
              className="flex flex-col items-start gap-2 rounded-xl border border-border-subtle bg-surface-raised/70 p-3 text-start transition hover:border-border-default hover:bg-surface-overlay"
            >
              <MessageSquarePlus className="h-4 w-4 text-text-secondary" />
              <span className="text-xs font-medium">Side chat</span>
            </button>
            <button
              type="button"
              onClick={() => (terminalEnabled ? onOpenKind("terminal") : onNavigate("/terminal"))}
              className="flex flex-col items-start gap-2 rounded-xl border border-border-subtle bg-surface-raised/70 p-3 text-start transition hover:border-border-default hover:bg-surface-overlay"
            >
              <SquareTerminal className="h-4 w-4 text-text-secondary" />
              <span className="text-xs font-medium">Terminal</span>
            </button>
            <button
              type="button"
              onClick={() =>
                hasNativeTabs ? onOpenUrl("https://loki.orangecat.ch") : onOpenKind("browser-cloud")
              }
              className="flex flex-col items-start gap-2 rounded-xl border border-border-subtle bg-surface-raised/70 p-3 text-start transition hover:border-border-default hover:bg-surface-overlay"
            >
              <Globe className="h-4 w-4 text-text-secondary" />
              <span className="text-xs font-medium">Browser</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenKind("diff")}
              className="flex flex-col items-start gap-2 rounded-xl border border-border-subtle bg-surface-raised/70 p-3 text-start transition hover:border-border-default hover:bg-surface-overlay"
            >
              <GitCompareArrows className="h-4 w-4 text-text-secondary" />
              <span className="text-xs font-medium">Diff</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenKind("files")}
              className="flex flex-col items-start gap-2 rounded-xl border border-border-subtle bg-surface-raised/70 p-3 text-start transition hover:border-border-default hover:bg-surface-overlay"
            >
              <FileCode2 className="h-4 w-4 text-text-secondary" />
              <span className="text-xs font-medium">Files</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate("/projects")}
              className="flex flex-col items-start gap-2 rounded-xl border border-border-subtle bg-surface-raised/70 p-3 text-start transition hover:border-border-default hover:bg-surface-overlay"
            >
              <FolderKanban className="h-4 w-4 text-text-secondary" />
              <span className="text-xs font-medium">Projects</span>
            </button>
          </div>
        </div>

        {localPorts.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-text-tertiary">Running on this computer</p>
            <div className="space-y-1.5">
              {localPorts.slice(0, 4).map((p) => (
                <button
                  key={p.port}
                  type="button"
                  onClick={() => onOpenUrl(p.url)}
                  className="flex w-full items-center justify-between rounded-lg border border-border-subtle bg-surface-raised/50 px-3 py-2 text-start text-xs hover:bg-surface-overlay"
                >
                  <span className="flex items-center gap-2 font-medium text-text-primary">
                    <Server className="h-3.5 w-3.5 text-accent-primary" />
                    localhost:{p.port}
                  </span>
                  <span className="text-text-tertiary">{p.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function NativeBrowserToolbar({
  tab,
  permMenuOpen,
  setPermMenuOpen,
  picking,
  onPickElement,
}: {
  tab: DesktopBrowserTabInfo;
  permMenuOpen: boolean;
  setPermMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  picking: boolean;
  onPickElement: () => void;
}) {
  const [address, setAddress] = useState(tab.url);

  const setPermission = async (perm: DomainPermission) => {
    await window.fleetRunner?.browserPermissions?.set(tab.url, perm);
    setPermMenuOpen(false);
  };

  return (
    <div className="relative flex items-center gap-1 border-b border-border-subtle px-2 py-1.5">
      <button
        type="button"
        disabled={!tab.canGoBack}
        onClick={() => void window.fleetRunner?.browserTabs?.goBack(tab.id)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-surface-overlay disabled:opacity-30"
        aria-label="Back"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={!tab.canGoForward}
        onClick={() => void window.fleetRunner?.browserTabs?.goForward(tab.id)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-surface-overlay disabled:opacity-30"
        aria-label="Forward"
      >
        <ArrowRight className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => void window.fleetRunner?.browserTabs?.reload(tab.id)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-surface-overlay"
        aria-label="Reload"
      >
        <RotateCw className={`h-3.5 w-3.5 ${tab.loading ? "animate-spin" : ""}`} />
      </button>

      <form
        className="min-w-0 flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          void window.fleetRunner?.browserTabs?.navigate(tab.id, address);
        }}
      >
        <input
          type="text"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          aria-label="Browser URL"
          className="w-full rounded-md border border-border-subtle bg-surface-raised px-2.5 py-1 text-xs text-text-primary focus:border-accent-primary focus:outline-none"
        />
      </form>

      <button
        type="button"
        onClick={() => setPermMenuOpen((v) => !v)}
        title={`${tab.domain}: ${PERMISSION_LABELS[tab.permission]}`}
        className="flex h-7 items-center gap-1 rounded-md border border-border-subtle px-2 text-xs text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
      >
        {tab.permission === "allow" ? (
          <ShieldCheck className="h-3.5 w-3.5 text-status-positive" />
        ) : tab.permission === "block" ? (
          <ShieldAlert className="h-3.5 w-3.5 text-status-negative" />
        ) : (
          <Shield className="h-3.5 w-3.5 text-status-warning" />
        )}
        <span className="hidden xl:inline">{tab.permission}</span>
      </button>

      <button
        type="button"
        onClick={onPickElement}
        disabled={picking}
        title="Click any element on this page to send it to the agent"
        className="flex h-7 items-center gap-1 rounded-md border border-border-subtle px-2 text-xs text-text-secondary hover:bg-surface-overlay hover:text-text-primary"
      >
        <Crosshair className="h-3.5 w-3.5 text-accent-primary" />
        <span className="hidden xl:inline">{picking ? "Click page…" : "Pick & Fix"}</span>
      </button>

      <button
        type="button"
        onClick={() => void window.fleetRunner?.browserTabs?.toggleDevTools(tab.id)}
        title="Toggle DevTools"
        aria-label="Toggle DevTools"
        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-surface-overlay"
      >
        <Code2 className="h-3.5 w-3.5" />
      </button>

      {permMenuOpen && (
        <div className="absolute end-2 top-full z-50 mt-1 w-56 rounded-xl border border-border-default bg-surface-raised p-2 shadow-xl">
          <p className="px-2 py-1 text-xs font-medium text-text-primary">{tab.domain}</p>
          <p className="px-2 pb-2 text-xs text-text-tertiary">
            Choose what AI agents can do on this domain:
          </p>
          {(["allow", "read-only", "ask", "block"] as const).map((perm) => (
            <button
              key={perm}
              type="button"
              onClick={() => void setPermission(perm)}
              className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-start text-xs hover:bg-surface-overlay ${
                tab.permission === perm
                  ? "font-semibold text-accent-primary"
                  : "text-text-secondary"
              }`}
            >
              <span>{PERMISSION_LABELS[perm]}</span>
              {tab.permission === perm && <span>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Lightweight Side Chat inside the right pane (inspired by Claude Desktop's
 * side-chat and Codex's Side chat tile) — ask quick questions without
 * polluting your primary coding thread.
 */
function SideChatPane() {
  const [turns, setTurns] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    setBusy(true);
    const next = [...turns, { role: "user" as const, text }];
    setTurns(next);
    try {
      const res = await postJson("/api/loki", {
        message: text,
        timeZone: deviceTimeZone(),
        history: next.slice(-8).map((t) => ({ role: t.role, content: t.text })),
        chatOnly: true,
      });
      const data = (await res.json().catch(() => ({}))) as {
        answer?: string;
        reply?: string;
        text?: string;
      };
      setTurns((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.answer || data.reply || data.text || "No response received.",
        },
      ]);
    } catch {
      setTurns((prev) => [
        ...prev,
        { role: "assistant", text: "Could not reach Loki right now. Try again in a moment." },
      ]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        {turns.length === 0 && (
          <p className="text-xs text-text-tertiary">
            Side chat — ask quick questions without cluttering your main thread.
          </p>
        )}
        {turns.map((t, i) => (
          <div
            key={i}
            className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
              t.role === "user"
                ? "ms-6 bg-accent-primary/15 text-text-primary"
                : "me-4 bg-surface-raised text-text-secondary"
            }`}
          >
            {t.text}
          </div>
        ))}
        {busy && <p className="text-xs text-text-tertiary">Thinking…</p>}
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-border-subtle p-2.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Quick side question…"
          className="min-w-0 flex-1 rounded-lg border border-border-subtle bg-surface-raised px-2.5 py-1.5 text-xs text-text-primary focus:border-accent-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="ui-btn-primary px-3 py-1.5 text-xs disabled:opacity-40"
        >
          Ask
        </button>
      </form>
    </div>
  );
}
