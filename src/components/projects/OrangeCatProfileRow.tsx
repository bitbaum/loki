"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Cat } from "lucide-react";
import { SettingRow } from "@/components/ui/setting-rows";
import type {
  OrangeCatProfileState,
  ProfileDifference,
  ProfileField,
} from "@/lib/integrations/orangecat-profile";

type Busy = "publish" | "takedown" | "link" | "unlink" | "send" | "keep" | null;

/** Where the page stands now. False: no row of the viewer's own (a read-only project). */
async function readState(base: string): Promise<OrangeCatProfileState | false> {
  try {
    const res = await fetch(`${base}/orangecat-profile`);
    if (!res.ok) return false;
    const json = (await res.json()) as { state?: OrangeCatProfileState };
    return json.state ?? false;
  } catch {
    return false;
  }
}

/**
 * The project's page on OrangeCat: make one, link the one that is already
 * there, and keep it saying what the project says.
 *
 * Linking an OrangeCat account (OIDC) is NOT this row and is NOT consent to
 * publish. Publishing is per project and starts from the moment of opt-in;
 * past private history is not put on the wall.
 *
 * WHY IT IS A ROW AND NOT A BUTTON ANY MORE (2026-12-31)
 * It was one button, "Publish", and after the press Loki never looked at the
 * page again. A page somebody had made by hand could not be linked, so the
 * public map said three of the studio's own products had no page when each had
 * one. And the texts here and there drifted with nobody shown the difference.
 *
 * Opening the project is the moment Loki looks. Where the page says something
 * else, both versions are shown next to each other, and nothing is sent until
 * the owner presses the button. The same question waits under Approvals, for
 * the day they are not on this page.
 *
 * There is no activity switch (2026-11-14): it governed a feed of closed runs
 * and dev-log entries that are no longer sent to OrangeCat at all
 * (src/config/orangecat-publish.ts). A switch that changes nothing is worse
 * than no switch.
 */
