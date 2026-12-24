/**
 * Mission and vision that somebody other than the owner wrote (R9.1): an AI
 * model, the hand-over from OrangeCat, or a member of the project. Each stays
 * a proposal until the owner confirms it, and no AI tool is told it as a fact
 * (lib/project-signals). Pure.
 */
import { PROJECT_ATTR } from "@/config/project-attrs";
import { PROPOSED_SOURCES, SOURCE_ORANGECAT } from "@/lib/project-signals";

export const PROPOSABLE_KEYS: readonly string[] = [PROJECT_ATTR.MISSION, PROJECT_ATTR.VISION];

const PREFIX = "proposed_";
const MEMBER = "member:";

/** Where a member's wording waits; the field itself keeps the owner's. */
export function proposalKey(key: string): string {
  return PREFIX + key;
}

export function isProposalKey(key: string): boolean {
  return key.startsWith(PREFIX) && PROPOSABLE_KEYS.includes(key.slice(PREFIX.length));
}

export function memberSource(name: string | null | undefined): string {
  return MEMBER + (name?.trim() || "A member");
}

export type FieldProposal = {
  value: string;
  /** Who wrote it, for "Proposed by …". */
  by: string;
  /** The attribute it is stored under: the field itself, or beside it. */
  storedAs: string;
};

type Meta = Readonly<Record<string, { value: string; source: string | null }>> | undefined;

/** The field's own value, when nobody has confirmed it yet. */
export function unconfirmedValue(key: string, meta: Meta): FieldProposal | null {
  const field = meta?.[key];
  if (!PROPOSABLE_KEYS.includes(key) || !field?.value.trim() || !field.source) return null;
  if (!PROPOSED_SOURCES.has(field.source)) return null;
  return {
    value: field.value,
    by: field.source === SOURCE_ORANGECAT ? "OrangeCat" : "Loki",
    storedAs: key,
  };
}

/** What a member would like the field to say. */
export function memberProposal(key: string, meta: Meta): FieldProposal | null {
  const field = meta?.[proposalKey(key)];
  if (!field?.value.trim() || !field.source?.startsWith(MEMBER)) return null;
  return {
    value: field.value,
    by: field.source.slice(MEMBER.length),
    storedAs: proposalKey(key),
  };
}
