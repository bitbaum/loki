"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Menu, X } from "lucide-react";
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";
import {
  PUBLIC_ELSEWHERE,
  PUBLIC_GROUPS,
  PUBLIC_HEADER,
  type PublicLink,
} from "@/config/public-chrome";
import { BrandMark } from "@/components/shell/BrandMark";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { useT } from "@/components/i18n/Messages";
import { useDialogFocus } from "@/hooks/use-dialog-focus";
import type { Translate } from "@/lib/i18n/messages";
import { openFeedback } from "@/lib/open-feedback";
import { startAction } from "@/lib/public-story";

const name = (t: Translate, link: PublicLink) => t.maybe(`publicNav.${link.id}`) ?? link.label;

/**
 * The public site's navigation, in two halves so the phone header can order
 * its own row (redesign PRD 4.1, 4.3; sheets v5-public-footer-desktop,
 * v5-public-menu-v2-phone).
 *
 *   PublicNav         On a computer: the header's five places, as plain
 *                     links. Everything else is in the footer.
 *   PublicNavTrigger  Narrower: one menu button and the full-screen menu it
 *                     opens, which reaches every place the header and the
 *                     footer do, grouped as the footer groups them.
 *
 * Both read config/public-chrome, and so does the footer.
 */
export function PublicNav() {
  const t = useT();
  return (
    <div className="hidden items-center gap-1 min-[1120px]:flex">
      {PUBLIC_HEADER.map((link) => (
        <Link key={link.id} href={link.href} className="ui-public-nav-link">
          {name(t, link)}
        </Link>
      ))}
    </div>
  );
}

/** The menu button and the menu it opens. Hidden where PublicNav shows. */
export function PublicNavTrigger({
  signedIn = false,
  start = startAction(false),
}: {
  signedIn?: boolean;
  /**
   * The one action for someone new, decided on the server (lib/public-story).
   * The default is the closed one: a menu drawn without it never offers an
   * account that cannot be made.
   */
  start?: { label: string; href: string };
}) {
  const [open, setOpen] = useState(false);
  const t = useT();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="ui-public-nav-toggle min-[1120px]:hidden"
        onClick={() => setOpen(true)}
        aria-label={t("publicChrome.openNavigation")}
        aria-expanded={open}
      >
        <Menu className="h-5 w-5" />
      </button>
      {open && <PublicNavDrawer signedIn={signedIn} start={start} onClose={() => setOpen(false)} />}
    </>
  );
}

/** One link of a group. "Report a problem" opens the report sheet where the page has it. */
function GroupLink({ link, onClose }: { link: PublicLink; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  if (link.report) {
    return (
      <a
        href={link.href}
        className="ui-public-drawer-link"
        onClick={(event) => {
          event.preventDefault();
          onClose();
          openFeedback(() => router.push(link.href));
        }}
      >
        {name(t, link)}
      </a>
    );
  }
  return (
    <Link href={link.href} onClick={onClose} className="ui-public-drawer-link">
      {name(t, link)}
    </Link>
  );
}

function PublicNavDrawer({
  signedIn,
  start,
  onClose,
}: {
  signedIn: boolean;
  start: { label: string; href: string };
  onClose: () => void;
}) {
  // Focus enters the menu, Tab stays inside it, and closing hands focus back
  // to the button that opened it. Before this the full-screen menu covered the
  // page while Tab walked the links BEHIND it: forty presses reached none of
  // the menu's own (measured 2026-11-12).
  const focusRef = useDialogFocus();
  const t = useT();
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={focusRef}
      tabIndex={-1}
      className="ui-public-drawer"
      role="dialog"
      aria-modal="true"
      aria-label={t("publicChrome.siteNavigation")}
    >
      <div className="ui-public-drawer-bar">
        <Link href="/" onClick={onClose} className="min-w-0 rounded-xl">
          <BrandMark responsive />
        </Link>
        <button
          type="button"
          className="ui-public-nav-toggle"
          onClick={onClose}
          aria-label={t("publicChrome.closeNavigation")}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="ui-public-drawer-body">
        {/* The header's five places, large: what most people open a menu for. */}
        <div>
          {PUBLIC_HEADER.map((link) => (
            <Link
              key={link.id}
              href={link.href}
              onClick={onClose}
              className="ui-public-drawer-item"
            >
              <span className="ui-public-drawer-item-label">{name(t, link)}</span>
              <ChevronRight className="ui-public-drawer-item-icon" aria-hidden />
            </Link>
          ))}
        </div>

        <div className="ui-public-drawer-actions">
          {signedIn ? (
            <Link href={ROUTES.APP_HOME} onClick={onClose} className="ui-public-cta w-full">
              {t("publicChrome.open", { app: APP_NAME })}
            </Link>
          ) : (
            <>
              <Link href={start.href} onClick={onClose} className="ui-public-cta w-full">
                {start.label}
              </Link>
              <Link href={ROUTES.SIGN_IN} onClick={onClose} className="ui-public-cta-ghost w-full">
                {t("publicChrome.signIn")}
              </Link>
            </>
          )}
        </div>

        {/* The footer's groups, the same links in the same order. */}
        {PUBLIC_GROUPS.map((group) => (
          <section key={group.id} className="ui-public-drawer-section">
            <h2 className="ui-public-drawer-section-label">
              {t.maybe(`publicNavGroup.${group.id}`) ?? group.heading}
            </h2>
            <div className="ui-public-drawer-grid">
              {group.links.map((link) => (
                <GroupLink key={link.id} link={link} onClose={onClose} />
              ))}
            </div>
          </section>
        ))}

        {/* The sibling sites: other origins, said as such, in a new tab. */}
        <section className="ui-public-drawer-section">
          <h2 className="ui-public-drawer-section-label">{t("publicChrome.elsewhere")}</h2>
          <div className="ui-public-drawer-grid">
            {PUBLIC_ELSEWHERE.map((link) => (
              <a
                key={link.id}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="ui-public-drawer-link"
              >
                {name(t, link)}
              </a>
            ))}
          </div>
        </section>
      </div>

      {/* Appearance lives here rather than in the header: on a phone the theme
          cycle was competing for the same 40px the primary CTA needed. */}
      <div className="ui-public-drawer-footer">
        <span className="ui-public-meta">{t("publicChrome.appearance")}</span>
        <ThemeToggle />
      </div>
    </div>,
    document.body,
  );
}
