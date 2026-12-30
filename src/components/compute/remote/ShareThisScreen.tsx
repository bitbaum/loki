"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { REMOTE_COPY } from "@/lib/remote-session";
import { useHideDesktopDownload } from "@/components/desktop/ConnectThisComputer";
import { listenSignals, postSignal, type IceServer } from "./webrtc";

export function ShareThisScreen() {
  const insideDesktop = useHideDesktopDownload();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [watchUrl, setWatchUrl] = useState<string | null>(null);
  const [status, setStatus] = useState(
    "Share this screen so you can watch it from another device.",
  );
  const [error, setError] = useState<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionRef = useRef<string | null>(null);
  const beatRef = useRef<number | null>(null);

  useEffect(() => {
    const onHide = () => stop();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      stop();
    };
  }, []);

  async function start() {
    setError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError(
        "This browser cannot share the screen. Open Loki in a current browser on the computer.",
      );
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    } catch {
      setError(
        "Screen sharing was not allowed. Choose Share this screen again and pick the screen.",
      );
      return;
    }
    streamRef.current = stream;
    if (videoRef.current) videoRef.current.srcObject = stream;
    const res = await fetch("/api/remote/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ machineId: "browser", permission: "view", hostKind: "browser" }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      session?: { id: string };
      iceServers?: IceServer[];
    };
    if (!res.ok || !body.session) {
      setError(body.error ?? "Could not start sharing.");
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const id = body.session.id;
    sessionRef.current = id;
    setSessionId(id);
    setWatchUrl(`${window.location.origin}/compute/watch/${id}`);
    setStatus("Sharing. Keep this tab open.");
    const beat = () => {
      const live = sessionRef.current;
      if (!live) return;
      void fetch(`/api/remote/sessions/${live}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ beat: true, role: "host" }),
      }).then((res) => {
        if (!res.ok) stop();
      });
    };
    beat();
    if (beatRef.current) window.clearInterval(beatRef.current);
    beatRef.current = window.setInterval(beat, 15_000);

    const pc = new RTCPeerConnection({ iceServers: body.iceServers ?? [] });
    pcRef.current = pc;
    for (const track of stream.getTracks()) pc.addTrack(track, stream);
    pc.onicecandidate = (ev) => {
      if (ev.candidate)
        void postSignal(id, "host", { type: "ice", candidate: ev.candidate.toJSON() });
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await postSignal(id, "host", { type: "offer", sdp: offer.sdp });
    await postSignal(id, "host", { type: "host-ready", permission: "view", control: false });

    listenSignals(id, "host", async (signal) => {
      if (signal.type === "answer" && typeof signal.sdp === "string") {
        await pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
      }
      if (signal.type === "ice" && signal.candidate) {
        await pc.addIceCandidate(signal.candidate as RTCIceCandidateInit).catch(() => {});
      }
      if (signal.type === "hangup") stop();
    });

    stream.getVideoTracks()[0]?.addEventListener("ended", () => stop());
  }

  function stop() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();
    if (beatRef.current) window.clearInterval(beatRef.current);
    beatRef.current = null;
    const id = sessionRef.current;
    sessionRef.current = null;
    if (id)
      void fetch(`/api/remote/sessions/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stop: true }),
        keepalive: true,
      });
    setSessionId(null);
    setWatchUrl(null);
    setStatus("Sharing stopped.");
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary">{REMOTE_COPY.tabMustStayOpen}</p>
      <p className="text-sm text-text-secondary">{REMOTE_COPY.viewOnlyBrowser}</p>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <p className="text-sm text-text-primary" role="status">
        {status}
      </p>
      <div className="flex flex-wrap gap-2">
        {!sessionId ? (
          <button type="button" className="ui-btn-primary min-h-11" onClick={() => void start()}>
            Share this screen
          </button>
        ) : (
          <button type="button" className="ui-btn-secondary min-h-11" onClick={stop}>
            Stop sharing
          </button>
        )}
        {!insideDesktop && (
          <Link href="/download" className="ui-btn-secondary min-h-11">
            Get Loki Desktop for full control
          </Link>
        )}
      </div>
      {watchUrl && (
        <p className="break-all text-sm text-text-secondary">
          Watch from another device, signed in as you:{" "}
          <a className="underline underline-offset-2" href={watchUrl}>
            {watchUrl}
          </a>
        </p>
      )}
      <video
        ref={videoRef}
        className={sessionId ? "max-h-64 w-full bg-surface-base" : "hidden"}
        autoPlay
        playsInline
        muted
      />
    </div>
  );
}
