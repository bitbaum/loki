"use client";

import { useState } from "react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { PRD_CHANGE_COPY as C } from "@/config/prd-copy";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import { DECISION_WORDS_MAX } from "@/lib/prd/decided";
import type { FindingMatch } from "@/lib/prd/finding";
import type { OwnChange } from "@/lib/prd/item-layer";
import { OWN_PLAN_SLUG } from "@/lib/prd/own-plan";
import { ORDER_CHOICES, type QueueEntry } from "@/lib/prd/queue";
import { PrdWords } from "./PrdWords";

type Where = { projectId: string; slug: string };
const urlOf = (projectId: string) => `/api/v1/projects/${projectId}/prd/item`;

type Sent = { why: string | null; match?: FindingMatch; compared?: boolean };

/** Sends one change to the list; `why` is null when it went through. */
async function sendForAnswer(projectId: string, body: object, method = "POST"): Promise<Sent> {
  try {
    const res =
      method === "POST"
        ? await postJson(urlOf(projectId), body)
        : await fetch(urlOf(projectId), {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
    const answer = (await res.json().catch(() => null)) as {
      error?: string;
      match?: FindingMatch;
      compared?: boolean;
    } | null;
    if (res.ok) return { why: null, match: answer?.match, compared: answer?.compared };
    return { why: answer?.error ?? C.listFailed };
  } catch {
    return { why: C.listFailed };
  }
}

const send = async (projectId: string, body: object, method = "POST") =>
  (await sendForAnswer(projectId, body, method)).why;

/** Move an item one step in its phase, or take it off the list (R47). */
export function ItemArrange({
  projectId,
  slug,
  item,
  first,
  last,
  onChanged,
  onRemoved,
}: Where & {
  item: string;
  first: boolean;
  last: boolean;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const run = async (body: object, then: () => void) => {
    setBusy(true);
    const failed = await send(projectId, { slug, item, ...body });
    setBusy(false);
    setWhy(failed);
    if (!failed) then();
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy || first}
          onClick={() => void run({ op: "move", dir: "up" }, onChanged)}
        >
          {C.up}
        </button>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy || last}
          onClick={() => void run({ op: "move", dir: "down" }, onChanged)}
        >
          {C.down}
        </button>
        <button
          type="button"
          className="ui-btn-ghost min-h-11"
          disabled={busy}
          onClick={() => void run({ op: "remove" }, onRemoved)}
        >
          {C.remove}
        </button>
      </div>
      <p className="ui-prd-note">{C.arrangeMeans}</p>
      {why && (
        <p role="alert" className="ui-prd-note text-status-negative">
          {why}
        </p>
      )}
    </div>
  );
}

/** When this item is built: Loki's place for it and why, and the person's
 *  own choice over it, which stays (R53). */
export function ItemOrder({
  projectId,
  slug,
  entry,
  onChanged,
}: Where & { entry: QueueEntry; onChanged: () => void }) {
  const timeZone = useSessionTimeZone();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const chosen = entry.choice;
  const choose = async (choice: string) => {
    setBusy(true);
    const failed = await send(projectId, { op: "order", slug, item: entry.id, choice });
    setBusy(false);
    setWhy(failed);
    if (!failed) onChanged();
  };
  return (
    <section data-item-order={chosen?.kind ?? "auto"}>
      <h3 className="ui-prd-sheet-heading">{C.order.title}</h3>
      <p className="ui-prd-sheet-text">
        {entry.reason}.{chosen && ` ${C.order.chosen(formatViewerDateTime(chosen.at, timeZone))}`}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {ORDER_CHOICES.filter((c) => c !== chosen?.kind).map((c) => (
          <button
            key={c}
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => void choose(c)}
          >
            {C.order[c]}
          </button>
        ))}
        {chosen && (
          <button
            type="button"
            className="ui-btn-ghost min-h-11"
            disabled={busy}
            onClick={() => void choose("auto")}
          >
            {C.order.auto}
          </button>
        )}
      </div>
      <p className="ui-prd-note">{C.order.means}</p>
      {why && (
        <p role="alert" className="ui-prd-note text-status-negative">
          {why}
        </p>
      )}
    </section>
  );
}

