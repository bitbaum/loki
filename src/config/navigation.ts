import {
  Route,
  House,
  Users,
  Wallet,
  Target,
  FolderKanban,
  Server,
  Zap,
  Calendar,
  Repeat2,
  Bot,
  SquareTerminal,
  MessageSquare,
  Headphones,
  BookOpen,
  Settings,
  Brain,
  Compass,
  Map,
  TrendingUp,
  FileText,
  Download,
  Newspaper,
  Inbox,
  MessagesSquare,
  MonitorSmartphone,
  Handshake,
  LayoutGrid,
  Lightbulb,
  Boxes,
  Cpu,
  Lock,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import en from "@/messages/en.json";
import { ORANGECAT_PUBLIC_ORIGIN } from "@/config/orangecat";
import { MODEL_STORE_PATH } from "@/lib/own-model-path";

export type NavItem = {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  active: boolean;
  /** Show in the mobile bottom tab bar (Inbox · Projects · Terminal · Loki · More) */
  mobile: boolean;
};

// ─── Individual nav items ─────────────────────────────────────────────────────
// Defined once so SIDEBAR_PLACES (groupings) and MOBILE_NAV_ITEMS (filter)
// both consume the same source. Never duplicate an entry.

export const NAV = {
  ideas: {
    id: "ideas",
    label: en.nav.ideas,
    description: en.navDescription.ideas,
    href: "/inbox/ideas",
    icon: Lightbulb,
    active: true,
    mobile: false,
  },
  suggestions: {
    id: "suggestions",
    label: en.nav.suggestions,
    description: en.navDescription.suggestions,
    href: "/inbox/suggestions",
    icon: Lightbulb,
    active: true,
    mobile: false,
  },
  inFlight: {
    id: "in-flight",
    label: en.nav["in-flight"],
    description: en.navDescription["in-flight"],
    href: "/activity/in-flight",
    icon: Route,
    active: true,
    mobile: false,
  },
  loki: {
    id: "loki",
    label: en.nav.loki,
    description: en.navDescription.loki,
    href: "/loki",
    icon: MessageSquare,
    active: true,
    mobile: true,
  },
  bots: {
    id: "bots",
    label: en.nav.bots,
    description: en.navDescription.bots,
    // The list is OrangeCat's (the bot's face: profile, price, purse); Loki
    // is where a bot's work runs. One list, not two: this opens that one.
    href: `${ORANGECAT_PUBLIC_ORIGIN}/companions/talk`,
    icon: Bot,
    active: true,
    mobile: false,
  },
  voice: {
    id: "voice",
    // The same thing as the chat's Talk button, under the same name: "Voice"
    // beside "Talk" read as two features (owner, 2026-11-12).
    label: en.nav.voice,
    description: en.navDescription.voice,
    href: "/voice",
    icon: Headphones,
    active: true,
    mobile: false,
  },
  approvals: {
    id: "approvals",
    label: en.nav.approvals,
    description: en.navDescription.approvals,
    href: "/inbox/approvals",
    icon: Inbox,
    active: true,
    mobile: false,
  },
  terminal: {
    id: "terminal",
    // "Terminal" is the word people look for. It was "Sessions" from
    // 2026-10-19, and on 2026-11-11 the owner, signed in on a phone, could not
    // find the terminal anywhere: no menu said the word.
    label: en.nav.terminal,
    description: en.navDescription.terminal,
    href: "/terminal",
    icon: SquareTerminal,
    active: true,
    mobile: false,
  },
  compute: {
    id: "compute",
    label: en.nav.compute,
    description: en.navDescription.compute,
    href: "/compute",
    icon: Server,
    active: true,
    mobile: false,
  },
  computeAi: {
    id: "compute-ai",
    label: en.nav["compute-ai"],
    description: en.navDescription["compute-ai"],
    href: "/compute/ai",
    icon: Server,
    active: true,
    mobile: false,
  },
  computeSpeed: {
    id: "compute-speed",
    label: en.nav["compute-speed"],
    description: en.navDescription["compute-speed"],
    href: "/compute/speed",
    icon: Server,
    active: true,
    mobile: false,
  },
  computeDesk: {
    id: "compute-desk",
    label: en.nav["compute-desk"],
    description: en.navDescription["compute-desk"],
    href: "/compute/desk",
    icon: MonitorSmartphone,
    active: true,
    mobile: false,
  },
  // The key stays `control` (links across the app name it); the place is the
  // Inbox since the 2026-12 redesign (PRD section 4): what waits for you, what
  // is being built and what got done, at /inbox. /control redirects there.
  control: {
    id: "control",
    label: en.nav.control,
    description: en.navDescription.control,
    href: "/inbox",
    icon: House,
    active: true,
    mobile: true,
  },
  projects: {
    id: "projects",
    label: en.nav.projects,
    description: en.navDescription.projects,
    href: "/projects",
    icon: FolderKanban,
    active: true,
    mobile: true,
  },
  packages: {
    id: "packages",
    label: en.nav.packages,
    description: en.navDescription.packages,
    href: "/packages",
    icon: Boxes,
    active: true,
    mobile: false,
  },
  fleet: {
    id: "fleet",
    label: en.nav.fleet,
    description: en.navDescription.fleet,
    href: "/fleet",
    icon: LayoutGrid,
    active: true,
    mobile: false,
  },
  feedback: {
    id: "feedback",
    label: en.nav.feedback,
    description: en.navDescription.feedback,
    href: "/inbox/reports",
    icon: MessagesSquare,
    active: true,
    mobile: false,
  },
  // Not in any menu: reached from a report's mail and from /feedback
  // ("Reports you sent"). Listed so the top bar names it like its siblings —
  // it was the one page with a blank bar (2026-11-12).
  myFeedback: {
    id: "my-feedback",
    label: en.nav["my-feedback"],
    description: en.navDescription["my-feedback"],
    href: "/inbox/sent",
    icon: MessagesSquare,
    active: true,
    mobile: false,
  },
  prompts: {
    id: "prompts",
    label: en.nav.prompts,
    description: en.navDescription.prompts,
    href: "/prompts",
    icon: Zap,
    active: true,
    mobile: false,
  },
  activity: {
    id: "activity",
    label: en.nav.activity,
    description: en.navDescription.activity,
    href: "/activity",
    icon: Newspaper,
    active: true,
    mobile: false,
  },
  system: {
    id: "system",
    label: en.nav.system,
    description: en.navDescription.system,
    href: "/compute/health",
    icon: Server,
    active: true,
    mobile: false,
  },

  // The Private area's first page: what the day holds, and a row per private
  // page. Reached from the avatar menu and the phone's More, never the sidebar.
  privateArea: {
    id: "private",
    label: en.nav.private,
    description: en.navDescription.private,
    href: "/private",
    icon: Lock,
    active: true,
    mobile: false,
  },
  memory: {
    id: "memory",
    label: en.nav.memory,
    description: en.navDescription.memory,
    href: "/memory",
    icon: Brain,
    active: true,
    mobile: false,
  },
  thoughts: {
    id: "thoughts",
    label: en.nav.thoughts,
    description: en.navDescription.thoughts,
    href: "/thoughts",
    icon: BookOpen,
    active: true,
    mobile: false,
  },

  people: {
    id: "people",
    label: en.nav.people,
    description: en.navDescription.people,
    href: "/people",
    icon: Users,
    active: true,
    mobile: false,
  },
  robots: {
    id: "robots",
    label: en.nav.robots,
    description: en.navDescription.robots,
    href: "/robots",
    icon: Bot,
    active: true,
    mobile: false,
  },
  crew: {
    id: "crew",
    label: en.nav.crew,
    description: en.navDescription.crew,
    href: "/crew",
    icon: Handshake,
    active: true,
    mobile: false,
  },
  goals: {
    id: "goals",
    label: en.nav.goals,
    description: en.navDescription.goals,
    href: "/goals",
    icon: Target,
    active: true,
    mobile: false,
  },
  habits: {
    id: "habits",
    label: en.nav.habits,
    description: en.navDescription.habits,
    href: "/habits",
    icon: Repeat2,
    active: true,
    mobile: false,
  },
  events: {
    id: "events",
    label: en.nav.events,
    description: en.navDescription.events,
    href: "/events",
    icon: Calendar,
    active: true,
    mobile: false,
  },
  money: {
    id: "money",
    label: en.nav.money,
    description: en.navDescription.money,
    href: "/money",
    icon: Wallet,
    active: true,
    mobile: false,
  },

  download: {
    id: "download",
    // "Download" alone did not say what gets downloaded (audit, 2026-11-12).
    label: en.nav.download,
    description: en.navDescription.download,
    href: "/download",
    icon: Download,
    active: true,
    mobile: false,
  },
  // /mission and /philosophy merged into /why (2026-10-01).
  why: {
    id: "why",
    label: en.nav.why,
    description: en.navDescription.why,
    href: "/why",
    icon: Compass,
    active: true,
    mobile: false,
  },
  roadmap: {
    id: "roadmap",
    label: en.nav.roadmap,
    description: en.navDescription.roadmap,
    href: "/roadmap",
    icon: Map,
    active: true,
    mobile: false,
  },
  investors: {
    id: "investors",
    label: en.nav.investors,
    description: en.navDescription.investors,
    href: "/investors",
    icon: TrendingUp,
    active: true,
    mobile: false,
  },
  whitepaper: {
    id: "whitepaper",
    label: en.nav.whitepaper,
    description: en.navDescription.whitepaper,
    href: "/whitepaper",
    icon: FileText,
    active: true,
    mobile: false,
  },

  // Not in any menu: Settings → AI opens it ("Compare providers and prices").
  // Listed so the phone's top bar names the page and the palette finds it.
  models: {
    id: "models",
    label: en.nav.models,
    description: en.navDescription.models,
    href: MODEL_STORE_PATH,
    icon: Cpu,
    active: true,
    mobile: false,
  },
  settings: {
    id: "settings",
    label: en.nav.settings,
    description: en.navDescription.settings,
    href: "/settings",
    icon: Settings,
    active: true,
    mobile: false,
  },
} satisfies Record<string, NavItem>;

// ─── The sidebar's places ─────────────────────────────────────────────────────
//
// Three things sit deliberately outside the sidebar:
//   • The Private area, in the avatar menu and the phone's More.
//   • Account — Settings, appearance, Download, sign out. These are reached
//     from the header account menu, not browsed, so they own no sidebar seat.
//   • The public marketing pages (Why, Roadmap, Investors, Whitepaper,
//     Thoughts, the /fleet register). They stay in NAV so the command palette
//     can still jump to them, and live in the public nav where they belong.

/**
 * The desktop sidebar (PRD section 4): the places, with no groups. The phone's
 * bottom bar holds four of them and the More sheet leads with the other two.
 */
export const SIDEBAR_PLACES: NavItem[] = [
  NAV.loki,
  NAV.control,
  NAV.projects,
  NAV.terminal,
  NAV.compute,
  NAV.activity,
];

// ─── The private zone — what the PIN protects ─────────────────────────────────
// One list, so Settings → Privacy, /unlock and
// the no-PIN page cannot each give their own list. They did: one named Crew
// but not Robots, one Robots but not Crew, and /unlock added Commitments,
// which are part of Money.
export const PRIVATE_NAV_ITEMS: NavItem[] = [
  NAV.memory,
  NAV.people,
  NAV.crew,
  NAV.goals,
  NAV.habits,
  NAV.events,
  NAV.money,
];

/** "Memory, People, Crew, …, and Money" — the private areas as one phrase. */
export const PRIVATE_AREAS_PHRASE = new Intl.ListFormat("en", {
  style: "long",
  type: "conjunction",
}).format(PRIVATE_NAV_ITEMS.map((i) => i.label));

// ─── Pages that are one place ────────────────────────────────────────────────
// A place in the sidebar can hold several pages (PRD section 4: the Inbox
// takes in Approvals, Feedback and Suggestions; health folds into Compute).
// Each page keeps an address of its own; the row of tabs under the title
// (SectionTabs, drawn by PageShell) goes between them.
export type PageGroup = {
  /** The place's own name: the title of every page in it. Null: each page
   *  keeps its own title (the Private area's pages are places themselves). */
  title: string | null;
  label: string;
  tabs: { label: string; href: string }[];
};

export const PAGE_GROUPS: PageGroup[] = [
  {
    title: NAV.control.label,
    label: en.pageTabs.inbox,
    tabs: [
      { label: en.pageTabs["needs-you"], href: NAV.control.href },
      { label: NAV.approvals.label, href: NAV.approvals.href },
      { label: en.pageTabs.reports, href: NAV.feedback.href },
      { label: NAV.suggestions.label, href: NAV.suggestions.href },
      { label: NAV.ideas.label, href: NAV.ideas.href },
      { label: en.pageTabs.sent, href: NAV.myFeedback.href },
    ],
  },
  {
    title: NAV.compute.label,
    label: en.pageTabs.compute,
    tabs: [
      { label: en.pageTabs.machines, href: NAV.compute.href },
      { label: en.pageTabs["ai-tools"], href: NAV.computeAi.href },
      { label: en.pageTabs.desk, href: NAV.computeDesk.href },
      { label: en.pageTabs.speed, href: NAV.computeSpeed.href },
      { label: en.pageTabs.health, href: NAV.system.href },
      { label: NAV.robots.label, href: NAV.robots.href },
    ],
  },
  {
    title: NAV.activity.label,
    label: en.pageTabs.activity,
    tabs: [
      { label: en.pageTabs.happened, href: NAV.activity.href },
      { label: en.pageTabs["on-its-way"], href: NAV.inFlight.href },
    ],
  },
  {
    title: null,
    label: NAV.privateArea.label,
    tabs: [
      { label: en.pageTabs.overview, href: NAV.privateArea.href },
      ...PRIVATE_NAV_ITEMS.map((i) => ({ label: i.label, href: i.href })),
    ],
  },
];

/** The group a page is a tab of. A page below a tab (one person) is not one. */
export function pageGroupOf(pathname: string): PageGroup | null {
  // Studio requests sit in the Inbox (sheet u-inbox-approvals-studio) even
  // though they are not a tab of their own: only studio accounts have them.
  if (pathname === "/inbox/studio") {
    return PAGE_GROUPS.find((g) => g.tabs.some((t) => t.href === NAV.control.href)) ?? null;
  }
  return PAGE_GROUPS.find((g) => g.tabs.some((t) => t.href === pathname)) ?? null;
}

/** The title a page draws: its place's name when it is one of the place's tabs, else its own. */
export function pageNameOf(pathname: string, title: string): string {
  return pageGroupOf(pathname)?.title ?? title;
}

/**
 * The name a page goes by in the top bar: its place's name when it is one of
 * the place's tabs, else the nearest page above it that the navigation knows.
 */
export function navItemForPath(pathname: string): NavItem | undefined {
  const title = pageGroupOf(pathname)?.title;
  if (title) return NAV_ITEMS.find((i) => i.label === title);
  return NAV_ITEMS.filter((i) => i.href === pathname || pathname.startsWith(`${i.href}/`)).sort(
    (a, b) => b.href.length - a.href.length,
  )[0];
}

/** Titles for pages that are reachable but not in NAV (the top bar's name). */
export const UNLISTED_PAGE_TITLES: Record<string, string> = {
  "/unlock": en.pageTitle.unlock,
};

// ─── Account menu — SSOT for the header account dropdown ─────────────────────
// Identity-scoped destinations. They are NOT sidebar items: you do not browse
// to your own settings, you reach them from your own avatar. Sign out and the
// private-zone lock live in the menu component itself because they are
// actions, not destinations.
export const ACCOUNT_NAV_ITEMS: NavItem[] = [NAV.settings];

// ─── Marketing pages ─────────────────────────────────────────────────────────
// Public surface. Not in the sidebar; kept here so the command palette can
// reach them and so there is one list to render the public nav from.
export const SITE_NAV_ITEMS: NavItem[] = [
  NAV.why,
  NAV.roadmap,
  NAV.thoughts,
  NAV.whitepaper,
  NAV.investors,
  NAV.fleet,
  NAV.download,
];

// Flat list of every reachable destination — the command palette's index and
// the "which page am I on?" lookup used by AppTopBar and PageTitle.
//
// Derived from NAV itself, NOT from SIDEBAR_PLACES. Curating the sidebar
// must never make a page unfindable: Cmd-K still reaches Whitepaper even
// though no operator needs a sidebar seat for it. Retired redirect stubs
// (the old `agents` → /control and `atlas` → /projects entries) were deleted
// rather than hidden — left in this list they shadowed the real pages, and
// AppTopBar would have titled /control "Agents".
export const NAV_ITEMS: NavItem[] = Object.values(NAV);

/**
 * The places named on the phone's chat screen, where the tab bar is hidden
 * (useImmersiveChat): in its menu and at the top of its chats panel. One list,
 * so the two ways out of the chat cannot name different places.
 */
export const CHAT_PLACES: NavItem[] = [NAV.control, NAV.projects, NAV.terminal, NAV.compute];

// The phone's bottom bar, in the redesign's order (PRD section 4): Inbox ·
// Projects · Terminal · Loki, then More.
export const MOBILE_NAV_ITEMS: NavItem[] = [NAV.control, NAV.projects, NAV.terminal, NAV.loki];

// ─── One navigation config (redesign PRD 2.6, 4.1 rule 8) ────────────────────
// The bottom bar, the More sheet, the avatar menu, the sidebar and the project
// tabs are read from this file, so a place cannot be added on the computer and
// forgotten on the phone. scripts/test/navigation-parity.ts compares the two.

/** Who is looking: Business and the Private area are the owner's (PRD 4.2, D31). */
export type NavViewer = "owner" | "member";

/** A row of the phone's More sheet or of the avatar menu. */
export type MenuEntry = {
  id: string;
  label: string;
  /** A place has an address; an action (Look, Sign out) does not. */
  href: string | null;
  ownerOnly?: boolean;
  /**
   * The build item that makes this place exist. While it is set the entry is
   * part of the order and is not drawn: a menu row that opens nothing is a
   * lie. Remove it in the PR that builds the place.
   */
  arrivesWith?: string;
};

const MENU = {
  compute: { id: "compute", label: NAV.compute.label, href: NAV.compute.href },
  activity: { id: "activity", label: NAV.activity.label, href: NAV.activity.href },
  business: {
    id: "business",
    label: en.menu.business,
    href: "/admin",
    ownerOnly: true,
  },
  private: { id: "private", label: en.menu.private, href: NAV.privateArea.href, ownerOnly: true },
  settings: { id: "settings", label: NAV.settings.label, href: NAV.settings.href },
  look: { id: "look", label: en.menu.look, href: null },
  help: { id: "help", label: en.menu.help, href: "/support" },
  signOut: { id: "sign-out", label: en.menu["sign-out"], href: null },
} satisfies Record<string, MenuEntry>;

/**
 * The two menus are one menu with one order (PRD 4.2). The phone's More sheet
 * also holds the three sidebar places the bottom bar cannot fit, first.
 */
const SHARED_MENU: MenuEntry[] = [
  MENU.business,
  MENU.private,
  MENU.settings,
  MENU.look,
  MENU.help,
  MENU.signOut,
];
const forViewer = (entries: MenuEntry[], viewer: NavViewer, built: boolean) =>
  entries.filter((e) => (viewer === "owner" || !e.ownerOnly) && (!built || !e.arrivesWith));

/** The avatar menu on a computer, top to bottom, after the account header. */
export function avatarMenu(viewer: NavViewer, options: { builtOnly?: boolean } = {}): MenuEntry[] {
  return forViewer(SHARED_MENU, viewer, options.builtOnly ?? false);
}

/** The phone's More sheet, top to bottom, after the account header. */
export function moreSheet(viewer: NavViewer, options: { builtOnly?: boolean } = {}): MenuEntry[] {
  return forViewer(
    [MENU.compute, MENU.activity, ...SHARED_MENU],
    viewer,
    options.builtOnly ?? false,
  );
}

/**
 * How many taps a place is from anywhere, on each kind of screen: a bar item
 * is one, a row of an open menu is two. Null is "not reachable". Addresses
 * only; an action has no address to reach.
 */
export function tapsTo(viewer: NavViewer): {
  desktop: Record<string, number>;
  phone: Record<string, number>;
} {
  // Plain objects: `Map` in this file is the icon of that name.
  const desktop: Record<string, number> = {};
  const phone: Record<string, number> = {};
  for (const item of SIDEBAR_PLACES) desktop[item.href] = 1;
  for (const entry of avatarMenu(viewer, { builtOnly: true })) {
    if (entry.href && !(entry.href in desktop)) desktop[entry.href] = 2;
  }
  for (const item of MOBILE_NAV_ITEMS) phone[item.href] = 1;
  for (const entry of moreSheet(viewer, { builtOnly: true })) {
    if (entry.href && !(entry.href in phone)) phone[entry.href] = 2;
  }
  return { desktop, phone };
}

// Old addresses and where they go live in config/redirects.ts: next.config.ts
// reads that table when the server starts, and must not load the icons this
// file imports to do it.
export { REDIRECTS, WIRED_REDIRECTS, type RedirectRow } from "./redirects";
