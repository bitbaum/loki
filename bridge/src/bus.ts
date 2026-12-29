// Pluggable event bus for Loki Bridge.
//
// Default: Postgres LISTEN/NOTIFY (`ListenLoop`), zero extra infrastructure.
// Scale-out: set BRIDGE_REDIS_URL (`redis://...` or `rediss://...`) to consume
// the same `fc:state` channel from Redis Pub/Sub across horizontally sharded
// Bridge edge processes — zero external npm dependencies (minimal RESP2 client).

import net from "node:net";
import tls from "node:tls";
import { URL } from "node:url";
import { ListenLoop } from "./listen.js";
import type { ChangeEvent, FastLaneEvent } from "./types.js";

export const BRIDGE_CHANNEL = "fc:state";
const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 30_000;

export type BridgeEvent = ChangeEvent | FastLaneEvent;
export type BridgeListener = (event: BridgeEvent) => void;

export interface EventBus {
  readonly kind: "postgres" | "redis";
  start(): Promise<void>;
  stop(): void;
}

/** Parse a JSON event payload from either Postgres NOTIFY or Redis Pub/Sub. */
export function parseEventPayload(payload: string): BridgeEvent | null {
  try {
    const parsed = JSON.parse(payload) as Record<string, unknown>;
    if (parsed.kind === "rawkey" || parsed.kind === "resize") {
      if (typeof parsed.u !== "string" || typeof parsed.tab !== "string") return null;
      return parsed as unknown as FastLaneEvent;
    }
    const event = parsed as unknown as ChangeEvent;
    if (!event.t || !event.u || !event.op) return null;
    return event;
  } catch {
    return null;
  }
}

/** Encode a RESP2 array command (e.g. ["SUBSCRIBE", "fc:state"]). */
export function encodeRespCommand(parts: readonly string[]): string {
  const chunks = [`*${parts.length}\r\n`];
  for (const part of parts) {
    chunks.push(`$${Buffer.byteLength(part, "utf8")}\r\n${part}\r\n`);
  }
  return chunks.join("");
}

/**
 * Incrementally parse complete RESP2 array frames (e.g. pub/sub `message`
 * pushes) out of a streaming TCP buffer, returning remaining incomplete bytes.
 * Simple lines (+OK, -ERR, :1) are consumed cleanly without failing the stream.
 */
export function parseRespFrames(buffer: string): { frames: string[][]; rest: string } {
  const frames: string[][] = [];
  let offset = 0;
  while (offset < buffer.length) {
    const prefix = buffer[offset];
    if (prefix === "+" || prefix === "-" || prefix === ":") {
      const nl = buffer.indexOf("\r\n", offset);
      if (nl === -1) break;
      offset = nl + 2;
      continue;
    }
    if (prefix !== "*") {
      const nl = buffer.indexOf("\r\n", offset);
      if (nl === -1) break;
      offset = nl + 2;
      continue;
    }
    const headerEnd = buffer.indexOf("\r\n", offset);
    if (headerEnd === -1) break;
    const count = parseInt(buffer.slice(offset + 1, headerEnd), 10);
    if (!Number.isInteger(count) || count < 0 || count > 32) {
      offset = headerEnd + 2;
      continue;
    }
    let cursor = headerEnd + 2;
    const items: string[] = [];
    let incomplete = false;
    for (let i = 0; i < count; i++) {
      if (cursor >= buffer.length) {
        incomplete = true;
        break;
      }
      const kind = buffer[cursor];
      if (kind === "$") {
        const lenEnd = buffer.indexOf("\r\n", cursor);
        if (lenEnd === -1) {
          incomplete = true;
          break;
        }
        const byteLen = parseInt(buffer.slice(cursor + 1, lenEnd), 10);
        if (byteLen < 0) {
          items.push("");
          cursor = lenEnd + 2;
          continue;
        }
        const valueStart = lenEnd + 2;
        const valueEnd = valueStart + byteLen;
        if (valueEnd + 2 > buffer.length) {
          incomplete = true;
          break;
        }
        items.push(buffer.slice(valueStart, valueEnd));
        cursor = valueEnd + 2;
      } else if (kind === ":" || kind === "+" || kind === "-") {
        const lineEnd = buffer.indexOf("\r\n", cursor);
        if (lineEnd === -1) {
          incomplete = true;
          break;
        }
        items.push(buffer.slice(cursor + 1, lineEnd));
        cursor = lineEnd + 2;
      } else {
        incomplete = true;
        break;
      }
    }
    if (incomplete) break;
    frames.push(items);
    offset = cursor;
  }
  return { frames, rest: buffer.slice(offset) };
}

