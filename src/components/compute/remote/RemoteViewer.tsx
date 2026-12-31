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
import { asCaptureDetail, asCaptureFamily } from "@/lib/remote-capture";
import { RemoteScreen, type CaptureIssue, type RemoteScreenState } from "./RemoteScreen";
import { nextViewerState, pictureIsLive } from "@/lib/remote-viewer-state";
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
  const requested = useRef<RemotePermission>("view");
  const [mode, setMode] = useState<RemotePermission>("view");
  const [canControl, setCanControl] = useState(false);
  const [controlNote, setControlNote] = useState<string | null>(null);
  const heldKeys = useRef(new Map<string, string>());
  const drag = useRef<{
    id: number;
    button: "left" | "middle" | "right";
    x: number;
    y: number;
  } | null>(null);
  const [left, setLeft] = useState(REMOTE_CONSENT_TIMEOUT_MS);
  const [hostOs, setHostOs] = useState<string>();
  const [hostNote, setHostNote] = useState<string | null>(null);
  const [captureIssue, setCaptureIssue] = useState<CaptureIssue | null>(null);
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

  const releaseInput = useCallback(() => {
    const held = drag.current;
    drag.current = null;
    if (held) sendInput({ kind: "up", button: held.button, x: held.x, y: held.y });
    for (const key of heldKeys.current.values()) sendInput({ kind: "key", key, down: false });
    heldKeys.current.clear();
  }, [sendInput]);

  useEffect(() => {
    if (!canControl) {
      heldKeys.current.clear();
      drag.current = null;
      return;
    }
    window.addEventListener("blur", releaseInput);
    return () => window.removeEventListener("blur", releaseInput);
  }, [canControl, releaseInput]);

  const stopSession = useCallback((id = sessionRef.current) => {
    if (!id) return;
    void fetch(`/api/remote/sessions/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stop: true }),
      keepalive: true,
    }).catch(() => {});
  }, []);

  useEffect(() => {
    let closed = false;
    let endSession: (() => void) | undefined;
    let stopListen: (() => void) | undefined;
    let disconnectTimer: number | undefined;
    let tick: number | undefined;
    let connectTimer: number | undefined;
    pictureRef.current = false;
    (async () => {
      let sessionId = given;
      const permission = given ? "view" : requested.current;
      let iceServers: IceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
      const started = Date.now();
      if (!sessionId) {
        setState("connecting");
        setLeft(REMOTE_CONSENT_TIMEOUT_MS);
        requested.current = "view";
        const res = await fetch("/api/remote/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            machineId,
            permission,
            hostKind: "desktop",
            ...(here?.machineId ? { viewerMachineId: here.machineId } : {}),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          outcome?: RemoteOutcome;
          session?: { id: string; platform?: string | null };
          iceServers?: IceServer[];
        };
        if (closed) {
          if (body.session) stopSession(body.session.id);
          return;
        }
        if (!res.ok || !body.session) {
          if (body.outcome === "cannot-host" || body.outcome === "needs-update")
            setHostNote(body.error ?? null);
          setState(
            body.outcome ?? (res.status === 404 || res.status === 410 ? "ended" : "cannot-host"),
          );
          return;
        }
        sessionId = body.session.id;
        setHostOs(body.session.platform ?? undefined);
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

      const finish = (outcome: RemoteScreenState) => {
        if (closed) return;
        closed = true;
        window.clearTimeout(disconnectTimer);
        window.clearTimeout(consentTimer);
        window.clearTimeout(connectTimer);
        window.clearInterval(tick);
        stopListen?.();
        pc.close();
        if (!given && sessionRef.current === sessionId) {
          stopSession(sessionId);
          sessionRef.current = null;
        }
        setCanControl(false);
        setState(outcome);
      };
      endSession = () => finish("ended");
      const pendingIce: RTCIceCandidateInit[] = [];
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      pc.ontrack = (ev) => {
        if (closed) return;
        console.info("[remote]", sessionId, "track received");
        if (videoRef.current)
          videoRef.current.srcObject = ev.streams[0] ?? new MediaStream([ev.track]);
        // A track can arrive before any frame. The picture counts only once the
        // video has a size, in onLoadedData.
      };
      pc.onicecandidate = (ev) => {
        if (ev.candidate)
          void postSignal(sessionId!, "viewer", { type: "ice", candidate: ev.candidate.toJSON() });
      };
      // A host may fall back to viewing if control was declined. A live
      // video alone says nothing about whether the input channel is usable.
      let granted = false;
      const syncControl = () => {
        if (closed) return;
        const active = granted && channelRef.current?.readyState === "open";
        setCanControl(active);
        setMode(active ? "control" : "view");
        if (pictureRef.current) setState(active ? "control" : "view");
      };
      pc.ondatachannel = ({ channel }) => {
        if (closed || selfView || permission !== "control" || channel.label !== "input") {
          channel.close();
          return;
        }
        channelRef.current = channel;
        channel.onopen = syncControl;
        channel.onclose = () => {
          if (closed || channelRef.current !== channel) return;
          syncControl();
          setControlNote("Keyboard and mouse disconnected. You can still view the screen.");
        };
        syncControl();
      };
      pc.oniceconnectionstatechange = () => {
        const ice = pc.iceConnectionState;
        console.info("[remote]", sessionId, "ICE", ice);
        if (ice === "disconnected") {
          window.clearTimeout(disconnectTimer);
          disconnectTimer = window.setTimeout(() => finish("ice-failed"), 5000);
          if (pictureRef.current) setState("reconnecting");
        } else if (ice === "connected" || ice === "completed") {
          window.clearTimeout(disconnectTimer);
          if (pictureRef.current) syncControl();
        }
        if (ice === "failed") {
          finish("ice-failed");
        }
      };

      stopListen = listenSignals(sessionId, "viewer", async (signal) => {
        if (closed) return;
        if (signal.type === "need-consent") {
          if (signal.reason === "waiting-host") {
            // 0.8.110 sends this *after* allowed when opening the Wayland portal.
            if (connectTimer !== undefined) return;
            setState(
              (current) => nextViewerState(current, { type: "host-waiting" }) as RemoteScreenState,
            );
            return;
          }
          const outcome = outcomeFromReason(String(signal.reason ?? ""));
          if (outcome === "cannot-capture") {
            // Which of the four things went wrong there, so the screen can
            // name the next step instead of a guess.
            const detail = asCaptureDetail(signal.detail);
            setCaptureIssue(detail ? { detail, family: asCaptureFamily(signal.family) } : null);
          }
          if (outcome)
            finish(
              nextViewerState("connecting", { type: "fail", reason: outcome }) as RemoteScreenState,
            );
          return;
        }
        if (signal.type === "allowed") {
          if (pictureRef.current || connectTimer !== undefined) return;
          window.clearTimeout(consentTimer);
          setState("capturing");
          const allowedAt = Date.now();
          setLeft(REMOTE_CONNECT_TIMEOUT_MS);
          if (tick) window.clearInterval(tick);
          tick = window.setInterval(() => {
            setLeft(Math.max(0, REMOTE_CONNECT_TIMEOUT_MS - (Date.now() - allowedAt)));
          }, 250);
          connectTimer = window.setTimeout(() => {
            if (!pictureRef.current) finish("no-picture");
          }, REMOTE_CONNECT_TIMEOUT_MS);
        }
        if (signal.type === "host-ready") {
          if (typeof signal.screenWidth === "number" && typeof signal.screenHeight === "number")
            screenRef.current = { width: signal.screenWidth, height: signal.screenHeight };
          granted = signal.control === true && permission === "control" && !selfView;
          if (permission === "control" && !granted)
            setControlNote("Control wasn’t granted. You can still view the screen.");
          syncControl();
        }
        if (signal.type === "offer" && typeof signal.sdp === "string") {
          if (!pictureRef.current) setState("connecting");
          try {
            await pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
            for (const candidate of pendingIce.splice(0))
              await pc.addIceCandidate(candidate).catch(() => {});
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            const sent = await postSignal(sessionId!, "viewer", {
              type: "answer",
              sdp: answer.sdp,
            });
            if (!sent) finish("connect-timeout");
          } catch {
            finish("connect-timeout");
          }
        }
        if (signal.type === "ice" && signal.candidate) {
          const candidate = signal.candidate as RTCIceCandidateInit;
          if (pc.remoteDescription) await pc.addIceCandidate(candidate).catch(() => {});
          else if (pendingIce.length < 80) pendingIce.push(candidate);
        }
        if (signal.type === "hangup") {
          // Stop and revocation both produce hangup. Never reopen either automatically.
          sessionRef.current = null;
          finish("ended");
        }
      });

      const consentTimer = window.setTimeout(() => {
        if (!closed && !pictureRef.current) finish("timed-out");
      }, REMOTE_CONSENT_TIMEOUT_MS);
      const previous = stopListen;
      stopListen = () => {
        previous?.();
        window.clearTimeout(consentTimer);
      };
    })().catch(() => {
      if (!closed) setState("connect-timeout");
    });
    const beatOnce = () => {
      const id = sessionRef.current;
      if (!id || closed) return;
      void fetch(`/api/remote/sessions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ beat: true, role: "viewer" }),
      })
        .then((res) => {
          if (
            !closed &&
            (res.status === 410 || res.status === 404 || res.status === 403 || res.status === 401)
          ) {
            endSession?.();
          }
        })
        .catch(() => {});
    };
    beatOnce();
    const beat = window.setInterval(beatOnce, 15_000);
    return () => {
      closed = true;
      if (!given && sessionRef.current) {
        stopSession();
        sessionRef.current = null;
      }
      channelRef.current = null;
      window.clearTimeout(disconnectTimer);
      window.clearInterval(beat);
      if (tick) window.clearInterval(tick);
      if (connectTimer) window.clearTimeout(connectTimer);
      stopListen?.();
      pcRef.current?.close();
    };
  }, [given, machineId, attempt, here?.machineId, selfView, stopSession]);

  const point = (e: PointerEvent<HTMLVideoElement>) => {
    const video = videoRef.current;
    if (!video) return null;
    return pointerOnVideo(video, e.clientX, e.clientY, screenRef.current);
  };

  const restart = (permission: RemotePermission) => {
    releaseInput();
    requested.current = permission;
    setControlNote(null);
    setCursor(null);
    screenRef.current = null;
    stopSession();
    sessionRef.current = null;
    setCanControl(false);
    setMode("view");
    setCaptureIssue(null);
    setState("connecting");
    setAttempt((n) => n + 1);
  };

  // A permission change restarts the desktop renderer. Give it a fresh
  // signalling session so the old answer and ICE cannot be replayed into it.
  const switchMode = (next: RemotePermission) => {
    if (given || selfView || next === mode) return;
    restart(next);
  };

  return (
    <RemoteScreen
      state={state === "view" && mode === "control" && canControl ? "control" : state}
      machineName={machineName}
      lastSeen={lastSeen}
      countdownMs={left}
      machineId={given ? undefined : machineId}
      hostOs={hostOs}
      hostNote={hostNote}
      captureIssue={captureIssue}
      controlNote={controlNote}
      onCancel={() => {
        stopSession();
        sessionRef.current = null;
        router.push("/compute");
      }}
      onStop={() => {
        stopSession();
        sessionRef.current = null;
        router.push("/compute");
      }}
      onAgain={() => restart("view")}
      onMode={given ? undefined : switchMode}
      selfView={selfView}
      video={
        <>
          <div className="relative min-h-0 w-full flex-1">
            <video
              ref={videoRef}
              className="ui-remote-video h-full w-full"
              autoPlay
              playsInline
              muted
              tabIndex={0}
              aria-label={
                canControl
                  ? `Control ${machineName} with your mouse and keyboard`
                  : `${machineName} screen`
              }
              onBlur={releaseInput}
              onPointerCancel={releaseInput}
              onLostPointerCapture={(e) => {
                if (drag.current?.id === e.pointerId) releaseInput();
              }}
              onLoadedData={(e) => {
                const video = e.currentTarget;
                if (!pictureIsLive(video.videoWidth, video.videoHeight)) return;
                console.info("[remote]", sessionRef.current, "first decoded frame");
                pictureRef.current = true;
                setState(
                  (current) => nextViewerState(current, { type: "frame" }) as RemoteScreenState,
                );
              }}
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                setCursor({ x: e.clientX - box.left, y: e.clientY - box.top });
                if (!canControl) return;
                const p = point(e);
                if (p && e.isPrimary) {
                  if (drag.current?.id === e.pointerId) Object.assign(drag.current, p);
                  sendInput({ kind: "move", ...p });
                }
              }}
              onPointerDown={(e) => {
                if (!canControl || !e.isPrimary || drag.current || e.button > 2) return;
                const p = point(e);
                if (!p) return;
                e.currentTarget.focus({ preventScroll: true });
                e.currentTarget.setPointerCapture(e.pointerId);
                const button = e.button === 2 ? "right" : e.button === 1 ? "middle" : "left";
                drag.current = { id: e.pointerId, button, ...p };
                sendInput({ kind: "down", ...p, button });
              }}
              onPointerUp={(e) => {
                const held = drag.current;
                if (!canControl || held?.id !== e.pointerId) return;
                drag.current = null;
                const { x, y } = point(e) ?? held;
                sendInput({ kind: "up", x, y, button: held.button });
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
                heldKeys.current.set(e.code || e.key, e.key);
                sendInput({ kind: "key", key: e.key, down: true });
              }}
              onKeyUp={(e) => {
                if (!canControl) return;
                e.preventDefault();
                const id = e.code || e.key;
                const key = heldKeys.current.get(id);
                heldKeys.current.delete(id);
                if (key) sendInput({ kind: "key", key, down: false });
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
          {canControl && <ControlBar machineName={machineName} sendInput={sendInput} />}
        </>
      }
    />
  );
}

