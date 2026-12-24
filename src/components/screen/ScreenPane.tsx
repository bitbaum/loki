"use client";

import { useCallback, useEffect, useState } from "react";
import { usePageKeys } from "./use-page-keys";
import { usePaneFit } from "./use-pane-fit";
import { OwnBrowserView, useOwnPage } from "./OwnBrowserView";
import { FIX_WHAT_MAX, fixRequest, type FixTarget } from "@/lib/browser-fix";
import Link from "next/link";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bot,
  Check,
  Copy,
  CornerDownLeft,
  Delete,
  ExternalLink,
  Globe,
  Hand,
  Loader2,
  RotateCw,
  X,
} from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { List, ListRow } from "@/components/ui/list-row";
import { RobotBrowser } from "@/components/inspection/RobotBrowser";
import { Segmented } from "@/components/ui/segmented";
import { useLocalStorageState } from "@/hooks/use-local-storage-state";
import { ComputerScreenPane } from "./ComputerScreenPane";
import {
  BROWSER_CLOSED_WORDS,
  browserNextStep,
  type BrowserControl,
  type BrowserLiveFrame,
  type PersonBrowserAction,
} from "@/lib/bot-browser-live-rules";

/** Where "Ask for access" goes: Loki's chat, with the request written for you. */
const ASK_ACCESS_HREF = `/loki?q=${encodeURIComponent(
  "I would like to use the browser in Loki. Can this account get access to Loki's cloud?",
)}`;

/** How many steps "What happened" keeps. */
const TIMELINE_MAX = 30;

type Live = Extract<BrowserLiveFrame, { state: "live" }>;
type Step = { key: string; by: BrowserControl; caption: string };

