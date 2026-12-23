/**
 * The software on a machine (redesign PRD 7.11, the machine profile's point
 * 5; item R12.7): which of the tools a job can need are installed, in which
 * version, and when that was read. The runner reads it
 * (desktop/src/main/machine-info), the Machines page shows it, and placement
 * (lib/compute/placement) compares it with what a job needs.
 *
 * AI tools are not here: a machine reports those with their sign-in state in
 * its own list (lib/machines/ai-tools).
 *
 * Pure. A tool that was not looked for is absent, which reads "not
 * reported"; only a tool that was looked for and not found is "not
 * installed".
 */
export type SoftwareProbe = {
  /** The name a job asks for it by (config/job-needs). */
  id: string;
  label: string;
  /** Commands that print its version; the first that answers counts. */
  commands: ReadonlyArray<readonly [string, ...string[]]>;
  /** Folders under the home folder whose presence also means "installed". */
  homeDirs?: readonly string[];
};

export const SOFTWARE_PROBES: readonly SoftwareProbe[] = [
  { id: "git", label: "git", commands: [["git", "--version"]] },
  { id: "node", label: "Node", commands: [["node", "--version"]] },
  { id: "pnpm", label: "pnpm", commands: [["pnpm", "--version"]] },
  { id: "python", label: "Python", commands: [["python3", "--version"]] },
  { id: "docker", label: "Docker", commands: [["docker", "--version"]] },
  { id: "podman", label: "Podman", commands: [["podman", "--version"]] },
  {
    id: "headless-browser",
    label: "Headless browser",
    commands: [
      ["chromium", "--version"],
      ["chromium-browser", "--version"],
      ["google-chrome", "--version"],
    ],
    // Playwright keeps its own browsers here, on no PATH.
    homeDirs: [".cache/ms-playwright"],
  },
  { id: "ollama", label: "Ollama", commands: [["ollama", "--version"]] },
];

/** The list is read again after this long; software does not change by the minute. */
export const SOFTWARE_REREAD_MS = 30 * 60_000;

export type SoftwareTool = {
  id: string;
  installed: boolean;
  version: string | null;
  /** Ollama's own models; absent when it did not say. */
  models?: string[];
};
export type MachineSoftware = {
  /** When the machine looked, epoch ms. */
  readAt: number;
  tools: SoftwareTool[];
};

/** "git version 2.43.0" → "2.43.0"; "v22.11.0" → "22.11.0"; null when it has none. */
export function versionIn(text: string): string | null {
  return text.match(/\d+(?:\.\d+)+/)?.[0] ?? null;
}

const MODEL_NAME = /^[\w./-]{1,80}(?::[\w.-]{1,40})?$/;

/** The names in `ollama list`, whose first line is a heading. */
export function ollamaModels(text: string): string[] {
  return text
    .split("\n")
    .slice(1)
    .map((line) => line.trim().split(/\s+/)[0] ?? "")
    .filter((name) => MODEL_NAME.test(name))
    .slice(0, 20);
}

/** What a runner sent, kept only where it is well-formed; null when unusable. */
export function sanitizeSoftware(raw: unknown): MachineSoftware | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { readAt?: unknown; tools?: unknown };
  if (typeof r.readAt !== "number" || !Number.isFinite(r.readAt) || r.readAt <= 0) return null;
  if (!Array.isArray(r.tools)) return null;
  const known = new Set(SOFTWARE_PROBES.map((p) => p.id));
  const tools: SoftwareTool[] = [];
  for (const t of r.tools.slice(0, 40) as Array<Record<string, unknown>>) {
    if (!t || typeof t.id !== "string" || !known.has(t.id) || typeof t.installed !== "boolean")
      continue;
    if (tools.some((seen) => seen.id === t.id)) continue;
    const version = typeof t.version === "string" ? versionIn(t.version.slice(0, 40)) : null;
    const models =
      t.installed && Array.isArray(t.models)
        ? t.models.filter((m): m is string => typeof m === "string" && MODEL_NAME.test(m))
        : null;
    tools.push({
      id: t.id,
      installed: t.installed,
      version: t.installed ? version : null,
      ...(models ? { models: models.slice(0, 20) } : {}),
    });
  }
  return { readAt: r.readAt, tools };
}

/** Tool name → installed, for placement. Only tools that were looked for. */
export function softwareInstalled(software: MachineSoftware | null): Record<string, boolean> {
  return Object.fromEntries((software?.tools ?? []).map((t) => [t.id, t.installed]));
}

/**
 * The card's two lines: "Node 22.11.0 · pnpm 10.2.0 · git 2.43.0" and, when
 * some were looked for and not found, "Not installed: Podman, Ollama"; with
 * the time of the reading. Null when the machine sent no list.
 */
export function softwareWords(
  software: MachineSoftware | null,
  clock: (ms: number) => string,
): { installed: string; missing: string | null; read: string } | null {
  if (!software) return null;
  const label = (id: string) => SOFTWARE_PROBES.find((p) => p.id === id)?.label ?? id;
  const order = (t: SoftwareTool) => SOFTWARE_PROBES.findIndex((p) => p.id === t.id);
  const tools = [...software.tools].sort((a, b) => order(a) - order(b));
  const installed = tools
    .filter((t) => t.installed)
    .map((t) => (t.version ? `${label(t.id)} ${t.version}` : label(t.id)));
  const missing = tools.filter((t) => !t.installed).map((t) => label(t.id));
  return {
    installed: installed.length > 0 ? installed.join(" · ") : "None of the tools Loki looks for",
    missing: missing.length > 0 ? `Not installed: ${missing.join(", ")}` : null,
    read: `read ${clock(software.readAt)}`,
  };
}
