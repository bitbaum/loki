"use client";

import { useEffect, useRef, useState } from "react";
import type { BuilderChannel } from "@/lib/event-stream-types";
import {
  BUSY_BEFORE_MS,
  deliveryOf,
  type DeliveryState,
  type ScreenChunk,
  type SentMessage,
} from "@/lib/message-delivery";
import { runnerTransport } from "./terminal-transport";

const WATCH_MS = 45_000;

/**
 * Follows one typed message by watching the session's screen: from the first
 * letter in the box (so its state before the send is known) until the agent
 * has it, or 45 seconds.
 */
export function useMessageDelivery(input: {
  tab: string;
  channel: BuilderChannel;
  /** Something is being written, and the session is live. */
  writing: boolean;
}): {
  message: SentMessage | null;
  state: DeliveryState;
  sent: (text: string) => void;
  clear: () => void;
} {
  const { tab, channel, writing } = input;
  const [message, setMessage] = useState<SentMessage | null>(null);
  const [state, setState] = useState<DeliveryState>("sent");
  const chunks = useRef<ScreenChunk[]>([]);
  /** Since when the live screen has been watched without a gap. */
  const liveSince = useRef<number | null>(null);
  const settled = state !== "sent" && state !== "delivered";
  const watch = writing || (message !== null && !settled);

  useEffect(() => {
    if (!watch) return;
    // A whole screen drawn again (on connecting, or after a gap) is not news;
    // only what is added to it afterwards is.
    let whole = false;
    let cached = false;
    const stop = runnerTransport(tab, channel).connect({
      onCached: (value) => {
        cached = value;
      },
      onReset: () => {
        whole = true;
      },
      onOutput: (data) => {
        if (whole) {
          whole = false;
          if (!cached) liveSince.current = Date.now();
          return;
        }
        const text = typeof data === "string" ? data : new TextDecoder().decode(data);
        chunks.current = [...chunks.current.slice(-199), { at: Date.now(), text }];
      },
      onStatus: () => {},
      onConnected: (connected) => {
        if (!connected) liveSince.current = null;
      },
    });
    return () => {
      stop();
      chunks.current = [];
      liveSince.current = null;
    };
  }, [watch, tab, channel]);

  useEffect(() => {
    if (!message || settled) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const since = liveSince.current;
      setState(deliveryOf(message, chunks.current, now, since !== null && since <= message.at));
      if (now - message.at > WATCH_MS) setMessage(null);
    }, 500);
    return () => window.clearInterval(timer);
  }, [message, settled]);

  // Picked up is good news: it goes by itself. Not delivered stays.
  useEffect(() => {
    if (state !== "picked-up") return;
    const timer = window.setTimeout(() => setMessage(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [state]);

  return {
    message,
    state,
    sent: (text) => {
      const at = Date.now();
      const last = chunks.current.at(-1);
      setState("sent");
      setMessage({ text, at, busy: Boolean(last && at - last.at < BUSY_BEFORE_MS) });
    },
    clear: () => setMessage(null),
  };
}
