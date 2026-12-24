"use client";
import { useState } from "react";
import { usePoll } from "@/hooks/use-poll";
import { postJson } from "@/lib/api/fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { formatViewerDateTime } from "@/lib/dates";
import type { WorkPage, WorkNote } from "@/lib/work-handoff";

const api = "/api/agents/handoffs";
export function WorkNotes({
  project,
  item,
  title,
  select,
}: {
  project?: string;
  item?: string;
  title?: string;
  select?: (text: string) => void;
}) {
  const timeZone = useSessionTimeZone();
  const [pages, setPages] = useState<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");
  const query = new URLSearchParams();
  if (project) query.set("project", project);
  if (pages.length) query.set("before", pages[pages.length - 1]);
  const { data, error, refetch } = usePoll<WorkPage>(query.size ? api + "?" + query : api, 20000);
  const entries = data?.entries.filter((x) => !item || x.item === item);
  async function submit(form: HTMLFormElement) {
    const fields = new FormData(form);
    const value = (name: string) => String(fields.get(name) ?? "").trim();
    const note: WorkNote = {
      id: crypto.randomUUID(),
      speaker: "Me",
      target: value("target"),
      project: project ?? value("project"),
      item: item || value("item") || undefined,
      kind: item ? "assignment" : "update",
      model: value("model") || undefined,
      text: value("text"),
    };
    setWaiting(true);
    setMessage("");
    try {
      const response = await postJson(api, note);
      if (!response.ok) {
        setMessage(
          response.status === 400
            ? "Check the fields and remove sensitive content."
            : "Could not save. Try again.",
        );
        return;
      }
      form.reset();
      setPages([]);
      refetch();
      setMessage(item ? "Assignment recorded. No session started." : "Work note shared.");
    } catch {
      setMessage("Could not confirm the save. Refresh before retrying.");
    } finally {
      setWaiting(false);
    }
  }
  return (
    <section className="flex flex-col gap-3 text-sm">
      <h2 className="ui-mgroup-title">{item ? "Assignment history" : "Shared work notes"}</h2>
      <p className="text-text-secondary">
        Visible to you and agents with your account access. Only share work you want kept. No
        terminal history is imported here.
      </p>
      <details className="ui-card-shell p-4">
        <summary className="cursor-pointer font-medium">
          {item ? "Assign this item" : "Share a work note"}
        </summary>
        <form
          className="mt-3 flex flex-col gap-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          {!project && (
            <label>
              Project slug
              <input required name="project" className="ui-input w-full" maxLength={120} />
            </label>
          )}
          {!item && (
            <label>
              PRD item (optional)
              <input name="item" className="ui-input w-full" maxLength={120} />
            </label>
          )}
          <label>
            For which agent or AI tool?
            <input
              name="target"
              required
              className="ui-input w-full"
              placeholder="e.g. Astra / Codex"
              maxLength={120}
              defaultValue={item ? "" : "Everyone"}
            />
          </label>
          <label>
            Requested model (optional)
            <input name="model" className="ui-input w-full" maxLength={120} />
          </label>
          <label>
            {item ? "Brief" : "Work summary"}
            <textarea
              required
              name="text"
              className="ui-input w-full"
              rows={4}
              defaultValue={title}
              maxLength={12000}
            />
          </label>
          <p>
            Recipients are labels. This records a handoff without starting a session or changing
            evidence.
          </p>
          <button disabled={waiting} className="ui-btn-primary min-h-11">
            {waiting ? "Saving…" : item ? "Record assignment" : "Share with my agents"}
          </button>
        </form>
      </details>
      <p role="status">{message}</p>
      {error ? (
        <p role="alert">
          Cannot refresh work notes. <button onClick={refetch}>Retry</button>
        </p>
      ) : !data ? (
        <p>Loading work notes…</p>
      ) : !entries?.length ? (
        <p>No shared notes on this page.</p>
      ) : null}
      {entries?.map((x) => (
        <article className="ui-card-shell p-4 break-words" key={x.id}>
          <p className="text-text-secondary">
            {x.project} {x.item} · {x.kind} ·{" "}
            <time dateTime={x.at}>{formatViewerDateTime(x.at, timeZone)}</time>
          </p>
          <strong>
            {x.speaker} → {x.target}
            {x.model ? " · " + x.model : ""}
          </strong>
          <p className="mt-2 whitespace-pre-wrap">{x.text}</p>
          {select && x.text.length <= 1200 && (
            <button className="ui-btn-secondary mt-2 min-h-11" onClick={() => select(x.text)}>
              Use in build
            </button>
          )}
        </article>
      ))}
      <div className="flex gap-2">
        {!!pages.length && (
          <button className="ui-btn-secondary" onClick={() => setPages(pages.slice(0, -1))}>
            Newer
          </button>
        )}
        {data?.next && (
          <button className="ui-btn-secondary" onClick={() => setPages([...pages, data.next!])}>
            Older
          </button>
        )}
      </div>
    </section>
  );
}
