"use client";

import { useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Copy,
  CornerDownLeft,
  Delete,
  ExternalLink,
  History,
  Keyboard,
  RotateCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { BrowserControl, PersonBrowserAction } from "@/lib/bot-browser-live-rules";

type Act = (action: PersonBrowserAction) => Promise<boolean>;
export type BrowserStep = { key: string; by: BrowserControl; caption: string };

/**
 * Back, forward, reload and the page's link. In the address row where there is
 * room; on a phone in the bar under the page, where a thumb reaches them
 * (globals.css shows exactly one of the two).
 */
export function PageNav({ act, url, inBar }: { act: Act; url: string; inBar?: boolean }) {
  return (
    <span
      className={inBar ? "ui-screen-nav-bar" : "ui-screen-nav"}
      role="group"
      aria-label="This page"
    >
      <ChromeButton label="Back" onClick={() => void act({ do: "back" })}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      </ChromeButton>
      <ChromeButton label="Forward" onClick={() => void act({ do: "forward" })}>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </ChromeButton>
      <ChromeButton label="Reload" onClick={() => void act({ do: "reload" })}>
        <RotateCw className="h-4 w-4" aria-hidden="true" />
      </ChromeButton>
      <PageLinks url={url} />
    </span>
  );
}

/**
 * The one row under the page. Everything that is not the page itself folds
 * into it: the keyboard and the list of steps open on a press, so the page
 * keeps the screen.
 */
export function BrowserBar({
  act,
  url,
  mb,
  youDrive,
  steps,
}: {
  act: Act;
  url: string;
  mb: number | null;
  youDrive: boolean;
  steps: readonly BrowserStep[];
}) {
  const [panel, setPanel] = useState<"keys" | "steps" | null>(null);
  const shown = panel === "keys" && !youDrive ? null : panel;
  const toggle = (id: "keys" | "steps") => setPanel(shown === id ? null : id);
  return (
    <div className="ui-screen-tools">
      {shown === "keys" && <TypeRow act={act} />}
      {shown === "steps" && (
        <div className="ui-screen-steps">
          <ol className="flex flex-col gap-1" aria-label="What happened">
            {steps.map((st) => (
              <li key={st.key} className="flex gap-2 text-text-secondary">
                <span className="w-12 shrink-0 text-xs text-text-tertiary">
                  {st.by === "bot" ? "Agent" : "You"}
                </span>
                <span className="min-w-0 truncate">{st.caption}</span>
              </li>
            ))}
          </ol>
          {steps.length === 0 && <p className="text-text-secondary">Nothing yet.</p>}
          {mb ? (
            <p className="text-xs text-text-tertiary">The browser uses {mb} MB of memory.</p>
          ) : null}
        </div>
      )}
      <div className="ui-screen-bar">
        <PageNav act={act} url={url} inBar />
        <span className="ml-auto flex items-center">
          {youDrive && (
            <ChromeButton
              label="Keyboard"
              pressed={shown === "keys"}
              onClick={() => toggle("keys")}
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
            </ChromeButton>
          )}
          <ChromeButton
            label="What happened"
            pressed={shown === "steps"}
            onClick={() => toggle("steps")}
          >
            <History className="h-4 w-4" aria-hidden="true" />
          </ChromeButton>
        </span>
      </div>
    </div>
  );
}

/** A phone has no keys of its own to press on a picture: this box brings its keyboard up. */
function TypeRow({ act }: { act: Act }) {
  const [text, setText] = useState("");
  function send(e: React.FormEvent) {
    e.preventDefault();
    // An empty box and Enter is Enter on the page: what a form is waiting for.
    void act(text ? { do: "type", text } : { do: "press", key: "Enter" });
    setText("");
  }
  return (
    <>
      <form onSubmit={send} className="flex gap-2">
        <input
          type="text"
          autoFocus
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
    </>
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
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  /** A button that opens something says whether it is open. */
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={cn("ui-screen-chrome-btn", pressed && "ui-screen-chrome-btn-on")}
      aria-label={label}
      aria-pressed={pressed}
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