function useBrowserStream() {
  const [frame, setFrame] = useState<BrowserLiveFrame | null>(null);
  const [connected, setConnected] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  useEffect(() => {
    const es = new EventSource("/api/browser/live");
    es.addEventListener("ready", () => setConnected(true));
    es.addEventListener("frame", (e) => {
      const f = JSON.parse((e as MessageEvent<string>).data) as BrowserLiveFrame;
      setFrame(f);
      const last = f.state === "live" ? f.last : null;
      if (last) {
        const key = `${last.at}:${last.caption}`;
        setSteps((s) =>
          s[0]?.key === key
            ? s
            : [{ key, by: last.by, caption: last.caption }, ...s].slice(0, TIMELINE_MAX),
        );
      }
    });
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, []);
  return { frame, connected, steps };
}

/**
 * The screen of a bot's browser — Terminal's third view, beside Chat and
 * Terminal (TerminalViewSwitch). The browser is lib/bot-browser: the one Cat
 * Bot and Loki's agents drive. You watch it live and take over with a tap;
 * while you drive, the bot is refused; "Hand back" gives it the wheel again.
 *
 * Built like a browser: the address row on top, the page filling what is left
 * (drawn by RobotBrowser: its pointer glides to what the bot presses and the
 * view leans in so a desktop page reads on a phone), the wheel floating on the
 * page, your keys only while you drive. Every answer is the server's.
 */
/** Loki's own browser: the one Cat Bot and Loki's agents drive. */
function BotBrowserPane({ fix }: { fix?: FixTarget }) {
  const { frame, connected, steps } = useBrowserStream();
  const live: Live | null = frame?.state === "live" ? frame : null;
  const [address, setAddress] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The last address asked for: "Try again" and "Open it again" open it.
  const [lastUrl, setLastUrl] = useState<string | null>(null);
  const youDrive = live?.control === "person";

  const act = useCallback(
    async (action: PersonBrowserAction): Promise<boolean> => {
      setError(null);
      const res = await postJson("/api/browser/input", {
        ...(live ? { key: live.key } : {}),
        action,
      }).catch(() => null);
      const body = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res?.ok && body.ok) return true;
      setError(
        body?.error ??
          (res
            ? "The browser did not answer. Try again."
            : "Loki could not be reached. Check your connection and try again."),
      );
      return false;
    },
    [live],
  );

  async function open(url: string) {
    setBusy(true);
    setLastUrl(url);
    const ok = await act({ do: "open", url });
    setBusy(false);
    // What you typed stays when it did not open, so a typo is one fix away.
    if (ok) setAddress("");
  }

  function go(e: React.FormEvent) {
    e.preventDefault();
    const url = address.trim();
    if (url) void open(url);
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text) return;
    void act({ do: "type", text });
    setText("");
  }

  const stageRef = usePaneFit(act, live);
  const { ref: pageRef, onKeyDown, onPaste, onWheel } = usePageKeys(act, youDrive);
  const last = live?.last ?? null;
  // Google refuses automated browsers by design; say so instead of letting
  // its sign-in fail ("Couldn't sign you in", G, 8 Dec 2026). No evasion.
  const onGoogleSignIn = Boolean(live && /^https:\/\/accounts\.google\.com\//.test(live.url));
  // Opened by the person and used only by them: their browser, no agent in it.
  const agentUsed = live?.agentUsed ?? false;
  const caption = youDrive
    ? agentUsed
      ? "You have control. The agent is paused."
      : "Tap the page, then type: your keys go to the page."
    : last
      ? `${last.by === "bot" ? live?.bot : "You"}: ${last.caption}`
      : `${live?.bot ?? "The agent"} is driving`;

  const closedReason = !live && frame?.state === "closed" ? frame.reason : null;
  const canType = closedReason !== "private" && closedReason !== "unavailable";
  // One filled button on the screen: "Open" while typing is the way in, the
  // screen's own "Try again" / "Open it again" when that is.
  const openIsTheWayIn = !live && !error && (closedReason === null || closedReason === "none");

  return (
    <div className="ui-screen">
      {canType && (
        <form onSubmit={go} className="ui-screen-chrome">
          {live && (
            <span className="ui-screen-nav" role="group" aria-label="This page">
              <ChromeButton label="Back" onClick={() => void act({ do: "back" })}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </ChromeButton>
              <ChromeButton label="Forward" onClick={() => void act({ do: "forward" })}>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ChromeButton>
              <ChromeButton label="Reload" onClick={() => void act({ do: "reload" })}>
                <RotateCw className="h-4 w-4" aria-hidden="true" />
              </ChromeButton>
              <PageLinks url={live.url} />
            </span>
          )}
          <WhoDrives live={Boolean(live)} youDrive={youDrive} />
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder={
              live
                ? live.url.startsWith("chrome-error:")
                  ? "That page did not open. Type another address."
                  : live.url.replace(/^https?:\/\//, "")
                : "Type an address, like example.com"
            }
            aria-label="Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="ui-screen-address"
          />
          {/* The way in, as a button: Enter alone was the only way to open
            anything, and nothing on the screen said so. */}
          {(!live || address.trim()) && (
            <button
              type="submit"
              className={openIsTheWayIn ? "ui-screen-chrome-open" : "ui-screen-chrome-go"}
              disabled={busy || !address.trim()}
            >
              Open
            </button>
          )}
          {live && (
            <button
              type="button"
              className="ui-screen-chrome-btn"
              aria-label="Close the browser"
              title="Close the browser"
              onClick={() => void act({ do: "close" })}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </form>
      )}

      {live?.asking && !youDrive && (
        <div className="ui-callout-warning" role="alert">
          <span className="min-w-0 flex-1">
            <strong>{live.bot} needs you.</strong> {live.asking}
          </span>
          <button
            type="button"
            className="ui-btn-primary min-h-11 shrink-0"
            onClick={() => void act({ do: "takeover" })}
          >
            Take over
          </button>
        </div>
      )}

      <div className="ui-screen-stage" ref={stageRef}>
        {live ? (
          <div
            className="ui-screen-live"
            ref={pageRef}
            tabIndex={youDrive ? 0 : -1}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onWheel={onWheel}
            aria-label={youDrive ? "The page: your keys go to it" : undefined}
          >
            <RobotBrowser
              // The whole page, always: every part of it can be seen and
              // tapped. While the bot presses, the view leans in on the press.
              fit="width"
              live={!youDrive}
              frame={{
                url: live.url,
                image: `data:image/jpeg;base64,${live.image}`,
                width: live.width,
                height: live.height,
                action: last?.caption ?? "",
                ...(last?.target && last.by === "bot" ? { target: last.target } : {}),
              }}
              label={`${live.bot}'s browser on ${live.url}`}
              onTap={(p) => {
                pageRef.current?.focus({ preventScroll: true });
                void act({ do: "tap", ...p });
              }}
            />
            {(agentUsed || !youDrive) && (
              <button
                type="button"
                className={youDrive ? "ui-screen-wheel-you" : "ui-screen-wheel"}
                onClick={() => void act({ do: youDrive ? "handback" : "takeover" })}
              >
                {youDrive ? (
                  <>
                    <Bot className="h-4 w-4" aria-hidden="true" />
                    Hand back
                  </>
                ) : (
                  <>
                    <Hand className="h-4 w-4" aria-hidden="true" />
                    Take over
                  </>
                )}
              </button>
            )}
            <span className="ui-screen-caption" role="status">
              {caption}
            </span>
          </div>
        ) : (
          <ScreenIdle
            connected={connected && Boolean(frame)}
            reason={closedReason}
            peakMb={frame?.state === "closed" ? (frame.peakMb ?? null) : null}
            opening={busy ? lastUrl : null}
            error={error}
            lastUrl={lastUrl}
            onOpen={(url) => void open(url)}
          />
        )}
      </div>

      {live?.dialog && <p className="text-xs text-text-tertiary">{live.dialog}</p>}

      {live && fix && <FixThis url={live.url} fix={fix} />}

      {onGoogleSignIn && (
        <p className="text-sm text-status-warning" role="note">
          Google does not let automated browsers sign in. Use an email and password here, or sign in
          from the browser on your own computer.
        </p>
      )}

      {live?.picker && (
        <label className="flex flex-col gap-1 text-sm text-text-secondary">
          Choose an option
          <select
            className="ui-input min-h-11"
            value={live.picker.selected}
            onChange={(e) => void act({ do: "choose", n: live.picker!.n, value: e.target.value })}
          >
            {live.picker.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}

      {live && youDrive && (
        <div className="ui-screen-tools">
          <form onSubmit={send} className="flex gap-2">
            <input
              type="text"
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="Or type here (on a phone)"
              aria-label="Type into the page"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="ui-input min-h-11 min-w-0 flex-1"
            />
            <button type="submit" className="ui-btn-primary min-h-11 shrink-0" disabled={!text}>
              Type
            </button>
          </form>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Keys">
            <KeyButton label="Enter" onClick={() => void act({ do: "press", key: "Enter" })}>
              <CornerDownLeft className="h-4 w-4" aria-hidden="true" />
            </KeyButton>
            <KeyButton label="Delete" onClick={() => void act({ do: "press", key: "Backspace" })}>
              <Delete className="h-4 w-4" aria-hidden="true" />
            </KeyButton>
            <KeyButton label="Scroll up" onClick={() => void act({ do: "scroll", by: "up" })}>
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            </KeyButton>
            <KeyButton label="Scroll down" onClick={() => void act({ do: "scroll", by: "down" })}>
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </KeyButton>
          </div>
        </div>
      )}

      {error && live && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}

      {(live || steps.length > 0) && (
        <details className="ui-screen-steps">
          <summary>
            What happened
            {live?.mb ? (
              <span className="ui-screen-meta">The browser uses {live.mb} MB of memory</span>
            ) : null}
          </summary>
          <ol className="flex flex-col gap-1 pb-2">
            {steps.map((st) => (
              <li key={st.key} className="flex gap-2 text-text-secondary">
                <span className="w-12 shrink-0 text-xs text-text-tertiary">
                  {st.by === "bot" ? "Agent" : "You"}
                </span>
                <span className="min-w-0 truncate">{st.caption}</span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

/**
 * The screen with no page on it: one sentence that says where things stand,
 * and at most one button — the thing that gets a page open from here.
 */
function ScreenIdle({
  connected,
  reason,
  peakMb,
  opening,
  error,
  lastUrl,
  onOpen,
}: {
  connected: boolean;
  reason: keyof typeof BROWSER_CLOSED_WORDS | null;
  peakMb: number | null;
  opening: string | null;
  error: string | null;
  lastUrl: string | null;
  onOpen: (url: string) => void;
}) {
  if (opening) {
    return (
      <div className="ui-screen-center" role="status">
        <Loader2 className="ui-spinner h-5 w-5" aria-hidden="true" />
        <p className="text-sm text-text-secondary">
          Opening {opening.replace(/^https?:\/\//, "")}…
        </p>
      </div>
    );
  }
  if (!connected || !reason) {
    return <Connecting />;
  }
  // An open that failed says why, in the server's words, with the retry.
  const line = error ?? BROWSER_CLOSED_WORDS[reason];
  const step = error
    ? lastUrl && reason !== "private"
      ? ({ label: "Try again", kind: "retry" } as const)
      : null
    : browserNextStep(reason);
  const again = step && step.kind !== "ask-access" && lastUrl ? lastUrl : null;
  return (
    <div className="ui-screen-center">
      <Globe className="h-6 w-6 text-text-tertiary" aria-hidden="true" />
      <p className="max-w-sm text-sm text-text-secondary" role={error ? "alert" : "status"}>
        {line}
      </p>
      {!error && peakMb ? (
        <p className="text-xs text-text-tertiary">It used up to {peakMb} MB.</p>
      ) : null}
      {step?.kind === "ask-access" ? (
        <Link href={ASK_ACCESS_HREF} className="ui-btn-primary ui-screen-cta">
          {step.label}
        </Link>
      ) : again ? (
        <button
          type="button"
          className="ui-btn-primary ui-screen-cta"
          onClick={() => onOpen(again)}
        >
          {step!.label}
        </button>
      ) : step?.kind === "retry" ? (
        // Nothing was asked for yet (the browser cannot start, or all are in
        // use): trying again is looking again.
        <button
          type="button"
          className="ui-btn-primary ui-screen-cta"
          onClick={() => window.location.reload()}
        >
          {step.label}
        </button>
      ) : null}
    </div>
  );
}

/** Said after this long without an answer, and offered to try again after that. */
const SLOW_MS = 5_000;
const STUCK_MS = 15_000;

/** Connecting, with something that moves and an end: a bare "Connecting…" that
 *  never changed read as broken (R46). */
function Connecting() {
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    const slow = setTimeout(() => setWaited(SLOW_MS), SLOW_MS);
    const stuck = setTimeout(() => setWaited(STUCK_MS), STUCK_MS);
    return () => {
      clearTimeout(slow);
      clearTimeout(stuck);
    };
  }, []);
  return (
    <div className="ui-screen-center" role="status">
      <Loader2 className="ui-spinner h-5 w-5" aria-hidden="true" />
      <p className="text-sm text-text-secondary">
        {waited === 0
          ? "Connecting to the browser…"
          : waited < STUCK_MS
            ? "Still connecting. It usually takes a few seconds."
            : "Loki has not answered yet. Your connection may be slow, or Loki is restarting."}
      </p>
      {waited >= STUCK_MS && (
        <button
          type="button"
          className="ui-btn-primary ui-screen-cta"
          onClick={() => window.location.reload()}
        >
          Try again
        </button>
      )}
    </div>
  );
}

/** The dot beside the address, with what it means in words. */
function WhoDrives({ live, youDrive }: { live: boolean; youDrive: boolean }) {
  const words = !live
    ? "No page is open"
    : youDrive
      ? "You have control of this page"
      : "The agent has control of this page";
  return (
    <span
      role="img"
      aria-label={words}
      title={words}
      className={live ? (youDrive ? "ui-screen-dot-you" : "ui-screen-dot-agent") : "ui-screen-dot"}
    />
  );
}

/** The page's own address: copied, or opened in the person's own browser. */
function PageLinks({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  if (!/^https?:/.test(url)) return null;
  const copy = async () => {
    const ok = await navigator.clipboard.writeText(url).then(
      () => true,
      () => false,
    );
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2_000);
  };
  return (
    <>
      <ChromeButton label={copied ? "Link copied" : "Copy link"} onClick={() => void copy()}>
        {copied ? (
          <Check className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
      </ChromeButton>
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="ui-screen-chrome-btn"
        aria-label="Open in a new tab"
        title="Open in a new tab"
      >
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
      </a>
    </>
  );
}

function ChromeButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className="ui-screen-chrome-btn"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function KeyButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="ui-btn-secondary min-h-11 min-w-11"
    >
      {children}
    </button>
  );
}

/** The way in with no session open: one row, the plain shell's anatomy. */
export function BrowserEntryRow({
  onOpen,
  shown = false,
}: {
  onOpen: () => void;
  /** Already open beside the list: the row hides it. */
  shown?: boolean;
}) {
  return (
    <List aria-label="Browser" className="mt-2">
      <ListRow
        icon={Globe}
        title="Browser"
        secondary={shown ? "Open beside this list" : "Open any page, or watch your agents use it"}
        onClick={onOpen}
        label={shown ? "Hide the browser" : "Open the browser"}
        trailing={<span className="ui-term-resume-go">{shown ? "Hide" : "Open"}</span>}
      />
    </List>
  );
}

/**
 * "What's wrong on this page?" → the session's agent fixes it (lib/browser-fix).
 * One line under the page, so watching and asking for a fix are one place.
 */
function FixThis({ url, fix }: { url: string; fix: FixTarget }) {
  const [what, setWhat] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!what.trim()) return;
    setFailed(false);
    try {
      await fix.send(fixRequest(url, what));
      setSent(what.trim());
      setWhat("");
    } catch {
      setFailed(true);
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5" aria-label="Fix this page">
      <div className="flex gap-2">
        <input
          type="text"
          className="ui-input min-h-11 min-w-0 flex-1"
          placeholder="What's wrong on this page?"
          aria-label="What's wrong on this page?"
          maxLength={FIX_WHAT_MAX}
          value={what}
          onChange={(e) => setWhat(e.target.value)}
        />
        <button type="submit" className="ui-btn-primary min-h-11 shrink-0" disabled={!what.trim()}>
          Fix this
        </button>
      </div>
      <p className="text-xs text-text-tertiary" role="status">
        {failed
          ? `It did not reach ${fix.session}. Try again.`
          : sent
            ? `Sent to ${fix.session}: it fixes it and tells you when this page has the change.`
            : `${fix.session} gets the page and your words, and fixes it. Nothing goes live without your yes.`}
      </p>
    </form>
  );
}

type ScreenSource = "browser" | "computer" | "own";
const SOURCE_OPTIONS = [
  { id: "browser", label: "Loki's browser" },
  { id: "computer", label: "A computer's screen" },
];
/** Shown only while a page sent from your own browser is there to see. */
const OWN_OPTION = { id: "own", label: "Your browser" };
const keepSource = (v: ScreenSource) => v;
const readSource = (raw: string): ScreenSource =>
  raw === "computer" ? "computer" : raw === "own" ? "own" : "browser";

/**
 * Terminal's Browser view: what the agents see, as a picture you can take
 * over. Two screens: Loki's own browser (lib/bot-browser), and your
 * computer's whole screen (lib/computer-screen), so watching Claude work on
 * the computer is the same gesture as watching it in the cloud. A page sent
 * from your own browser (the Loki extension) is a third: your browser, signed
 * in as you (G, 8 Dec 2026). "Fix this" under a page tells the session beside
 * it what is wrong. The choice is remembered.
 */
export function ScreenPane({
  fix,
}: {
  /** The session beside this browser, to tell what is wrong on the page
   *  ("Fix this"); absent where no session is open. */
  fix?: FixTarget;
} = {}) {
  const own = useOwnPage();
  const [source, setSource] = useLocalStorageState<ScreenSource>(
    "loki-screen-source",
    "browser",
    keepSource,
    readSource,
  );
  const shown: ScreenSource = source === "own" && !own.page ? "browser" : source;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <Segmented
        label="Which screen"
        options={own.page ? [...SOURCE_OPTIONS, OWN_OPTION] : SOURCE_OPTIONS}
        value={shown}
        onChange={(id) => setSource(readSource(id))}
      />
      <div className="min-h-0 flex-1">
        {shown === "computer" ? (
          <ComputerScreenPane />
        ) : shown === "own" && own.page ? (
          <OwnBrowserView page={own.page} onForget={() => setSource("browser")}>
            {fix && <FixThis url={own.page.url} fix={fix} />}
          </OwnBrowserView>
        ) : (
          <BotBrowserPane fix={fix} />
        )}
      </div>
    </div>
  );
}
