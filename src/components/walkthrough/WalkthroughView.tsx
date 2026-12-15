"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { WalkthroughResponse } from "@/app/api/v1/projects/[id]/walkthrough/route";
import { WALK_COPY as C } from "@/config/walkthrough";
import { postJson } from "@/lib/api/fetch";
import type { WalkthroughLoad } from "@/lib/walkthrough/load";
import { STATUS_LABEL, tally, type PathStatus, type WalkPath } from "@/lib/walkthrough/model";
import { buildPathPrompt, drawWalkthroughPrompt } from "@/lib/walkthrough/prompts";
import { MockScreen } from "./MockScreen";

const STATUS_TONE: Record<PathStatus, string> = {
  live: "text-status-positive",
  "built-off": "text-status-warning",
  proposal: "text-text-tertiary",
};

type Sent =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; url: string | null }
  | { kind: "failed"; why: string };

/** One press that hands words to an agent in the project's tab. */
function useDispatch(tab: string | null) {
  const [state, setState] = useState<Sent>({ kind: "idle" });
  const send = async (prompt: string, title: string, fallback: string) => {
    if (!tab) return;
    setState({ kind: "busy" });
    try {
      const res = await postJson("/api/control/tab-inject", { tab, prompt, title });
      const body = (await res.json().catch(() => null)) as {
        openUrl?: string;
        error?: string;
      } | null;
      if (!res.ok) return setState({ kind: "failed", why: body?.error ?? fallback });
      setState({ kind: "done", url: body?.openUrl ?? null });
    } catch {
      setState({ kind: "failed", why: fallback });
    }
  };
  return { state, send };
}

