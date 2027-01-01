import { AppShell } from "@/components/shell/AppShell";
import { DeskPresence } from "@/components/desk/DeskPresence";
import { getEnabledAuthProviders } from "@/lib/auth-providers";
import { auth } from "@/auth";
import { ownSitePass } from "@/lib/feedback/own-site-pass";
import { cookies } from "next/headers";
import { SIDEBAR_COLLAPSE_COOKIE, SIDEBAR_COLLAPSED_BY_DEFAULT } from "@/config/shell";
import { readPlanFacts } from "@/lib/plan-facts";
import { latestDesktopVersion } from "@/lib/desktop-latest";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Server fact handed to the client shell: whether "Connect OrangeCat" can
  // work at all here. Same SSOT as the sign-in buttons, same reason.
  const { orangecat } = getEnabledAuthProviders();
  // The same fact the root layout loads /widget.js on: with it, the top bar
  // draws the widget's launcher in the chrome, not a tab over the content.
  const feedbackWidget = !!process.env.FEEDBACK_WIDGET_TOKEN;
  // Who is signed in, so the floating assistant keeps its thread per person
  // on a shared device (lib/loki/panel-thread.ts). The token's id is enough
  // for a storage key; nothing is read from the database for it.
  const session = await auth();
  const viewerId = session?.user?.id ?? null;
  // The owner, signed in, is the owner to his own widget too: its panel is
  // then his tool, not the visitor's sign-in door (lib/feedback/own-site-pass).
  const widgetToken = process.env.FEEDBACK_WIDGET_TOKEN?.trim() ?? "";
  const ownerPass =
    widgetToken && viewerId ? await ownSitePass(widgetToken, viewerId).catch(() => null) : null;
  // Which plan, for the badge in the top bar and the account menu. A read
  // that fails shows no badge; it never fails the page.
  const planFacts = viewerId ? await readPlanFacts(viewerId).catch(() => null) : null;
  // The sidebar's width, known before the first paint (config/shell).
  const stored = (await cookies()).get(SIDEBAR_COLLAPSE_COOKIE)?.value;
  const sidebarCollapsed =
    stored === "true" ? true : stored === "false" ? false : SIDEBAR_COLLAPSED_BY_DEFAULT;
  return (
    <AppShell
      latestVersion={latestDesktopVersion()}
      orangecatEnabled={orangecat}
      feedbackWidget={feedbackWidget}
      viewerId={viewerId}
      planFacts={planFacts}
      ownerPass={ownerPass ? { token: widgetToken, pass: ownerPass } : null}
      initialSidebarCollapsed={sidebarCollapsed}
    >
      {viewerId && <DeskPresence />}
      {children}
    </AppShell>
  );
}
