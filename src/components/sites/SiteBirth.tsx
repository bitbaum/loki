"use client";

/**
 * Watching a site be born (/sites/[id]): the steps on one side, the site
 * itself on the other, a new version faded in each time Loki finishes a piece.
 * Then: change it in words, put it online, make it its own project.
 *
 * Everything it shows comes from GET /api/sites/[id]/build, polled quickly
 * while Loki writes and slowly otherwise.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, Laptop, Loader2, Smartphone, Sparkles } from "lucide-react";
import { FIRST_SITE, FIRST_SITE_COPY as C } from "@/config/first-site";
import type { SiteBuildStep } from "@/db/schema/sites";
import type { ContactField, SiteContact } from "@/lib/sites/contact";
import { SiteContactForm } from "@/components/sites/SiteContactForm";
import { SiteGraduate } from "@/components/sites/SiteGraduate";
import { SiteStopped } from "@/components/sites/SiteStopped";

export type SiteBirthData = {
  site: {
    id: string;
    slug: string;
    state: string;
    projectId: string;
    name: string;
    previewPath: string;
    publicUrl: string;
    previewN: number | null;
    publishedN: number | null;
  };
  build: {
    id: string;
    kind: "first" | "change";
    status: "running" | "done" | "failed";
    request: string;
    steps: SiteBuildStep[];
    error: string | null;
  } | null;
  versions: Array<{ n: number; note: string | null; createdAt: string }>;
  /** The latest version still says only that it is being written. */
  unwritten: boolean;
  /** The first build stopped and can be started again from the same words. */
  canRetry: boolean;
  changesLeft: number | null;
  repo: { url: string } | null;
  /** Null while Loki writes: it is asked for once there is a site to put it on. */
  contact: { has: SiteContact; missing: ContactField[] } | null;
};

const SPARK_COLOURS = [
  "oklch(0.8 0.16 60)",
  "oklch(0.72 0.19 15)",
  "oklch(0.7 0.17 300)",
  "oklch(0.78 0.15 150)",
];

/** A fraction in [0, 1) that is the same for the same i on every render (no Math.random in render). */
const frac = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const SPARKS = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2 + frac(i, 1) * 0.4;
  const dist = 120 + frac(i, 2) * 220;
  return {
    i,
    style: {
      "--dx": `${Math.cos(angle) * dist}px`,
      "--dy": `${Math.sin(angle) * dist - 60}px`,
      "--rot": `${Math.round(frac(i, 3) * 720 - 360)}deg`,
      background: SPARK_COLOURS[i % SPARK_COLOURS.length],
      animationDelay: `${frac(i, 4) * 0.25}s`,
    } as React.CSSProperties,
  };
});

function Sparks() {
  return (
    <span className="ui-birth-sparks" aria-hidden="true" data-birth-sparks>
      {SPARKS.map((s) => (
        <span key={s.i} className="ui-birth-spark" style={s.style} />
      ))}
    </span>
  );
}

/** The site in a device: each new version mounts above the last and fades in once loaded. */
function Stage({
  previewPath,
  n,
  building,
  size,
  celebrate,
  badge,
}: {
  previewPath: string;
  n: number | null;
  building: boolean;
  size: "phone" | "computer";
  celebrate: boolean;
  badge: string | null;
}) {
  const [frames, setFrames] = useState<Array<{ n: number; ready: boolean }>>(
    n ? [{ n, ready: false }] : [],
  );
  // A new version mounts above the one on screen (set during render: React's
  // pattern for state that follows a prop, without an effect).
  if (n && !frames.some((x) => x.n === n)) setFrames([...frames.slice(-1), { n, ready: false }]);
  return (
    <div className="ui-birth-stage" data-building={building ? "true" : "false"}>
      <div className="ui-birth-device" data-size={size} data-birth-device>
        {badge && (
          <span className="ui-birth-badge" role="status">
            {building ? (
              <Loader2 className="ui-spinner-sm" aria-hidden />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
            )}
            {badge}
          </span>
        )}
        {frames.map((f, i) => (
          <iframe
            key={f.n}
            title={`Preview, version ${f.n}`}
            src={`${previewPath}?v=${f.n}&bare=1`}
            className="ui-birth-frame"
            data-entering={f.ready ? "false" : "true"}
            data-birth-frame={f.n}
            onLoad={() =>
              setFrames((all) => {
                const next = all.map((x) => (x.n === f.n ? { ...x, ready: true } : x));
                // Once the newest is in, the ones under it can go.
                return i === all.length - 1 ? next.filter((x) => x.n === f.n) : next;
              })
            }
          />
        ))}
      </div>
      {celebrate && <Sparks />}
    </div>
  );
}

