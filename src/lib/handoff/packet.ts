/**
 * What the next AI tool is told when it takes work over, as a context packet
 * (R21): the request first, then the plan items, then what is known about the
 * project, each dated. Whole parts are left out when it does not fit, and the
 * packet says which. Behind LOKI_CONTEXT_PACKET; without it the words are
 * handoffContext's, unchanged. Pure.
 */
import { assemblePacket, type PacketPart, type PacketReport } from "@/lib/context-packet/assemble";
import { handoffContext } from "./plan";

/** Estimated tokens. A proposal: the person who runs Loki sets the real one. */
export const HANDOFF_PACKET_TOKENS = 6000;

export function handoffPacket(
  input: Parameters<typeof handoffContext>[0] & {
    /** The project's dossier, already dated line by line; null when not read. */
    profile: string | null;
    now: number;
    budget?: number;
  },
): { text: string; report: PacketReport } {
  const part = (kind: PacketPart["kind"], heading: string, text: string): PacketPart => ({
    kind,
    heading,
    lines: text ? [{ type: "text", text }] : [],
    readAt: input.now,
  });
  return assemblePacket({
    kind: "switch",
    budget: input.budget ?? HANDOFF_PACKET_TOKENS,
    parts: [
      part("instructions", "The work you take over", handoffContext({ ...input, itemIds: [] })),
      part("prd-item", "PRD items", input.itemIds.join(", ")),
      part("profile", "The project", input.profile?.trim() ?? ""),
    ],
  });
}
