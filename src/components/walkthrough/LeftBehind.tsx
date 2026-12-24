"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { LeftBehindResponse } from "@/app/api/v1/projects/[id]/left-behind/route";
import { WALK_COPY as C } from "@/config/walkthrough";
import { postJson } from "@/lib/api/fetch";
import { continueBranchPrompt, type LeftThing } from "@/lib/left-behind/model";

const L = C.left;
const leftUrl = (projectId: string) => `/api/v1/projects/${projectId}/left-behind`;

/**
 * Nothing is abandoned silently (PRD compute-continuity R941): what nobody has
 * touched for 14 days on this project, oldest first, each with three presses.
 * `startIn` is the project's tab; without it (a read-only member) the list is
 * read and nothing can be pressed.
 */
export function LeftBehind({ projectId, startIn }: { projectId: string; startIn: string | null }) {
  const url = leftUrl(projectId);
  const [data, setData] = useState<LeftBehindResponse | null>(null);
  const load = useCallback(async () => {
    const res = await fetch(url).catch(() => null);
    const body = res?.ok
      ? ((await res.json().catch(() => null)) as LeftBehindResponse | null)
      : null;
    setData(body ?? { ok: true, state: "unreachable" });
  }, [url]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the list once
    void load();
  }, [load]);

  if (!data || data.state === "no-repo") return null;
  if (data.state !== "ok")
    return (
      <p className="text-text-tertiary text-xs" data-left="unreachable">
        {L.unreachable}
      </p>
    );
  const { open, parked, dropped, days } = data.list;
  if (open.length + parked.length + dropped.length === 0)
    return (
      <p className="text-text-tertiary text-xs" data-left="none">
        {L.none(days)}
      </p>
    );
  const row = (t: LeftThing) => (
    <LeftRow
      key={`${t.kind}/${t.ref}`}
      thing={t}
      projectId={projectId}
      startIn={startIn}
      onDone={load}
    />
  );
  return (
    <section
      className="flex flex-col gap-3"
      data-left="ok"
      aria-label={L.heading(open.length, days)}
    >
      {open.length > 0 && (
        <div className="border-border rounded-xl border p-3">
          <h2 className="text-text-primary text-sm font-semibold">
            {L.heading(open.length, days)}
          </h2>
          <p className="text-text-secondary mt-1 max-w-prose text-xs">{L.why}</p>
          <ul className="mt-2 flex flex-col">{open.map(row)}</ul>
        </div>
      )}
      {parked.length > 0 && (
        <details className="border-border rounded-xl border p-3" data-left-parked>
          <summary className="text-text-secondary cursor-pointer text-sm">
            {L.parked(parked.length)}
          </summary>
          <ul className="mt-2 flex flex-col">{parked.map(row)}</ul>
        </details>
      )}
      {dropped.length > 0 && (
        <details className="border-border rounded-xl border p-3" data-left-dropped>
          <summary className="text-text-secondary cursor-pointer text-sm">
            {L.dropped(dropped.length)}
          </summary>
          <ul className="mt-2 flex flex-col">{dropped.map(row)}</ul>
        </details>
      )}
    </section>
  );
}