export function SiteBirth({ siteId, initial }: { siteId: string; initial: SiteBirthData }) {
  const [data, setData] = useState(initial);
  const [size, setSize] = useState<"phone" | "computer">("phone");
  const [celebrate, setCelebrate] = useState(false);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState<null | "change" | "publish">(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const wasRunning = useRef(initial.build?.status === "running");

  const running = data.build?.status === "running";

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/sites/${siteId}/build`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return;
    const next = (await res.json()) as SiteBirthData;
    setData(next);
    const nowRunning = next.build?.status === "running";
    if (wasRunning.current && !nowRunning && next.build?.status === "done") {
      setCelebrate(true);
      window.setTimeout(() => setCelebrate(false), 2200);
    }
    wasRunning.current = nowRunning;
  }, [siteId]);

  useEffect(() => {
    // A computer opens on the computer view; a phone keeps the phone.
    const id = window.requestAnimationFrame(() => {
      if (window.matchMedia("(min-width: 1024px)").matches) setSize("computer");
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => void refresh(), running ? 1200 : 15000);
    return () => window.clearInterval(t);
  }, [refresh, running]);

  const change = async (text: string) => {
    if (text.trim().length < 3) return;
    setContactSaved(false);
    setBusy("change");
    setProblem(null);
    const res = await fetch(`/api/sites/${siteId}/change`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ words: text.trim() }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(null);
    if (!res?.ok) return setProblem(body?.error ?? C.noModel);
    setWords("");
    wasRunning.current = true;
    await refresh();
  };

  const publish = async (n?: number) => {
    setBusy("publish");
    setProblem(null);
    const res = await fetch(`/api/sites/${siteId}/publish`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(n ? { n } : {}),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setBusy(null);
    if (!res?.ok) return setProblem(body?.error ?? C.publishFailed);
    setCelebrate(true);
    window.setTimeout(() => setCelebrate(false), 2200);
    await refresh();
  };

  const copy = async () => {
    await navigator.clipboard?.writeText(data.site.publicUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const { site, build } = data;
  const online = site.state === "published" && site.publishedN !== null;
  const latestIsOnline = online && site.publishedN === site.previewN;
  const firstWords = build?.kind === "first" ? build.request : null;
  const failed = build?.status === "failed";
  // The failed step already says why; it is said again only when no step does.
  const why =
    failed && build?.error && !build.steps.some((s) => s.label === build.error)
      ? build.error
      : null;
  const lead = running
    ? build?.kind === "change"
      ? C.changingLead
      : C.watchLead
    : data.canRetry
      ? data.unwritten
        ? C.stoppedEmpty
        : C.stoppedPartly
      : failed
        ? C.changeFailedLead
        : data.unwritten
          ? C.unwrittenLead
          : online
            ? C.onlineLead
            : C.doneLead;
  const doingStep = build?.steps.find((s) => s.state === "doing");

  return (
    <div
      className="flex flex-col gap-6"
      data-site-birth={site.id}
      data-build-status={build?.status ?? "none"}
    >
      <header className="flex flex-col gap-2">
        <Link
          href={`/projects`}
          className="text-text-tertiary text-xs underline-offset-4 hover:underline"
        >
          ← Projects
        </Link>
        <h1 className="ui-birth-title" data-birth-title>
          {running && build?.kind === "first" ? (
            <>
              {C.watchTitle} <span className="ui-birth-name">{site.name}</span>
            </>
          ) : (
            <>
              <span className="ui-birth-name">{site.name}</span>{" "}
              {data.canRetry ? C.watchFailed : C.watchDone}
            </>
          )}
        </h1>
        <p className="text-text-secondary max-w-prose text-sm">{lead}</p>
      </header>

      <div className="ui-birth">
        <aside className="flex min-w-0 flex-col gap-5">
          {firstWords && (
            <figure className="flex flex-col gap-1.5">
              <figcaption className="text-text-tertiary text-xs font-medium">
                {C.yourWords}
              </figcaption>
              <blockquote className="ui-birth-words">“{firstWords}”</blockquote>
            </figure>
          )}

          {build && (
            <ol className="ui-birth-steps" data-birth-steps aria-live="polite">
              {build.steps.map((s) => (
                <li key={s.key} className="ui-birth-step" data-state={s.state}>
                  <span className="ui-birth-mark" aria-hidden="true">
                    {s.state === "done" ? (
                      <Check className="h-3 w-3" strokeWidth={3} />
                    ) : s.state === "skipped" ? (
                      "–"
                    ) : s.state === "failed" ? (
                      "!"
                    ) : (
                      ""
                    )}
                  </span>
                  <span className="min-w-0">{s.label}</span>
                  {s.n ? <span className="ui-birth-version">{C.version(s.n)}</span> : null}
                </li>
              ))}
            </ol>
          )}

          {data.canRetry ? (
            <SiteStopped
              siteId={siteId}
              why={why}
              onStarted={async () => {
                wasRunning.current = true;
                await refresh();
              }}
            />
          ) : (
            why && (
              <p role="alert" className="text-status-negative text-sm">
                {why}
              </p>
            )
          )}

          {!running && (
            <div className="flex flex-col gap-3" data-birth-actions>
              {online && (
                <div className="ui-birth-address" data-birth-address>
                  <span
                    className="bg-status-positive h-2 w-2 shrink-0 rounded-full"
                    aria-hidden="true"
                  />
                  <a href={site.publicUrl} target="_blank" rel="noopener noreferrer">
                    {site.publicUrl.replace(/^https?:\/\//, "")}
                  </a>
                  <button
                    type="button"
                    onClick={() => void copy()}
                    className="ui-btn-secondary ui-btn-xs ms-auto shrink-0 gap-1"
                  >
                    {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copied ? C.copied : C.copyLink}
                  </button>
                </div>
              )}
              {data.contact && (
                <SiteContactForm
                  key={site.previewN}
                  siteId={siteId}
                  contact={data.contact.has}
                  missing={data.contact.missing}
                  disabled={busy !== null}
                  onSaved={async () => {
                    await refresh();
                    setContactSaved(true);
                  }}
                />
              )}
              <p role="status" className="text-text-secondary text-sm empty:hidden">
                {contactSaved ? C.contactSaved : ""}
              </p>
              {!latestIsOnline && !data.unwritten && site.previewN && (
                <button
                  type="button"
                  onClick={() => void publish()}
                  disabled={busy !== null}
                  // One main button: while a build has stopped, that is Try again.
                  className={`${data.canRetry ? "ui-btn-secondary" : "ui-btn-primary"} min-h-11 w-full gap-2`}
                  data-birth-publish
                >
                  {busy === "publish" ? (
                    <Loader2 className="ui-spinner-sm" aria-hidden />
                  ) : (
                    <Sparkles className="h-4 w-4" aria-hidden />
                  )}
                  {busy === "publish" ? C.publishing : online ? C.republish : C.publish}
                </button>
              )}
              {!online && <p className="text-text-tertiary text-xs">{C.privateNote}</p>}

              {/* Nothing is there to change until the site has been written. */}
              <form
                className={data.canRetry && data.unwritten ? "hidden" : "flex flex-col gap-2"}
                data-birth-change
                onSubmit={(e) => {
                  e.preventDefault();
                  void change(words);
                }}
              >
                <label htmlFor="birth-change" className="text-text-primary text-sm font-medium">
                  {C.changeLabel}
                </label>
                <textarea
                  id="birth-change"
                  rows={3}
                  value={words}
                  maxLength={FIRST_SITE.wordsMax}
                  onChange={(e) => setWords(e.target.value)}
                  placeholder={C.changeHint}
                  className="ui-assist-input w-full text-base"
                  disabled={busy !== null || data.changesLeft === 0}
                />
                <div className="flex flex-wrap gap-1.5">
                  {C.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="ui-birth-suggest"
                      onClick={() => void change(s)}
                      disabled={busy !== null || data.changesLeft === 0}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    className="ui-btn-secondary gap-2"
                    disabled={busy !== null || words.trim().length < 3 || data.changesLeft === 0}
                  >
                    {busy === "change" && <Loader2 className="ui-spinner-sm" aria-hidden />}
                    {busy === "change" ? C.changing : C.changeSend}
                  </button>
                  {data.changesLeft !== null && (
                    <span className="text-text-tertiary text-xs">
                      {data.changesLeft > 0 ? C.changesLeft(data.changesLeft) : C.noChangesLeft}
                    </span>
                  )}
                </div>
              </form>
              {problem && (
                <p role="alert" className="text-status-negative text-sm">
                  {problem}
                </p>
              )}
            </div>
          )}
        </aside>

        <section
          className="order-first flex min-w-0 flex-col gap-3 lg:order-none"
          aria-label={C.previewLabel}
        >
          <div className="flex items-center gap-2">
            <div
              className="ui-filter-chip-row ui-scroll-fade-right"
              role="group"
              aria-label={C.previewLabel}
            >
              <button
                type="button"
                aria-pressed={size === "phone"}
                onClick={() => setSize("phone")}
                className={
                  size === "phone" ? "ui-chip-toggle-active gap-1" : "ui-chip-toggle gap-1"
                }
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden /> {C.phone}
              </button>
              <button
                type="button"
                aria-pressed={size === "computer"}
                onClick={() => setSize("computer")}
                className={
                  size === "computer" ? "ui-chip-toggle-active gap-1" : "ui-chip-toggle gap-1"
                }
              >
                <Laptop className="h-3.5 w-3.5" aria-hidden /> {C.computer}
              </button>
            </div>
            {site.previewN && (
              <a
                href={`${site.previewPath}?v=${site.previewN}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-text-secondary ms-auto flex items-center gap-1 text-xs underline-offset-4 hover:underline"
              >
                {C.openPreview} <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            )}
          </div>
          <Stage
            previewPath={site.previewPath}
            n={site.previewN}
            building={running}
            size={size}
            celebrate={celebrate}
            badge={
              running
                ? (doingStep?.label ?? C.watchTitle)
                : site.previewN
                  ? C.version(site.previewN)
                  : null
            }
          />
        </section>
      </div>

      {!running && data.versions.length > 1 && (
        <details className="border-border rounded-2xl border p-4" data-birth-versions>
          <summary className="text-text-primary cursor-pointer text-sm font-medium">
            {C.versionsTitle} · {data.versions.length}
          </summary>
          <ol className="mt-3 flex flex-col gap-1">
            {data.versions.map((v) => (
              <li key={v.n} className="flex items-center gap-3 text-sm">
                <span className="ui-birth-version ms-0">{C.version(v.n)}</span>
                <span className="text-text-secondary min-w-0 flex-1 truncate">{v.note ?? ""}</span>
                {v.n === site.publishedN ? (
                  <span className="text-status-positive text-xs">{C.published}</span>
                ) : (
                  <button
                    type="button"
                    className="ui-btn-secondary ui-btn-xs"
                    onClick={() => void publish(v.n)}
                    disabled={busy !== null}
                  >
                    {online ? C.undo : C.republish}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}

      {!running && !data.unwritten && site.previewN && (
        <SiteGraduate
          endpoint={`/api/sites/${site.id}/graduate`}
          returnTo={`/sites/${site.id}`}
          repo={data.repo}
        />
      )}
    </div>
  );
}
