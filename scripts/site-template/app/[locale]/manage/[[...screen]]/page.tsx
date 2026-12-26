import {
  backOfficeLang,
  defineBackOffice,
  prepared,
  screenOf,
  type Provider,
} from "@bitbaum/adminkit";
import { numbersScreen, usageReport } from "@bitbaum/adminkit/numbers";
import { Numbers } from "@bitbaum/adminkit/numbers/react";
import { backOfficePage } from "@bitbaum/adminkit/react";
import { accountUsage } from "@bitbaum/accountkit/auth/usage";
import { buildCommit } from "@bitbaum/sitekit/health";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/i18n/routing";
import { freeAvailable } from "@/lib/ai";
import { probeDatabase } from "@/lib/health";
import { mailConfigured } from "@/lib/mail";
import { access, caller, run, signedIn } from "@/lib/manage/access";
import { localPath, ROUTES } from "@/lib/routes";
import { SITE } from "@/lib/site";
import { invite, remove, revoke } from "../actions";

export const metadata: Metadata = { title: "Manage" };

const office = defineBackOffice({ product: SITE.title, screens: [numbersScreen(SITE.title)] });

type Props = {
  params: Promise<{ locale: string; screen?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Everybody with an account. What they DO here is this product's own query: add it to `use`. */
const report = async () => usageReport({ ...(await accountUsage(run)), use: [] }, new Date());

/**
 * The back office: @bitbaum/adminkit's screens over this product's own data.
 * Anybody who does not run the product gets the same "not found" as for an
 * address that does not exist. When the product starts to receive requests,
 * give them to `inbox`, and to `prepared` so that they wait on the Overview.
 */
export default async function Manage({ params, searchParams }: Props) {
  // The owner's first visit makes them the admin, once.
  await access.claimFirstAdmin(await signedIn()).catch(() => false);
  const [{ locale: asked, screen }, query] = await Promise.all([params, searchParams]);
  const locale = toLocale(asked);
  setRequestLocale(locale);
  const lang = backOfficeLang(locale);
  const say = (en: string, de: string) => (lang === "de" ? de : en);

  const mail: Provider = async () =>
    mailConfigured()
      ? []
      : [
          {
            id: "health:mail",
            area: "health",
            urgency: "soon",
            title: say(
              "This site cannot send mail yet.",
              "Die Website kann noch keine Mails senden.",
            ),
            detail: say(
              "Nobody can confirm an address or sign in by link.",
              "Niemand kann eine Adresse bestätigen oder sich per Link anmelden.",
            ),
            act: { label: say("See what is missing", "Sehen, was fehlt"), href: "health" },
          },
        ];

  const page = await backOfficePage({
    office,
    screen: screenOf(screen),
    who: await caller(),
    base: ROUTES.manage,
    lang,
    Link,
    overview: async () => {
      const [actions, usage] = await Promise.all([prepared([mail]), report()]);
      return {
        actions,
        all: query.all === "1",
        welcome: query.welcome === "1",
        trends: [{ label: say("New accounts", "Neue Konten"), ...usage.joined.week }],
      };
    },
    inbox: async () => ({ items: [] }),
    people: async () => {
      const [managers, pending, events] = await Promise.all([
        access.managers(),
        access.pendingInvites(),
        access.recentEvents(15),
      ]);
      const fresh = typeof query.invite === "string" ? query.invite : null;
      return {
        managers,
        pending,
        events,
        invite: invite.bind(null, locale),
        revoke: revoke.bind(null, locale),
        remove: remove.bind(null, locale),
        ...(fresh
          ? {
              fresh: `${SITE.url}${localPath(ROUTES.manageJoin, locale)}?t=${encodeURIComponent(fresh)}`,
            }
          : {}),
      };
    },
    health: async () => ({
      checks: [
        { id: "site", ok: true },
        { id: "data", ok: (await probeDatabase()) === "up" },
        { id: "mail", ok: mailConfigured() },
        { id: "chat", ok: freeAvailable(process.env) },
      ],
      support: { version: buildCommit() ?? undefined, errors: [] },
    }),
    money: async () => ({
      figures: [{ label: say("Accounts", "Konten"), value: (await report()).people }],
    }),
    own: {
      numbers: async () => (
        <Numbers
          report={await report().catch(() => null)}
          base={ROUTES.manage}
          lang={lang}
          Link={Link}
        />
      ),
    },
  });
  return page ?? notFound();
}
