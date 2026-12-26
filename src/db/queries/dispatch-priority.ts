/**
 * The queue's order, applied before every claim (lib/dispatch-priority).
 *
 * The claim takes the oldest row that is due and whose project is free. This
 * step makes that pick the right one: it writes each waiting start's rank on
 * the row, moves a person's run ahead of an automated one of the same project
 * that nothing has started, and keeps lower rows not due while a higher one
 * waits for a place on the same builder.
 *
 * It never touches a command a computer has claimed: running work is not
 * interrupted for priority.
 */
import { sql } from "drizzle-orm";
import { db } from "@/db";
import {
  DISPATCH_PRIORITIES,
  DISPATCH_PRIORITY,
  type DispatchPriority,
} from "@/lib/dispatch-priority";
import { olderOpenRunSql } from "./orchestration-runs";

const LAST_RANK = DISPATCH_PRIORITIES.length - 1;
const STARTS = sql`('dispatch', 'launch_agent')`;

/** A row's rank in SQL, 0 first; mirrors priorityRank. */
const rankSql = (alias: string) => {
  const p = sql.raw(alias);
  return sql`(CASE ${p}.payload->>'priority'
    ${sql.join(
      DISPATCH_PRIORITIES.map((name, rank) => sql`WHEN ${name} THEN ${sql.raw(String(rank))}`),
      sql` `,
    )}
    ELSE ${sql.raw(String(LAST_RANK))} END)`;
};

const usersSql = (userIds: string[]) =>
  sql`(${sql.join(
    userIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  )})`;

/**
 * Write the rank on every waiting start that has none. A person's: a session
 * opened from the Terminal, or a dispatch whose close is announced
 * (`notifyOnClose`: set for a sign-in, not for a bearer token). A session's:
 * sent through /api/control/tab-inject, which keeps no sender but always
 * writes its own event beside the run. Everything else is automated.
 */
async function stampPriorities(userIds: string[]): Promise<void> {
  await db.execute(sql`
    UPDATE pending_commands pc
       SET payload = pc.payload || jsonb_build_object('priority', CASE
         WHEN pc.type = 'launch_agent' THEN ${DISPATCH_PRIORITY.PERSON}::text
         WHEN EXISTS (
           SELECT 1 FROM orchestration_runs r
            WHERE r.id = (pc.payload->>'runId')::uuid
              AND r.payload->>'notifyOnClose' = 'true'
         ) THEN ${DISPATCH_PRIORITY.PERSON}::text
         WHEN EXISTS (
           SELECT 1 FROM orchestration_runs r
             JOIN orchestration_events e
               ON e.user_id = r.user_id
              AND e.project_key = r.project_key
              AND e.source = 'api-tab-inject'
              AND e.happened_at BETWEEN r.created_at - interval '10 seconds'
                                    AND r.created_at + interval '10 seconds'
            WHERE r.id = (pc.payload->>'runId')::uuid
         ) THEN ${DISPATCH_PRIORITY.SESSION}::text
         ELSE ${DISPATCH_PRIORITY.AUTOMATED}::text
       END)
     WHERE pc.user_id IN ${usersSql(userIds)}
       AND pc.type IN ${STARTS}
       AND pc.claimed_at IS NULL
       AND pc.executed_at IS NULL
       AND pc.payload->>'priority' IS NULL`);
}

/**
 * Inside one project the oldest open run holds the lane. A lower-ranked run
 * that has not started yet steps behind the higher one: its place in line is
 * its start time, so that is what moves, by a millisecond.
 */
async function yieldLane(userIds: string[]): Promise<void> {
  await db.execute(sql`
    UPDATE orchestration_runs low
       SET started_at = ahead.started_at + interval '1 millisecond'
      FROM (
        SELECT lr.id AS low_id, max(hr.started_at) AS started_at
          FROM pending_commands lc
          JOIN orchestration_runs lr ON lr.id = (lc.payload->>'runId')::uuid
          JOIN orchestration_runs hr
            ON hr.user_id = lr.user_id
           AND hr.project_key = lr.project_key
           AND hr.finished_at IS NULL
           AND hr.started_at > lr.started_at
          JOIN pending_commands hc
            ON hc.payload->>'runId' = hr.id::text
           AND hc.user_id = hr.user_id
           AND hc.type = 'dispatch'
           AND hc.claimed_at IS NULL
           AND hc.executed_at IS NULL
         WHERE lc.user_id IN ${usersSql(userIds)}
           AND lc.type = 'dispatch'
           AND lc.claimed_at IS NULL
           AND lc.executed_at IS NULL
           AND lr.finished_at IS NULL
           AND lr.payload->>'sessionTab' IS NULL
           AND hr.payload->>'sessionTab' IS NULL
           AND ${rankSql("hc")} < ${rankSql("lc")}
         GROUP BY 1
      ) ahead
     WHERE low.id = ahead.low_id
       AND NOT EXISTS (
         SELECT 1 FROM pending_commands started
          WHERE started.user_id = low.user_id
            AND started.payload->>'runId' = low.id::text
            AND started.claimed_at IS NOT NULL
       )`);
}