class PostgresEventBus implements EventBus {
  readonly kind = "postgres" as const;
  private readonly loop: ListenLoop;

  constructor(connectionString: string, onEvent: BridgeListener) {
    this.loop = new ListenLoop(connectionString, onEvent);
  }

  start(): Promise<void> {
    return this.loop.start();
  }

  stop(): void {
    this.loop.stop();
  }
}

class RedisEventBus implements EventBus {
  readonly kind = "redis" as const;
  private socket: net.Socket | null = null;
  private stopped = false;
  private reconnectMs = RECONNECT_MIN_MS;

  constructor(
    private readonly redisUrl: string,
    private readonly onEvent: BridgeListener,
    private readonly channel = BRIDGE_CHANNEL,
  ) {}

  async start(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.openOnce();
        this.reconnectMs = RECONNECT_MIN_MS;
      } catch (err) {
        console.warn(`[bus:redis] connection failed: ${(err as Error).message}`);
      }
      if (this.stopped) return;
      console.warn(`[bus:redis] reconnecting in ${this.reconnectMs}ms`);
      await new Promise((r) => setTimeout(r, this.reconnectMs));
      this.reconnectMs = Math.min(this.reconnectMs * 2, RECONNECT_MAX_MS);
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  private openOnce(): Promise<void> {
    const parsed = new URL(this.redisUrl);
    const useTls = parsed.protocol === "rediss:";
    const host = parsed.hostname || "127.0.0.1";
    const port = parsed.port ? parseInt(parsed.port, 10) : 6379;
    const password = parsed.password ? decodeURIComponent(parsed.password) : "";
    const username = parsed.username ? decodeURIComponent(parsed.username) : "";

    return new Promise<void>((resolve) => {
      const sock = useTls
        ? tls.connect({ host, port, servername: host })
        : net.createConnection({ host, port });
      this.socket = sock;
      let buf = "";

      sock.setEncoding("utf8");
      sock.on("connect", () => {
        console.log(`[bus:redis] connected to ${host}:${port}, subscribing '${this.channel}'`);
        if (password) {
          sock.write(
            username
              ? encodeRespCommand(["AUTH", username, password])
              : encodeRespCommand(["AUTH", password]),
          );
        }
        sock.write(encodeRespCommand(["SUBSCRIBE", this.channel]));
      });
      sock.on("data", (chunk: string) => {
        buf += chunk;
        const { frames, rest } = parseRespFrames(buf);
        buf = rest;
        for (const frame of frames) {
          if (frame[0] !== "message" || frame[1] !== this.channel || !frame[2]) continue;
          const event = parseEventPayload(frame[2]);
          if (event) this.onEvent(event);
        }
      });
      sock.on("error", (err) => {
        console.warn(`[bus:redis] socket error: ${err.message}`);
      });
      sock.on("close", () => {
        if (this.socket === sock) this.socket = null;
        resolve();
      });
      if (this.stopped) {
        sock.destroy();
        resolve();
      }
    });
  }
}

export function createEventBus(opts: {
  databaseUrl: string;
  redisUrl?: string | null;
  onEvent: BridgeListener;
}): EventBus {
  const redis = opts.redisUrl?.trim();
  if (redis && /^rediss?:\/\//i.test(redis)) {
    return new RedisEventBus(redis, opts.onEvent);
  }
  return new PostgresEventBus(opts.databaseUrl, opts.onEvent);
}
