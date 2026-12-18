import type { Plan } from "@/db/schema/users";

export type PersonRow = {
  id: string;
  name: string | null;
  username: string | null;
  email: string | null;
  plan: Plan;
  planExpiresAt: Date | null;
  createdAt: Date;
  tokens30d: number;
  turns30d: number;
  lastActiveDay: string | null;
};

const day = (d: Date) =>
  d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/**
 * Every account, for the operator: who, which plan, since when, and what they
 * drew from Loki's AI in 30 days. A list on a phone, a table from md up; the
 * same rows either way.
 */
export function PeopleList({ people }: { people: PersonRow[] }) {
  if (people.length === 0) return <p className="text-sm text-text-secondary">No accounts yet.</p>;
  return (
    <div className="ui-biz-people" role="table" aria-label="Accounts">
      <div className="ui-biz-people-head" role="row">
        <span role="columnheader">Account</span>
        <span role="columnheader">Plan</span>
        <span role="columnheader">Joined</span>
        <span role="columnheader">AI, 30 days</span>
      </div>
      {people.map((p) => (
        <div key={p.id} className="ui-biz-people-row" role="row">
          <span role="cell" className="min-w-0">
            <span className="block truncate font-medium text-text-primary">
              {p.name || (p.username ? `@${p.username}` : "No name")}
            </span>
            <span className="block truncate text-xs text-text-tertiary">{p.email ?? ""}</span>
          </span>
          <span role="cell" data-label="Plan">
            <span
              className={
                p.plan === "free" ? "text-text-secondary" : "font-medium text-text-primary"
              }
            >
              {p.plan}
            </span>
            {p.plan !== "free" && p.planExpiresAt ? (
              <span className="block text-xs text-text-tertiary">until {day(p.planExpiresAt)}</span>
            ) : null}
          </span>
          <span role="cell" data-label="Joined" className="text-text-secondary">
            {day(p.createdAt)}
          </span>
          <span role="cell" data-label="AI, 30 days" className="text-text-secondary">
            {p.turns30d === 0 ? (
              "nothing yet"
            ) : (
              <>
                {p.turns30d.toLocaleString("en-US")} answers
                <span className="block text-xs text-text-tertiary">
                  {p.tokens30d.toLocaleString("en-US")} tokens · last {p.lastActiveDay}
                </span>
              </>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
