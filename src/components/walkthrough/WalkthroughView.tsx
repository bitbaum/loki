"use client";

import Link from "next/link";
import { ArrowRight, Loader2, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WalkthroughResponse } from "@/app/api/v1/projects/[id]/walkthrough/route";
import { Composer } from "@/components/composer/Composer";
import { WALK_COPY as C } from "@/config/walkthrough";
import { postJson } from "@/lib/api/fetch";
import { IDEA_SLUG } from "@/lib/walkthrough/draft";
import type { WalkthroughLoad } from "@/lib/walkthrough/load";
import { measuredOn } from "@/lib/walkthrough/figures";
import type { PathStatus, Screen, WalkPath } from "@/lib/walkthrough/model";
import {
  STATUS_WORDS,
  changeLine,
  changedPlaces,
  countFor,
  inFilter,
  partName,
  type PlanFilter,
} from "@/lib/walkthrough/parts";
import { buildPathPrompt, drawItemPrompt, drawWalkthroughPrompt } from "@/lib/walkthrough/prompts";
import type { PieceFrom } from "@/lib/walkthrough/state";
import { DrawIdea } from "./DrawIdea";
import { LeftBehind } from "./LeftBehind";
import { MockScreen } from "./MockScreen";

const P = C.plan;
const DOT: Record<PathStatus, string> = {
  live: "bg-status-positive",
  built: "bg-status-positive/50",
  building: "bg-status-neutral",
  "built-off": "bg-status-warning",
  proposal: "bg-text-tertiary",
};
const FILTERS: PlanFilter[] = ["needs-you", "not-built", "built", "works", "all"];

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

/** The piece named in the address, so a piece can be linked and Back works. */
function useHashPiece(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setId(window.location.hash.replace(/^#/, "") || null);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = useCallback((next: string | null) => {
    window.location.hash = next ?? "";
    setId(next);
  }, []);
  return [id, go];
}

