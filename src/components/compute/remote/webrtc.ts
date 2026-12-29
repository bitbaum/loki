/** Browser WebRTC helpers for a remote session. Signalling goes through Loki. */

export type IceServer = { urls: string; username?: string; credential?: string };

export async function postSignal(sessionId: string, role: "host" | "viewer", signal: unknown) {
  await fetch(`/api/remote/sessions/${sessionId}/signal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role, signal }),
  });
}

export function listenSignals(
  sessionId: string,
  role: "host" | "viewer",
  onSignal: (signal: Record<string, unknown>) => void,
): () => void {
  const es = new EventSource(`/api/remote/sessions/${sessionId}/signal?role=${role}`);
  es.addEventListener("signal", (e) => {
    try {
      onSignal(JSON.parse((e as MessageEvent<string>).data) as Record<string, unknown>);
    } catch {
      /* ignore */
    }
  });
  return () => es.close();
}

export function pointerOnVideo(
  video: HTMLVideoElement,
  clientX: number,
  clientY: number,
  screen?: { width: number; height: number } | null,
): { x: number; y: number } | null {
  const rect = video.getBoundingClientRect();
  if (!rect.width || !rect.height || !video.videoWidth) return null;
  const scale = Math.min(rect.width / video.videoWidth, rect.height / video.videoHeight);
  const drawnW = video.videoWidth * scale;
  const drawnH = video.videoHeight * scale;
  const left = rect.left + (rect.width - drawnW) / 2;
  const top = rect.top + (rect.height - drawnH) / 2;
  if (clientX < left || clientY < top || clientX > left + drawnW || clientY > top + drawnH)
    return null;
  const vx = ((clientX - left) / drawnW) * video.videoWidth;
  const vy = ((clientY - top) / drawnH) * video.videoHeight;
  const sw = screen?.width || video.videoWidth;
  const sh = screen?.height || video.videoHeight;
  const x = (vx / video.videoWidth) * sw;
  const y = (vy / video.videoHeight) * sh;
  return {
    x: Math.max(0, Math.min(sw - 1, Math.round(x))),
    y: Math.max(0, Math.min(sh - 1, Math.round(y))),
  };
}