function ControlBar({
  machineName,
  sendInput,
}: {
  machineName: string;
  sendInput: (input: unknown) => void;
}) {
  const [keyboard, setKeyboard] = useState(false);
  const [typed, setTyped] = useState("");
  const [pasteNote, setPasteNote] = useState("");
  return (
    <>
      <div className="ui-remote-actions flex flex-wrap gap-2 p-2">
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          aria-expanded={keyboard}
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
            setKeyboard(true);
            setPasteNote("");
            void (async () => {
              try {
                const text = await navigator.clipboard.readText();

                if (text.length > 500 || /[\r\n]/.test(text)) {
                  setPasteNote("Paste one line of up to 500 characters.");
                  return;
                }
                setTyped(text);
                setPasteNote(
                  text ? "Review the text, then choose Type." : "Your clipboard has no text.",
                );
              } catch {
                setPasteNote("Paste into the text box using your keyboard.");
              }
            })();
          }}
        >
          Paste text
        </button>
      </div>
      {keyboard && pasteNote && (
        <p className="px-3 text-sm" role="status">
          {pasteNote}
        </p>
      )}
      {keyboard && (
        <form
          className="flex gap-2 px-2 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) sendInput({ kind: "type", text: typed });
            setTyped("");
            setPasteNote("");
          }}
        >
          <input
            className="ui-input min-h-11 min-w-0 flex-1"
            maxLength={500}
            autoComplete="off"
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
  );
}
