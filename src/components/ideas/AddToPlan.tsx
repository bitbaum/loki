"use client";

import { useEffect, useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { PRD_CHANGE_COPY } from "@/config/prd-copy";
import { getJson, postJson } from "@/lib/api/fetch";
import type { FindingMatch } from "@/lib/prd/finding";
import type { PrdLoadResult } from "@/lib/prd/load";
import { ITEM_COMMENT_MAX } from "@/lib/prd/item-limits";

const TITLE_MAX = 160;
type Plan = { slug: string; phases: { key: string; label: string }[] };

/**
 * An idea or a finding becomes an item of the project's plan (R30, R40),
 * through the plan's own way in: something it already says is not added
 * twice, it is added to that item or kept apart, as the person chooses.
 */
export function AddToPlan({
  projectId,
  title: firstTitle,
  body: firstBody,
  onClose,
  onAdded,
}: {
  projectId: string;
  title: string;
  body: string;
  onClose: () => void;
  onAdded: (where: { projectId: string; slug: string; item: string }) => void;
}) {
  const [plan, setPlan] = useState<Plan | "reading" | "none">("reading");
  const [phase, setPhase] = useState("");
  const [title, setTitle] = useState(firstTitle.slice(0, TITLE_MAX));
  const [body, setBody] = useState(firstBody.slice(0, ITEM_COMMENT_MAX));
  const [match, setMatch] = useState<FindingMatch | null>(null);
  const [busy, setBusy] = useState(false);
  /** Added, but nothing compared it with the plan: said before it closes. */
  const [uncompared, setUncompared] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    getJson<{ prd: PrdLoadResult }>(`/api/v1/projects/${projectId}/prd`)
      .then(({ prd }) => {
        if (gone) return;
        if (prd.state !== "ready") return setPlan("none");
        const { slug, phases, nextItemId } = prd.data;
        setPlan({ slug, phases: phases.map(({ key, label }) => ({ key, label })) });
        // Beside the work that comes next, unless the person says otherwise.
        const next = phases.find((p) => p.items.some((i) => i.id === nextItemId)) ?? phases[0];
        setPhase(next?.key ?? "");
      })
      .catch(() => {
        if (!gone) setPlan("none");
      });
    return () => {
      gone = true;
    };
  }, [projectId]);

  const add = async (use?: "report" | "contradiction" | "separate") => {
    if (typeof plan === "string") return;
    setBusy(true);
    setError(null);
    const res = await postJson(`/api/v1/projects/${projectId}/prd/item`, {
      op: "add",
      slug: plan.slug,
      phase,
      title: title.trim(),
      body: body.trim(),
      ...(use && match ? { match: { use, id: match.id } } : {}),
    }).catch(() => null);
    const said = (await res?.json().catch(() => null)) as {
      item?: string;
      match?: FindingMatch;
      compared?: boolean;
      error?: string;
    } | null;
    setBusy(false);
    if (res?.ok && said?.match) return setMatch(said.match);
    if (res?.ok && said?.item && said.compared === false) return setUncompared(said.item);
    if (res?.ok && said?.item) return onAdded({ projectId, slug: plan.slug, item: said.item });
    setError(said?.error ?? "It was not added. Check your connection and try again.");
  };

  if (uncompared && typeof plan !== "string") {
    const done = () => onAdded({ projectId, slug: plan.slug, item: uncompared });
    return (
      <DetailSheet title="Add to the plan" onClose={done}>
        <div className="flex flex-col gap-3">
          <p className="text-sm" role="status">
            {PRD_CHANGE_COPY.notCompared}
          </p>
          <button type="button" className="ui-btn-secondary min-h-11 self-start" onClick={done}>
            {PRD_CHANGE_COPY.ok}
          </button>
        </div>
      </DetailSheet>
    );
  }

  return (
    <DetailSheet title="Add to the plan" onClose={onClose}>
      {plan === "reading" && <p className="text-sm text-text-secondary">Reading the plan.</p>}
      {plan === "none" && (
        <p className="text-sm text-text-secondary">
          This project has no plan Loki can read yet. Make one on the project&apos;s page first.
        </p>
      )}
      {typeof plan !== "string" && !match && (
        <div className="flex flex-col gap-4">
          <DictationField
            label="Title"
            multiline={false}
            value={title}
            onValueChange={setTitle}
            maxLength={TITLE_MAX}
            voice={LOKI_VOICE}
          />
          <DictationField
            label="What must be true"
            value={body}
            onValueChange={setBody}
            maxLength={ITEM_COMMENT_MAX}
            rows={5}
            voice={LOKI_VOICE}
          />
          <ChoiceMenu
            label="Where"
            value={phase}
            options={plan.phases.map((p) => ({ value: p.key, label: p.label }))}
            onChange={setPhase}
            align="start"
          />
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy || title.trim().length < 3 || body.trim().length < 2 || !phase}
            onClick={() => void add()}
          >
            Add it
          </button>
        </div>
      )}
      {match && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            {match.kind === "same" ? "The plan already says this in" : "This goes against"}{" "}
            <strong>
              {match.id}: {match.title}
            </strong>
            {match.why ? `. ${match.why}` : ""}
          </p>
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy}
            onClick={() => void add(match.kind === "same" ? "report" : "contradiction")}
          >
            {match.kind === "same" ? `Add it to ${match.id}` : "Add it and mark that they disagree"}
          </button>
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => void add("separate")}
          >
            Add it as its own item
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="ui-error mt-3">
          {error}
        </p>
      )}
    </DetailSheet>
  );
}
