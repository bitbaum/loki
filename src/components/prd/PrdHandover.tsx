"use client";

import { useState } from "react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { PRD_COPY } from "@/config/prd-copy";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { deleteJson, postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import type { HandoverOnPage } from "@/lib/prd-build/handover-step";
import { PrdToolChoice, type PrdTool } from "./PrdToolChoice";

/**
 * Handing the whole plan over (R5.2): one button, one sheet that says what the
 * yes means, and the state of it afterwards with the way to take it back.
 */
export function PrdHandover({
  projectId,
  slug,
  version,
  handover,
  tab,
  canStart,
  onChanged,
}: {
  projectId: string;
  slug: string;
  version: string | null;
  handover: HandoverOnPage;
  /** The project's tab, when the viewer may start work; else null. */
  tab: string | null;
  /** There is an item that can be built. */
  canStart: boolean;
  onChanged?: () => void;
}) {
  const copy = PRD_COPY.handover;
  const timeZone = useSessionTimeZone();
  const [asking, setAsking] = useState(false);
  const [tool, setTool] = useState<PrdTool>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const url = `/api/v1/projects/${projectId}/prd/handover`;

  const act = async (send: () => Promise<Response>, ifNot: string): Promise<boolean> => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await send();
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        setFailed(typeof body?.error === "string" ? body.error : ifNot);
        return false;
      }
      onChanged?.();
      return true;
    } catch {
      setFailed(ifNot);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const give = async () => {
    setSaid(null);
    if (await act(() => postJson(url, { slug, version, tool }), copy.failed)) setAsking(false);
  };
  const takeBack = async () => {
    if (await act(() => deleteJson(url, { slug }), copy.takeBackFailed)) setSaid(copy.takenBack);
  };
  const problem = failed && (
    <p className="ui-prd-note text-status-negative" role="alert">
      {failed}
    </p>
  );

  if (handover.state !== "none") {
    const done = handover.state === "done";
    const when = handover.at ? formatViewerDateTime(handover.at, timeZone) : "";
    return (
      <section
        className="ui-prd-card flex flex-col gap-2"
        aria-label={done ? copy.done : copy.open}
      >
        <h3 className="ui-prd-kicker">{done ? copy.done : copy.open}</h3>
        {handover.text && (
          <p className="ui-prd-sheet-text" role="status">
            {handover.text}
          </p>
        )}
        <p className="ui-prd-note">
          {done ? copy.finished(when) : `${copy.given(when, handover.version)}. ${copy.looking}`}
        </p>
        {!done && handover.mine && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11 self-start"
            disabled={busy}
            onClick={() => void takeBack()}
          >
            {busy ? copy.takingBack : copy.takeBack}
          </button>
        )}
        {problem}
      </section>
    );
  }
  if (said)
    return (
      <p className="ui-prd-card ui-prd-note" role="status">
        {said}
      </p>
    );
  if (!handover.mayGive || !tab || !canStart) return null;
  return (
    <>
      <button
        type="button"
        className="ui-btn-primary min-h-11 self-start"
        onClick={() => setAsking(true)}
      >
        {copy.button}
      </button>
      {asking && (
        <DetailSheet title={copy.title} onClose={() => setAsking(false)} size="lg">
          <div className="flex flex-col gap-3">
            <ul className="flex list-disc flex-col gap-2 ps-5">
              {copy.means.map((line) => (
                <li key={line} className="ui-prd-sheet-text">
                  {line}
                </li>
              ))}
            </ul>
            <PrdToolChoice
              project={tab}
              value={tool}
              onChange={setTool}
              auto={PRD_COPY.tool.autoWrites}
              disabled={busy}
            />
            <p className="ui-prd-note">{copy.pays}</p>
            <button
              type="button"
              className="ui-btn-primary min-h-11 self-start"
              disabled={busy}
              onClick={() => void give()}
            >
              {busy ? copy.giving : copy.give}
            </button>
            {problem}
          </div>
        </DetailSheet>
      )}
    </>
  );
}
