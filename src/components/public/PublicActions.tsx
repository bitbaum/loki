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
 * sitekit draws this node twice: in the header row and at the foot of the
 * phone menu. Which parts show where is styling (globals.css, "public chrome
 * actions"), so the two can never say different things:
 *
 *   ui-public-actions-wide    in the header only on a computer; in the menu
 *   ui-public-actions-header  in the header only (the avatar has its own menu)
 *   ui-public-actions-menu    in the menu only
 *
 * The menu shows them in reverse, so the main action comes first there.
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
  return (
    <div className="ui-public-actions">
      {signedIn ? (
        <>
          {/* Signed in, the theme is in the account menu (as inside the app);
              on a phone the menu's foot carries it too. */}
          <span className="ui-public-actions-menu">
            <ThemeToggle />
          </span>
          <Link
            href={ROUTES.APP_HOME}
            className="ui-public-primary-action-compact ui-public-actions-wide"
          >
            {t("publicChrome.openArrow", { app: APP_NAME })}
          </Link>
          {/* The avatar menu the app already renders (AppTopBar), reused: who
              you are and how to sign out, on a public page too. */}
          <span className="ui-public-actions-header">
            <AccountMenu />
          </span>
        </>
      ) : (
        <>
          <span className="ui-public-actions-wide">
            <ThemeToggle />
          </span>
          <Link href={ROUTES.SIGN_IN} className="ui-public-nav-link ui-public-actions-wide">
            {t("publicChrome.signIn")}
          </Link>
          {/* One action for someone new, said one way everywhere: "Start a
              project", or "Join the waitlist" while sign-ups are paused. */}
          <Link href={start.href} className="ui-public-primary-action-compact">
            {start.label}
          </Link>
        </>
      )}
    </div>
  );
}
