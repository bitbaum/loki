"use client";

import { useState } from "react";
import Link from "next/link";
import { BarChart3, Eye, EyeOff, LifeBuoy, Lock, Settings } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { AccountMenu as SharedAccountMenu, type AccountGroup } from "@bitbaum/accountkit";
import { ACCOUNT_NAV_ITEMS, avatarMenu } from "@/config/navigation";
import { useStatus } from "@/hooks/use-status";
import { ROUTES } from "@/config/auth";
import { usePrivateZone } from "@/hooks/use-private-zone";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { HelpPanel } from "@/components/shell/HelpPanel";
import { useFeedbackButton } from "@/hooks/use-feedback-button";
import { openFeedback } from "@/lib/open-feedback";
import { useRouter } from "next/navigation";
import { MenuPlanBadge } from "@/components/plan/PlanFacts";

/**
 * The account menu — identity and the actions that belong to it.
 *
 * The menu itself is @bitbaum/accountkit, the one account menu every product
 * shares. This file only adapts Loki to it: who is signed in (NextAuth), the
 * places that belong under "you" (ACCOUNT_NAV_ITEMS), the private-zone lock,
 * and the Appearance switch. Behaviour — 44px target, Escape from anywhere,
 * arrow keys, a photo with a fallback, a sign-out that says when it FAILED —
 * lives in the package and is fixed there, for every product at once.
 *
 * One rule changed by adopting it: Loki used to fall back to the email
 * local-part as the display name. The package never builds a name from an
 * email (OrangeCat's rule — it is how a pseudonymous account ended up
 * displaying a reconstructed real name), so a nameless account now reads as
 * "Account", with its email on the line below.
 *
 * ── The rule this menu keeps ────────────────────────────────────────────────
 * The sidebar is for NAVIGATION — places in the product. This menu is for
 * IDENTITY — who you are and what you can do about it. Nothing appears in
 * both. That split is what stopped the sidebar footer from slowly becoming a
 * second, worse settings page.
 */
export function AccountMenu() {
  const { data: session } = useSession();
  const { configured, unlocked, lock } = usePrivateZone();
  const user = session?.user;
  const feedbackButton = useFeedbackButton();
  const router = useRouter();

  const { status } = useStatus();
  const viewer = status?.viewer ?? "member";
  // One menu, one order, shared with the phone's More sheet (config/navigation
  // avatarMenu, redesign PRD 4.2): Business (owner, once it exists), Private
  // area, Settings, Look, Help and report a problem, Sign out last. Machines
  // and Activity are not repeated: they are in the sidebar.
  const order = avatarMenu(viewer === "owner" || configured ? "owner" : "member", {
    builtOnly: true,
  }).filter((entry) => entry.id !== "business" || viewer === "owner");
  const place = (id: string) => order.find((entry) => entry.id === id) ?? null;
  const business = place("business");
  const privateArea = place("private");
  const settings = place("settings");
  const help = place("help");
  const [helpOpen, setHelpOpen] = useState(false);

  const groups: AccountGroup[] = [
    {
      id: "work",
      items: [
        ...(business?.href
          ? [
              {
                id: business.id,
                label: `${business.label} · owner only`,
                href: business.href,
                icon: <BarChart3 className="h-4 w-4" aria-hidden="true" />,
              },
            ]
          : []),
        ...(privateArea?.href
          ? [
              {
                id: privateArea.id,
                // The state is part of the row: what a tap will meet.
                label: `${privateArea.label} · ${
                  configured ? (unlocked ? "open" : "locked · PIN") : "set a PIN"
                }`,
                href: privateArea.href,
                icon: <Lock className="h-4 w-4" aria-hidden="true" />,
              },
            ]
          : []),
        ...(configured && unlocked
          ? [
              {
                id: "lock",
                label: "Lock the private area",
                icon: <Lock className="h-4 w-4" aria-hidden="true" />,
                onSelect: () => lock(),
              },
            ]
          : []),
      ],
    },
    {
      id: "you",
      items: [
        ...(settings?.href
          ? [
              {
                id: settings.id,
                label: settings.label,
                href: settings.href,
                icon: <Settings className="h-4 w-4" aria-hidden="true" />,
              },
            ]
          : []),
        // Help and report a problem (sheets u-help-*): the guides with a
        // search over them, and the way to report. Reporting opens the
        // feedback sheet, or the help page where that sheet is not there.
        ...(help?.href
          ? [
              {
                id: help.id,
                label: help.label,
                icon: <LifeBuoy className="h-4 w-4" aria-hidden="true" />,
                onSelect: () => setHelpOpen(true),
              },
            ]
          : []),
        // Loki Desktop: here until Machines has its "Add a machine" (R12).
        ...ACCOUNT_NAV_ITEMS.filter((item) => item.id !== "settings").map((item) => {
          const Icon = item.icon;
          return {
            id: item.id,
            label: item.label,
            href: item.href,
            icon: <Icon className="h-4 w-4" aria-hidden="true" />,
          };
        }),
      ],
    },
    {
      id: "help",
      items: [
        // The one place to switch the floating feedback button off and on
        // again, named for what it does. Only offered while there is a widget
        // to switch; the widget's own menu flips the same stored choice.
        ...(feedbackButton.hidden === null
          ? []
          : [
              {
                id: "feedback-button",
                // Named by what it looks like: nobody could point at "the
                // feedback button" — it is the spiral in the top bar.
                label: feedbackButton.hidden
                  ? "Show the spiral (feedback) in the top bar"
                  : "Hide the spiral (feedback) from the top bar",
                icon: feedbackButton.hidden ? (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ),
                onSelect: () => feedbackButton.setHidden(!feedbackButton.hidden),
              },
            ]),
      ],
    },
  ];

  return (
    <>
      {helpOpen && (
        <HelpPanel
          onClose={() => setHelpOpen(false)}
          onReport={() => {
            setHelpOpen(false);
            openFeedback(() => router.push(help?.href ?? "/support"));
          }}
        />
      )}
      <SharedAccountMenu
        user={{
          name: user?.name,
          email: user?.email,
          image: user?.image,
          // No name: the menu shows @handle, not "Account".
          handle: (user as { username?: string | null } | undefined)?.username ?? undefined,
        }}
        groups={groups}
        extra={
          <div className="flex flex-col gap-2 py-1">
            <MenuPlanBadge />
            <span>Look</span>
            <ThemeToggle variant="segmented" />
          </div>
        }
        renderLink={(props) => <Link {...props} />}
        onSignOut={() => signOut({ callbackUrl: ROUTES.SIGN_IN })}
      />
    </>
  );
}
