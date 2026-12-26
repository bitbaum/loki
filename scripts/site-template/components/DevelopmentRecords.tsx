import { linkDevelopment } from "@bitbaum/bip-kit";
import { ChangeAdvances, linkedText, RoadmapTrail } from "@bitbaum/bip-kit/react";
import { getFormatter, getTranslations } from "next-intl/server";
import { NavLink } from "@/components/NavLink";
import { shell } from "@/components/ui";
import type { Locale } from "@/i18n/routing";
import { development } from "@/lib/content";
import { localPath, ROUTES } from "@/lib/routes";

const SECTIONS = ["roadmap", "changelog"] as const;
type Section = (typeof SECTIONS)[number];

/** A change's first sentence is its headline; bip-kit hands the line over as plain words. */
function ChangeText({ text }: { text: string }) {
  const [, headline, rest] = /^(.{2,80}?\.)\s+(.+)$/s.exec(text) ?? [];
  if (!headline || !rest) return linkedText(text);
  return (
    <>
      <strong className="font-semibold">{headline}</strong> {linkedText(rest)}
    </>
  );
}

/**
 * Building in public: ROADMAP.md and CHANGELOG.md as one linked record. bip-kit
 * reads them and draws the trail between a plan and the change that delivered
 * it; the page around them is this site's own. The words stay as written.
 */
export async function DevelopmentRecords({
  section,
  locale,
}: {
  section: Section;
  locale: Locale;
}) {
  const t = await getTranslations("Records");
  const format = await getFormatter();
  const profile = development();
  const record = profile && linkDevelopment(profile);
  const day = (date: string) => format.dateTime(new Date(date), { dateStyle: "long" });
  const labels = {
    deliveredIn: t("deliveredIn"),
    advances: t("advances"),
    trail: t("trail"),
    noRecord: t("noRecord"),
    stepDone: t("stepDone"),
    stepOpen: t("stepOpen"),
  };

  return (
    <div className={`${shell} py-10 sm:py-14`}>
      <header>
        <h1 className="font-display text-display-2 text-balance">{t(section)}</h1>
        <p className="mt-3 text-lg leading-relaxed text-fg-secondary">{t(`${section}Lede`)}</p>
        <nav aria-label={t("label")} className="mt-6 flex gap-6 border-b border-subtle">
          {SECTIONS.map((one) => (
            <NavLink
              key={one}
              href={ROUTES[one]}
              className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent text-fg-secondary hover:text-fg-primary aria-[current=page]:border-fg-primary aria-[current=page]:font-medium aria-[current=page]:text-fg-primary"
            >
              {t(one)}
            </NavLink>
          ))}
        </nav>
      </header>

      {section === "roadmap" ? (
        <ol className="divide-y divide-subtle" lang="en">
          {record?.goals.map((goal) => (
            <li key={goal.anchor} id={goal.anchor} className="scroll-mt-24 py-8">
              <p className="text-sm text-fg-secondary" lang={locale}>
                {t(`phase.${goal.phase}`)}
                {goal.countable > 0 && ` · ${t("steps", { done: goal.done, all: goal.countable })}`}
              </p>
              <h2 className="mt-1 font-display text-display-3 text-balance">{goal.title}</h2>
              <RoadmapTrail
                goal={goal}
                changelogHref={localPath(ROUTES.changelog, locale)}
                labels={labels}
              />
            </li>
          ))}
        </ol>
      ) : !record?.changes.length ? (
        <p className="py-10 text-lg">{t("emptyChangelog")}</p>
      ) : (
        <ol className="divide-y divide-subtle" lang="en">
          {record.changes.map((change) => (
            <li key={change.anchor} id={change.anchor} className="scroll-mt-24 py-8">
              <h2 className="font-display text-display-3" lang={locale}>
                <time dateTime={change.date}>{day(change.date)}</time>
              </h2>
              <ul className="mt-4 grid gap-5">
                {change.lines.map(({ text, advances }) => (
                  <li key={text} className="leading-relaxed">
                    <ChangeText text={text} />
                    <ChangeAdvances
                      advances={advances}
                      roadmapHref={localPath(ROUTES.roadmap, locale)}
                      labels={labels}
                    />
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
      <p className="border-t border-subtle pt-6 text-sm text-fg-secondary">
        {t("source")}
        {locale !== "en" && ` ${t("englishOnly")}`}
      </p>
    </div>
  );
}
