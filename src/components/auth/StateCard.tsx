import type { ReactNode } from "react";
import Link from "next/link";
import { AuthHeading, AuthShell } from "@/components/auth/AuthShell";

export type StateWay = { href: string; label: string };

/**
 * One answer on a page of its own: a link that did its work or no longer can,
 * an invitation that has ended (redesign PRD 6.1.1; R134-13: these were bare
 * text on a black screen). The site's header, a card that says what is so in
 * a title and a sentence, and always a way on.
 */
export function StateCard({
  title,
  body,
  main,
  other,
  children,
}: {
  title: string;
  body: string;
  /** The one filled button. */
  main?: StateWay;
  other?: StateWay;
  /** What only this state has, between the words and the buttons. */
  children?: ReactNode;
}) {
  return (
    <AuthShell>
      <AuthHeading title={title} description={body} />
      <div className="ui-auth-ways">
        {children}
        {main && (
          <Link href={main.href} className="ui-auth-submit-btn ui-auth-way">
            {main.label}
          </Link>
        )}
        {other && (
          <Link href={other.href} className="ui-auth-secondary-btn ui-auth-way">
            {other.label}
          </Link>
        )}
      </div>
    </AuthShell>
  );
}
