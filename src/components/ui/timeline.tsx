import { cn } from "@/lib/utils";

export type TimelineItem = {
  id: string;
  day: string;
  time: string;
  title: React.ReactNode;
  detail?: React.ReactNode;
  status?: React.ReactNode;
  href?: string;
};

/**
 * Day-grouped events. Desktop shows columns; phone is the same groups as a
 * list. Selecting a row is the caller's job (href or onSelect).
 */
export function Timeline({
  groups,
  className,
}: {
  groups: { day: string; items: TimelineItem[] }[];
  className?: string;
}) {
  return (
    <div className={cn("ui-timeline", className)}>
      {groups.map((group) => (
        <section key={group.day} className="ui-timeline-day">
          <h2 className="ui-timeline-day-label">{group.day}</h2>
          <ol className="ui-timeline-list">
            {group.items.map((item) => {
              const body = (
                <>
                  <span className="ui-timeline-time">{item.time}</span>
                  <span className="ui-timeline-title">{item.title}</span>
                  {item.detail ? <span className="ui-timeline-detail">{item.detail}</span> : null}
                  {item.status ? <span className="ui-timeline-status">{item.status}</span> : null}
                </>
              );
              return (
                <li key={item.id} className="ui-timeline-row">
                  {item.href ? (
                    <a href={item.href} className="ui-timeline-hit">
                      {body}
                    </a>
                  ) : (
                    <div className="ui-timeline-hit">{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
