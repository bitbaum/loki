/**
 * Map a point on the viewer picture to the portal stream.
 * The stream size is the chosen monitor, not the primary display.
 * A scaled picture is larger than the stream; the pointer uses stream pixels.
 */
export type StreamBox = {
  width: number;
  height: number;
  /** Where this monitor sits on the desktop. Pointer coords stay stream-local. */
  x?: number;
  y?: number;
};

export function streamPoint(
  videoX: number,
  videoY: number,
  video: { width: number; height: number },
  stream: StreamBox,
): { x: number; y: number } | null {
  if (video.width <= 0 || video.height <= 0 || stream.width <= 0 || stream.height <= 0) return null;
  const x = (videoX / video.width) * stream.width;
  const y = (videoY / video.height) * stream.height;
  return {
    x: Math.max(0, Math.min(stream.width - 1, Math.round(x))),
    y: Math.max(0, Math.min(stream.height - 1, Math.round(y))),
  };
}

/** Two monitors of different sizes: the chosen stream is the one that was picked. */
export function chosenStream(monitors: readonly StreamBox[], picked: number): StreamBox | null {
  return monitors[picked] ?? null;
}