export function OrangeCatProfileRow({ projectId }: { projectId: string }) {
  const router = useRouter();
  // null = still asking; false = no row of the viewer's own (read-only project).
  const [state, setState] = useState<OrangeCatProfileState | null | false>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [address, setAddress] = useState("");
  // What the owner unticked. Kept as "left out" so a field that turns up later
  // starts ticked like the rest.
  const [leftOut, setLeftOut] = useState<ReadonlySet<ProfileField>>(new Set());

  const base = `/api/user-projects/${projectId}`;

  // Opening the project is the moment Loki looks.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = await readState(base);
      if (!cancelled) setState(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [base]);

  const look = async () => setState(await readState(base));

  /** One request, one busy word, the answer's own error shown as it is. */
  async function ask(
    what: Exclude<Busy, null>,
    path: string,
    init: RequestInit,
    fallback: string,
  ): Promise<{ ok: boolean; json: Record<string, unknown> }> {
    setBusy(what);
    setError(null);
    setDone(null);
    try {
      const res = await fetch(`${base}/${path}`, {
        ...init,
        headers: init.body ? { "Content-Type": "application/json" } : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) setError(typeof json.error === "string" ? json.error : fallback);
      return { ok: res.ok, json };
    } catch {
      setError(fallback);
      return { ok: false, json: {} };
    } finally {
      setBusy(null);
    }
  }

  const stateIn = (json: Record<string, unknown>) => {
    if (json.state) setState(json.state as OrangeCatProfileState);
  };

  async function publish() {
    // `autopost: true` lets the one announcement through ("… is now building
    // in public"). Nothing else is posted after it.
    const { ok } = await ask(
      "publish",
      "publish-orangecat",
      { method: "POST", body: JSON.stringify({ autopost: true }) },
      "OrangeCat did not answer. Try again shortly.",
    );
    if (ok) await look();
  }

  async function takeDown() {
    const { ok } = await ask(
      "takedown",
      "publish-orangecat",
      { method: "DELETE" },
      "Could not take it down. Try again shortly.",
    );
    if (ok) await look();
  }

  async function link() {
    const { ok, json } = await ask(
      "link",
      "orangecat-profile",
      { method: "POST", body: JSON.stringify({ address }) },
      "Could not link the page. Try again shortly.",
    );
    if (!ok) return;
    stateIn(json);
    setLinking(false);
    setAddress("");
    setDone("Linked. The public map shows it from now on.");
  }

  async function unlink() {
    const { ok } = await ask(
      "unlink",
      "orangecat-profile",
      { method: "DELETE" },
      "Could not unlink the page. Try again shortly.",
    );
    if (!ok) return;
    await look();
    setDone("Unlinked. The page on OrangeCat is as it was.");
  }

  async function decide(actionId: string, send: ProfileField[]) {
    const { ok, json } = await ask(
      send.length > 0 ? "send" : "keep",
      "orangecat-profile",
      { method: "PATCH", body: JSON.stringify({ actionId, send }) },
      "OrangeCat did not answer. Nothing was sent.",
    );
    stateIn(json);
    if (!ok) return;
    setLeftOut(new Set());
    setDone(
      send.length > 0
        ? "Sent. The page on OrangeCat now says what you chose."
        : "Kept. Loki asks again only when this project says something new.",
    );
  }

  if (state === null || state === false) {
    return (
      <SettingRow
        title="OrangeCat"
        note="A public page where people can follow, share and fund it."
      />
    );
  }

  const differences = state.linked ? state.differences : [];
  const actionId = state.linked ? state.actionId : null;

  return (
    <SettingRow
      title="OrangeCat"
      note={<Note state={state} />}
      below={
        linking || differences.length > 0 || error || done ? (
          <>
            {linking && !state.linked && (
              <LinkForm
                address={address}
                onAddress={setAddress}
                busy={busy === "link"}
                onLink={() => void link()}
                onCancel={() => {
                  setLinking(false);
                  setError(null);
                }}
              />
            )}
            {differences.length > 0 && (
              <Differences
                differences={differences}
                leftOut={leftOut}
                onToggle={(field) =>
                  setLeftOut((was) => {
                    const next = new Set(was);
                    if (!next.delete(field)) next.add(field);
                    return next;
                  })
                }
                busy={busy}
                canDecide={Boolean(actionId)}
                onSend={(send) => {
                  if (actionId) void decide(actionId, send);
                }}
                onKeep={() => {
                  if (actionId) void decide(actionId, []);
                }}
              />
            )}
            {error && (
              <p className="ui-error" role="alert">
                {error}
              </p>
            )}
            {done && !error && (
              <p className="text-sm text-text-secondary" role="status">
                {done}
              </p>
            )}
          </>
        ) : undefined
      }
    >
      {state.linked ? (
        <>
          <a
            href={state.url}
            target="_blank"
            rel="noreferrer"
            className="ui-btn-ghost"
            aria-label="View the page on OrangeCat"
          >
            <Cat className="h-4 w-4 text-accent-text" aria-hidden /> View
          </a>
          {state.by === "publish" ? (
            // Publishing was one-way until 2026-09-11. The way back belongs next
            // to the way out, not in a settings page the publisher never sees.
            <button
              type="button"
              onClick={() => void takeDown()}
              disabled={busy !== null}
              className="ui-btn-text-cancel"
              title="Set the OrangeCat project back to draft. It stops being public, and nothing is deleted."
            >
              {busy === "takedown" ? "Taking it down…" : "Take it down"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void unlink()}
              disabled={busy !== null}
              className="ui-btn-text-cancel"
              title="Loki forgets the link. The page on OrangeCat stays as it is."
            >
              {busy === "unlink" ? "Unlinking…" : "Unlink"}
            </button>
          )}
        </>
      ) : state.connected ? (
        <>
          <button
            type="button"
            onClick={() => void publish()}
            disabled={busy !== null}
            className="ui-btn-ghost"
            title="Make a public page on OrangeCat from this project's line and Story. OrangeCat's timeline gets one post saying the project is public; build activity stays in Loki."
          >
            <Cat className="h-4 w-4" aria-hidden />
            {busy === "publish" ? "Publishing…" : "Publish"}
          </button>
          {!linking && (
            <button
              type="button"
              onClick={() => {
                setLinking(true);
                setError(null);
                setDone(null);
              }}
              disabled={busy !== null}
              className="ui-btn-ghost"
              title="This project already has a page on OrangeCat: link it."
            >
              Link a page
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() =>
            router.push("/sign-in?callbackUrl=" + encodeURIComponent(window.location.pathname))
          }
          className="ui-btn-ghost"
          title="Sign in with OrangeCat, so Loki can publish a page as you or check that a page is yours."
        >
          <Cat className="h-4 w-4" aria-hidden /> Connect OrangeCat
        </button>
      )}
    </SettingRow>
  );
}

/** What the row says under its name: where the link stands, and whose page it is. */
function Note({ state }: { state: OrangeCatProfileState }) {
  if (!state.linked) {
    return state.connected
      ? "A public page where people can follow, share and fund it. Publish a new one, or link the one this project already has."
      : "A public page where people can follow, share and fund it. Connect your OrangeCat account to publish one, or to link the one this project already has.";
  }
  if (state.page === "gone") {
    return "Linked, but OrangeCat has no public page at that address now. It may be a draft there, or deleted.";
  }
  if (state.page === "unreachable") {
    return "Linked. OrangeCat did not answer just now, so Loki could not compare the page.";
  }
  const name = state.title ? `Linked to “${state.title}”.` : "Linked.";
  if (state.ownership === "other") {
    return `${name} It belongs to another OrangeCat account than the one you are connected with, so Loki cannot change it.`;
  }
  if (state.ownership === "unknown") {
    // Said, not hidden: a tick Loki has not earned is worse than a plain "not checked".
    return state.connected
      ? `${name} Loki could not check whose page it is: OrangeCat did not say who owns it.`
      : `${name} Loki could not check whose page it is, and cannot compare or change it: your OrangeCat account is not connected.`;
  }
  return state.differences.length > 0
    ? `${name} It is yours.`
    : `${name} It is yours, and it says what this project says.`;
}

function LinkForm({
  address,
  onAddress,
  busy,
  onLink,
  onCancel,
}: {
  address: string;
  onAddress: (value: string) => void;
  busy: boolean;
  onLink: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onLink();
      }}
    >
      <label htmlFor="orangecat-page-address" className="text-sm font-medium text-text-primary">
        The address of this project&apos;s page on OrangeCat
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          id="orangecat-page-address"
          type="url"
          inputMode="url"
          autoComplete="off"
          required
          value={address}
          onChange={(event) => onAddress(event.target.value)}
          placeholder="https://orangecat.ch/projects/…"
          className="ui-input sm:flex-1"
        />
        <div className="flex items-center gap-2">
          <button type="submit" disabled={busy || !address.trim()} className="ui-btn-primary">
            {busy ? "Checking…" : "Link"}
          </button>
          <button type="button" onClick={onCancel} disabled={busy} className="ui-btn-secondary">
            Cancel
          </button>
        </div>
      </div>
      <p className="text-sm text-text-secondary">
        Loki opens the page to see that it is there and public, and checks that it belongs to the
        OrangeCat account you are connected with. Nothing on it is changed by linking.
      </p>
    </form>
  );
}

