import { Laptop, Smartphone, Tablet, type LucideIcon } from "lucide-react";
import type { SentTo } from "@/hooks/use-desk";
import type { DeskDevice, DeskKind, DeskScreen } from "@/lib/desk/rules";
import { timeAgo } from "@/lib/dates";

export const DEVICE_ICON: Record<DeskKind, LucideIcon> = {
  computer: Laptop,
  phone: Smartphone,
  tablet: Tablet,
};

/** "open", "in the background" or when it was last used. */
export function deviceStateWords(d: DeskDevice): string {
  if (d.here) return "This device";
  if (d.state === "open") return "Open now";
  if (d.state === "away") return "Open in the background";
  return `Last open ${timeAgo(Date.parse(d.lastSeenAt))}`;
}

export function screenWords(screen: DeskScreen | null): string {
  if (!screen) return "Screen not reported";
  const size = `Screen ${screen.width} × ${screen.height}`;
  return screen.more ? `${size}, and another one it does not describe` : size;
}

/** What happened to a session sent to a device. */
export function sentWords(reached: SentTo | null, name: string): string {
  if (reached === "open") return `Opening on ${name}.`;
  if (reached === "notified") return `${name} is not open. It got a notification to tap.`;
  if (reached === "later")
    return `${name} is not open. The session opens there if you open Loki on it within 10 minutes.`;
  return "It could not be sent. Check your connection and try again.";
}
