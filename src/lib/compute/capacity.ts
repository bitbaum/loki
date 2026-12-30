/**
 * The three questions Compute answers first (R75): which AI tools work, which
 * are out and until when, and where the next job goes. Then, when little is
 * left, what could be added (R89 point 5). Read from what the machines
 * reported; nothing here starts, buys or connects anything. Pure.
 */
import type { LaunchMachineView } from "@/lib/agents/launch-options";
import { recommendLaunch } from "@/lib/agents/launch-recommend";
import { formatReset } from "@/lib/tool-state-label";

export type CapacityExtras = {
  id: "cloud" | "local";
  gpus: readonly string[];
  /** null: Ollama is not there or was not looked for. */
  ollama: { models: readonly string[] | null } | null;
};

export type CapacityAdvice = { text: string; href: string; label: string; external?: boolean };

export type CapacitySummary = {
  /** `left`: share of its limit, tightest machine; null when no machine read it. */
  works: Array<{ tool: string; where: string[]; left: number | null }>;
  out: Array<{ tool: string; where: string; until: string | null }>;
  /** Off on this account until its owner turns it on: Loki never uses these. */
  off: string[];
  /** "A new session goes to Codex on Loki Cloud and starts at once." */
  next: string;
  /** False when an online machine sent no tool list. */
  toolsRead: boolean;
  /** Models that run on the account's own machines. */
  local: Array<{ machine: string; models: string[] }>;
  /** Empty while there is enough. */
  advice: CapacityAdvice[];
};

const TLONIX = "https://tlonix.com";
const ORANGECAT = "https://orangecat.ch";

export function capacitySummary(input: {
  machines: readonly LaunchMachineView[];
  extras: readonly CapacityExtras[];
  /** Starts already in line on each machine: a new one comes after them. */
  queued?: Partial<Record<"cloud" | "local", number>>;
  timeZone?: string;
}): CapacitySummary {
  const online = input.machines.filter((m) => m.online);
  const reporting = input.machines.filter((m) => !m.online && m.lastSeen);
  const extra = (id: string) => input.extras.find((e) => e.id === id) ?? null;

  const works = new Map<string, { last: boolean; where: string[]; left: number | null }>();
  const off = new Set<string>();
  const out: CapacitySummary["out"] = [];
  for (const m of online) {
    for (const t of m.tools) {
      if (t.startable) {
        const row = works.get(t.label) ?? { last: t.lastResort, where: [], left: null };
        row.where.push(m.name);
        if (t.left != null) row.left = Math.min(row.left ?? 1, t.left);
        works.set(t.label, row);
      } else if (t.state === "out_of_limit") {
        out.push({ tool: t.label, where: m.name, until: formatReset(t.resetAt, input.timeZone) });
      } else if (t.state === "turned_off") {
        off.add(t.label);
      }
    }
  }
  const ready = [...works].filter(([, w]) => !w.last);

  const pick = recommendLaunch({
    machines: input.machines,
    projects: [],
    activeProject: null,
    preferredChannel: null,
  });
  const where = input.machines.find((m) => m.id === pick.machineId);
  const tool = where?.tools.find((t) => t.id === pick.toolId && t.startable && !t.lastResort);
  const ahead = where ? (input.queued?.[where.id] ?? 0) : 0;
  const when = where?.wait
    ? `. ${where.wait}`
    : ahead > 0
      ? `, after the ${ahead === 1 ? "one" : ahead} already waiting there.`
      : " and starts at once.";
  const next =
    where && tool
      ? `A new session goes to ${tool.label} on ${where.name}${when}`
      : online.length === 0 && reporting.length > 0
        ? "A machine is reporting, but Loki cannot send it work."
        : online.length === 0 && input.machines.length === 0
          ? "Whether a machine is online has not been read."
          : online.length === 0
            ? "No machine is online, so new work waits."
            : online.some((m) => m.tools.length === 0)
              ? "AI tools have not been read yet."
              : "No AI tool can take a job now, so new work waits.";

  const local = online.flatMap((m) => {
    const models = extra(m.id)?.ollama?.models ?? [];
    return models.length ? [{ machine: m.name, models: [...models] }] : [];
  });

  return {
    works: [...works].map(([name, w]) => ({ tool: name, where: w.where, left: w.left })),
    out,
    off: [...off].filter((name) => !works.has(name)),
    next,
    toolsRead: online.every((m) => m.tools.length > 0),
    local,
    advice: ready.length > 1 && out.length === 0 ? [] : adviceFor(online, extra),
  };
}

function adviceFor(
  online: readonly LaunchMachineView[],
  extra: (id: string) => CapacityExtras | null,
): CapacityAdvice[] {
  const advice: CapacityAdvice[] = [];
  // What is there already comes first: it costs nothing.
  for (const m of online) {
    const idle = m.tools.find((t) => t.state === "not_signed_in" && !t.lastResort);
    if (idle) {
      advice.push({
        text: `${idle.label} is installed on ${m.name} and only needs a sign-in.`,
        href: "/compute/ai",
        label: "Sign in",
      });
      break;
    }
  }
  const machineWith = (test: (e: CapacityExtras) => boolean) =>
    online.find((m) => {
      const e = extra(m.id);
      return Boolean(e && test(e));
    });
  const withModels = machineWith((e) => Boolean(e.ollama?.models?.length));
  const withOllama = machineWith((e) => Boolean(e.ollama));
  const withGpu = machineWith((e) => e.gpus.length > 0);
  if (withModels) {
    advice.push({
      text: `${withModels.name} runs ${extra(withModels.id)!.ollama!.models![0]} itself. Chat can use it at no cost per message once it has an address.`,
      href: "/models#local",
      label: "Use a local model",
    });
  } else if (withOllama ?? withGpu) {
    const m = (withOllama ?? withGpu)!;
    advice.push({
      text: withOllama
        ? `Ollama is on ${m.name} with no model Loki can see. A small one can answer simple questions there.`
        : `${m.name} has a graphics card that no model uses. Ollama can run one on it.`,
      href: "/models#local",
      label: "Set up a local model",
    });
  }
  advice.push(
    {
      text: "DeepSeek and Kimi work with a key of your own. You pay them for what you use and set the cap there.",
      href: "/models",
      label: "Add a key",
    },
    {
      // Said as planned: lending is R920 to R922, and R921 is not proved.
      text: "Somebody you trust may have a machine or a graphics card standing idle. Lending it as a node is planned with Tlonix and is not open yet.",
      href: TLONIX,
      label: "Open Tlonix",
      external: true,
    },
    {
      // Paying for capacity waits for R923 and R924 (LOKI_PAYMENTS_OPEN is off).
      text: "Others can fund what you build on OrangeCat. Paying for capacity with Cat Credits is not open yet.",
      href: ORANGECAT,
      label: "Open OrangeCat",
      external: true,
    },
  );
  return advice;
}
