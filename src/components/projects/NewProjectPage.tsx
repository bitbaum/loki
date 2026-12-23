import Link from "next/link";
import { PageLayout } from "@/components/ui/page-layout";
import { Section } from "@/components/ui/section-heading";
import { NAV } from "@/config/navigation";
import { cn } from "@/lib/utils";

const WAYS = [
  { id: "scratch", label: "From scratch", href: "/control/new-from-scratch" },
  { id: "github", label: "From GitHub", href: "/control/import" },
  { id: "computer", label: "A folder on a computer", href: "/control/import-local" },
] as const;

/**
 * "New project" as a page: its three ways in as tabs, the way chosen on the
 * left, and what happens after it beside it (under it on a phone). The same
 * three the "New project" button offers (NewProjectChooser).
 */
export function NewProjectPage({
  way,
  subtitle,
  next,
  children,
}: {
  way: (typeof WAYS)[number]["id"];
  subtitle: string;
  /** What Loki does then, one step a line. */
  next: readonly React.ReactNode[];
  children: React.ReactNode;
}) {
  return (
    <PageLayout
      title="New project"
      subtitle={subtitle}
      back={{ href: NAV.projects.href, label: NAV.projects.label }}
    >
      <nav aria-label="Ways to start a project" className="ui-project-tabs">
        {WAYS.map((w) => (
          <Link
            key={w.id}
            href={w.href}
            aria-current={w.id === way ? "page" : undefined}
            className={cn("ui-project-tab", w.id === way && "ui-project-tab-active")}
          >
            {w.label}
          </Link>
        ))}
      </nav>
      <div className="ui-pcols ui-pcols-wide">
        <div className="min-w-0">{children}</div>
        <Section title="What happens next">
          <ol className="ui-install-steps">
            {next.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </Section>
      </div>
    </PageLayout>
  );
}
