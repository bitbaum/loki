"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerDownLeft,
  Delete,
  Monitor,
} from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { RobotBrowser } from "@/components/inspection/RobotBrowser";
import {
  frameToScreen,
  SCREEN_OFF_WORDS,
  type ScreenFrame,
  type ScreenInput,
  type ScreenKey,
} from "@/lib/computer-screen";

/** No frame in this long: the computer is not sending its screen. */
const NO_FRAME_MS = 12_000;

type Live = Extract<ScreenFrame, { state: "live" }>;

function useComputerScreen() {
  const [frame, setFrame] = useState<ScreenFrame | null>(null);
  const [waitedOut, setWaitedOut] = useState(false);
  useEffect(() => {
    const es = new EventSource("/api/screen/live");
    es.addEventListener("frame", (e) => {
      setFrame(JSON.parse((e as MessageEvent<string>).data) as ScreenFrame);
      setWaitedOut(false);
    });
    const timer = setTimeout(() => setWaitedOut(true), NO_FRAME_MS);
    return () => {
      clearTimeout(timer);
      es.close();
    };
  }, []);
  return { frame, waitedOut: waitedOut && !frame };
}

const KEYS: { key: ScreenKey; label: string; icon: React.ReactNode }[] = [
  { key: "Escape", label: "Esc", icon: "Esc" },
  { key: "Tab", label: "Tab", icon: "Tab" },
  { key: "Up", label: "Up", icon: <ArrowUp className="h-4 w-4" aria-hidden="true" /> },
  { key: "Down", label: "Down", icon: <ArrowDown className="h-4 w-4" aria-hidden="true" /> },
  { key: "Left", label: "Left", icon: <ArrowLeft className="h-4 w-4" aria-hidden="true" /> },
  { key: "Right", label: "Right", icon: <ArrowRight className="h-4 w-4" aria-hidden="true" /> },
  { key: "BackSpace", label: "Delete", icon: <Delete className="h-4 w-4" aria-hidden="true" /> },
  {
    key: "Return",
    label: "Enter",
    icon: <CornerDownLeft className="h-4 w-4" aria-hidden="true" />,
  },
];

/**
 * The computer's own screen (lib/computer-screen): what Claude or anything
 * else is doing on it, live, from any device signed in to Loki. With "Let
 * Loki take over" on at the computer, a tap clicks there and the keys below
 * press there. Every state says what it is, and none waits forever.
 */
export function ComputerScreenPane() {
  const { frame, waitedOut } = useComputerScreen();
  const live: Live | null = frame?.state === "live" ? frame : null;
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const press = useCallback(async (input: ScreenInput) => {
    setError(null);
    const res = await postJson("/api/screen/input", input).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string };
    if (!res?.ok) setError(body?.error ?? "That did not reach your computer. Try again.");
  }, []);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text) return;
    void press({ kind: "type", text });
    setText("");
  }

  const off = frame?.state === "off" ? SCREEN_OFF_WORDS[frame.reason] : null;
  return (
    <div className="ui-screen">
      <div className="ui-screen-stage">
        {live ? (
          <div className="ui-screen-live">
            <RobotBrowser
              fit="width"
              live={false}
              frame={{
                url: "",
                image: `data:image/jpeg;base64,${live.image}`,
                width: live.width,
                height: live.height,
                action: "",
              }}
              label="Your computer's screen"
              onTap={
                live.control
                  ? (p) => void press({ kind: "tap", ...frameToScreen(p, live) })
                  : undefined
              }
            />
            <span className="ui-screen-caption" role="status">
              {live.control
                ? "Live · tap to click on your computer"
                : "Live · watching only (turn on “Let Loki take over” on the computer to click)"}
            </span>
          </div>
        ) : (
          <div className="ui-screen-center" role="status">
            <Monitor className="h-6 w-6 text-text-tertiary" aria-hidden="true" />
            <p className="text-base font-medium text-text-primary">
              {off
                ? off.title
                : waitedOut
                  ? "Your computer isn't sending its screen"
                  : "Connecting to your computer…"}
            </p>
            <p className="max-w-sm text-center text-sm text-text-secondary">
              {off
                ? off.line
                : waitedOut
                  ? "Check that the computer is on and Loki is running there. Watching the screen needs Loki Desktop 0.8.75 or newer: update it from the download page."
                  : null}
            </p>
            {waitedOut && !off && (
              <a className="ui-btn-secondary min-h-11" href="/download">
                Update Loki on your computer
              </a>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}

      {live?.control && (
        <div className="ui-screen-tools">
          <form onSubmit={send} className="flex gap-2">
            <input
              type="text"
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="Type on your computer"
              aria-label="Type on your computer"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="ui-input min-h-11 min-w-0 flex-1"
            />
            <button type="submit" className="ui-btn-primary min-h-11 shrink-0" disabled={!text}>
              Type
            </button>
          </form>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Keys">
            {KEYS.map((k) => (
              <button
                key={k.key}
                type="button"
                aria-label={k.label}
                title={k.label}
                onClick={() => void press({ kind: "key", key: k.key })}
                className="ui-btn-secondary min-h-11 min-w-11"
              >
                {k.icon}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
