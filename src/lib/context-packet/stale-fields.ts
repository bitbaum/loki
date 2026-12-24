/**
 * Which of a project's profile fields may be stale (redesign PRD R21.1), for
 * the profile page: the same mark the AI tool's packet carries, with the
 * field's own name and dates, so fixing it is one click where it is read.
 */
import { PROJECT_FIELDS, humanizeAttrKey } from "@/config/project-attrs";
import { isProposalKey } from "@/lib/project-proposals";
import { datedNote, mayBeStale, type Dated } from "./dated";

export type StaleField = {
  key: string;
  label: string;
  value: string;
  /** "changed 27 Jun 2026, 14:02; may be stale". */
  note: string;
};

export function staleFields(
  attrMeta:
    Record<string, { value: string; updatedAt: string; reviewedAt?: string | null }> | undefined,
  /** The clock it is judged against; now, unless a test says otherwise. */
  now: number = Date.now(),
): StaleField[] {
  const labels = new Map<string, string>(PROJECT_FIELDS.map((f) => [f.key, f.label]));
  // The registry's order first (the order the profile is read in), then the
  // fields a person added themselves, by name.
  const order = new Map<string, number>(PROJECT_FIELDS.map((f, i) => [f.key, i]));
  return Object.entries(attrMeta ?? {})
    .filter(([key, meta]) => meta.value.trim().length > 0 && !isProposalKey(key))
    .map(([key, meta]) => {
      const dated: Dated = { changedAt: meta.updatedAt, reviewedAt: meta.reviewedAt ?? null };
      return { key, meta, dated };
    })
    .filter(({ dated }) => mayBeStale(dated, now))
    .sort(
      (a, b) => (order.get(a.key) ?? 1e6) - (order.get(b.key) ?? 1e6) || a.key.localeCompare(b.key),
    )
    .map(({ key, meta, dated }) => ({
      key,
      label: labels.get(key) ?? humanizeAttrKey(key),
      value: meta.value,
      note: datedNote(dated, now),
    }));
}

/** "3 fields may be stale", "1 field may be stale". */
export function staleCountWords(n: number): string {
  return `${n} ${n === 1 ? "field" : "fields"} may be stale`;
}
