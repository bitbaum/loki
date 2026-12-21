"use client";

import { useBodyClass } from "@/hooks/use-body-class";

/** Phone detail owns the screen: tabs step aside, Back stays at the top. */
export function PushedDetail({ active }: { active: boolean }) {
  useBodyClass("fc-detail-push", active);
  return null;
}
