/**
 * The advice for a computer, written as a request to Evig, which fits parts
 * and sells upgraded used computers (R131). It travels behind the # of the
 * address, which a browser never sends: Evig gets it only when the person has
 * read it in Evig's form and sends it. What the computer is and what it needs,
 * nothing else: no name, no address, no serial number.
 *
 * Pure.
 */
import { FLEET_SITES } from "@/config/fleet-sites";
import type { ImproveAdvice } from "./improve";
import { slotsLine } from "./memory-slots";
import { friendlyName, type MachineProfile } from "./profile";

const EVIG = FLEET_SITES.find((s) => s.name === "evig")!.url;

export function evigRequest(profile: MachineProfile, advice: ImproveAdvice): string | null {
  const wrong = advice.checks.filter((c) => c.fixable);
  if (!advice.best && wrong.length === 0) return null;
  const slots = slotsLine(profile.memorySlots);
  const note = [
    `My computer: ${[friendlyName(profile) ?? profile.model ?? "not known", profile.processor].filter(Boolean).join(", ")}`,
    slots && `Memory now: ${slots}`,
    advice.best && `What I need: ${advice.best.title}. ${advice.best.buy}`,
    ...wrong.map((c) => `${c.part}: ${c.says}`),
  ]
    .filter(Boolean)
    .join("\n");
  const choice = advice.replace ? "used" : "mine";
  return `${EVIG}/en/builders#request-${choice}?${new URLSearchParams({ note })}`;
}
