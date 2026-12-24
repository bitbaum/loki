"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { List, ListRow } from "@/components/ui/list-row";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { getJson, patchJson, postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";
import {
  IDEA_SOURCE_WORDS,
  IDEA_STATUSES,
  IDEA_STATUS_WORDS,
  IDEA_TYPES,
  IDEA_WORDS_MAX,
  ideaTitle,
  type Idea,
  type IdeaStatus,
  type IdeaType,
} from "@/lib/ideas/rules";
import { AddToPlan } from "./AddToPlan";

type Project = { id: string; name: string };
const ANY = "any";
const NONE = "none";
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const TYPE_OPTIONS = IDEA_TYPES.map((t) => ({ value: t as string, label: capital(t) }));

/** The ideas inbox (R30): everything the person said was an idea, and what became of it. */
export function IdeasPage({ projects }: { projects: Project[] }) {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [words, setWords] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [project, setProject] = useState(ANY);
  const [type, setType] = useState(ANY);
  const [status, setStatus] = useState<string>("captured");
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    getJson<{ ideas: Idea[] }>("/api/v1/ideas")
      .then((r) => setIdeas(r.ideas))
      .catch(() => setFailed(true));
  }, []);

  const keep = async () => {
    if (saving || words.trim().length < 2) return;
    setSaving(true);
    setError(null);
    const res = await postJson("/api/v1/ideas", { words }).catch(() => null);
    setSaving(false);
    if (!res?.ok) return setError("It was not kept. Your words are still here. Try again.");
    const { idea } = (await res.json()) as { idea: Idea };
    setIdeas((had) => [idea, ...(had ?? [])]);
    setWords("");
  };

  const nameOf = (id: string | null) => projects.find((p) => p.id === id)?.name ?? "No project";
  const fits = (value: string | null, wanted: string) =>
    wanted === ANY || (wanted === NONE ? value === null : value === wanted);
  const shown = (ideas ?? []).filter(
    (i) => fits(i.projectId, project) && fits(i.type, type) && fits(i.status, status),
  );
  const open = ideas?.find((i) => i.id === openId) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <DictationField
          label="New idea"
          value={words}
          onValueChange={setWords}
          placeholder="Say it or write it."
          rows={3}
          maxLength={IDEA_WORDS_MAX}
          voice={LOKI_VOICE}
          onSubmit={() => void keep()}
        />
        <button
          type="button"
          className="ui-btn-primary min-h-11 self-start"
          disabled={saving || words.trim().length < 2}
          onClick={() => void keep()}
        >
          Keep it
        </button>
        {error && (
          <p role="alert" className="ui-error">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <ChoiceMenu
          label="Show"
          value={status}
          options={[
            ...IDEA_STATUSES.map((s) => ({ value: s as string, label: IDEA_STATUS_WORDS[s] })),
            { value: ANY, label: "All" },
          ]}
          onChange={setStatus}
          align="start"
        />
        <ChoiceMenu
          label="Project"
          value={project}
          options={[
            { value: ANY, label: "All" },
            { value: NONE, label: "Not set" },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ]}
          onChange={setProject}
          align="start"
        />
        <ChoiceMenu
          label="Type"
          value={type}
          options={[
            { value: ANY, label: "All" },
            { value: NONE, label: "Not set" },
            ...TYPE_OPTIONS,
          ]}
          onChange={setType}
          align="start"
        />
      </div>
      {failed && <p className="ui-error">Your ideas could not be read. Open the page again.</p>}
      {!ideas && !failed && <p className="text-sm text-text-secondary">Reading your ideas.</p>}
      {ideas && shown.length === 0 && (
        <EmptyState
          icon={Lightbulb}
          title={ideas.length ? "No idea fits this choice" : 'Tell Loki "Idea: …" in any chat'}
        />
      )}
      {shown.length > 0 && (
        <List aria-label="Ideas" columns>
          {shown.map((i) => (
            <ListRow
              key={i.id}
              title={ideaTitle(i.words)}
              secondary={[
                nameOf(i.projectId),
                i.type ? capital(i.type) : "No type",
                i.link
                  ? `${IDEA_STATUS_WORDS[i.status]} as ${i.link.item}`
                  : IDEA_STATUS_WORDS[i.status],
              ].join(" · ")}
              onClick={() => setOpenId(i.id)}
              chevron
            />
          ))}
        </List>
      )}
      {open && (
        <IdeaSheet
          key={open.id}
          idea={open}
          projects={projects}
          onClose={() => setOpenId(null)}
          onChanged={(next) =>
            setIdeas((had) => had?.map((i) => (i.id === next.id ? next : i)) ?? null)
          }
        />
      )}
    </div>
  );
}