function PathCard({
  path,
  slug,
  projectId,
  comments,
  startIn,
  onChanged,
}: {
  path: WalkPath;
  slug: string;
  projectId: string;
  comments: string[];
  startIn: string | null;
  onChanged: (next: WalkthroughLoad | null, path?: WalkPath) => void;
}) {
  const [wide, setWide] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const build = useDispatch(startIn);
  const url = `/api/v1/projects/${projectId}/walkthrough`;
  const screen = wide && path.desktop ? path.desktop : path.phone;

  const change = async () => {
    if (words.trim().length < 2 || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const showingWide = wide && !!path.desktop;
      const res = await postJson(url, {
        slug,
        pathId: path.id,
        comment: words,
        ...(part !== null
          ? { target: { screen: showingWide ? "desktop" : "phone", block: part } }
          : {}),
      });
      const body = (await res.json().catch(() => null)) as {
        path?: WalkPath;
        changed?: string[];
        kept?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !body?.path)
        return setNote({ text: body?.error ?? C.comment.failed, bad: true });
      if (!body.kept) return setNote({ text: C.comment.unchanged });
      setWords("");
      setPart(null);
      setNote({ text: C.comment.changed(body.changed ?? []) });
      onChanged(null, body.path);
    } catch {
      setNote({ text: C.comment.failed, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug, pathId: path.id }),
      });
      const body = (await res.json().catch(() => null)) as WalkthroughResponse | null;
      if (res.ok && body?.walkthrough) {
        setNote(null);
        onChanged(body.walkthrough);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      id={path.id}
      data-walk-path={path.id}
      className="border-border grid scroll-mt-20 gap-6 border-t pt-6 md:grid-cols-[minmax(0,1fr)_20rem]"
    >
      <div className="flex min-w-0 flex-col gap-3">
        <p className={`text-xs font-medium ${STATUS_TONE[path.status]}`} data-walk-status>
          {STATUS_LABEL[path.status]}
          {path.item ? ` · ${path.item}` : ""}
        </p>
        <h2 className="text-text-primary text-xl font-semibold tracking-tight text-balance">
          {path.title}
        </h2>
        <p className="text-text-secondary max-w-prose text-sm">{path.want}</p>
        <h3 className="text-text-tertiary mt-1 text-xs font-medium">{C.steps}</h3>
        <ol className="flex flex-col gap-2.5">
          {path.steps.map((s, i) => (
            <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 text-sm">
              <span className="text-text-tertiary tabular-nums">{i + 1}</span>
              <span>
                <span className="text-text-primary font-medium">{s.does}</span>{" "}
                <span className="text-text-secondary">{s.why}</span>
              </span>
            </li>
          ))}
        </ol>
        {path.removed && path.removed.length > 0 && (
          <div className="border-foreground border-s-2 ps-3 text-sm">
            <p className="text-text-tertiary text-xs font-medium">{C.removed}</p>
            {path.removed.map((r) => (
              <p key={r} className="text-text-secondary">
                {r}
              </p>
            ))}
          </div>
        )}
        {path.ask && (
          <p className="bg-card border-border rounded-lg border p-3 text-sm">
            <span className="text-text-tertiary font-medium">{C.ask}: </span>
            <span className="text-text-primary">{path.ask}</span>
          </p>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        {path.desktop && (
          <div className="ui-segmented ui-segmented-cols-2" role="group" aria-label={C.phone}>
            {[C.phone, C.wide].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={wide === (i === 1)}
                onClick={() => {
                  setWide(i === 1);
                  setPart(null);
                }}
                className={`ui-segment ${wide === (i === 1) ? "ui-segment-active" : ""}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite" aria-busy={busy} className={busy ? "opacity-60" : undefined}>
          <MockScreen
            screen={screen}
            wide={wide && !!path.desktop}
            label={`${path.title}: ${wide ? C.wide : C.phone}`}
            picked={part}
            onPick={startIn ? setPart : undefined}
            pickLabel={(i) => C.comment.pickPart(i + 1)}
          />
        </div>

        {startIn ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void change();
            }}
          >
            <label htmlFor={`walk-${path.id}`} className="text-text-tertiary text-xs font-medium">
              {part === null
                ? C.comment.label
                : C.comment.labelPart(part + 1, wide && path.desktop ? C.wide : C.phone)}
            </label>
            {part === null ? (
              <p className="text-text-tertiary text-xs">{C.comment.pickHint}</p>
            ) : (
              <button
                type="button"
                onClick={() => setPart(null)}
                className="text-text-tertiary self-start text-xs underline"
              >
                {C.comment.letGo}
              </button>
            )}
            <textarea
              id={`walk-${path.id}`}
              value={words}
              onChange={(e) => setWords(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void change();
              }}
              rows={2}
              maxLength={1000}
              placeholder={C.comment.placeholder}
              className="ui-assist-input min-h-16 w-full resize-y text-sm"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busy || words.trim().length < 2}
                className="ui-btn-primary ui-btn-sm"
              >
                {busy ? C.comment.sending : C.comment.send}
              </button>
              {comments.length > 0 && (
                <button
                  type="button"
                  onClick={undo}
                  disabled={busy}
                  className="ui-btn-ghost ui-btn-sm"
                  data-walk-undo
                >
                  {C.comment.undo}
                </button>
              )}
              {path.status !== "live" &&
                (build.state.kind === "done" ? (
                  <span className="text-text-secondary text-xs" role="status">
                    {C.build.started}{" "}
                    {build.state.url && (
                      <Link href={build.state.url} className="underline">
                        {C.build.open}
                      </Link>
                    )}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={build.state.kind === "busy"}
                    onClick={() =>
                      build.send(
                        buildPathPrompt({ slug, path, changed: comments.length > 0 }),
                        `${C.name}: ${path.title}`.slice(0, 80),
                        C.build.failed,
                      )
                    }
                    className="ui-btn-secondary ui-btn-sm ms-auto"
                    data-walk-build
                  >
                    {build.state.kind === "busy" ? C.build.starting : C.build.start}
                  </button>
                ))}
            </div>
            {note && (
              <p
                role="status"
                className={`text-xs ${note.bad ? "text-status-negative" : "text-text-secondary"}`}
              >
                {note.text}
              </p>
            )}
            {build.state.kind === "failed" && (
              <p role="alert" className="text-status-negative text-xs">
                {build.state.why}
              </p>
            )}
            {comments.length > 0 && (
              <details className="text-text-tertiary text-xs">
                <summary className="cursor-pointer">{C.comment.yours(comments.length)}</summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {comments.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </details>
            )}
          </form>
        ) : (
          <p className="text-text-tertiary text-xs">{C.comment.readonly}</p>
        )}
      </div>
    </section>
  );
}

export function WalkthroughView({
  projectId,
  projectName,
  startIn,
}: {
  projectId: string;
  projectName: string;
  startIn: string | null;
}) {
  const [data, setData] = useState<WalkthroughLoad | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const draw = useDispatch(startIn);

  const load = useCallback(
    async (which: string | null) => {
      const q = which ? `?slug=${encodeURIComponent(which)}` : "";
      const url = `/api/v1/projects/${projectId}/walkthrough`;
      const res = await fetch(url + q).catch(() => null);
      const body = res?.ok
        ? ((await res.json().catch(() => null)) as WalkthroughResponse | null)
        : null;
      setData(body?.walkthrough ?? { state: "unreachable" });
    },
    [projectId],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading the page's one document
    void load(slug);
  }, [load, slug]);

  const back = (
    <Link href={`/projects/${projectId}#prd`} className="text-text-tertiary text-xs underline">
      {C.back}
    </Link>
  );
  const slugs = data && "slugs" in data ? data.slugs : [];
  const picker = slugs.length > 1 && (
    <label className="text-text-tertiary flex items-center gap-2 text-xs">
      {C.which}
      <select
        value={(data && "slug" in data ? data.slug : null) ?? ""}
        onChange={(e) => setSlug(e.target.value)}
        className="ui-assist-input py-1 text-xs"
      >
        {slugs.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  );

  if (!data)
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        {back}
        <div className="bg-card h-8 w-64 animate-pulse rounded-lg" />
        <div className="bg-card h-64 animate-pulse rounded-xl" />
      </div>
    );

  if (data.state !== "ok") {
    const words =
      data.state === "no-repo"
        ? C.noRepo
        : data.state === "unreachable"
          ? C.unreachable
          : data.state === "broken"
            ? C.broken(data.reason)
            : data.slug
              ? C.none.body
              : C.none.noPrd;
    const canDraw = startIn && (data.state === "none" || data.state === "broken") && data.slug;
    return (
      <div className="flex max-w-prose flex-col gap-3" data-walk-empty={data.state}>
        {back}
        <h1 className="text-text-primary text-2xl font-semibold tracking-tight">
          {data.state === "none" ? C.none.title : C.name}
        </h1>
        {picker}
        <p className="text-text-secondary text-sm">{words}</p>
        {canDraw &&
          (draw.state.kind === "done" ? (
            <p className="text-text-secondary text-sm" role="status">
              {C.none.drawn}{" "}
              {draw.state.url && (
                <Link href={draw.state.url} className="underline">
                  {C.build.open}
                </Link>
              )}
            </p>
          ) : (
            <button
              type="button"
              disabled={draw.state.kind === "busy"}
              onClick={() =>
                draw.send(
                  drawWalkthroughPrompt(data.slug!),
                  `${C.name}: ${data.slug}`.slice(0, 80),
                  C.build.failed,
                )
              }
              className="ui-btn-primary self-start"
            >
              {draw.state.kind === "busy" ? C.none.drawing : C.none.draw}
            </button>
          ))}
        {draw.state.kind === "failed" && (
          <p role="alert" className="text-status-negative text-sm">
            {draw.state.why}
          </p>
        )}
      </div>
    );
  }

  const w = data.walkthrough;
  const t = tally(w);
  return (
    <div className="flex flex-col gap-6" data-walkthrough={data.slug}>
      <header className="flex flex-col gap-2">
        {back}
        <p className="text-text-tertiary text-xs">
          {projectName} · {C.name}
        </p>
        <h1 className="text-text-primary text-2xl font-semibold tracking-tight text-balance">
          {w.title}
        </h1>
        <p className="text-text-secondary max-w-prose text-sm">{w.intro}</p>
        <p className="text-text-primary text-sm font-medium" data-walk-tally>
          {C.tally(t.live, t["built-off"], t.proposal)}
        </p>
        {picker}
        <nav aria-label={C.name} className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {w.paths.map((p, i) => (
            <a key={p.id} href={`#${p.id}`} className={`underline ${STATUS_TONE[p.status]}`}>
              {i + 1}. {p.title}
            </a>
          ))}
        </nav>
      </header>
      {w.paths.map((p) => (
        <PathCard
          key={p.id}
          path={p}
          slug={data.slug}
          projectId={projectId}
          startIn={startIn}
          comments={data.changed[p.id] ?? []}
          onChanged={(next, path) => {
            if (next) return setData(next);
            if (!path) return;
            // The redrawn path goes in at once; the reload brings the kept list.
            setData({
              ...data,
              walkthrough: { ...w, paths: w.paths.map((x) => (x.id === path.id ? path : x)) },
            });
            void load(data.slug);
          }}
        />
      ))}
    </div>
  );
}
