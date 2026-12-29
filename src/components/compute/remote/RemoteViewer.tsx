"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Maximize2, Square } from "lucide-react";
import { REMOTE_COPY, type RemotePermission } from "@/lib/remote-session";
import { listenSignals, pointerOnVideo, postSignal, type IceServer } from "./webrtc";

type Props = {
  machineId: string;
  machineName: string;
  permission: RemotePermission;
  sessionId?: string;
};

export function RemoteViewer({ machineId, machineName, permission, sessionId: given }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const sessionRef = useRef<string | null>(given ?? null);
  const [status, setStatus] = useState<string>(REMOTE_COPY.connecting);
  const [canControl, setCanControl] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const screenRef = useRef<{ width: number; height: number } | null>(null);

  const sendInput = useCallback((input: unknown) => {
    const ch = channelRef.current;
    if (ch && ch.readyState === "open") ch.send(JSON.stringify(input));
  }, []);

  useEffect(() => {
    let closed = false;
    let stopListen: (() => void) | undefined;
    (async () => {
      let sessionId = given;
      let iceServers: IceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
      if (!sessionId) {
        const res = await fetch("/api/remote/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ machineId, permission, hostKind: "desktop" }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          session?: { id: string };
          iceServers?: IceServer[];
        };
        if (!res.ok || !body.session) {
          setProblem(
            body.error === "Update Loki Desktop"
              ? REMOTE_COPY.updateDesktop
              : (body.error ?? "Could not start watching that machine."),
          );
          return;
        }
        sessionId = body.session.id;
        if (body.iceServers) iceServers = body.iceServers;
      } else {
        const ice = await fetch("/api/remote/ice")
          .then((r) => r.json())
          .catch(() => null);
        if (ice?.iceServers) iceServers = ice.iceServers;
      }
      if (closed || !sessionId) return;
      sessionRef.current = sessionId;
      setStatus(REMOTE_COPY.waitingHost);

      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      pc.ontrack = (ev) => {
        if (videoRef.current)
          videoRef.current.srcObject = ev.streams[0] ?? new MediaStream([ev.track]);
      };
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === "failed") setProblem(REMOTE_COPY.noDirectPath);
      };
      pc.onicecandidate = (ev) => {
        if (ev.candidate)
          void postSignal(sessionId!, "viewer", { type: "ice", candidate: ev.candidate.toJSON() });
      };
      pc.ondatachannel = (ev) => {
        channelRef.current = ev.channel;
      };

      stopListen = listenSignals(sessionId, "viewer", async (signal) => {
        if (signal.type === "need-consent") {
          setProblem(
            signal.reason === "needs-update"
              ? REMOTE_COPY.updateDesktop
              : signal.reason === "view-only"
                ? REMOTE_COPY.controlOff
                : REMOTE_COPY.consent,
          );
          return;
        }
        if (signal.type === "host-ready") {
          if (typeof signal.screenWidth === "number" && typeof signal.screenHeight === "number")
            screenRef.current = { width: signal.screenWidth, height: signal.screenHeight };
          setCanControl(signal.control === true && permission === "control");
          setStatus(
            signal.control === true && permission === "control"
              ? REMOTE_COPY.liveControl
              : REMOTE_COPY.liveView,
          );
          if (signal.control !== true && permission === "control")
            setProblem(REMOTE_COPY.controlOff);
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
          setStatus("The session ended.");
          setCanControl(false);
        }
      });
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
    const onHide = () => {
      const id = sessionRef.current;
      if (!id) return;
      void fetch(`/api/remote/sessions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop: true }),
        keepalive: true,
      });
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      closed = true;
      window.clearInterval(beat);
      window.removeEventListener("pagehide", onHide);
      stopListen?.();
      pcRef.current?.close();
      onHide();
    };
  }, [given, machineId, permission]);

  const point = (e: React.PointerEvent<HTMLVideoElement>) => {
    const video = videoRef.current;
    if (!video) return null;
    return pointerOnVideo(video, e.clientX, e.clientY, screenRef.current);
  };

  async function goFull() {
    const el = stageRef.current;
    if (el && !document.fullscreenElement) await el.requestFullscreen().catch(() => {});
    else if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  }

  return (
    <div ref={stageRef} className="ui-remote-stage flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-text-secondary" role="status">
          {machineName}: {status}
        </p>
        <button type="button" className="ui-btn-secondary min-h-11" onClick={() => void goFull()}>
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
          Full screen
        </button>
        {canControl && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => setKeyboard((k) => !k)}
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            Keyboard
          </button>
        )}
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          onClick={() => {
            const id = sessionRef.current;
            if (id)
              void fetch(`/api/remote/sessions/${id}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ stop: true }),
              });
            setStatus("Stopped.");
          }}
        >
          <Square className="h-4 w-4" aria-hidden="true" />
          Stop
        </button>
      </div>
      {problem && (
        <p className="text-sm text-text-secondary" role="status">
          {problem}
        </p>
      )}
      <video
        ref={videoRef}
        className="ui-remote-video"
        autoPlay
        playsInline
        muted
        tabIndex={0}
        onPointerMove={(e) => {
          if (!canControl) return;
          const p = point(e);
          if (p) sendInput({ kind: "move", ...p });
        }}
        onPointerDown={(e) => {
          if (!canControl) return;
          (e.target as HTMLVideoElement).setPointerCapture(e.pointerId);
          const p = point(e);
          if (p) sendInput({ kind: "down", ...p, button: e.button === 2 ? "right" : "left" });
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
        onPaste={(e) => {
          if (!canControl) return;
          const text = e.clipboardData.getData("text");
          if (text) sendInput({ kind: "clipboard", text });
        }}
      />
      {keyboard && canControl && (
        <form
          className="flex gap-2"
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
            placeholder={`Type on ${machineName}`}
            aria-label={`Type on ${machineName}`}
            autoCapitalize="off"
            autoCorrect="off"
          />
          <button type="submit" className="ui-btn-primary min-h-11" disabled={!typed}>
            Type
          </button>
          {(["Escape", "Backspace", "Enter"] as const).map((key) => (
            <button
              key={key}
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => {
                sendInput({ kind: "key", key, down: true });
                sendInput({ kind: "key", key, down: false });
              }}
            >
              {key === "Enter" ? "Enter" : key === "Backspace" ? "Backspace" : "Esc"}
            </button>
          ))}
        </form>
      )}
    </div>
  );
}