/** A piece on the wall: its drawing, small, and its name. */
function PieceCard({ path, onOpen }: { path: WalkPath; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-piece={path.id}
      className="bg-card border-border hover:border-foreground flex min-w-0 flex-col gap-2 rounded-xl border p-2.5 text-start transition-colors"
    >
      <span
        aria-hidden="true"
        className="bg-background border-border pointer-events-none block h-36 overflow-hidden rounded-lg border"
      >
        <span className="ui-plan-thumb">
          <MockScreen screen={path.phone} label="" fill />
        </span>
      </span>
      <span className="text-text-primary text-sm leading-tight font-semibold">{path.title}</span>
      <span className="text-text-secondary flex items-center gap-1.5 text-xs">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT[path.status]}`} />
        {STATUS_WORDS[path.status]}
        {path.ask ? ` · ${P.oneQuestion}` : ""}
      </span>
    </button>
  );
}

/** A PRD item nobody has drawn: its name and one press to have it drawn. */
function Undrawn({
  item,
  slug,
  startIn,
}: {
  item: { id: string; title: string };
  slug: string;
  startIn: string | null;
}) {
  const draw = useDispatch(startIn);
  return (
    <li
      className="border-border flex min-h-11 items-center gap-3 border-t py-1.5 text-sm first:border-t-0"
      data-undrawn={item.id}
    >
      <span className="text-text-tertiary w-12 shrink-0 text-xs">{item.id}</span>
      <span className="text-text-primary min-w-0 flex-1">{item.title}</span>
      {draw.state.kind === "done" ? (
        <span className="text-text-secondary text-xs" role="status">
          {P.undrawn.drawn}{" "}
          {draw.state.url && (
            <Link href={draw.state.url} className="underline">
              {C.build.open}
            </Link>
          )}
        </span>
      ) : draw.state.kind === "failed" ? (
        <span role="alert" className="text-status-negative text-xs">
          {draw.state.why}
        </span>
      ) : (
        startIn && (
          <button
            type="button"
            disabled={draw.state.kind === "busy"}
            onClick={() =>
              draw.send(
                drawItemPrompt(slug, item),
                `${P.name}: ${item.id}`.slice(0, 80),
                C.build.failed,
              )
            }
            className="ui-btn-ghost ui-btn-sm shrink-0"
          >
            {draw.state.kind === "busy" ? P.undrawn.drawing : P.undrawn.draw}
          </button>
        )
      )}
    </li>
  );
}

/** Something stands that can be looked at beside its drawing. */
const BUILT: ReadonlySet<PathStatus> = new Set(["live", "built", "built-off"]);

function Piece({
  path,
  place,
  slug,
  projectId,
  comments,
  from,
  startIn,
  onBack,
  onStep,
  onChanged,
}: {
  path: WalkPath;
  from: PieceFrom | undefined;
  place: { index: number; total: number };
  slug: string;
  projectId: string;
  comments: string[];
  startIn: string | null;
  onBack: () => void;
  onStep: (by: 1 | -1) => void;
  onChanged: (next: WalkthroughLoad | null, path?: WalkPath) => void;
}) {
  const [wide, setWide] = useState(false);
  const [part, setPart] = useState<number | null>(null);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  // The screen as it was before the newest change: for the outline and "See before".
  const [before, setBefore] = useState<{ screen: Screen; wide: boolean } | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  // A piece opens at its top, wherever the wall was scrolled to.
  useEffect(() => {
    // Braces on purpose: newer browsers return a promise here, and an effect may only return a cleanup.
    top.current?.scrollIntoView({ block: "start" });
  }, []);
  const build = useDispatch(startIn);
  const url = `/api/v1/projects/${projectId}/walkthrough`;
  const showingWide = wide && !!path.desktop;
  const screen = showingWide ? path.desktop! : path.phone;
  const measured = measuredOn(screen);
  const pictures =
    (from?.from === "evidence" ? from.pictures : undefined)?.[showingWide ? "wide" : "phone"] ?? [];
  const comparable = before && before.wide === showingWide ? before.screen : null;
  const changed = useMemo(
    () => (comparable && !showBefore ? changedPlaces(comparable, screen) : []),
    [comparable, screen, showBefore],
  );
  const picked = part !== null ? (screen.blocks[part] ?? null) : null;

  // Arrow keys move between pieces when nothing is being typed.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable) return;
      if (e.key === "ArrowRight") onStep(1);
      if (e.key === "ArrowLeft") onStep(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onStep]);

  const change = async (text: string): Promise<boolean> => {
    if (text.trim().length < 2 || busy) return false;
    setBusy(true);
    setNote(null);
    try {
      const res = await postJson(url, {
        slug,
        pathId: path.id,
        comment: text,
        ...(part !== null
          ? { target: { screen: showingWide ? "desktop" : "phone", block: part } }
          : {}),
      });
      const body = (await res.json().catch(() => null)) as {
        path?: WalkPath;
        kept?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !body?.path) {
        setNote({ text: body?.error ?? C.comment.failed, bad: true });
        return false;
      }
      if (!body.kept) {
        setNote({ text: C.comment.unchanged });
        return false;
      }
      const next = showingWide && body.path.desktop ? body.path.desktop : body.path.phone;
      setBefore({ screen, wide: showingWide });
      setShowBefore(false);
      setNote({ text: changeLine(screen, next) });
      setPart(null);
      onChanged(null, body.path);
      // The change is what the person came to see: it is brought into view.
      stage.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return true;
    } catch {
      setNote({ text: C.comment.failed, bad: true });
      return false;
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
        setBefore(null);
        onChanged(body.walkthrough);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <article ref={top} data-walk-path={path.id} className="flex scroll-mt-20 flex-col gap-4">
      <nav className="flex items-center justify-between gap-3 text-xs">
        <button type="button" onClick={onBack} className="text-text-secondary underline">
          {P.all}
        </button>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onStep(-1)}
            disabled={place.index === 0}
            className="ui-btn-ghost ui-btn-sm"
          >
            {P.previous}
          </button>
          <span className="text-text-tertiary tabular-nums">
            {P.of(place.index + 1, place.total)}
          </span>
          <button
            type="button"
            onClick={() => onStep(1)}
            disabled={place.index === place.total - 1}
            className="ui-btn-ghost ui-btn-sm"
          >
            {P.next}
          </button>
        </span>
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-text-secondary flex items-center gap-1.5 text-xs" data-walk-status>
            <span className={`h-1.5 w-1.5 rounded-full ${DOT[path.status]}`} />
            {STATUS_WORDS[path.status]}
            {path.item ? ` · ${P.requirement(path.item)}` : ""}
          </p>
          <h1 className="text-text-primary text-2xl font-semibold tracking-tight text-balance">
            {path.title}
          </h1>
          {from && (from.from === "evidence" || from.why !== "no-item") && (
            <p className="text-text-tertiary max-w-prose text-xs" data-walk-from={from.from}>
              {from.from === "evidence"
                ? `${P.from.evidence(from.item, from.reason)}${
                    from.fileSays ? ` ${P.from.fileSays(STATUS_WORDS[from.fileSays])}` : ""
                  }`
                : P.from.file[from.why]}
            </p>
          )}
        </div>
        {path.desktop && (
          <div className="ui-segmented ui-segmented-cols-2 w-48" role="group" aria-label={C.phone}>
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
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* The drawing and the box to change it stay together and in view. */}
        <div
          ref={stage}
          className="flex min-w-0 scroll-mt-20 flex-col gap-3 lg:sticky lg:top-20 lg:self-start"
        >
          <div
            aria-live="polite"
            aria-busy={busy}
            data-walk-frame
            // The drawing scrolls inside its own frame, so the box under it is always on screen.
            className={`ui-plan-frame transition-opacity ${busy ? "opacity-50" : ""}`}
          >
            <div className="flex justify-center">
              <MockScreen
                screen={showBefore && comparable ? comparable : screen}
                wide={showingWide}
                label={`${path.title}: ${showingWide ? C.wide : C.phone}`}
                picked={showBefore ? null : part}
                onPick={startIn && !showBefore ? setPart : undefined}
                pickLabel={(i) => partName(screen.blocks[i]!)}
                changed={changed}
              />
            </div>
          </div>

          {startIn ? (
            <div className="flex flex-col gap-2" data-walk-say>
              <Composer
                value={words}
                onValueChange={setWords}
                placeholder={picked ? P.sayPart(partName(picked)) : P.say}
                ariaLabel={picked ? P.sayPart(partName(picked)) : P.say}
                density="compact"
                voice
                attach={false}
                sending={busy}
                onSend={(text) => change(text)}
                header={
                  picked ? (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className="text-text-primary min-w-0 truncate font-medium"
                        data-walk-picked
                      >
                        {P.changing(partName(picked))}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPart(null)}
                        className="text-text-tertiary shrink-0 underline"
                      >
                        {P.wholePiece}
                      </button>
                    </div>
                  ) : undefined
                }
              />
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {busy && (
                  <span className="text-text-secondary" role="status">
                    {P.working}
                  </span>
                )}
                {!busy && note && (
                  <span
                    role="status"
                    data-walk-note
                    className={`flex items-center gap-1.5 ${note.bad ? "text-status-negative" : "text-text-primary"}`}
                  >
                    {!note.bad && changed.length > 0 && (
                      <span className="bg-status-positive h-1.5 w-1.5 rounded-full" />
                    )}
                    {note.text}
                  </span>
                )}
                {comparable && (
                  <button
                    type="button"
                    onClick={() => setShowBefore((v) => !v)}
                    aria-pressed={showBefore}
                    className="ui-btn-ghost ui-btn-sm"
                  >
                    {showBefore ? P.after : P.before}
                  </button>
                )}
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
                {slug === IDEA_SLUG ? (
                  <Link
                    href={`/projects/${projectId}`}
                    className="text-text-secondary ms-auto text-xs underline"
                    data-walk-idea-build
                  >
                    {C.idea.build}
                  </Link>
                ) : null}
                {slug !== IDEA_SLUG &&
                  path.status !== "live" &&
                  (build.state.kind === "done" ? (
                    <span className="text-text-secondary ms-auto" role="status">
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
                      disabled={build.state.kind === "busy" || busy}
                      onClick={() =>
                        build.send(
                          buildPathPrompt({ slug, path, changed: comments.length > 0 }),
                          `${P.name}: ${path.title}`.slice(0, 80),
                          C.build.failed,
                        )
                      }
                      className="ui-btn-primary ui-btn-sm ms-auto"
                      data-walk-build
                    >
                      {build.state.kind === "busy" ? C.build.starting : P.go}
                    </button>
                  ))}
              </div>
              {build.state.kind === "failed" && (
                <p role="alert" className="text-status-negative text-xs">
                  {build.state.why}
                </p>
              )}
            </div>
          ) : (
            <p className="text-text-tertiary text-xs">{C.comment.readonly}</p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <section className="flex flex-col gap-1">
            <h2 className="text-text-tertiary text-xs font-medium">{P.wants}</h2>
            <p className="text-text-primary text-base">{path.want}</p>
          </section>
          <section className="flex flex-col gap-2">
            <h2 className="text-text-tertiary text-xs font-medium">{P.steps(path.steps.length)}</h2>
            <ol className="flex flex-col gap-2">
              {path.steps.map((s, i) => (
                <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 text-sm">
                  <span className="border-border text-text-secondary grid h-5 w-5 place-items-center rounded-full border text-xs tabular-nums">
                    {i + 1}
                  </span>
                  <span className="text-text-primary font-medium">{s.does}</span>
                </li>
              ))}
            </ol>
            <details className="text-sm">
              <summary className="text-text-secondary cursor-pointer text-xs">{P.whys}</summary>
              <ol className="mt-2 flex flex-col gap-2">
                {path.steps.map((s, i) => (
                  <li
                    key={i}
                    className="text-text-secondary grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2"
                  >
                    <span className="text-text-tertiary tabular-nums">{i + 1}</span>
                    <span>{s.why}</span>
                  </li>
                ))}
              </ol>
            </details>
            {path.removed && path.removed.length > 0 && (
              <details className="text-sm">
                <summary className="text-text-secondary cursor-pointer text-xs">
                  {C.removed}
                </summary>
                <ul className="text-text-secondary mt-2 flex flex-col gap-1">
                  {path.removed.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>
          {measured.length > 0 && (
            <section className="flex flex-col gap-2" data-walk-numbers>
              <h2 className="text-text-tertiary text-xs font-medium">{P.numbers.heading}</h2>
              <ul className="flex flex-col gap-2 text-sm">
                {measured.map(({ words, source }, i) => (
                  <li key={i} className="flex flex-col">
                    <span className="text-text-primary">{words}</span>
                    <span className="text-text-secondary text-xs">
                      {source.href ? (
                        <a href={source.href} className="underline">
                          {source.what}
                        </a>
                      ) : (
                        source.what
                      )}
                      {" · "}
                      {P.numbers.from(source.period, source.readAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {from?.from === "evidence" && BUILT.has(path.status) && (
            <section className="flex flex-col gap-2" data-walk-built>
              <h2 className="text-text-tertiary text-xs font-medium">{P.built.heading}</h2>
              {pictures.length === 0 && (
                <p className="text-text-secondary text-sm">{P.built.none}</p>
              )}
              <div className="flex flex-wrap items-start gap-3">
                {pictures.map((src, i) => (
                  <a
                    key={src}
                    href={src}
                    target="_blank"
                    rel="noreferrer"
                    title={P.built.open}
                    className={showingWide ? "w-full" : "w-full max-w-80"}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- a picture in the project's own repository */}
                    <img
                      src={src}
                      alt={P.built.picture(path.title, i + 1)}
                      loading="lazy"
                      className="border-border w-full rounded-xl border"
                    />
                  </a>
                ))}
              </div>
            </section>
          )}
          {path.ask && (
            <section
              className="bg-card border-foreground flex flex-col gap-2 rounded-xl border p-3"
              data-walk-ask
            >
              <h2 className="text-text-tertiary text-xs font-medium">{P.question}</h2>
              <p className="text-text-primary text-sm">{path.ask}</p>
              {startIn && (
                <button
                  type="button"
                  onClick={() => {
                    setPart(null);
                    setWords(P.answering(path.ask!));
                    stage.current?.querySelector("textarea")?.focus();
                  }}
                  className="ui-btn-secondary ui-btn-sm self-start"
                >
                  {P.answer}
                </button>
              )}
            </section>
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
        </div>
      </div>
    </article>
  );
}

export function WalkthroughView({
  projectId,
  projectName,
  startIn,
  initialSlug = null,
}: {
  projectId: string;
  projectName: string;
  startIn: string | null;
  initialSlug?: string | null;
}) {
  const [data, setData] = useState<WalkthroughLoad | null>(null);
  const [slug, setSlug] = useState<string | null>(initialSlug);
  const [filter, setFilter] = useState<PlanFilter | null>(null);
  const [openId, open] = useHashPiece();
  const draw = useDispatch(startIn);

  const load = useCallback(
    async (which: string | null) => {
      const url = `/api/v1/projects/${projectId}/walkthrough`;
      const q = which ? `?slug=${encodeURIComponent(which)}` : "";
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
      <div className="flex flex-col gap-3" aria-busy="true" data-walk-loading>
        {back}
        {/* Reading the code can take seconds: say so, on placeholders that
            show on a dark page (bg-card did not, and the page looked empty). */}
        <p className="text-text-secondary flex items-center gap-2 text-sm" role="status">
          <Loader2 className="ui-spinner-sm" aria-hidden />
          {C.loading}
        </p>
        <div className="ui-card-shell h-8 w-64 animate-pulse" />
        <div className="ui-card-shell h-64 animate-pulse" />
      </div>
    );

  if (data.state === "no-repo" && data.draw && startIn)
    return (
      <div className="flex max-w-prose flex-col gap-3" data-walk-empty="idea">
        {back}
        <p className="text-text-tertiary text-xs">{projectName}</p>
        <h1 className="text-text-primary text-2xl font-semibold tracking-tight">{C.idea.title}</h1>
        <p className="text-text-secondary text-sm">{C.idea.body}</p>
        <DrawIdea projectId={projectId} brief={data.draw.brief} onDrawn={setData} />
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
          {data.state === "none" ? C.none.title : P.name}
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
                  `${P.name}: ${data.slug}`.slice(0, 80),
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
  const index = openId ? w.paths.findIndex((p) => p.id === openId) : -1;

  if (index >= 0) {
    const path = w.paths[index]!;
    return (
      <Piece
        key={path.id}
        path={path}
        place={{ index, total: w.paths.length }}
        slug={data.slug}
        projectId={projectId}
        startIn={startIn}
        comments={data.changed[path.id] ?? []}
        from={data.from[path.id]}
        onBack={() => open(null)}
        onStep={(by) => {
          const next = w.paths[index + by];
          if (next) open(next.id);
        }}
        onChanged={(next, changedPath) => {
          if (next) return setData(next);
          if (!changedPath) return;
          // The redrawn piece goes in at once; the reload brings the kept list.
          setData({
            ...data,
            walkthrough: {
              ...w,
              paths: w.paths.map((x) => (x.id === changedPath.id ? changedPath : x)),
            },
          });
          void load(data.slug);
        }}
      />
    );
  }

  // The wall opens on what waits for the person, when anything does.
  const waiting = countFor(w.paths, "needs-you");
  // An idea's plan has nothing built yet: every screen is the point, so it
  // opens on all of them (walk, 17 Dec 2026: two of three were hidden).
  const active =
    filter ??
    (data.slug !== IDEA_SLUG && waiting > 0 && waiting < w.paths.length ? "needs-you" : "all");
  const shown = w.paths.filter((p) => inFilter(p, active));
  return (
    <div className="flex flex-col gap-5" data-walkthrough={data.slug}>
      <header className="flex flex-col gap-2">
        {back}
        <p className="text-text-tertiary text-xs">{projectName}</p>
        <h1 className="text-text-primary text-3xl font-semibold tracking-tight">{P.name}</h1>
        <p className="text-text-secondary max-w-prose text-sm">{P.sub}</p>
        {picker}
      </header>
      <div
        className="ui-filter-chip-row ui-scroll-fade-right"
        role="group"
        aria-label={P.name}
        data-walk-tally
      >
        {FILTERS.filter(
          // A filter that would show everything, or nothing, says nothing: it is left out.
          (f) => f === "all" || (countFor(w.paths, f) > 0 && countFor(w.paths, f) < w.paths.length),
        ).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={active === f}
            onClick={() => setFilter(f)}
            className={active === f ? "ui-chip-toggle-active" : "ui-chip-toggle"}
          >
            {P.filters[f]} · {countFor(w.paths, f)}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-text-tertiary text-sm">{P.emptyFilter}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {shown.map((p) => (
            <PieceCard key={p.id} path={p} onOpen={() => open(p.id)} />
          ))}
        </div>
      )}
      {data.slug === IDEA_SLUG ? (
        <section className="ui-walk-ready" data-walk-idea-kept>
          <h2 className="text-text-primary flex items-center gap-2 text-lg font-semibold">
            <Sparkles className="text-accent-text h-4 w-4" aria-hidden />
            {C.idea.readyTitle}
          </h2>
          <p className="text-text-secondary max-w-prose text-sm">{C.idea.websiteWhy}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/sites/new?${new URLSearchParams({
                name: projectName.slice(0, 80),
                words: [w.intro, C.idea.comesTo(w.paths.map((p) => p.title))]
                  .join("\n\n")
                  .slice(0, 3000),
              }).toString()}`}
              className="ui-btn-primary min-h-11 gap-2"
            >
              {C.idea.website}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <Link href={`/projects/${projectId}`} className="ui-btn-secondary min-h-11">
              {C.idea.toProject}
            </Link>
          </div>
          <p className="text-text-tertiary text-xs">
            {C.idea.kept} {C.idea.build}
          </p>
        </section>
      ) : (
        <LeftBehind projectId={projectId} startIn={startIn} />
      )}
      {data.undrawn.length > 0 && (
        <details className="border-border rounded-xl border p-3" data-walk-undrawn>
          <summary className="text-text-primary cursor-pointer text-sm font-medium">
            {P.undrawn.heading(data.undrawn.length)}
          </summary>
          <p className="text-text-secondary mt-2 max-w-prose text-xs">{P.undrawn.why}</p>
          <ul className="mt-2 flex flex-col">
            {data.undrawn.map((item) => (
              <Undrawn key={item.id} item={item} slug={data.slug} startIn={startIn} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
