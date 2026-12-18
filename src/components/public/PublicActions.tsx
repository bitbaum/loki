"use client";

import Link from "next/link";
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { AccountMenu } from "@/components/shell/AccountMenu";
import { useT } from "@/components/i18n/Messages";

/**
 * The public header's actions, by session: signed in, the way into the app
 * and who you are; signed out, Sign in and the one action for someone new.
 *
 * sitekit draws this node twice: in the header's bar and in the phone sheet.
 * Each part says where it belongs, and globals.css ("Public chrome actions")
 * shows it only there:
 *
 *   ui-public-actions-bar    in the bar at every width
 *   ui-public-actions-wide   in the bar only where the header has its links
 *   ui-public-actions-sheet  in the sheet only: the main action filled, the
 *                            second one outlined, then Appearance, as the old
 *                            phone menu had them
 */
export function PublicActions({
  signedIn,
  start,
}: {
  signedIn: boolean;
  /** The one action for someone new, decided on the server (lib/public-story). */
  start: { label: string; href: string };
}) {
  const t = useT();
  const appearance = (
    <span className="ui-public-actions-sheet ui-public-actions-appearance">
      <span className="ui-public-meta">{t("publicChrome.appearance")}</span>
      <ThemeToggle />
    </span>
  );
  if (signedIn)
    return (
      <div className="ui-public-actions">
        <Link
          href={ROUTES.APP_HOME}
          className="ui-public-primary-action-compact ui-public-actions-wide"
        >
          {t("publicChrome.openArrow", { app: APP_NAME })}
        </Link>
        {/* The avatar menu the app already renders (AppTopBar), reused: who
            you are and how to sign out, on a public page too. Signed in, the
            theme is in it, as inside the app. */}
        <span className="ui-public-actions-bar">
          <AccountMenu />
        </span>
        <Link href={ROUTES.APP_HOME} className="ui-public-cta ui-public-actions-sheet">
          {t("publicChrome.open", { app: APP_NAME })}
        </Link>
        {appearance}
      </div>
    );
  return (
    <div className="ui-public-actions">
      <span className="ui-public-actions-wide">
        <ThemeToggle />
      </span>
      <Link href={ROUTES.SIGN_IN} className="ui-public-nav-link ui-public-actions-wide">
        {t("publicChrome.signIn")}
      </Link>
      {/* One action for someone new, said one way everywhere: "Start a
          project", or "Join the waitlist" while sign-ups are paused. */}
      <Link href={start.href} className="ui-public-primary-action-compact ui-public-actions-bar">
        {start.label}
      </Link>
      <Link href={start.href} className="ui-public-cta ui-public-actions-sheet">
        {start.label}
      </Link>
      <Link href={ROUTES.SIGN_IN} className="ui-public-cta-ghost ui-public-actions-sheet">
        {t("publicChrome.signIn")}
      </Link>
      {appearance}
    </div>
  );
}
