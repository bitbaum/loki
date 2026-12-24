/**
 * The measured numbers of a build against the proposed budgets (R22): what was
 * measured, what missed, and what was not measured and why. It changes no
 * number and fails nothing; the page-size ratchet is the check that can. Pure.
 */
export type PageVitals = {
  name: string;
  /** Milliseconds to the largest paint; the median of the visits. */
  lcp: number;
  cls: number;
  /** The slowest answer to a tap, in milliseconds; null when none was timed. */
  tap: number | null;
  /** Compressed JavaScript sent, in bytes. */
  js: number;
};
export type EndpointTimes = { path: string; status: number; ms: number[] };

/** Proposed, not decided: a miss is reported, never hidden. */
export const BUDGET = { lcp: 2500, cls: 0.1, tap: 200, js: 200 * 1024, endpointP95: 300 } as const;

export const median = (xs: readonly number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
export const percentile = (xs: readonly number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil((p / 100) * xs.length) - 1)] ?? 0;

const mark = (text: string, over: boolean) => (over ? `**${text}**` : text);

export function vitalsReport(input: {
  pages: readonly PageVitals[];
  endpoints: readonly EndpointTimes[];
  failed: readonly string[];
  at: Date;
  visits: number;
}): string {
  const pages = input.pages.map(
    (p) =>
      `| ${p.name} | ${mark(`${(p.lcp / 1000).toFixed(2)} s`, p.lcp > BUDGET.lcp)} | ${mark(p.cls.toFixed(3), p.cls > BUDGET.cls)} | ${p.tap === null ? "not timed" : mark(`${Math.round(p.tap)} ms`, p.tap > BUDGET.tap)} | ${mark(`${Math.round(p.js / 1024)} kB`, p.js > BUDGET.js)} |`,
  );
  const endpoints = input.endpoints.map((e) => {
    const p95 = percentile(e.ms, 95);
    return `| ${e.path} | ${e.status} | ${Math.round(percentile(e.ms, 50))} ms | ${mark(`${Math.round(p95)} ms`, p95 > BUDGET.endpointP95)} |`;
  });
  return [
    `# Speed of the signed-in screens, measured ${input.at.toISOString().slice(0, 16)} UTC`,
    "",
    `The built app with the showcase account, on a phone profile: 390 px, processor slowed 4 times, a 4G connection. Median of ${input.visits} visits. **Bold** is over the proposed budget.`,
    "",
    "| Screen | Largest paint | Layout shift | Answer to a tap | JavaScript sent |",
    "|---|---|---|---|---|",
    ...pages,
    "",
    "| Read endpoint | Answer | p50 | p95 |",
    "|---|---|---|---|",
    ...endpoints,
    "",
    ...input.failed.map((why) => `- Not measured: ${why}`),
    "- Not measured here: the echo of a typed key and the first output in the Terminal, which need a connected machine. These endpoint times are of a build machine with one visitor, not of the server.",
    "",
  ].join("\n");
}
