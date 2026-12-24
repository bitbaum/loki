"use client";

import { useState } from "react";
import { Laptop } from "lucide-react";
import type { SharesResponse } from "@/app/api/machines/shares/route";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { Segmented } from "@/components/ui/segmented";
import { MACHINES_COPY } from "@/config/machines";
import { useFetch } from "@/hooks/use-fetch";
import { deleteJson, patchJson, postJson } from "@/lib/api/fetch";
import type { GuestShare, OwnerShare, ShareMode } from "@/lib/machines/shares";

const C = MACHINES_COPY.sharing;
const SHARES = "/api/machines/shares";
const MODES = (Object.keys(C.modes) as ShareMode[]).map((id) => ({ id, ...C.modes[id] }));

/** The answer's own words when it has some, never a raw failure. */
async function said(res: Response | null): Promise<string | null> {
  if (res?.ok) return null;
  const body = (await res?.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? C.failed;
}

/**
 * Who may use this computer: the person's own devices without asking, and the
 * people they invite, one link each. Every one can be ended here at once.
 */
export function MachineSharing({ computer, name }: { computer?: string; name: string }) {
  const { data, error, refetch } = useFetch<SharesResponse>(computer ? SHARES : null);
  const [mode, setMode] = useState<ShareMode>("ask");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const shares = (data?.mine ?? []).filter((s) => s.computer === computer);

  const invite = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await postJson(SHARES, { computer, mode, email: email.trim() || null }).catch(
        () => null,
      );
      const body = res?.ok ? ((await res.json().catch(() => null)) as { link?: string }) : null;
      if (!body?.link) return setNote((await said(res)) ?? C.failed);
      setLink(body.link);
      setEmail("");
      refetch();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary">{C.ownDevices}</p>
      {!computer ? (
        <p className="text-sm text-text-secondary">{C.noId}</p>
      ) : (
        <>
          <p className="text-sm text-text-primary">{C.notYet}</p>
          {error && !data ? (
            <p className="text-sm text-status-warning" role="alert">
              {C.unread}{" "}
              <button type="button" className="ui-btn-ghost min-h-11 px-2" onClick={refetch}>
                Try again
              </button>
            </p>
          ) : shares.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {shares.map((share) => (
                <OneShare key={share.id} share={share} onChange={refetch} />
              ))}
            </ul>
          ) : (
            data && <p className="text-sm text-text-tertiary">{C.nobody}</p>
          )}

          {link ? (
            <InviteLink link={link} name={name} />
          ) : (
            <div className="flex flex-col gap-3">
              <Segmented
                label={C.howLabel}
                options={MODES}
                value={mode}
                onChange={(id) => setMode(id as ShareMode)}
              />
              <label className="flex flex-col gap-1 text-sm text-text-secondary">
                {C.email}
                <input
                  type="email"
                  className="ui-input"
                  value={email}
                  autoComplete="off"
                  onChange={(e) => setEmail(e.target.value)}
                />
                <span className="text-xs text-text-tertiary">{C.emailWhy}</span>
              </label>
              <button
                type="button"
                className="ui-btn-primary min-h-11"
                disabled={busy}
                onClick={() => void invite()}
              >
                {busy ? C.making : C.make}
              </button>
            </div>
          )}
          {note && (
            <p className="text-sm text-status-warning" role="alert">
              {note}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function InviteLink({ link, name }: { link: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Not allowed to copy: the link is on screen and selectable.
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-text-primary">{C.ready}</p>
      <input
        className="ui-input w-full"
        readOnly
        value={link}
        aria-label="Invite link"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        {canShare && (
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            onClick={() =>
              void navigator.share({ text: `${name} on Loki: ${link}` }).catch(() => undefined)
            }
          >
            Send it
          </button>
        )}
        <button type="button" className="ui-btn-secondary min-h-11" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
}

/** One person, or one link not taken yet. */
function OneShare({ share, onChange }: { share: OwnerShare; onChange: () => void }) {
  const [pending, setPending] = useState<ShareMode | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const act = async (send: Promise<Response>) => {
    setNote(await said(await send.catch(() => null)));
    onChange();
  };
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-text-primary">{share.who}</span>
          <span className="block text-sm text-text-secondary">
            {share.state === "active" ? C.active : C.waiting}
          </span>
        </span>
        <button
          type="button"
          className="ui-btn-secondary min-h-11 shrink-0"
          aria-label={`${C.stop}: ${share.who}`}
          onClick={() => void act(deleteJson(`${SHARES}/${share.id}`))}
        >
          {C.stop}
        </button>
      </div>
      <Segmented
        label={C.howLabel}
        options={MODES}
        value={share.mode}
        pending={pending}
        onChange={(id) => {
          setPending(id as ShareMode);
          void act(patchJson(`${SHARES}/${share.id}`, { mode: id })).finally(() =>
            setPending(null),
          );
        }}
      />
      {note && (
        <p className="text-sm text-status-warning" role="alert">
          {note}
        </p>
      )}
    </li>
  );
}

/** Computers other people share with this account; nothing while there are none. */
export function SharedWithMe() {
  const { data, refetch } = useFetch<SharesResponse>(SHARES);
  const [open, setOpen] = useState<GuestShare | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const shared = data?.withMe ?? [];
  if (shared.length === 0) return null;
  return (
    <Section title={C.withYou}>
      <List aria-label={C.withYou}>
        {shared.map((s) => (
          <ListRow
            key={s.id}
            icon={Laptop}
            title={s.name}
            secondary={C.from(s.owner, s.online)}
            onClick={() => {
              setNote(null);
              setOpen(s);
            }}
            chevron
          />
        ))}
      </List>
      {open && (
        <DetailSheet
          title={open.name}
          subtitle={C.from(open.owner, open.online)}
          onClose={() => setOpen(null)}
        >
          <div className="flex flex-col gap-3 text-sm text-text-secondary">
            {C.guestGets.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() =>
                void deleteJson(`${SHARES}/${open.id}`)
                  .catch(() => null)
                  .then(said)
                  .then((problem) => {
                    setNote(problem);
                    if (problem) return;
                    setOpen(null);
                    refetch();
                  })
              }
            >
              {C.leave}
            </button>
            <p className="text-text-tertiary">{C.leaveWhy}</p>
            {note && (
              <p className="text-status-warning" role="alert">
                {note}
              </p>
            )}
          </div>
        </DetailSheet>
      )}
    </Section>
  );
}
