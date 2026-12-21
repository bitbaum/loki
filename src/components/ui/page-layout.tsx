import { PageShell, type PageShellKind } from "./page-shell";

/**
 * Compatibility wrapper. New pages use PageShell. Existing pages keep
 * importing PageLayout; the phone-column max-width is no longer applied.
 */
export function PageLayout({
  title,
  subtitle,
  right,
  action,
  back,
  maxWidth,
  kind,
  pushed,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  action?: React.ReactNode;
  back?: { href: string; label: string };
  maxWidth?: string;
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
      maxWidth={maxWidth}
    >
      {children}
    </PageShell>
  );
}
