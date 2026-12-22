"use client";

/** The first step of a first site: its name and the person's own words (POST /api/first-site). */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Sparkles } from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { FIRST_SITE, FIRST_SITE_COPY as C } from "@/config/first-site";

export function StartSite({
  initialWords,
  initialName,
  fromProject,
}: {
  initialWords: string;
  initialName: string;
  fromProject?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [words, setWords] = useState(initialWords);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ error: string; watchPath?: string } | null>(null);
  const brief = [words.trim(), details.trim()].filter(Boolean).join("\n\n");
  const short = brief.length < FIRST_SITE.wordsMin;
  const full = brief.length > FIRST_SITE.wordsMax;

  const start = async () => {
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/first-site", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), words: brief, fromProject }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as {
      watchPath?: string;
      error?: string;
    } | null;
    if (res?.ok && body?.watchPath) return router.push(body.watchPath);
    setBusy(false);
    setProblem({ error: body?.error ?? C.noModel, watchPath: body?.watchPath });
  };

  return (
    <form
      className="ui-pcols"
      data-start-site
      onSubmit={(e) => {
        e.preventDefault();
        if (!short && !full && !busy) void start();
      }}
    >
      <div className="flex min-w-0 flex-col gap-5">
        <header className="flex flex-col gap-2">
          <p className="text-text-tertiary flex items-center gap-1.5 text-xs font-medium">
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> {C.free}
          </p>
          <h1 className="ui-birth-title">{C.title}</h1>
          <p className="text-text-secondary max-w-prose text-base">{C.lead}</p>
        </header>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="site-name" className="text-text-primary text-sm font-medium">
            {C.nameLabel}
          </label>
          <input
            id="site-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            className="ui-assist-input w-full text-base"
            placeholder="Flux"
            disabled={busy}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="site-words" className="text-text-primary text-sm font-medium">
            {C.wordsLabel}
          </label>
          <DictationField
            id="site-words"
            value={words}
            onValueChange={setWords}
            rows={8}
            ariaLabel={C.wordsLabel}
            voice={LOKI_VOICE}
            disabled={busy}
          />
          <p className="text-text-tertiary text-xs">{short && words ? C.tooShort : C.wordsHint}</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <details open={initialWords.trim().length < 100} className="ui-card-shell space-y-2 p-4">
          <summary className="cursor-pointer text-sm font-medium text-text-primary">
            Add details or answer a question
          </summary>
          <label htmlFor="site-details" className="block text-sm text-text-secondary">
            What should visitors know or do? You can skip this and build with what you have.
          </label>
          <DictationField
            id="site-details"
            value={details}
            onValueChange={setDetails}
            rows={6}
            ariaLabel="What should visitors know or do?"
            voice={LOKI_VOICE}
            disabled={busy}
          />
        </details>
        {full && <p role="alert">Use no more than {FIRST_SITE.wordsMax} characters.</p>}
        <p className="text-sm text-text-secondary">
          Loki hosts a private preview. You decide when to put it online.
        </p>

        <button
          type="submit"
          disabled={short || full || busy}
          className="ui-btn-primary min-h-12 gap-2 text-base sm:self-start sm:px-8"
          data-start-site-go
        >
          {busy ? (
            <Loader2 className="ui-spinner-sm" aria-hidden />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden />
          )}
          {busy ? C.starting : C.start}
        </button>

        {problem && (
          <p role="alert" className="text-status-negative text-sm">
            {problem.error}{" "}
            {problem.watchPath && (
              <Link href={problem.watchPath} className="underline">
                Open it
              </Link>
            )}
          </p>
        )}
      </div>
    </form>
  );
}
