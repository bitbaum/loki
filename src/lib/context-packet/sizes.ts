/**
 * How big today's context packets are (redesign PRD R21, its first step):
 * "measure and record the size of today's packets so G can set the budget".
 *
 * Every dispatch already keeps the prompt it sent (prompt_history
 * .resolved_prompt), so the measure is a read of what was sent, by kind of
 * work. Pure: given lengths, it reports. Tokens are an estimate (characters
 * over four, the same estimate as lib/context-packet/assemble), and the report
 * says so.
 */
export type PacketSizeRow = {
  /** The kind of work the prompt was for (the dispatch's intent). */
  kind: string;
  /** How many prompts were measured. */
  count: number;
  /** Estimated tokens: half were at most this. */
  p50: number;
  /** Nine in ten were at most this. */
  p90: number;
  max: number;
};

const at = (sorted: readonly number[], share: number) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))]!;

/** One row per kind, the most common first; and one row for all of them. */
export function packetSizes(prompts: ReadonlyArray<{ kind: string; characters: number }>): {
  rows: PacketSizeRow[];
  all: PacketSizeRow | null;
} {
  const row = (kind: string, lengths: number[]): PacketSizeRow => {
    const tokens = lengths.map((n) => Math.ceil(n / 4)).sort((a, b) => a - b);
    return {
      kind,
      count: tokens.length,
      p50: at(tokens, 0.5),
      p90: at(tokens, 0.9),
      max: tokens.at(-1)!,
    };
  };
  const byKind = new Map<string, number[]>();
  const everything: number[] = [];
  for (const p of prompts) {
    // A prompt with no text was never sent as one; it is not a size of zero.
    if (!Number.isFinite(p.characters) || p.characters <= 0) continue;
    byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p.characters]);
    everything.push(p.characters);
  }
  const rows = [...byKind.entries()]
    .map(([kind, lengths]) => row(kind, lengths))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
  return { rows, all: everything.length > 0 ? row("all kinds", everything) : null };
}

/** The report as a small table of plain text, with what the numbers are. */
export function packetSizesReport(
  measured: ReturnType<typeof packetSizes>,
  period: { days: number },
): string {
  if (!measured.all) {
    return `No prompt was sent in the last ${period.days} days, so there is nothing to measure.`;
  }
  const lines = [
    `Prompts sent in the last ${period.days} days, in estimated tokens (characters over four; an estimate, it errs high for plain English).`,
    "",
    "| Kind of work | Prompts | Half at most | Nine in ten at most | Largest |",
    "|---|---|---|---|---|",
    ...[...measured.rows, measured.all].map(
      (r) => `| ${r.kind} | ${r.count} | ${r.p50} | ${r.p90} | ${r.max} |`,
    ),
  ];
  return lines.join("\n");
}
