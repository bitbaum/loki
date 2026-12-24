/**
 * Canonical Screen Registry for Loki's omnipresent assistant & workspace omnibox.
 *
 * Matches `@bitbaum/ai-kit/navigator`'s `ScreenDefinition` contract so chat —
 * whether running on a free/weak model or a frontier model — can always suggest
 * the exact right screen or right-pane tab without overwhelming a multi-project
 * builder.
 */

export interface LokiScreenDef {
  id: string;
  label: string;
  href: string;
  whenToUse: string;
  tabKind?: "browser" | "terminal" | "diff" | "files" | "page" | "side-chat";
  keywords: readonly string[];
}

export const LOKI_SCREENS: readonly LokiScreenDef[] = [
  {
    id: "loki",
    label: "Loki Chat",
    href: "/loki",
    whenToUse: "Ask questions, plan work, or dispatch tasks across projects",
    keywords: ["chat", "ask", "plan", "dispatch", "loki", "help"],
  },
  {
    id: "terminal",
    label: "Terminal & Browser",
    href: "/terminal",
    whenToUse: "Watch live agents, interactive terminals, and the browser pane",
    tabKind: "terminal",
    keywords: [
      "terminal",
      "browser",
      "agent",
      "claude",
      "codex",
      "gemini",
      "pty",
      "live",
      "session",
    ],
  },
  {
    id: "inbox",
    label: "Inbox",
    href: "/inbox",
    whenToUse: "See what is waiting for you, running right now, and recently finished",
    keywords: ["inbox", "waiting", "status", "overview", "home", "control", "running"],
  },
  {
    id: "projects",
    label: "Projects",
    href: "/projects",
    whenToUse: "Browse all repositories, sites, PRDs, and project workbenches",
    keywords: ["project", "projects", "repo", "site", "workbench", "prd", "branch", "deploy"],
  },
  {
    id: "approvals",
    label: "Approvals",
    href: "/inbox/approvals",
    whenToUse: "Review and approve pending deployments, actions, or agent escalations",
    keywords: ["approve", "approval", "approvals", "deploy", "permission", "confirm", "release"],
  },
  {
    id: "compute",
    label: "Machines & Compute",
    href: "/compute",
    whenToUse: "Check laptop runner health, Hetzner servers, and connected machines",
    keywords: [
      "machine",
      "machines",
      "laptop",
      "runner",
      "desktop",
      "server",
      "hetzner",
      "offline",
      "compute",
    ],
  },
  {
    id: "compute-more",
    label: "More power",
    href: "/compute/more",
    whenToUse:
      "Use someone else's computer, offer your own, ask for Loki Cloud room, rent a server or GPU, or see perks",
    keywords: ["gpu", "rent", "marketplace", "more power", "perk", "lambda", "hetzner"],
  },
  {
    id: "models",
    label: "Models & AI Keys",
    href: "/models",
    whenToUse: "Configure API keys (BYOK), model routing, local models, and plans",
    keywords: [
      "model",
      "models",
      "api",
      "key",
      "keys",
      "byok",
      "claude",
      "openai",
      "ollama",
      "billing",
      "provider",
    ],
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    whenToUse: "Manage account preferences, tokens, desktop connection, and integrations",
    keywords: ["settings", "token", "account", "preferences", "github", "integration", "connect"],
  },
];

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9/_-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/** Deterministically suggest up to `limit` relevant screens for a query. */
export function suggestLokiScreens(
  query: string,
  currentPathname?: string | null,
  limit = 2,
): LokiScreenDef[] {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  return LOKI_SCREENS.filter((s) => !currentPathname || s.href !== currentPathname)
    .map((screen) => {
      let score = 0;
      const hay = [screen.id, screen.label, screen.whenToUse, ...screen.keywords]
        .join(" ")
        .toLowerCase();
      for (const w of words) {
        if (screen.id === w) score += 6;
        else if (screen.label.toLowerCase().includes(w)) score += 4;
        else if (screen.keywords.some((k) => k === w || k.includes(w))) score += 3;
        else if (hay.includes(w)) score += 1;
      }
      return { screen, score };
    })
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.screen);
}
