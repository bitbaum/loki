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
  MousePointerClick,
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
import type { FleetDeviceSummary } from "@/lib/machines/fleet-snapshot";

/** No frame in this long: the computer is not sending its screen. */
const NO_FRAME_MS = 12_000;

type Live = Extract<ScreenFrame, { state: "live" }>;

function useScreenDevices() {
  const [devices, setDevices] = useState<FleetDeviceSummary[]>([]);
  useEffect(() => {
    let active = true;
    fetch("/api/terminal/status?channel=local", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { devices?: FleetDeviceSummary[] } | null) => {
        if (!active || !Array.isArray(data?.devices)) return;
        setDevices(data.devices.filter((d) => d.channel === "local"));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return devices;
}

function useComputerScreen(machineId: string | null) {
  const [state, setState] = useState<{
    forKey: string;
    frame: ScreenFrame | null;
    waitedOut: boolean;
  }>({ forKey: "", frame: null, waitedOut: false });
  const key = machineId ?? "__default__";
  useEffect(() => {
    const url = machineId
      ? `/api/screen/live?machine=${encodeURIComponent(machineId)}`
      : "/api/screen/live";
    const es = new EventSource(url);
    es.addEventListener("frame", (e) => {
      setState({
        forKey: key,
        frame: JSON.parse((e as MessageEvent<string>).data) as ScreenFrame,
        waitedOut: false,
      });
    });
    const timer = setTimeout(
      () =>
        setState((prev) =>
          prev.forKey === key && prev.frame ? prev : { forKey: key, frame: null, waitedOut: true },
        ),
      NO_FRAME_MS,
    );
    return () => {
      clearTimeout(timer);
      es.close();
    };
  }, [key, machineId]);
  const frame = state.forKey === key ? state.frame : null;
  return { frame, waitedOut: state.forKey === key && state.waitedOut && !frame };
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
 * The screen of any online machine on this account (lib/computer-screen):
 * watch and take over your other laptop, Tlonix computer, or Hetzner virtual
 * desktop live from any device signed in to Loki. With "Let Loki take over"
 * on at that machine, taps click (left or right), scroll works, and keys press.
 */
export function ComputerScreenPane({
  initialMachineId = null,
}: {
  initialMachineId?: string | null;
} = {}) {
  const devices = useScreenDevices();
  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(initialMachineId);
  const activeDevice =
    devices.find((d) => d.machineId && d.machineId === selectedMachineId) ??
    devices.find((d) => d.online && d.machineId) ??
    devices[0] ??
    null;
  const effectiveMachineId = selectedMachineId ?? activeDevice?.machineId ?? null;
  const machineLabel = activeDevice?.name ?? "that machine";

  const { frame, waitedOut } = useComputerScreen(effectiveMachineId);
  const live: Live | null = frame?.state === "live" ? frame : null;
  const [text, setText] = useState("");
  const [rightClick, setRightClick] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const press = useCallback(
    async (input: ScreenInput) => {
      setError(null);
      const payload = effectiveMachineId ? { ...input, machineId: effectiveMachineId } : input;
      const res = await postJson("/api/screen/input", payload).catch(() => null);
      const body = (await res?.json().catch(() => ({}))) as { error?: string };
      if (!res?.ok) setError(body?.error ?? `That did not reach ${machineLabel}. Try again.`);
    },
    [effectiveMachineId, machineLabel],
  );

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text) return;
    void press({ kind: "type", text });
    setText("");
  }

  const off = frame?.state === "off" ? SCREEN_OFF_WORDS[frame.reason] : null;
  return (
    <div className="ui-screen">
      {devices.length > 1 && (
        <div
          className="ui-filter-chip-row ui-scroll-fade-right"
          role="toolbar"
          aria-label="Machines"
        >
          {devices.map((d) => {
            const id = d.machineId ?? d.id;
            const active = id === (effectiveMachineId ?? devices[0]?.id);
            return (
              <button
                key={id}
                type="button"
                className={active ? "ui-chip-toggle ui-chip-toggle-active" : "ui-chip-toggle"}
                aria-pressed={active}
                onClick={() => {
                  setError(null);
                  setSelectedMachineId(d.machineId);
                }}
              >
                <span
                  className={`inline-block h-2 w-2 rounded-full ${d.online ? "bg-status-positive" : "bg-text-tertiary"}`}
                  aria-hidden="true"
                />
                {d.name}
              </button>
            );
          })}
        </div>
      )}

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
              label={`${machineLabel} screen`}
              onTap={
                live.control
                  ? (p) => {
                      const button = rightClick ? "right" : "left";
                      if (rightClick) setRightClick(false);
                      void press({ kind: "tap", ...frameToScreen(p, live), button });
                    }
                  : undefined
              }
            />
            <span className="ui-screen-caption" role="status">
              {live.control
                ? `Live (${machineLabel}) · tap to ${rightClick ? "right-click" : "click"}`
                : `Live (${machineLabel}) · watching only (turn on “Let Loki take over” in its tray to click)`}
            </span>
          </div>
        ) : (
          <div className="ui-screen-center" role="status">
            <Monitor className="h-6 w-6 text-text-tertiary" aria-hidden="true" />
            <p className="text-base font-medium text-text-primary">
              {off
                ? off.title
                : waitedOut
                  ? `${machineLabel} isn't sending its screen`
                  : `Connecting to ${machineLabel}…`}
            </p>
            <p className="max-w-sm text-center text-sm text-text-secondary">
              {off
                ? off.line
                : waitedOut
                  ? "Check that the machine is on and Loki is running there. Watching the screen needs Loki Desktop 0.8.75 or newer: update it from the download page."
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
              placeholder={`Type on ${machineLabel}`}
              aria-label={`Type on ${machineLabel}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="ui-input min-h-11 min-w-0 flex-1"
            />
            <button type="submit" className="ui-btn-primary min-h-11 shrink-0" disabled={!text}>
              Type
            </button>
          </form>
          <div className="ui-filter-chip-row ui-scroll-fade-right" role="group" aria-label="Keys">
            <button
              type="button"
              aria-pressed={rightClick}
              title="Next tap sends a right-click"
              onClick={() => setRightClick((r) => !r)}
              className={
                rightClick
                  ? "ui-btn-primary min-h-11 px-2.5 text-xs"
                  : "ui-btn-secondary min-h-11 px-2.5 text-xs"
              }
            >
              <MousePointerClick className="h-4 w-4" aria-hidden="true" />
              Right-click
            </button>
            <button
              type="button"
              title="Scroll up"
              onClick={() =>
                void press({
                  kind: "scroll",
                  x: Math.round(live.screenWidth / 2),
                  y: Math.round(live.screenHeight / 2),
                  dy: -3,
                })
              }
              className="ui-btn-secondary min-h-11 px-2.5 text-xs"
            >
              Scroll ↑
            </button>
            <button
              type="button"
              title="Scroll down"
              onClick={() =>
                void press({
                  kind: "scroll",
                  x: Math.round(live.screenWidth / 2),
                  y: Math.round(live.screenHeight / 2),
                  dy: 3,
                })
              }
              className="ui-btn-secondary min-h-11 px-2.5 text-xs"
            >
              Scroll ↓
            </button>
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