/** A builder asks every two seconds. A start that was due this long ago and
 *  that none took is not about to start. */
const PASSED_OVER_SECONDS = 120;

/**
 * While a higher start could take the next place, the lower ones on that
 * builder are not due until just after its next try. Only one that could
 * really start holds others back: not one behind its own project's run, one
 * waiting for its own session to go idle, one bound to another machine, one
 * only the computer that took it may finish, or one passed over for two
 * minutes. On 26 Dec 2026 two starts nobody took kept every other one out for
 * six hours, with places free.
 */
async function deferLower(userIds: string[]): Promise<void> {
  await db.execute(sql`
    UPDATE pending_commands low
       SET payload = low.payload || jsonb_build_object(
             'notBefore', to_char((high.due + interval '5 seconds') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
             'yieldsTo', high.priority)
      FROM (
        SELECT pc.user_id,
               coalesce(pc.payload->>'channel', '') AS channel,
               ${rankSql("pc")} AS rank,
               min(pc.payload->>'priority') AS priority,
               max(greatest(coalesce((pc.payload->>'notBefore')::timestamptz, now()), now())) AS due
          FROM pending_commands pc
          LEFT JOIN orchestration_runs own ON own.id = (pc.payload->>'runId')::uuid
         WHERE pc.user_id IN ${usersSql(userIds)}
           AND pc.type IN ${STARTS}
           AND pc.claimed_at IS NULL
           AND pc.executed_at IS NULL
           AND ${rankSql("pc")} < ${sql.raw(String(LAST_RANK))}
           AND coalesce(pc.payload->>'heldFor', '') <> 'next-idle'
           AND pc.payload->>'machineId' IS NULL
           AND pc.payload->>'takenBy' IS NULL
           AND coalesce((pc.payload->>'notBefore')::timestamptz, now())
               > now() - make_interval(secs => ${PASSED_OVER_SECONDS})
           AND (
             own.id IS NULL
             OR own.payload->>'sessionTab' IS NOT NULL
             OR NOT EXISTS (${olderOpenRunSql(
               sql`(own.started_at, own.id)`,
               sql`own.user_id`,
               sql`own.project_key`,
             )})
           )
         GROUP BY 1, 2, 3
      ) high
     WHERE low.user_id = high.user_id
       AND low.type IN ${STARTS}
       AND low.claimed_at IS NULL
       AND low.executed_at IS NULL
       AND coalesce(low.payload->>'heldFor', '') <> 'next-idle'
       AND coalesce(low.payload->>'channel', '') = high.channel
       AND ${rankSql("low")} > high.rank
       AND coalesce((low.payload->>'notBefore')::timestamptz, now()) <= high.due`);
}

/** Apply the order for these accounts. Called before each claim. */
export async function applyDispatchPriority(userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  // The runner asks every two seconds; most of the time nothing waits.
  const [waiting] = [
    ...(await db.execute<{ starts: number; unranked: number }>(sql`
      SELECT count(*)::int AS starts,
             count(*) FILTER (WHERE payload->>'priority' IS NULL)::int AS unranked
        FROM pending_commands
       WHERE user_id IN ${usersSql(userIds)}
         AND type IN ${STARTS}
         AND claimed_at IS NULL
         AND executed_at IS NULL`)),
  ];
  if (!waiting?.starts) return;
  if (waiting.unranked > 0) await stampPriorities(userIds);
  if (waiting.starts < 2) return;
  await yieldLane(userIds);
  await deferLower(userIds);
}

/** Say how urgent a queued command is, before a computer has it. */
export async function setCommandPriority(
  userId: string,
  commandId: string,
  priority: DispatchPriority,
): Promise<void> {
  await db.execute(sql`
    UPDATE pending_commands
       SET payload = payload || jsonb_build_object('priority', ${priority}::text)
     WHERE id = ${commandId}::uuid AND user_id = ${userId}::uuid AND executed_at IS NULL`);
}
