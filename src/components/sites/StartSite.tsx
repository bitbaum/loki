"use client";

/** The first step of a first site: its name and the person's own words (POST /api/first-site). */
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Sparkles } from "lucide-react";
import { FIRST_SITE, FIRST_SITE_COPY as C } from "@/config/first-site";

export function StartSite({
  initialWords,
  initialName,
}: {
  initialWords: string;
  initialName: string;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [words, setWords] = useState(initialWords);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ error: string; watchPath?: string } | null>(null);
  const short = words.trim().length < FIRST_SITE.wordsMin;

  const start = async () => {
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/first-site", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), words: words.trim() }),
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
      className="flex flex-col gap-5"
      data-start-site
      onSubmit={(e) => {
        e.preventDefault();
        if (!short && !busy) void start();
      }}
    >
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
        <textarea
          id="site-words"
          value={words}
          rows={6}
          maxLength={FIRST_SITE.wordsMax}
          onChange={(e) => setWords(e.target.value)}
          className="ui-assist-input w-full text-base"
          disabled={busy}
        />
        <p className="text-text-tertiary text-xs">{short && words ? C.tooShort : C.wordsHint}</p>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-text-tertiary text-xs">{C.orExample}</p>
        <div className="flex flex-wrap gap-1.5">
          {C.examples.map((x) => (
            <button
              key={x.label}
              type="button"
              className="ui-birth-suggest"
              disabled={busy}
              onClick={() => {
                setName(x.name);
                setWords(x.words);
              }}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="submit"
        disabled={short || busy}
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
    </form>
  );
}
