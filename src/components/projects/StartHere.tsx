"use client";

/**
 * "New project" for anyone but the operator: say what it is, and an AI tool on
 * one's own computer builds it (POST /api/projects/on-computer). Until a
 * computer can take it, the one thing that is missing is said here and the
 * page goes on by itself once it is there. A website needs none of it.
 */
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DictationField } from "@bitbaum/chatkit/react";
import { Loader2 } from "lucide-react";
import { machineHref } from "@/lib/machines/machine-href";
import { LOKI_VOICE } from "@/components/composer/voice";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { NAV } from "@/config/navigation";
import { NEW_HERE_COPY as C, NEW_HERE_LIMITS } from "@/config/new-here";
import { PROJECT_BRIEF_MAX } from "@/config/project-brief";
import { useFetch } from "@/hooks/use-fetch";
import { asksForWebsite, firstSiteHref } from "@/lib/first-words";
import type { NewHereComputer } from "@/lib/new-here";
import { suggestedName } from "@/lib/new-here-words";
import { normalizeProjectName } from "@/lib/project-name";

// Only for someone with no computer yet.
const GetLokiHere = dynamic(() =>
  import("@/components/compute/machine/GetLokiHere").then((m) => m.GetLokiHere),
);

export function StartHere() {
  const router = useRouter();
  const params = useSearchParams();
  const brief = (params.get("brief") ?? "").trim().slice(0, PROJECT_BRIEF_MAX);
  const website = asksForWebsite(brief);
  // Loki writes a website by itself, with no computer.
  useEffect(() => {
    if (website) router.replace(firstSiteHref(brief));
  }, [website, brief, router]);

  const [words, setWords] = useState(brief);
  const [typedName, setTypedName] = useState<string | null>(params.get("name"));
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ error: string; project?: string } | null>(null);
  const { data } = useFetch<{ computers: NewHereComputer[] }>("/api/projects/on-computer", {
    intervalMs: 5000,
  });
  const computers = data?.computers;
  const computer = computers?.find((c) => c.id === chosen) ?? computers?.[0];
  const name = typedName ?? suggestedName(words);
  const folder = normalizeProjectName(name);
  const ready = Boolean(computer?.online && computer.current && computer.tool);

  async function start() {
    if (!computer) return;
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/projects/on-computer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, words, computer: computer.id }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      project?: string;
      error?: string;
    } | null;
    if (body?.project && !body.error) return router.push(`/projects/${body.project}`);
    setBusy(false);
    setProblem({ error: body?.error ?? C.unreachable, project: body?.project });
  }

  if (website) return null;
  return (
    <form
      className="ui-pcols"
      data-start-here
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void start();
      }}
    >
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-words" className="text-sm font-medium text-text-primary">
            {C.wordsLabel}
          </label>
          <DictationField
            id="new-words"
            value={words}
            onValueChange={setWords}
            rows={6}
            maxLength={PROJECT_BRIEF_MAX}
            ariaLabel={C.wordsLabel}
            voice={LOKI_VOICE}
            disabled={busy}
          />
          <p className="text-xs text-text-tertiary">{C.wordsHint}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-name" className="text-sm font-medium text-text-primary">
            {C.nameLabel}
          </label>
          <input
            id="new-name"
            value={name}
            maxLength={NEW_HERE_LIMITS.nameMax}
            onChange={(e) => setTypedName(e.target.value)}
            className="ui-input"
            disabled={busy}
          />
        </div>
        <Link
          href={words.trim() ? firstSiteHref(words) : "/sites/new"}
          className="ui-link-muted min-h-11 content-center self-start text-sm"
        >
          {C.website}
        </Link>
      </div>
      <div className="flex min-w-0 flex-col gap-4" aria-live="polite">
        <h2 className="text-sm font-medium text-text-primary">{C.whereLabel}</h2>
        {computers && computers.length > 1 && computer && (
          <ChoiceMenu<string>
            label={C.whereLabel}
            bare
            align="start"
            value={computer.id}
            options={computers.map((c) => ({ value: c.id, label: c.name }))}
            onChange={setChosen}
          />
        )}
        {!computers ? (
          <p className="text-sm text-text-secondary">{C.looking}</p>
        ) : !computer ? (
          <>
            <p className="text-sm text-text-secondary">{C.noComputer}</p>
            <GetLokiHere />
          </>
        ) : !computer.online ? (
          <p className="text-sm text-text-secondary">{C.allOff(computer.name)}</p>
        ) : !computer.current ? (
          <Missing says={C.old(computer.name)} go={C.oldGo} href={machineHref(computer.id)} />
        ) : !computer.tool ? (
          <Missing says={C.noTool(computer.name)} go={C.noToolGo} href={NAV.computeAi.href} />
        ) : (
          <>
            {folder && (
              <p className="break-words text-sm text-text-secondary">
                {C.place(computer.name, folder)}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !folder || words.trim().length < NEW_HERE_LIMITS.wordsMin}
              className="ui-btn-primary min-h-12 gap-2 text-base sm:self-start sm:px-8"
            >
              {busy && <Loader2 className="ui-spinner-sm" aria-hidden />}
              {busy ? C.starting : C.start}
            </button>
          </>
        )}
        {problem && (
          <p role="alert" className="text-sm text-status-negative">
            {problem.error}{" "}
            {problem.project && (
              <Link href={`/projects/${problem.project}`} className="underline">
                {C.open}
              </Link>
            )}
          </p>
        )}
      </div>
    </form>
  );
}

/** The one thing still missing; opened beside this page, which goes on by itself. */
function Missing({ says, go, href }: { says: string; go: string; href: string }) {
  return (
    <>
      <p className="text-sm text-text-secondary">{says}</p>
      <Link
        href={href}
        target="_blank"
        className="ui-btn-primary min-h-11 self-start whitespace-nowrap"
      >
        {go}
      </Link>
    </>
  );
}
