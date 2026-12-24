/**
 * A process nobody can name is not a session a person can open: "pid:3823 ·
 * State not reported" eleven times said nothing (R121). They are one line per
 * AI tool, and say what they are: programs somebody started outside Loki.
 */
type Row = { tab: string; label: string | null; aiTool: string | null };

const isBareProcess = (s: Row) => /^pid:\d+$/.test(s.tab) && !s.label?.trim();

export function splitUnnamed<S extends Row>(rows: readonly S[]): { named: S[]; unnamed: string[] } {
  const counts = new Map<string, number>();
  for (const s of rows.filter(isBareProcess)) {
    const tool = s.aiTool ?? "AI tool";
    counts.set(tool, (counts.get(tool) ?? 0) + 1);
  }
  return {
    named: rows.filter((s) => !isBareProcess(s)),
    unnamed: [...counts].map(([tool, n]) =>
      n === 1
        ? `${tool} is also open once outside Loki`
        : `${tool} is also open ${n} times outside Loki`,
    ),
  };
}