function Differences({
  differences,
  leftOut,
  onToggle,
  busy,
  canDecide,
  onSend,
  onKeep,
}: {
  differences: ProfileDifference[];
  leftOut: ReadonlySet<ProfileField>;
  onToggle: (field: ProfileField) => void;
  busy: Busy;
  canDecide: boolean;
  onSend: (send: ProfileField[]) => void;
  onKeep: () => void;
}) {
  const send = differences.map((d) => d.field).filter((field) => !leftOut.has(field));
  return (
    <section className="ui-callout" aria-labelledby="orangecat-differs-title">
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h4 id="orangecat-differs-title" className="font-medium text-text-primary">
          Your OrangeCat profile says something else
        </h4>
        <p className="text-text-secondary">
          Tick what OrangeCat should take from this project. A ticked field is replaced whole.
          Nothing is sent until you press the button.
        </p>
        <ul className="ui-compare">
          {differences.map((d) => (
            <li key={d.field} className="ui-compare-field">
              <label className="flex items-center gap-2 font-medium text-text-primary">
                <span className="ui-checkbox-hit">
                  <input
                    type="checkbox"
                    checked={!leftOut.has(d.field)}
                    onChange={() => onToggle(d.field)}
                    disabled={busy !== null || !canDecide}
                  />
                </span>
                {d.label}
              </label>
              {d.drops.length > 0 && (
                // A yes replaces the field whole: what the owner wrote over
                // there and this project does not say is named before the tick.
                <div className="text-sm text-text-secondary">
                  <p>This would leave out:</p>
                  <ul className="list-disc pl-5">
                    {d.drops.map((sentence) => (
                      <li key={sentence}>{sentence}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="ui-compare-sides">
                <div className="ui-compare-side">
                  <p className="ui-micro-label">OrangeCat says now</p>
                  <p className="ui-compare-text">{d.old ?? "Nothing yet."}</p>
                </div>
                <div className="ui-compare-side">
                  <p className="ui-micro-label">This project says</p>
                  <p className="ui-compare-text">{d.new}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {canDecide ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSend(send)}
              disabled={busy !== null || send.length === 0}
              className="ui-btn-primary"
            >
              {busy === "send" ? "Sending…" : "Send to OrangeCat"}
            </button>
            <button
              type="button"
              onClick={onKeep}
              disabled={busy !== null}
              className="ui-btn-secondary"
              title="Leave the page as it is. Loki asks again only when this project says something new."
            >
              {busy === "keep" ? "Keeping…" : "Keep what OrangeCat says"}
            </button>
          </div>
        ) : (
          <p className="text-text-secondary">
            Loki could not put this up for your decision just now. Open the page again in a minute.
          </p>
        )}
        <p className="text-text-secondary">
          The same question waits under{" "}
          <Link href="/inbox/approvals" className="underline">
            Approvals
          </Link>
          , where a yes sends every field shown here.
        </p>
      </div>
    </section>
  );
}