/** One thing left behind with its three presses. `project` is said on the list of all projects. */
export function LeftRow({
  thing: t,
  project,
  projectId,
  startIn,
  onDone,
}: {
  thing: LeftThing;
  project?: string;
  projectId: string;
  startIn: string | null;
  onDone: () => Promise<void>;
}) {
  const url = leftUrl(projectId);
  const [mode, setMode] = useState<"idle" | "park" | "drop">("idle");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null | undefined>(undefined);

  const decide = async (decision: "parked" | "dropped" | "reopen") => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await postJson(url, {
        kind: t.kind,
        ref: t.ref,
        mark: t.mark,
        decision,
        ...(decision === "parked" ? { reason } : {}),
      });
      if (!res.ok) return setFailed(L.failed);
      setMode("idle");
      await onDone();
    } catch {
      setFailed(L.failed);
    } finally {
      setBusy(false);
    }
  };
  const go = async () => {
    if (!startIn) return;
    setBusy(true);
    setFailed(null);
    try {
      const res = await postJson("/api/control/tab-inject", {
        tab: startIn,
        prompt: continueBranchPrompt(t),
        title: `${L.go}: ${t.ref}`.slice(0, 80),
      });
      const body = (await res.json().catch(() => null)) as {
        openUrl?: string;
        error?: string;
      } | null;
      if (!res.ok) return setFailed(body?.error ?? L.failed);
      setSent(body?.openUrl ?? null);
    } catch {
      setFailed(L.failed);
    } finally {
      setBusy(false);
    }
  };
  // A drawing's ref is "<prd slug>/<path id>", a plan's its slug: Continue opens
  // it, where it is changed and built.
  const openHref =
    t.kind === "piece"
      ? `/projects/${projectId}/walkthrough#${t.ref.split("/").pop()}`
      : t.kind === "plan"
        ? `/projects/${projectId}?prd=${encodeURIComponent(t.ref)}#prd`
        : null;

  return (
    <li
      className="border-border flex flex-col gap-2 border-t py-2.5 first:border-t-0"
      data-left-thing={t.ref}
      data-left-state={t.state}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-text-tertiary text-xs">
          {project ? `${project} · ` : ""}
          {t.kind === "plan" ? L.plan(t.items.length) : L[t.kind]} · {L.age(t.days)}
          {t.kind === "branch" && t.items.length > 0 ? ` · ${L.carries(t.items)}` : ""}
        </p>
        <p className="text-text-primary text-sm font-medium break-words">{t.title}</p>
        {t.kind === "branch" && t.title !== t.ref && (
          <p className="text-text-secondary text-xs break-all">{t.ref}</p>
        )}
        {t.maybeMerged && <p className="text-status-warning text-xs">{L.maybeMerged}</p>}
        {t.reason && <p className="text-text-secondary text-xs">“{t.reason}”</p>}
      </div>
      {startIn && t.state !== "open" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => decide("reopen")}
          className="ui-btn-ghost ui-btn-sm self-start"
        >
          {L.back}
        </button>
      )}
      {startIn && t.state === "open" && mode === "idle" && (
        <div className="flex flex-wrap items-center gap-2">
          {sent !== undefined ? (
            <span className="text-text-secondary text-xs" role="status">
              {L.gone}{" "}
              {sent && (
                <Link href={sent} className="underline">
                  {C.build.open}
                </Link>
              )}
            </span>
          ) : openHref ? (
            <Link href={openHref} className="ui-btn-primary ui-btn-sm">
              {L.openPiece}
            </Link>
          ) : (
            <button type="button" disabled={busy} onClick={go} className="ui-btn-primary ui-btn-sm">
              {busy ? L.going : L.go}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("park")}
            className="ui-btn-ghost ui-btn-sm"
          >
            {L.park}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("drop")}
            className="ui-btn-ghost ui-btn-sm"
          >
            {L.drop}
          </button>
        </div>
      )}
      {mode === "park" && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void decide("parked");
          }}
        >
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            autoFocus
            aria-label={L.parkWhy}
            placeholder={L.parkWhy}
            className="ui-assist-input min-w-0 flex-1 text-sm"
          />
          <button
            type="submit"
            disabled={busy || reason.trim().length < 3}
            className="ui-btn-primary ui-btn-sm"
          >
            {L.parkSave}
          </button>
          <button type="button" onClick={() => setMode("idle")} className="ui-btn-ghost ui-btn-sm">
            {L.cancel}
          </button>
        </form>
      )}
      {mode === "drop" && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-text-secondary w-full text-xs">
            {t.kind === "branch" ? L.dropNote : L.dropKept}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => decide("dropped")}
            className="ui-btn-primary ui-btn-sm"
          >
            {L.dropSure}
          </button>
          <button type="button" onClick={() => setMode("idle")} className="ui-btn-ghost ui-btn-sm">
            {L.cancel}
          </button>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-status-negative text-xs">
          {failed}
        </p>
      )}
    </li>
  );
}
