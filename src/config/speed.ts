/** Words of Compute → Speed (components/machines/SpeedPanel). */
export const SPEED_COPY = {
  intro:
    "Before a change goes live, machines check it and build it. This shows how long that took for one project over the last seven days, how much of that time produced nothing, and what to fix first.",
  learn: "How a change goes live, step by step",
  reading: "Reading the last seven days from GitHub…",
  failed: "This did not load. Reload the page.",
  project: "Project",
  window: (repo: string) => `${repo}, the last seven days`,
  share: (percent: number) => `${percent}% of run time ended with no result`,
  noShare: "No run time recorded",
  totals: (runs: number, total: string, thrown: string) =>
    `${runs} runs lasted ${total} in all. ${thrown} of that was cancelled, failed, or spent on a change that was closed.`,
  changes: (opened: number, merged: number) =>
    `${opened} ${opened === 1 ? "change" : "changes"} opened, ${merged} merged.`,
  medianMerge: (time: string) => `From opened to merged, the middle one took ${time}.`,
  free: "This repository is public, so GitHub's machines cost nothing for it.",
  metered: "This repository is private, so GitHub counts these minutes against the plan.",
  place: "Where its checks should run",
  best: "Best for this project",
  other: "Other places",
  noOther: "No other place fits that.",
  findings: "What it cost, worst first",
  slow: "What slows it down",
  slowFailed: "This could not be read just now. Open the tab again to try once more.",
  slowNothing: "Nothing stood out in the last seven days.",
  slowMore: "All figures on Compute",
  slowAll: (n: number) => `All ${n} on Compute`,
  fix: "Fix:",
  why: "Why, and which changes",
  notCovered: "What this does not cover yet",
  quiet: (repo: string) => `No run was recorded for ${repo} in the last seven days.`,
} as const;
