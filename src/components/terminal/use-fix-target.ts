"use client";

import { useMemo } from "react";
import { typeMessage } from "@/lib/session-keystrokes";
import type { FixTarget } from "@/lib/browser-fix";

/** The open session as the browser's "Fix this" target: its name and a send
 *  that types the message as the session box does (lib/session-keystrokes). */
export function useFixTarget(
  session: string | null,
  onKey: (bytes: string) => void | Promise<void>,
): FixTarget | undefined {
  return useMemo(
    () =>
      session ? { session, send: (message: string) => typeMessage(onKey, message) } : undefined,
    [session, onKey],
  );
}
