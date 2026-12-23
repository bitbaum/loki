import Link from "next/link";
import { ArrowUpRight, BookOpen, Bot, Cat, Mail } from "lucide-react";
import { PublicPage } from "@/components/public/PublicPage";
import { ECOSYSTEM_LINKS } from "@/config/ecosystem";
import { INVESTOR_DETAILS } from "@/config/marketing-content";

export const metadata = {
  title: "Support",
  description:
    "Get help with Loki — the docs, a report from any page, email — or fund the work directly.",
};

// The nav says "Support", so getting help comes first. Funding the work is a
// different intent and lives below under its own heading.
const helpChannels = [
  {
    title: "Documentation",
    body: "Create an account, choose where your agents run, start a project, and add the feedback button to your site.",
    href: "/docs",
    cta: "Read the docs",
    icon: BookOpen,
  },
  {
    title: "Email",
    body: "Account questions, security reports, a bug, a missing behaviour, anything else. (On any page, “Report a problem” sends what you saw with it.)",
    href: `mailto:${INVESTOR_DETAILS.contact}`,
    cta: INVESTOR_DETAILS.contact,
    icon: Mail,
  },
] as const;

const supportTargets = [
  {
    title: "Loki",
    body: "Fund the production layer: Loki, supervised agent fleets, and tools that turn intentions into working systems.",
    href: ECOSYSTEM_LINKS.loki,
    icon: Bot,
  },
  {
    title: "OrangeCat",
    body: "Fund the public economic layer for people, projects, groups, products, and services.",
    href: ECOSYSTEM_LINKS.orangeCat,
    icon: Cat,
  },
  // There used to be a third card, "Cato — Support the founder", whose link
  // was OrangeCat's home page (ecosystem.ts: the real profile handle is not
  // verifiable). A card that promises a profile and opens a home page is a
  // dead end; it comes back when the handle exists.
] as const;

const CONTENTS = [
  { id: "help", label: "Get help" },
  { id: "fund", label: "Fund the work" },
  { id: "why-bitcoin", label: "Why Bitcoin only today?" },
] as const;

export default function SupportPage() {
  return (
    <PublicPage
      title="Get help"
      lede="Stuck on setup, hit a bug, or need a human? Start with the docs, or write to us."
      contents={CONTENTS}
    >
      <section id="help">
        <h2>Where to ask</h2>
        <div className="ui-pp-cards" data-wide>
          {helpChannels.map(({ title, body, href, cta, icon: Icon }) => (
            <Link key={title} href={href} className="ui-pp-card">
              <Icon className="ui-pp-card-icon" aria-hidden />
              <h3>{title}</h3>
              <p>{body}</p>
              <span className="ui-pp-card-link">{cta}</span>
            </Link>
          ))}
        </div>
      </section>

      <section id="fund">
        <h2>Fund the work</h2>
        <p>
          Loki is one of three parts: OrangeCat handles money, Loki gets the work done, and Solon is
          where decisions are made. OrangeCat is where Loki and OrangeCat take funding. Choose what
          you want to support, then pay it directly in Bitcoin. You do not need an OrangeCat account
          to pay a payment request.
        </p>
        <div className="ui-pp-cards" data-wide>
          {supportTargets.map(({ title, body, href, icon: Icon }) => (
            <a
              key={title}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-pp-card"
            >
              <Icon className="ui-pp-card-icon" aria-hidden />
              <h3>{title}</h3>
              <p>{body}</p>
              <span className="ui-pp-card-link">
                Open on OrangeCat <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </span>
            </a>
          ))}
        </div>
      </section>

      <section id="why-bitcoin">
        <h2>Why Bitcoin only today?</h2>
        <p>
          Bitcoin gives contributors a public, independently verifiable settlement record while
          remaining non-custodial. Fiat rails expose activity to banks without giving the public the
          same audit trail, and privacy coins deliberately hide it. Neither is offered today.
        </p>
      </section>
    </PublicPage>
  );
}
