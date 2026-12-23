/**
 * Who has an account and what they do in Loki, for the Numbers screen
 * (@bitbaum/adminkit/numbers). Counted from rows Loki keeps for its own work:
 * no tracker, and never a word of what somebody wrote.
 */
import { sql } from "drizzle-orm";
import type { UsageFacts } from "@bitbaum/adminkit/numbers";
import { db } from "@/db";
import { accounts } from "@/db/schema/auth";
import { isOperatorId } from "@/lib/auth/operator";

type PersonRow = {
  id: string;
  name: string | null;
  email: string | null;
  joined: string | Date;
  way: string;
};
type ActRow = { actor: string; day: string; what: string; times: number | string };

const WAYS: Readonly<Record<string, string>> = {
  orangecat: "OrangeCat",
  google: "Google",
  github: "GitHub",
  password: "Password",
  link: "Email link",
};

/** The rows as adminkit's facts. Pure, so the shape is tested without a database. */
export function toUsageFacts(
  people: readonly PersonRow[],
  acts: readonly ActRow[],
  isTeam: (id: string) => boolean,
): UsageFacts {
  return {
    people: people.map((p) => ({
      id: p.id,
      joined: new Date(p.joined),
      via: WAYS[p.way] ?? p.way,
      name: p.name,
      email: p.email,
    })),
    use: acts.map((a) => ({ actor: a.actor, day: a.day, what: a.what, times: Number(a.times) })),
    team: people.filter((p) => isTeam(p.id)).map((p) => p.id),
  };
}

export async function loadUsageFacts(): Promise<UsageFacts> {
  const [people, acts] = await Promise.all([
    db.execute<PersonRow>(sql`
      select u.id::text as id, coalesce(u.name, u.username) as name, u.email, u.created_at as joined,
             coalesce(
               (select min(${accounts.provider}) from ${accounts} where ${accounts.userId} = u.id),
               case when u.password_hash is not null then 'password' else 'link' end) as way
        from users u`),
    // What a person did: a prompt an agent or Loki wrote by itself is not theirs.
    db.execute<ActRow>(sql`
      select actor::text as actor, to_char(at at time zone 'Europe/Zurich', 'YYYY-MM-DD') as day,
             what, count(*)::int as times
        from (
          select user_id as actor, dispatched_at as at, 'Gave a project a task' as what
            from prompt_history where coalesce(sender, 'person') = 'person'
          union all
          select c.user_id, m.created_at, 'Wrote to Loki'
            from conversation_messages m join conversations c on c.id = m.conversation_id
           where m.role = 'user'
          union all
          select user_id, created_at, 'Added a project' from user_projects
          union all
          select user_id, created_at, 'Had a website built' from site_builds
        ) done
       where at > now() - interval '91 days' and actor is not null
       group by 1, 2, 3`),
  ]);
  return toUsageFacts([...people], [...acts], (id) => isOperatorId(id));
}
