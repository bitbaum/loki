import { cn } from "@/lib/utils";
import { PageHead, PageTitle } from "./page-title";
import { PageAction } from "./page-action";
import { ScreenBack } from "./page-back";
import { PushedDetail } from "./pushed-detail";
import { SectionTabs } from "./section-tabs";

export type PageShellKind = "list" | "split" | "timeline" | "settings" | "focus";

/**
 * The signed-in page shell. Desktop uses the width beside the sidebar.
 * Phone is one column; a pushed detail hides the tab bar and keeps Back
 * at the top left.
 *
 * `maxWidth` is accepted so older calls still type-check, and ignored:
 * collection pages no longer sit in a phone column on a wide screen.
 */
export function PageShell({
  title,
  subtitle,
  right,
  action,
  back,
  kind = "list",
  pushed = false,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  action?: React.ReactNode;
  back?: { href: string; label: string };
  kind?: PageShellKind;
  /** Phone: this page is a detail opened from a list. */
  pushed?: boolean;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  const detail = pushed || Boolean(back);
  return (
    <div className={cn("app-page ui-page-shell space-y-6 md:space-y-8", `ui-page-shell-${kind}`)}>
      {detail ? <PushedDetail active /> : null}
      <PageHead title={title} onlyTitle={!back && !subtitle && !right}>
        {back && <ScreenBack href={back.href} label={back.label} />}
        <div className="ui-page-header">
          <div className="min-w-0">
            <PageTitle title={title} />
            {subtitle && <p className="ui-page-subtitle">{subtitle}</p>}
          </div>
          {(right || action) && (
            <div className={cn("flex shrink-0 items-center gap-2", right ? "sm:mt-1" : "sm:-mt-1")}>
              {right}
              {action && <PageAction>{action}</PageAction>}
            </div>
          )}
        </div>
      </PageHead>
      <SectionTabs />
      {children}
    </div>
  );
}
