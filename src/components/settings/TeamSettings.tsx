"use client";

import { useState, useEffect } from "react";
import { Loader2, Mail, Send, X } from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { postJson } from "@/lib/api/fetch";
import type { InvitationView } from "@/db/queries/invitations";
import type { OrgWithMembers } from "@/app/api/orgs/route";
import { SIGNUP_INVITE_TTL_HOURS } from "@/config/invites";
import { formatViewerDate } from "@/lib/dates";

type Props = { invitations: InvitationView[]; canInvite: boolean };

export function TeamSettings({ invitations: initial, canInvite }: Props) {
  const [invites, setInvites] = useState(initial);
  const [email, setEmail] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [orgs, setOrgs] = useState<OrgWithMembers[]>([]);

  useEffect(() => {
    fetch("/api/orgs")
      .then((r) => r.json())
      .then((d: { orgs?: OrgWithMembers[] }) => setOrgs(d.orgs ?? []))
      .catch(() => {});
  }, []);

  // The link is mailed to the address and never shown here: the raw token
  // exists in that mail only (lib/auth/signup-invites.ts).
  const create = async () => {
    const address = email.trim();
    if (!address) return;
    setCreating(true);
    setError("");
    setSentTo(null);
    try {
      const res = await postJson("/api/invitations", { email: address });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "The invitation could not be sent.");
      setInvites((prev) => [data as InvitationView, ...prev]);
      setSentTo(address);
      setEmail("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setCreating(false);
    }
  };

  const revoke = async (id: string) => {
    setError("");
    const res = await fetch("/api/invitations", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, revoke: true }),
    });
    if (!res.ok) {
      setError("That invitation could not be withdrawn.");
      return;
    }
    setInvites((prev) =>
      prev.map((inv) => (inv.id === id ? { ...inv, revokedAt: new Date() } : inv)),
    );
  };

  // All members across all orgs the user belongs to (deduplicated by userId).
  const allMembers = orgs.flatMap((o) => o.members);
  const uniqueMembers = allMembers.filter(
    (m, i, arr) => arr.findIndex((x) => x.userId === m.userId) === i,
  );

  return (
    <section className="ui-settings-section">
      {uniqueMembers.length > 1 && (
        <Section title="Members">
          <List aria-label="Members">
            {uniqueMembers.map((m) => (
              <ListRow
                key={m.userId}
                avatar={(m.name ?? m.email ?? "?").charAt(0).toUpperCase()}
                title={m.name ?? m.email ?? "Unknown"}
                secondary={m.username ? `@${m.username}` : undefined}
                trailing={m.role.charAt(0).toUpperCase() + m.role.slice(1)}
              />
            ))}
          </List>
        </Section>
      )}

      {canInvite ? (
        <Section title="Invite someone">
          <p className="ui-settings-lede">
            Loki mails them a link to make their account with that address. It works once, for{" "}
            {SIGNUP_INVITE_TTL_HOURS} hours.
          </p>
          <div className="flex gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && create()}
              placeholder="Their email"
              aria-label="Their email"
              autoComplete="off"
              className="ui-input flex-1"
            />
            <button
              onClick={create}
              disabled={creating || !email.trim()}
              className="ui-btn-secondary gap-1.5 whitespace-nowrap"
            >
              {creating ? <Loader2 className="ui-spinner-sm" /> : <Send className="h-3.5 w-3.5" />}
              Send invite
            </button>
          </div>
          {sentTo && <p className="ui-settings-lede">Sent to {sentTo}.</p>}
          {error && <p className="ui-error">{error}</p>}
        </Section>
      ) : (
        <p className="ui-settings-lede">
          Loki is open by invitation for now, and invitations come from its operator.
        </p>
      )}

      {canInvite && invites.length > 0 && (
        <Section title="Invitations">
          <List aria-label="Invitations">
            {invites.map((inv) => {
              const expired = new Date(inv.expiresAt) < new Date();
              const open = !inv.usedAt && !inv.revokedAt && !expired;
              return (
                <ListRow
                  key={inv.id}
                  icon={Mail}
                  title={inv.email ?? "Old open link"}
                  secondary={
                    inv.usedAt
                      ? "Accepted"
                      : inv.revokedAt
                        ? "Withdrawn"
                        : expired
                          ? "Expired"
                          : `Works until ${formatViewerDate(inv.expiresAt)}`
                  }
                  status={open ? "positive" : undefined}
                  menu={
                    open ? (
                      <button
                        onClick={() => revoke(inv.id)}
                        className="ui-btn-icon"
                        aria-label={`Withdraw the invitation to ${inv.email ?? "this address"}`}
                        title="Withdraw"
                      >
                        <X className="h-4 w-4" aria-hidden />
                      </button>
                    ) : undefined
                  }
                />
              );
            })}
          </List>
        </Section>
      )}
    </section>
  );
}
