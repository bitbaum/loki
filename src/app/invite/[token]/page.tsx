"use client";

import { use } from "react";
import { InviteFlow } from "../invite-flow";

/** The mailed link. InviteFlow moves the address bar to /invite once checked. */
export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return <InviteFlow token={token} />;
}
