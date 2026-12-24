import { PageShell, type PageShellKind } from "./page-shell";

/** A signed-in page: PageShell, under the name most pages import. */
export function PageLayout({
  title,
  subtitle,
  right,
  action,
  back,
  kind,
  pushed,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  action?: React.ReactNode;
  back?: { href: string; label: string };
  kind?: PageShellKind;
  pushed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PageShell
      title={title}
      subtitle={subtitle}
      right={right}
      action={action}
      back={back}
      kind={kind}
      pushed={pushed}
    >
      {children}
    </PageShell>
  );
}
