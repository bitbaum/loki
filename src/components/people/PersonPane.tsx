import Link from "next/link";
import { formatDistanceToNowStrict } from "date-fns";
import { LokiDispatchButton } from "@/components/shared/LokiDispatchButton";
import { HEALTH_LABEL } from "@/lib/constants/people";
import { BOOK_ATTR_LABEL } from "@/config/book";
import { projectTitle } from "@/lib/project-display";
import type { PersonWithAttributes } from "@/db/queries/people";

/** How many facts stand beside the list; the person's own page has them all. */
const FACTS_SHOWN = 8;

const factLabel = (key: string) =>
  BOOK_ATTR_LABEL[key] ?? projectTitle({ name: key.replace(/_/g, " ") });

/** What to ask Loki about a person: the facts on record, then the question. */
export function personPrompt(person: PersonWithAttributes): string {
  const profession = person.attrs["profession"] ?? person.attrs["role"] ?? person.attrs["company"];
  const location = person.attrs["location"] ?? person.attrs["home_location"];
  return [
    `Person: ${person.name}`,
    profession && `Role: ${profession}`,
    location && `Location: ${location}`,
    person.description && `Notes: ${person.description}`,
    person.lastInteraction
      ? `Last contact: ${formatDistanceToNowStrict(new Date(person.lastInteraction))} ago (${person.interactionCount} conversations)`
      : "No recorded conversations",
    "",
    "What do you know about this person? What would be a good next step with them?",
  ]
    .filter(Boolean)
    .join("\n");
}

/** One person beside the list: how you stand, what is on record, and the way
 *  in (sheet `u-private-people-desktop`). */
export function PersonPane({ person }: { person: PersonWithAttributes }) {
  const facts = Object.entries(person.attrs).filter(([, value]) => value.trim());
  const last = person.lastInteraction
    ? `${formatDistanceToNowStrict(new Date(person.lastInteraction))} ago`
    : "No conversation on record";
  return (
    <aside className="ui-dpanel" aria-label={person.name}>
      <div className="ui-dpanel-head">
        <div className="min-w-0">
          <p className="ui-dpanel-kind">Person</p>
          <h2 className="ui-dpanel-title">{person.name}</h2>
          <p className="ui-pane-state">
            <span
              className={`ui-dot ui-dot-${person.health === "active" ? "positive" : person.health === "stale" ? "warning" : "neutral"}`}
              aria-hidden="true"
            />
            {HEALTH_LABEL[person.health]}
          </p>
        </div>
      </div>
      <div className="ui-dpanel-part">
        <h3 className="ui-dpanel-label">On record</h3>
        <dl className="ui-pane-facts">
          <div>
            <dt>Last talked</dt>
            <dd>{last}</dd>
          </div>
          {facts.slice(0, FACTS_SHOWN).map(([key, value]) => (
            <div key={key}>
              <dt>{factLabel(key)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {person.description && (
        <div className="ui-dpanel-part">
          <h3 className="ui-dpanel-label">Notes</h3>
          <p className="ui-dpanel-text line-clamp-6">{person.description}</p>
        </div>
      )}
      <div className="ui-dpanel-actions">
        <Link href={`/people/${person.id}`} className="ui-dpanel-yes">
          Open {person.name}
        </Link>
        <LokiDispatchButton
          prompt={personPrompt(person)}
          title="Ask Loki about this person"
          label="Ask Loki about them"
          className="ui-btn-ghost min-h-11"
        />
      </div>
    </aside>
  );
}
