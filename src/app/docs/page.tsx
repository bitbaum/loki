import Link from "next/link";
import { BookOpen, Download, MessageSquare, Network, ShieldCheck } from "lucide-react";
import { PublicPage } from "@/components/public/PublicPage";
import { DOCS_GUIDES } from "@/config/docs-guides";

export const metadata = {
  title: "Documentation",
  description:
    "Start with Loki: create an account, choose where agents run, and turn an idea into a project.",
};

// The list is shared with the Help panel (config/docs-guides); the icons are this page's.
const ICON = {
  quickstart: BookOpen,
  desktop: Download,
  widget: MessageSquare,
  how: Network,
  "runs-without-you": ShieldCheck,
} as const;
const guides = DOCS_GUIDES.map((guide) => ({ ...guide, icon: ICON[guide.id] }));

export default function DocsPage() {
  return (
    <PublicPage
      title="Build with agents you supervise"
      lede="Start with one project and one agent. Agents run on Loki Cloud if your account has it, or on your own computer with the Loki Desktop app. Planning, handing out work, checking it and approving it all happen in one place."
    >
      <div className="ui-pp-cards" data-wide>
        {guides.map(({ title, body, href, icon: Icon }) => (
          <Link key={href} href={href} className="ui-pp-card">
            <Icon className="ui-pp-card-icon" aria-hidden />
            <h2>{title}</h2>
            <p>{body}</p>
            <span className="ui-pp-card-link">Open guide</span>
          </Link>
        ))}
      </div>
    </PublicPage>
  );
}
