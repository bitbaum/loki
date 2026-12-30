"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import {
  outcomeFromReason,
  REMOTE_CONNECT_TIMEOUT_MS,
  REMOTE_CONSENT_TIMEOUT_MS,
  type RemoteOutcome,
  type RemotePermission,
} from "@/lib/remote-session";
import { RemoteScreen, type RemoteScreenState } from "./RemoteScreen";
import { nextViewerState, pictureIsLive, reconnectDelayMs } from "@/lib/remote-viewer-state";
import { useCurrentMachine } from "@/hooks/use-current-machine";
import { listenSignals, pointerOnVideo, postSignal, type IceServer } from "./webrtc";

type Props = {
  machineId: string;
  machineName: string;
  permission: RemotePermission;
  sessionId?: string;
  lastSeen?: string | null;
};

export function RemoteViewer({ machineId, machineName, sessionId: given, lastSeen }: Props) {
  const router = useRouter();
  const here = useCurrentMachine();
  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const sessionRef = useRef<string | null>(given ?? null);
  const [state, setState] = useState<RemoteScreenState>("connecting");
  const [drops, setDrops] = useState(0);
  const [mode, setMode] = useState<RemotePermission>("view");
  const [canControl, setCanControl] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [typed, setTyped] = useState("");
  const [left, setLeft] = useState(REMOTE_CONSENT_TIMEOUT_MS);
  const [hostOs, setHostOs] = useState("linux");
  const [hostNote, setHostNote] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [hostMachineId, setHostMachineId] = useState(machineId);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const screenRef = useRef<{ width: number; height: number } | null>(null);
  const pictureRef = useRef(false);

  const selfView = Boolean(here?.machineId && hostMachineId && here.machineId === hostMachineId);
  const sendInput = useCallback(
    (input: unknown) => {
      if (selfView) return;
      const ch = channelRef.current;
      if (ch && ch.readyState === "open") ch.send(JSON.stringify(input));
    },
    [selfView],
  );

  const stopSession = useCallback(() => {
    const id = sessionRef.current;
    if (!id) return;
    void fetch(`/api/remote/sessions/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stop: true }),
      keepalive: true,
    });
  }, []);

  useEffect(() => {
    let closed = false;
    let stopListen: (() => void) | undefined;
    let tick: number | undefined;
    let connectTimer: number | undefined;
    pictureRef.current = false;
    (async () => {
      let sessionId = given;
      let iceServers: IceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
      const started = Date.now();
      if (!sessionId) {
        setState("connecting");
        setLeft(REMOTE_CONSENT_TIMEOUT_MS);
        const res = await fetch("/api/remote/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            machineId,
            permission: "view",
            hostKind: "desktop",
            ...(here?.machineId ? { viewerMachineId: here.machineId } : {}),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          outcome?: RemoteOutcome;
          session?: { id: string };
          iceServers?: IceServer[];
        };
        if (!res.ok || !body.session) {
          if (body.outcome === "cannot-host" || body.outcome === "needs-update")
            setHostNote(body.error ?? null);
          setState(
            body.outcome ?? (res.status === 404 || res.status === 410 ? "ended" : "cannot-host"),
          );
          return;
        }
        sessionId = body.session.id;
        if (body.iceServers) iceServers = body.iceServers;
      } else {
        const existing = await fetch(`/api/remote/sessions/${sessionId}`);
        const opened = (await existing
          .clone()
          .json()
          .catch(() => null)) as {
          session?: { machineId?: string };
        } | null;
        if (opened?.session?.machineId) setHostMachineId(opened.session.machineId);
        if (existing.status === 404 || existing.status === 410) {
          setState("ended");
          return;
        }
        const info = (await existing.json().catch(() => null)) as {
          session?: { allowViewAway?: boolean; machineName?: string | null };
        } | null;
        if (info?.session?.allowViewAway) setState("waiting-host");
        const ice = await fetch("/api/remote/ice")
          .then((r) => r.json())
          .catch(() => null);
        if (ice?.iceServers) iceServers = ice.iceServers;
        setState("connecting");
      }
      if (closed || !sessionId) return;
      sessionRef.current = sessionId;
      tick = window.setInterval(() => {
        setLeft(Math.max(0, REMOTE_CONSENT_TIMEOUT_MS - (Date.now() - started)));
      }, 250);

      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      pc.ontrack = (ev) => {
        if (videoRef.current)
          videoRef.current.srcObject = ev.streams[0] ?? new MediaStream([ev.track]);
        // A track can arrive before any frame. The picture counts only once the
        // video has a size, in onLoadedData.
      };
      pc.onicecandidate = (ev) => {
        if (ev.candidate)
          void postSignal(sessionId!, "viewer", { type: "ice", candidate: ev.candidate.toJSON() });
      };
      pc.ondatachannel = (ev) => {
        channelRef.current = ev.channel;
      };
      pc.oniceconnectionstatechange = () => {
        const ice = pc.iceConnectionState;
        if ((ice === "failed" || ice === "disconnected") && !pictureRef.current) {
          setState("ice-failed");
        }
      };

      stopListen = listenSignals(sessionId, "viewer", async (signal) => {
        if (signal.type === "need-consent") {
          if (signal.reason === "waiting-host") {
            setState(
              (current) => nextViewerState(current, { type: "host-waiting" }) as RemoteScreenState,
            );
            return;
          }
          const outcome = outcomeFromReason(String(signal.reason ?? ""));
          if (outcome)
            setState(
              nextViewerState("connecting", { type: "fail", reason: outcome }) as RemoteScreenState,
            );
          return;
        }
        if (signal.type === "allowed") {
          setState("connecting");
          const allowedAt = Date.now();
          setLeft(REMOTE_CONNECT_TIMEOUT_MS);
          if (tick) window.clearInterval(tick);
          tick = window.setInterval(() => {
            setLeft(Math.max(0, REMOTE_CONNECT_TIMEOUT_MS - (Date.now() - allowedAt)));
          }, 250);
          connectTimer = window.setTimeout(() => {
            if (!pictureRef.current) setState("no-picture");
          }, REMOTE_CONNECT_TIMEOUT_MS);
        }
        if (signal.type === "host-ready") {
          if (typeof signal.screenWidth === "number" && typeof signal.screenHeight === "number")
            screenRef.current = { width: signal.screenWidth, height: signal.screenHeight };
          const control = signal.control === true && !selfView;
          setCanControl(control);
          setMode(control ? "control" : "view");
          if (pictureRef.current) setState(control ? "control" : "view");
        }
        if (signal.type === "offer" && typeof signal.sdp === "string") {
          await pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await postSignal(sessionId!, "viewer", { type: "answer", sdp: answer.sdp });
        }
        if (signal.type === "ice" && signal.candidate) {
          await pc.addIceCandidate(signal.candidate as RTCIceCandidateInit).catch(() => {});
        }
        if (signal.type === "hangup") {
          setCanControl(false);
          if (pictureRef.current && drops < 3) {
            setState("reconnecting");
            window.setTimeout(() => setAttempt((n) => n + 1), reconnectDelayMs(drops + 1));
            setDrops((n) => n + 1);
          } else setState("ended");
        }
      });

      const consentTimer = window.setTimeout(() => {
        if (!closed && !pictureRef.current) setState("timed-out");
      }, REMOTE_CONSENT_TIMEOUT_MS);
      const previous = stopListen;
      stopListen = () => {
        previous?.();
        window.clearTimeout(consentTimer);
      };
    })();
    const beatOnce = () => {
      const id = sessionRef.current;
      if (!id) return;
      void fetch(`/api/remote/sessions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ beat: true, role: "viewer" }),
      });
    };
    beatOnce();
    const beat = window.setInterval(beatOnce, 15_000);
    return () => {
      closed = true;
      window.clearInterval(beat);
      if (tick) window.clearInterval(tick);
      if (connectTimer) window.clearTimeout(connectTimer);
      stopListen?.();
      pcRef.current?.close();
    };
  }, [given, machineId, attempt, here?.machineId, selfView, drops]);

  const point = (e: PointerEvent<HTMLVideoElement>) => {
    const video = videoRef.current;
    if (!video) return null;
    return pointerOnVideo(video, e.clientX, e.clientY, screenRef.current);
  };

  const again = () => {
    stopSession();
    sessionRef.current = null;
    setCanControl(false);
    setMode("view");
    setDrops(0);
    setState("connecting");
    setAttempt((n) => n + 1);
  };

  const switchMode = (next: RemotePermission) => {
    if (next === mode) return;
    const id = sessionRef.current;
    if (!id) return;
    if (next === "view") {
      setMode("view");
      setCanControl(false);
      setState("view");
      return;
    }
    void fetch(`/api/remote/sessions/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permission: "control" }),
    }).then((res) => {
      if (!res.ok) return;
      setState("waiting");
      setLeft(REMOTE_CONSENT_TIMEOUT_MS);
    });
  };

  const live = state === "view" || state === "control" || state === "away";
  return (
    <RemoteScreen
      state={state === "view" && mode === "control" && canControl ? "control" : state}
      machineName={machineName}
      lastSeen={lastSeen}
      countdownMs={left}
      hostOs={hostOs}
      hostNote={hostNote}
      onCancel={() => {
        stopSession();
        router.push("/compute");
      }}
      onStop={() => {
        stopSession();
        router.push("/compute");
      }}
      onAgain={again}
      onMode={switchMode}
      selfView={selfView}
      video={
        live ? (
          <>
            <div className="relative h-full w-full">
              <video
                ref={videoRef}
                className="ui-remote-video h-full w-full"
                autoPlay
                playsInline
                muted
                tabIndex={0}
                onLoadedData={(e) => {
                  const video = e.currentTarget;
                  if (!pictureIsLive(video.videoWidth, video.videoHeight)) return;
                  pictureRef.current = true;
                  setState(
                    (current) => nextViewerState(current, { type: "frame" }) as RemoteScreenState,
                  );
                  setHostOs(navigator.platform);
                }}
                onPointerMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  setCursor({ x: e.clientX - box.left, y: e.clientY - box.top });
                  if (!canControl) return;
                  const p = point(e);
                  if (p) sendInput({ kind: "move", ...p });
                }}
                onPointerDown={(e) => {
                  if (!canControl) return;
                  (e.target as HTMLVideoElement).setPointerCapture(e.pointerId);
                  const p = point(e);
                  if (p)
                    sendInput({ kind: "down", ...p, button: e.button === 2 ? "right" : "left" });
                }}
                onPointerUp={(e) => {
                  if (!canControl) return;
                  const p = point(e);
                  if (p) sendInput({ kind: "up", ...p, button: e.button === 2 ? "right" : "left" });
                }}
                onWheel={(e) => {
                  if (!canControl) return;
                  const video = videoRef.current;
                  if (!video) return;
                  const p = pointerOnVideo(video, e.clientX, e.clientY, screenRef.current);
                  if (p) sendInput({ kind: "scroll", ...p, dy: e.deltaY > 0 ? 3 : -3 });
                }}
                onContextMenu={(e) => e.preventDefault()}
                onKeyDown={(e) => {
                  if (!canControl) return;
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") return;
                  e.preventDefault();
                  sendInput({ kind: "key", key: e.key, down: true });
                }}
                onKeyUp={(e) => {
                  if (!canControl) return;
                  e.preventDefault();
                  sendInput({ kind: "key", key: e.key, down: false });
                }}
              />
              {cursor && (canControl || selfView) && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-3 w-3 rounded-full border border-border-strong bg-accent-primary"
                  style={{ left: cursor.x, top: cursor.y }}
                />
              )}
            </div>
            {canControl && (
              <div className="flex flex-wrap gap-2 p-3">
                <button
                  type="button"
                  className="ui-btn-secondary min-h-11 md:hidden"
                  onClick={() => setKeyboard((k) => !k)}
                >
                  Keyboard
                </button>
                <button
                  type="button"
                  className="ui-btn-secondary min-h-11"
                  onClick={() => {
                    sendInput({ kind: "key", key: "Control", down: true });
                    sendInput({ kind: "key", key: "Alt", down: true });
                    sendInput({ kind: "key", key: "Delete", down: true });
                    sendInput({ kind: "key", key: "Delete", down: false });
                    sendInput({ kind: "key", key: "Alt", down: false });
                    sendInput({ kind: "key", key: "Control", down: false });
                  }}
                >
                  Ctrl Alt Del
                </button>
                <button
                  type="button"
                  className="ui-btn-secondary min-h-11"
                  onClick={() => {
                    void navigator.clipboard?.readText().then((text) => {
                      if (text) sendInput({ kind: "clipboard", text });
                    });
                  }}
                >
                  Paste
                </button>
              </div>
            )}
            {keyboard && canControl && (
              <form
                className="flex gap-2 p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typed) sendInput({ kind: "type", text: typed });
                  setTyped("");
                }}
              >
                <input
                  className="ui-input min-h-11 min-w-0 flex-1"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  aria-label={`Type on ${machineName}`}
                />
                <button type="submit" className="ui-btn-primary min-h-11" disabled={!typed}>
                  Type
                </button>
              </form>
            )}
          </>
        ) : null
      }
    />
  );
}
