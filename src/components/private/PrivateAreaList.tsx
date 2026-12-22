import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import type { PrivateArea } from "@/lib/private-areas";

/** The private pages, each with what is in it. Links only where they open. */
export function PrivateAreaList({
  title,
  areas,
  linked = false,
}: {
  title: string;
  areas: readonly PrivateArea[];
  linked?: boolean;
}) {
  return (
    <Section title={title}>
      <List aria-label={title}>
        {areas.map((area) => (
          <ListRow
            key={area.id}
            href={linked ? area.href : undefined}
            title={area.label}
            secondary={area.description}
            trailing={
              area.count ? (
                <span className="text-xs text-text-tertiary">
                  {area.count.toLocaleString("en-GB")} {area.unit ?? ""}
                </span>
              ) : undefined
            }
            chevron={linked}
          />
        ))}
      </List>
    </Section>
  );
}
