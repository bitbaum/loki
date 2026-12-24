"use client";

import { useState } from "react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { postJson } from "@/lib/api/fetch";
import { PRD_COPY } from "@/config/prd-copy";
import { PrdToolChoice, type PrdTool } from "./PrdToolChoice";
import { PrdWords } from "./PrdWords";
import { PRD_WORDS_MAX, changePrdPrompt, createPrdPrompt, reviewPrdPrompt } from "@/lib/prd/create";

export type PrdComposeMode =
  | { kind: "create"; project: string; freeFrom?: number }
  | { kind: "change"; slug: string; version: string | null; section: string | null }
  | { kind: "review"; slug: string; version: string | null };

/**
 * Create a PRD, or change one, from Loki (redesign PRD 9A.2; items R5.4,
 * R5.7). The person says it in their own words; a session in the project's
 * tab writes it, on the AI tool and model they choose or on Auto, and it arrives as a
 * draft pull request. Their words are sent verbatim with the time: the field
 * takes no more than fits, and nothing is cut.
 */
export function PrdCompose({
  mode,
  tab,
  batchBranch: named,
  keptPrivate = false,
  startWords = "",
  onSent,
  onClose,
}: {
  mode: PrdComposeMode;
  /** The project's tab, where the session is started. */
  tab: string;
  /** The branch pull requests go into; null when the project names none. */
  batchBranch: string | null;
  /** The PRD is kept outside the repository, so no pull request carries it. */
  keptPrivate?: boolean;
  /** What the words field opens with. */
  startWords?: string;
  /** The session was started. */
  onSent?: () => void;
  onClose: () => void;
}) {
  const copy = PRD_COPY.compose;
  const batchBranch = named ?? copy.defaultBranch;
  const [title, setTitle] = useState("");
  const [words, setWords] = useState(startWords);
  const [tool, setTool] = useState<PrdTool>(null);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; openUrl: string | null }
    | { kind: "failed"; why: string }
  >({ kind: "idle" });
  const creating = mode.kind === "create";
  const reviewing = mode.kind === "review";
  const ready = (reviewing || words.trim().length > 0) && (!creating || title.trim().length > 0);

  const send = async () => {
    setState({ kind: "sending" });
    const saidAt = new Date();
    const prompt =
      mode.kind === "create"
        ? createPrdPrompt({
            project: mode.project,
            title,
            words,
            saidAt,
            batchBranch,
            freeFrom: mode.freeFrom,
          })
        : mode.kind === "review"
          ? reviewPrdPrompt({
              slug: mode.slug,
              version: mode.version,
              words,
              saidAt,
              batchBranch,
              keptPrivate,
            })
          : changePrdPrompt({
              slug: mode.slug,
              version: mode.version,
              section: mode.section,
              words,
              saidAt,
              batchBranch,
              keptPrivate,
            });
    try {
      const name = creating
        ? `PRD: ${title.trim()}`.slice(0, 80)
        : `PRD ${reviewing ? "review" : "change"}: ${mode.slug}`.slice(0, 80);
      // Auto goes into the project's own session; a chosen tool gets one of
      // its own, on that tool, model and machine.
      const res = tool
        ? await postJson("/api/inject", {
            tab,
            customPrompt: prompt,
            title: name,
            session: "fresh",
            adapter: tool.agent,
            builderChannel: tool.channel,
            ...(tool.model ? { model: tool.model } : {}),
          })
        : await postJson("/api/control/tab-inject", { tab, prompt, title: name });
      const body = (await res.json().catch(() => null)) as {
        openUrl?: string;
        error?: string;
      } | null;
      if (!res.ok) return setState({ kind: "failed", why: body?.error ?? copy.failed });
      setState({ kind: "sent", openUrl: body?.openUrl ?? null });
      onSent?.();
    } catch {
      setState({ kind: "failed", why: copy.failed });
    }
  };

  return (
    <DetailSheet
      title={creating ? copy.createTitle : reviewing ? copy.reviewTitle : copy.changeTitle}
      subtitle={
        creating
          ? copy.createFor(mode.project)
          : mode.kind === "change" && mode.section
            ? copy.changeIn(mode.section)
            : undefined
      }
      onClose={onClose}
      size="lg"
    >
      {state.kind === "sent" ? (
        <div className="flex flex-col gap-3">
          <p className="ui-prd-sheet-text" role="status">
            {creating ? copy.createSent : keptPrivate ? copy.changeSentPrivate : copy.changeSent}
          </p>
          {state.openUrl && (
            <a href={state.openUrl} className="ui-btn-secondary min-h-11 self-start">
              {copy.watch}
            </a>
          )}
        </div>
      ) : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && state.kind !== "sending") void send();
          }}
        >
          {creating && (
            <PrdWords
              label={copy.titleLabel}
              multiline={false}
              value={title}
              maxLength={80}
              placeholder={copy.titlePlaceholder}
              onValueChange={setTitle}
            />
          )}
          <PrdWords
            label={creating ? copy.wordsLabel : reviewing ? copy.reviewLabel : copy.changeLabel}
            rows={6}
            value={words}
            maxLength={PRD_WORDS_MAX}
            placeholder={creating ? copy.wordsPlaceholder : copy.changePlaceholder}
            onValueChange={setWords}
          />
          <p className="ui-prd-note">
            {copy.verbatim} {copy.room(PRD_WORDS_MAX - words.length)}
          </p>
          <PrdToolChoice
            project={tab}
            value={tool}
            onChange={setTool}
            auto={PRD_COPY.tool.autoWrites}
            disabled={state.kind === "sending"}
          />
          <p className="ui-prd-note">
            {reviewing && `${copy.reviewMeans} `}
            {creating
              ? copy.createMeans(batchBranch)
              : keptPrivate
                ? copy.changeMeansPrivate
                : copy.changeMeans(batchBranch)}
          </p>
          <button
            type="submit"
            className="ui-btn-primary min-h-11 self-start"
            disabled={!ready || state.kind === "sending"}
          >
            {state.kind === "sending"
              ? copy.sending
              : creating
                ? copy.create
                : reviewing
                  ? copy.review
                  : copy.change}
          </button>
          {state.kind === "failed" && (
            <p className="ui-prd-note text-status-negative" role="alert">
              {state.why}
            </p>
          )}
        </form>
      )}
    </DetailSheet>
  );
}
