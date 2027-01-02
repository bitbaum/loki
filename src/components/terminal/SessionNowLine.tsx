"use client";

import { sessionNow } from "@/lib/session-now";

/** What is going on in this session, always there and at no cost (R68). Its
 *  status stands beside it, so "nothing needs you" is not said as well. */
export function SessionNowLine({ session }: { session: Parameters<typeof sessionNow>[0] }) {
  const { now, needs, updated } = sessionNow(session);
  return (
    <span className="ui-session-now">
      {now}
      {needs && <strong className="font-medium text-text-primary"> {needs}</strong>}
      {updated && <span className="text-text-tertiary"> Last active {updated}.</span>}
    </span>
  );
}
