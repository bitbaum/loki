import type { ReactNode } from "react";
import Link from "next/link";
import { AuthHeading } from "@/components/auth/AuthShell";
import { AuthPage } from "@/components/redesign/auth/AuthPage";

export type AuthWay = { href: string; label: string };

/**
 * One answer on its own page: a link that worked or no longer can, a wait,
 * a missing address. Title, a sentence, and always a way on.
 */
export function AuthState({
  title,
  body,
  main,
  other,
  children,
  aside,
  showSiteNav = false,
}: {
  title: string;
  body: string;
  main?: AuthWay;
  other?: AuthWay;
  children?: ReactNode;
  aside?: ReactNode;
  showSiteNav?: boolean;
}) {
  return (
    <AuthPage aside={aside} showSiteNav={showSiteNav}>
      <AuthHeading title={title} description={body} />
      <div className="ui-auth-ways">
        {children}
        {main ? (
          <Link href={main.href} className="ui-auth-submit-btn ui-auth-way">
            {main.label}
          </Link>
        ) : null}
        {other ? (
          <Link href={other.href} className="ui-auth-secondary-btn ui-auth-way">
            {other.label}
          </Link>
        ) : null}
      </div>
    </AuthPage>
  );
}
