"use client";

import Link from "next/link";
import { useState } from "react";
import type { ChecksPlaceResponse } from "@/app/api/projects/[id]/checks-place/route";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { useFetch } from "@/hooks/use-fetch";
import { postJson } from "@/lib/api/fetch";
import { ADD_CHECKS_PLACE_PROMPT } from "@/config/checks-place";
import type { KnownMachine } from "@/lib/machines/identity";
import { SectionHeading } from "@/components/ui/section-heading";

const ANY = "any";
const GITHUB = "github";
const LABEL = "The whole check runs on";

/**
 * Where this project's whole check runs, in its Settings tab (PRD
 * compute-continuity R949). A choice opens a pull request, so it is confirmed
 * first, and what waits is said until it is merged.
 */
export function ProjectChecksPlace({ projectId, startIn }: { projectId: string; startIn: string }) {
  const url = `/api/projects/${projectId}/checks-place`;
  const { data } = useFetch<ChecksPlaceResponse>(url);
  const { data: machines } = useFetch<{ known?: KnownMachine[] }>("/api/machines");
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);

  if (!data || data.state === "no-github" || data.state === "unreadable") return null;

  const send = async (
    to: string,
    body: unknown,
    linkOf: (answer: Answer) => string | undefined,
  ) => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await postJson(to, body);
      const answer = (await res.json().catch(() => null)) as Answer | null;
      if (!res.ok) return setFailed(answer?.error ?? "That did not go through. Try again.");
      setOpened((answer && linkOf(answer)) ?? "");
      setPicked(null);
    } catch {
      setFailed("That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const now =
    data.state === "ok"
      ? data.place.whole === "github"
        ? GITHUB
        : (data.place.machine ?? ANY)
      : null;
  const names = [
    ...new Set([
      ...(machines?.known ?? []).flatMap((m) => (!m.legacy && m.name ? [m.name] : [])),
      ...(now && now !== GITHUB && now !== ANY ? [now] : []),
    ]),
  ];
  const options = [
    { value: GITHUB, label: "GitHub", hint: "On every pull request. Your computers stay free." },
    { value: ANY, label: "Any computer", hint: "Slower while someone works on it." },
    ...names.map((name) => ({ value: name, label: name, hint: "Only there. Others leave it." })),
  ];
  const waiting = data.state === "ok" ? data.waiting : null;
  const nameOf = (value: string) => options.find((o) => o.value === value)?.label ?? value;

  return (
    <section
      className="ui-project-detail-block"
      aria-labelledby="project-checks-place-title"
      data-checks-place
    >
      <SectionHeading id="project-checks-place-title" title="Where checks run" />
      <div className="mt-4 flex flex-col items-start gap-3">
        {opened !== null ? (
          <p className="text-text-secondary text-sm" role="status">
            {data.state === "ok" ? "The change waits as a pull request." : "An agent is adding it."}{" "}
            {opened && (
              <Link href={opened} className="underline">
                Open it
              </Link>
            )}
          </p>
        ) : now === null ? (
          <>
            <p className="text-text-secondary max-w-prose text-sm">
              This project has no setting for it yet: its whole check runs wherever someone starts
              it.
            </p>
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              disabled={busy}
              onClick={() =>
                void send(
                  "/api/control/tab-inject",
                  { tab: startIn, prompt: ADD_CHECKS_PLACE_PROMPT, title: "Where checks run" },
                  (a) => a.openUrl,
                )
              }
            >
              {busy ? "Starting…" : "Have an agent add it"}
            </button>
          </>
        ) : waiting ? (
          <p className="text-text-secondary text-sm">
            {LABEL} {nameOf(now)}. A change to {waiting.place} waits as a pull request.{" "}
            <Link href={waiting.url} className="underline">
              Open it
            </Link>
          </p>
        ) : (
          <>
            <ChoiceMenu
              label={LABEL}
              align="start"
              options={options}
              value={picked ?? now}
              onChange={(value) => {
                setPicked(value === now ? null : value);
                setFailed(null);
              }}
            />
            {picked && (
              <button
                type="button"
                className="ui-btn-primary min-h-11"
                disabled={busy}
                onClick={() =>
                  void send(
                    url,
                    picked === GITHUB
                      ? { whole: "github" }
                      : { whole: "here", machine: picked === ANY ? null : picked },
                    (a) => a.url,
                  )
                }
              >
                {busy ? "Opening it…" : `Open a pull request for ${nameOf(picked)}`}
              </button>
            )}
          </>
        )}
        {failed && (
          <p role="alert" className="ui-error-xs">
            {failed}
          </p>
        )}
      </div>
    </section>
  );
}

type Answer = { url?: string; openUrl?: string; error?: string };
