import { Suspense } from "react";
import { PageLayout } from "@/components/ui/page-layout";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { CalendarCard } from "@/components/today/CalendarCard";
import { CommitmentsCard } from "@/components/today/CommitmentsCard";
import { HabitsCard } from "@/components/today/HabitsCard";
import { LogConversationButton } from "@/components/today/LogConversationButton";
import { StickyNoteCard } from "@/components/today/StickyNoteCard";
import { SummaryBar, SummaryBarSkeleton } from "@/components/today/SummaryBar";
import { TodayWatch } from "@/components/today/TodayWatch";
import { WeatherCard } from "@/components/today/WeatherCard";
import { LockPrivateButton } from "@/components/shared/LockPrivateButton";
import { NAV_ITEMS } from "@/config/navigation";
import { privateAreas } from "@/lib/private-areas";
import { requirePageUserId } from "@/lib/session";

export const metadata = { title: "Private area" };

/**
 * The Private area's first page (redesign PRD 6.8, sheet u-private-overview):
 * a row per private page with what is in it, and the day beside them. The day
 * was a page of its own (Today) that said again what the Inbox says; its own
 * parts, the calendar, habits, promises and the sticky note, live here.
 */
export default async function PrivatePage() {
  const userId = await requirePageUserId();
  const areas = await privateAreas(userId);
  return (
    <PageLayout
      title="Private area"
      subtitle="Only you can see these."
      right={<LockPrivateButton />}
    >
      <div className="ui-two-up">
        <div className="min-w-0 space-y-6">
          <Suspense fallback={<SummaryBarSkeleton />}>
            <SummaryBar>
              <LogConversationButton />
            </SummaryBar>
          </Suspense>
          <Suspense fallback={null}>
            <TodayWatch />
          </Suspense>
          <WeatherCard />
          <CalendarCard />
          <Suspense fallback={null}>
            <HabitsCard />
          </Suspense>
          <Suspense fallback={null}>
            <CommitmentsCard />
          </Suspense>
          <Suspense fallback={null}>
            <StickyNoteCard />
          </Suspense>
        </div>
        <Section title="Your private pages">
          <List aria-label="Your private pages">
            {areas.map((area) => (
              <ListRow
                key={area.id}
                href={area.href}
                icon={NAV_ITEMS.find((i) => i.id === area.id)?.icon}
                title={area.label}
                secondary={area.description}
                trailing={
                  area.count === undefined
                    ? undefined
                    : `${area.count.toLocaleString("en-GB")} ${area.count === 1 ? area.unit?.replace(/s$/, "") : area.unit}`
                }
                chevron
              />
            ))}
          </List>
        </Section>
      </div>
    </PageLayout>
  );
}
