"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { joinDesk } from "@/hooks/use-desk";
import { moveNamesToDesk } from "./move-names";

/**
 * Puts this window on the person's desk while they are signed in (R25), and
 * opens what they send here from another device. Draws nothing.
 */
export function DeskPresence() {
  const router = useRouter();
  useEffect(() => {
    const leave = joinDesk((go) => {
      // Only a page of Loki's own Terminal can be sent.
      if (go.href.startsWith("/terminal?")) router.push(go.href);
    });
    void moveNamesToDesk();
    return leave;
  }, [router]);
  return null;
}
