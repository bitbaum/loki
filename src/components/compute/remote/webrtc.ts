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
): { x: number; y: number } | null {
  const rect = video.getBoundingClientRect();
  if (!rect.width || !rect.height || !video.videoWidth) return null;
  const x = ((clientX - rect.left) / rect.width) * video.videoWidth;
  const y = ((clientY - rect.top) / rect.height) * video.videoHeight;
  return {
    x: Math.max(0, Math.min(video.videoWidth - 1, Math.round(x))),
    y: Math.max(0, Math.min(video.videoHeight - 1, Math.round(y))),
  };
}