/** Say where a finished item was built, when that change did not name it. */
export function ItemBuilt({
  projectId,
  slug,
  item,
  onChanged,
}: Where & { item: string; onChanged: () => void }) {
  const [pull, setPull] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const number = Number(pull.replace(/^#/, "").trim());
  const ready = Number.isInteger(number) && number > 0 && !busy;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        setBusy(true);
        const failed = await send(projectId, { op: "built", slug, item, pull: number });
        setBusy(false);
        setWhy(failed);
        if (!failed) onChanged();
      }}
    >
      <h3 className="ui-prd-sheet-heading">{C.built.title}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          className="ui-input min-h-11 w-28"
          inputMode="numeric"
          placeholder="#123"
          aria-label={C.built.label}
          value={pull}
          maxLength={8}
          onChange={(e) => setPull(e.target.value)}
        />
        <button type="submit" className="ui-btn-secondary min-h-11" disabled={!ready}>
          {C.built.send}
        </button>
      </div>
      <p className="ui-prd-note">{`${C.built.label}. ${C.built.means}`}</p>
      {why && (
        <p role="alert" className="ui-prd-note text-status-negative">
          {why}
        </p>
      )}
    </form>
  );
}

/** Finish an item of a plan kept in Loki: no merge will say it. */
export function ItemDone({
  projectId,
  slug,
  item,
  onChanged,
}: Where & { item: string; onChanged: () => void }) {
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const failed = await send(projectId, { op: "done", slug, item, words });
        setBusy(false);
        setWhy(failed);
        if (!failed) onChanged();
      }}
    >
      <h3 className="ui-prd-sheet-heading">{C.done.title}</h3>
      <PrdWords
        label={C.done.label}
        multiline={false}
        value={words}
        maxLength={300}
        onValueChange={setWords}
      />
      <button type="submit" className="ui-btn-primary min-h-11 self-start" disabled={busy}>
        {C.done.send}
      </button>
      <p className="ui-prd-note">{C.done.means}</p>
      {why && (
        <p role="alert" className="ui-prd-note text-status-negative">
          {why}
        </p>
      )}
    </form>
  );
}

const WORDS_MAX = 600;
const CHECK_MAX = 350;

/** Add a requirement to a phase, in the person's own words (R47). */
export function AddItem({
  projectId,
  slug,
  phases,
  start,
  onAdded,
  onClose,
  onChanged,
}: Where & {
  /** The words it opens with: a decision that goes into the plan. */
  start?: { title: string; words: string };
  /** Once it is in the plan, before the page is read again. */
  onAdded?: () => Promise<unknown>;
  phases: Array<{ key: string; label: string }>;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState(start?.title ?? "");
  const [words, setWords] = useState(start?.words ?? "");
  const [check, setCheck] = useState("");
  const [phase, setPhase] = useState(
    // A decision is about what comes, not about the plan's first phase.
    ((start && phases.find((p) => p.key === "next")) || phases[0])?.key ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [match, setMatch] = useState<FindingMatch | null>(null);
  const [uncompared, setUncompared] = useState(false);
  const ready = title.trim().length >= 3 && words.trim().length >= 2 && !busy;
  const add = async (use?: "report" | "contradiction" | "separate") => {
    setBusy(true);
    const body = check.trim() ? `${words.trim()}\n\n**Acceptance:** ${check.trim()}` : words.trim();
    const sent = await sendForAnswer(projectId, {
      ...{ op: "add", slug, phase, title: title.trim(), body },
      ...(use && match ? { match: { use, id: match.id } } : {}),
    });
    setBusy(false);
    setWhy(sent.why);
    if (sent.match) setMatch(sent.match);
    if (sent.why || sent.match) return;
    await onAdded?.();
    onChanged();
    // Added, but nobody looked whether the plan has it already: said, not hidden.
    if (sent.compared === false) return setUncompared(true);
    onClose();
  };
  if (uncompared)
    return (
      <DetailSheet title={C.addTitle} onClose={onClose} size="lg">
        <div className="flex flex-col gap-3">
          <p className="ui-prd-sheet-text" role="status">
            {C.notCompared}
          </p>
          <button type="button" className="ui-btn-secondary min-h-11 self-start" onClick={onClose}>
            {C.ok}
          </button>
        </div>
      </DetailSheet>
    );
  return (
    <DetailSheet title={C.addTitle} subtitle={C.addMeans} onClose={onClose} size="lg">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !match) void add();
        }}
      >
        <PrdWords
          label={C.addName}
          multiline={false}
          value={title}
          maxLength={160}
          onValueChange={setTitle}
        />
        <PrdWords
          label={C.addWords}
          value={words}
          maxLength={start ? DECISION_WORDS_MAX : WORDS_MAX}
          onValueChange={setWords}
        />
        <PrdWords
          label={C.addCheck}
          rows={2}
          value={check}
          maxLength={CHECK_MAX}
          onValueChange={setCheck}
        />
        <label className="flex flex-col gap-1">
          <span className="ui-prd-kicker">{C.addPhase}</span>
          <select
            className="ui-input min-h-11"
            value={phase}
            onChange={(e) => setPhase(e.target.value)}
          >
            {phases.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {match ? (
          <MatchChoice
            match={match}
            busy={busy}
            onUse={(use) => void add(use)}
            onBack={() => setMatch(null)}
          />
        ) : (
          <button type="submit" className="ui-btn-primary min-h-11 self-start" disabled={!ready}>
            {busy ? C.adding : C.add}
          </button>
        )}
        {why && (
          <p role="alert" className="ui-prd-note text-status-negative">
            {why}
          </p>
        )}
      </form>
    </DetailSheet>
  );
}

