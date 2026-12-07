"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bot,
  CornerDownLeft,
  Delete,
  Globe,
  Hand,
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
  type BrowserControl,
  type BrowserLiveFrame,
  type PersonBrowserAction,
} from "@/lib/bot-browser-live-rules";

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
function BotBrowserPane() {
  const { frame, connected, steps } = useBrowserStream();
  const live: Live | null = frame?.state === "live" ? frame : null;
  const [address, setAddress] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const youDrive = live?.control === "person";

  const act = useCallback(
    async (action: PersonBrowserAction) => {
      setError(null);
      const res = await postJson("/api/browser/input", {
        ...(live ? { key: live.key } : {}),
        action,
      }).catch(() => null);
      const body = (await res?.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res?.ok || !body.ok)
        setError(body?.error ?? "That did not reach the browser. Try again.");
    },
    [live],
  );

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!address.trim()) return;
    setBusy(true);
    await act({ do: "open", url: address.trim() });
    setBusy(false);
    setAddress("");
  }

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text) return;
    void act({ do: "type", text });
    setText("");
  }

  const last = live?.last ?? null;
  const caption = youDrive
    ? "You have control — the agent is paused"
    : last
      ? `${last.by === "bot" ? live?.bot : "You"}: ${last.caption}`
      : `${live?.bot ?? "The agent"} is driving`;

  return (
    <div className="ui-screen">
      <form onSubmit={go} className="ui-screen-chrome">
        <span
          aria-hidden="true"
          className={
            live ? (youDrive ? "ui-screen-dot-you" : "ui-screen-dot-agent") : "ui-screen-dot"
          }
        />
        <input
          type="text"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={live ? live.url.replace(/^https?:\/\//, "") : "Address to open"}
          aria-label="Address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="ui-screen-address"
        />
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

      <div className="ui-screen-stage">
        {live ? (
          <div className="ui-screen-live">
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
              onTap={(p) => void act({ do: "tap", ...p })}
            />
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
            <span className="ui-screen-caption" role="status">
              {caption}
            </span>
          </div>
        ) : (
          <div className="ui-screen-center">
            <p className="text-sm text-text-secondary" role="status">
              {!connected || !frame
                ? "Connecting…"
                : frame.state === "closed"
                  ? BROWSER_CLOSED_WORDS[frame.reason]
                  : ""}
            </p>
            {frame?.state === "closed" && frame.peakMb ? (
              <p className="text-xs text-text-tertiary">It used up to {frame.peakMb} MB.</p>
            ) : null}
            <p className="text-xs text-text-tertiary">
              Type an address above, or ask the agent below to open a page — you watch it here.
            </p>
            {busy && <p className="text-xs text-text-muted">Opening…</p>}
          </div>
        )}
      </div>

      {live?.dialog && <p className="text-xs text-text-tertiary">{live.dialog}</p>}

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
              placeholder="Type into the page"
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
            <KeyButton label="Back" onClick={() => void act({ do: "back" })}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </KeyButton>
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

      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}

      {(live || steps.length > 0) && (
        <details className="ui-screen-steps">
          <summary>
            What happened
            {live?.mb ? <span className="ui-screen-meta">{live.mb} MB</span> : null}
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
export function BrowserEntryRow({ onOpen }: { onOpen: () => void }) {
  return (
    <List aria-label="Browser" className="mt-2">
      <ListRow
        icon={Globe}
        title="Browser"
        secondary="Your agents' and bots' browser — watch them use it, or use it yourself"
        onClick={onOpen}
        label="Open the browser"
        trailing={<span className="ui-term-resume-go">Open</span>}
      />
    </List>
  );
}

type ScreenSource = "browser" | "computer";
const SOURCE_OPTIONS = [
  { id: "browser", label: "Loki's browser" },
  { id: "computer", label: "Your computer" },
];
const keepSource = (v: ScreenSource) => v;
const readSource = (raw: string): ScreenSource => (raw === "computer" ? "computer" : "browser");

/**
 * Terminal's Browser view: what the agents see, as a picture you can take
 * over. Two screens: Loki's own browser (lib/bot-browser), and your
 * computer's whole screen (lib/computer-screen), so watching Claude work on
 * the computer is the same gesture as watching it in the cloud. The choice is
 * remembered.
 */
export function ScreenPane() {
  const [source, setSource] = useLocalStorageState<ScreenSource>(
    "loki-screen-source",
    "browser",
    keepSource,
    readSource,
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <Segmented
        label="Which screen"
        options={SOURCE_OPTIONS}
        value={source}
        onChange={(id) => setSource(readSource(id))}
      />
      <div className="min-h-0 flex-1">
        {source === "computer" ? <ComputerScreenPane /> : <BotBrowserPane />}
      </div>
    </div>
  );
}