function IdeaSheet({
  idea,
  projects,
  onClose,
  onChanged,
}: {
  idea: Idea;
  projects: Project[];
  onClose: () => void;
  onChanged: (idea: Idea) => void;
}) {
  const timeZone = useSessionTimeZone();
  const [adding, setAdding] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const change = async (what: {
    projectId?: string | null;
    type?: IdeaType | null;
    status?: IdeaStatus;
    reason?: string;
    link?: Idea["link"];
  }) => {
    setError(null);
    const res = await patchJson(`/api/v1/ideas/${idea.id}`, what).catch(() => null);
    if (!res?.ok) return setError("That was not saved. Check your connection and try again.");
    onChanged(((await res.json()) as { idea: Idea }).idea);
  };

  if (adding && idea.projectId)
    return (
      <AddToPlan
        projectId={idea.projectId}
        title={ideaTitle(idea.words)}
        body={idea.words}
        onClose={() => setAdding(false)}
        onAdded={(link) => {
          setAdding(false);
          void change({ status: "in-plan", link });
        }}
      />
    );
  return (
    <DetailSheet
      title={ideaTitle(idea.words)}
      subtitle={`${IDEA_SOURCE_WORDS[idea.source]}, ${formatViewerDateTime(idea.createdAt, timeZone)}`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <p className="whitespace-pre-wrap break-words">{idea.words}</p>
        <div className="flex flex-wrap gap-2">
          <ChoiceMenu
            label="Project"
            value={idea.projectId ?? NONE}
            options={[
              { value: NONE, label: "Not set" },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(v) => void change({ projectId: v === NONE ? null : v })}
            align="start"
          />
          <ChoiceMenu
            label="Type"
            value={idea.type ?? NONE}
            options={[{ value: NONE, label: "Not set" }, ...TYPE_OPTIONS]}
            onChange={(v) => void change({ type: IDEA_TYPES.find((t) => t === v) ?? null })}
            align="start"
          />
        </div>
        {idea.link ? (
          <Link href={`/projects/${idea.link.projectId}#prd`} className="ui-btn-secondary min-h-11">
            Open {idea.link.item} in the plan
          </Link>
        ) : (
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={!idea.projectId}
            onClick={() => setAdding(true)}
          >
            {idea.projectId ? "Add to the plan" : "Choose a project to add it to its plan"}
          </button>
        )}
        {idea.status === "captured" ? (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            onClick={() => void change({ status: "parked" })}
          >
            Park it for later
          </button>
        ) : (
          idea.status !== "in-plan" && (
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => void change({ status: "captured" })}
            >
              Take it up again
            </button>
          )
        )}
        {idea.status !== "dropped" && idea.status !== "in-plan" && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim()) void change({ status: "dropped", reason: reason.trim() });
            }}
          >
            <DictationField
              label="Why drop it"
              multiline={false}
              value={reason}
              onValueChange={setReason}
              maxLength={500}
              voice={LOKI_VOICE}
            />
            <button type="submit" className="ui-btn-secondary min-h-11" disabled={!reason.trim()}>
              Drop it
            </button>
          </form>
        )}
        <ol className="flex flex-col gap-1 text-sm text-text-secondary">
          {idea.history.map((step) => (
            <li key={step.at}>
              {IDEA_STATUS_WORDS[step.status]}, {formatViewerDateTime(step.at, timeZone)}
              {step.reason ? `: ${step.reason}` : ""}
            </li>
          ))}
        </ol>
        {error && (
          <p role="alert" className="ui-error">
            {error}
          </p>
        )}
      </div>
    </DetailSheet>
  );
}