/** The PRD has this already, or says otherwise: the person chooses (R54). */
function MatchChoice({
  match,
  busy,
  onUse,
  onBack,
}: {
  match: FindingMatch;
  busy: boolean;
  onUse: (use: "report" | "contradiction" | "separate") => void;
  onBack: () => void;
}) {
  const same = match.kind === "same";
  return (
    <div className="flex flex-col gap-2" role="status" data-finding-match={match.kind}>
      <p className="ui-prd-sheet-text">
        <strong className="font-medium text-text-primary">
          {(same ? C.match.same : C.match.against)(match.id, match.title)}
        </strong>
        {match.why ? ` ${match.why}` : ""}
      </p>
      <p className="ui-prd-note">{same ? C.match.sameMeans : C.match.againstMeans}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="ui-btn-primary min-h-11"
          disabled={busy}
          onClick={() => onUse(same ? "report" : "contradiction")}
        >
          {busy ? C.adding : same ? C.match.report(match.id) : C.match.contradiction}
        </button>
        {same && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => onUse("separate")}
          >
            {C.match.separate}
          </button>
        )}
        <button type="button" className="ui-btn-ghost min-h-11" disabled={busy} onClick={onBack}>
          {C.match.back}
        </button>
      </div>
    </div>
  );
}

const SHOWN = 3;

/** This account's own changes, each with its time, and Undo on the newest of
 *  each item. They are in the page now and in the file after a pull request. */
export function PrdOwnChanges({
  projectId,
  slug,
  changes,
  forFile,
  onChanged,
  onWrite,
}: Where & {
  changes: readonly OwnChange[];
  forFile: { count: number; of: number } | null;
  onChanged: () => void;
  /** Ask a session to write them into the file. */
  onWrite: () => void;
}) {
  const timeZone = useSessionTimeZone();
  const [all, setAll] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const undo = async (item: string) => {
    const failed = await send(projectId, { slug, item }, "DELETE");
    setWhy(failed);
    if (!failed) onChanged();
  };
  const shown = all ? changes : changes.slice(0, SHOWN);
  return (
    <div className="flex flex-col gap-2" data-own-changes>
      <p className="ui-prd-sheet-text">{C.ownTitle(changes.length, slug !== OWN_PLAN_SLUG)}</p>
      <ul className="flex flex-col">
        {shown.map((c) => (
          <li key={`${c.at}-${c.item}`} className="flex items-center gap-2">
            <p className="ui-prd-sheet-text min-w-0 flex-1 break-words">
              <strong className="font-medium text-text-primary">
                {formatViewerDateTime(c.at, timeZone)}
              </strong>{" "}
              {C.did[c.kind](c.item, c.text)}
            </p>
            {c.undoable && (
              <button
                type="button"
                className="ui-btn-ghost min-h-11 shrink-0"
                aria-label={`${C.undo}: ${C.did[c.kind](c.item, c.text)}`}
                onClick={() => void undo(c.item)}
              >
                {C.undo}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {changes.length > SHOWN && (
          <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setAll(!all)}>
            {all ? C.fewer : C.showAll(changes.length)}
          </button>
        )}
        {forFile && forFile.count > 0 && (
          <button type="button" className="ui-btn-secondary min-h-11" onClick={onWrite}>
            {C.write(forFile.count, forFile.of)}
          </button>
        )}
      </div>
      {why && (
        <p role="alert" className="ui-prd-note text-status-negative">
          {why}
        </p>
      )}
    </div>
  );
}
