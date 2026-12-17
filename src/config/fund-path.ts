import { ECOSYSTEM } from "@/config/ecosystem";

/**
 * Idea, funded, built — the one description of how an idea with no budget
 * becomes something real across OrangeCat (money) and Loki (work).
 *
 * Both halves existed and no public page of Loki said so: `/build` listed
 * three ways to get something built and none for someone who cannot pay for
 * any of them yet. OrangeCat's project page already takes support from anyone
 * and offers its owner "Build it with Loki"; Loki already publishes a project
 * to OrangeCat. This is the page that names the road between them.
 *
 * Every sentence here is checked against the two products as they run
 * (`docs/architecture/orangecat-fund-to-build.md`, OrangeCat's public project
 * page). Read by `/fund`, the line under the doors on `/build`, the footer and
 * `scripts/test/fund-path.ts`.
 */
const orangeCat = (path: string): string => new URL(path, ECOSYSTEM.orangeCat.siteUrl).toString();

export const FUND_PAGE = {
  path: "/fund",
  eyebrow: "Idea · funded · built",
  title: "No budget yet? Raise it first.",
  lede: "An idea does not need money to start. Put it on OrangeCat, let people chip in, and build it with Loki when you are ready.",
} as const;

export type FundStep = {
  id: "out" | "funded" | "built";
  /** The product this step happens on. */
  where: string;
  title: string;
  body: string;
  cta: string;
  href: string;
};

export const FUND_STEPS: readonly FundStep[] = [
  {
    id: "out",
    where: ECOSYSTEM.orangeCat.title,
    title: "Put the idea out",
    body: "Say what you want to make and what it costs. It gets a public page with a goal that anyone can read and share. Free to start.",
    cta: "Get your page",
    href: orangeCat("/auth?mode=register"),
  },
  {
    id: "funded",
    where: ECOSYSTEM.orangeCat.title,
    title: "People chip in",
    body: "Anyone can pay from that page, without an account. The money goes straight to your wallet; OrangeCat never holds it.",
    cta: "See ideas raising now",
    href: orangeCat("/discover?type=projects"),
  },
  {
    id: "built",
    where: ECOSYSTEM.loki.title,
    title: "Build it",
    body: "On your page, choose Build it with Loki. Loki asks you a few questions, then AI agents build it and put it online. The people who paid can follow a dated record of what was built.",
    cta: "How Loki builds",
    href: "/how-it-works",
  },
] as const;

/** What a careful reader asks next, answered as the products run today. */
export const FUND_FACTS: readonly { title: string; body: string }[] = [
  {
    title: "You decide when work starts",
    body: "Money arriving never starts an agent. Loki shows what was paid; building begins when you say so.",
  },
  {
    title: "Bitcoin today",
    body: "Support on an OrangeCat page is paid in Bitcoin, on-chain or over Lightning. Other ways to pay are not there yet.",
  },
  {
    title: "Either order works",
    body: "Already building on Loki? Publish the project to OrangeCat from its page and it gets the same public page and goal.",
  },
  {
    title: "Neither needs the other",
    body: "You can raise money on OrangeCat and never build with Loki, and build with Loki without an OrangeCat account.",
  },
] as const;

/** The one line a page of doors carries for someone who cannot pay for any of them. */
export const FUND_LINE = {
  question: "No budget for it yet?",
  cta: "Raise it first",
  href: FUND_PAGE.path,
} as const;
