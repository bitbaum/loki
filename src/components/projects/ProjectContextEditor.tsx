"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ProjectBriefFill } from "./ProjectBriefFill";
import { ProjectDocSync } from "./ProjectDocSync";
import { ProjectResources } from "./ProjectResources";
import { BusinessPlanSection } from "./BusinessPlanSection";
import { ProposedField } from "./ProposedField";
import { Fold } from "@/components/ui/fold";
import {
  PROPOSABLE_KEYS,
  isProposalKey,
  memberProposal,
  unconfirmedValue,
} from "@/lib/project-proposals";
import { AddAttrInline, AttrRow } from "./project-overview-helpers";
import { getProjectLinks, type ProjectResource } from "./project-detail-types";
import {
  PROJECT_CONTEXT_GROUPS,
  PROJECT_EDITOR_HIDDEN_KEYS,
  humanizeAttrKey,
} from "@/config/project-attrs";
import { answer, hasAnswer } from "@/lib/project-display";

// All three DERIVED from the field registry (config/project-attrs.ts), so the
// labels and placeholders a person edits are the same description the agent
// dossier and the AI profile-fill read. Market-lens attrs are in neither set,
// which is how they keep falling through to "Additional context" below.
const CONTEXT_GROUPS = PROJECT_CONTEXT_GROUPS;

const CONTEXT_KEYS = new Set<string>(
  CONTEXT_GROUPS.flatMap((group) => group.fields.map((field) => field.key)),
);
/** Known attrs that are NOT free-form context — rendered by dedicated UI elsewhere. */
const NON_CONTEXT_KEYS = PROJECT_EDITOR_HIDDEN_KEYS;

export function ProjectContextEditor({
  projectId,
  projectName,
  attrs,
  attrMeta,
  gitUrl,
  resources,
  readonly,
  mayPropose = false,
}: {
  projectId: string;
  projectName: string;
  attrs: Record<string, string>;
  /** Who wrote each field: a proposal is shown as one. */
  attrMeta?: Record<string, { value: string; source: string | null }>;
  gitUrl: string | null;
  resources: ProjectResource[];
  readonly: boolean;
  /** A member who may suggest the mission and vision; the owner confirms. */
  mayPropose?: boolean;
}) {
  const router = useRouter();
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const editable = !readonly;
  const refresh = () => router.refresh();
  const extraAttrs = useMemo(
    () =>
      Object.entries(attrs).filter(
        ([key, value]) =>
          value?.trim() &&
          !CONTEXT_KEYS.has(key) &&
          !NON_CONTEXT_KEYS.has(key) &&
          !isProposalKey(key),
      ),
    [attrs],
  );
  const hasRepo = getProjectLinks(attrs, gitUrl).repo !== null;

  const renderField = (field: (typeof CONTEXT_GROUPS)[number]["fields"][number]) => {
    const value = answer(attrs[field.key]);
    const unconfirmed = value ? unconfirmedValue(field.key, attrMeta) : null;
    const fromMember = memberProposal(field.key, attrMeta);
    const mayWrite = editable || (mayPropose && !fromMember && PROPOSABLE_KEYS.includes(field.key));
    return (
      <Fragment key={field.key}>
        {unconfirmed ? (
          <ProposedField
            projectId={projectId}
            attrKey={field.key}
            label={field.label}
            proposal={unconfirmed}
            mayDecide={editable}
            onReload={refresh}
          />
        ) : value ? (
          <AttrRow
            label={field.label}
            value={value}
            projectId={projectId}
            attrKey={field.key}
            placeholder={field.placeholder}
            editable={mayWrite}
            removable={editable}
            onReload={refresh}
          />
        ) : mayWrite ? (
          <div className="border-b border-border-subtle py-2 last:border-0">
            {addingKey === field.key ? (
              <AddAttrInline
                projectId={projectId}
                presetKey={field.key}
                presetPlaceholder={field.placeholder}
                onSaved={() => {
                  setAddingKey(null);
                  refresh();
                }}
                onCancel={() => setAddingKey(null)}
              />
            ) : (
              <button
                type="button"
                onClick={() => setAddingKey(field.key)}
                className="flex min-h-11 w-full items-center gap-2 text-left text-sm text-text-tertiary transition-colors hover:text-text-primary"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="font-medium">{field.label}</span>
                <span className="hidden truncate text-text-muted sm:inline">
                  {field.placeholder}
                </span>
              </button>
            )}
          </div>
        ) : null}
        {fromMember && (
          <ProposedField
            projectId={projectId}
            attrKey={field.key}
            label={field.label}
            proposal={fromMember}
            mayDecide={editable}
            onReload={refresh}
          />
        )}
      </Fragment>
    );
  };

  return (
    <section className="ui-project-section" aria-label="What this project is for">
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <ProjectBriefFill projectId={projectId} hasRepo={hasRepo} onReload={refresh} />
          <ProjectDocSync projectId={projectId} onReload={refresh} />
        </div>
      )}

      {/* Why it exists is read at once; the rest is one tap away. Every field
          open made this page several screens long on a phone. */}
      {CONTEXT_GROUPS.map((group, i) => {
        const answered = group.fields.filter((field) => hasAnswer(attrs[field.key])).length;
        const rows = <div>{group.fields.map((field) => renderField(field))}</div>;
        if (i === 0) return <div key={group.id}>{rows}</div>;
        if (!editable && answered === 0) return null;
        return (
          <Fold
            key={group.id}
            title={group.title}
            note={`${answered} of ${group.fields.length} answered`}
          >
            {rows}
          </Fold>
        );
      })}

      {extraAttrs.length > 0 && (
        <Fold title="Additional context" note={String(extraAttrs.length)}>
          {extraAttrs.map(([key, value]) => (
            <AttrRow
              key={key}
              label={humanizeAttrKey(key)}
              value={value}
              projectId={projectId}
              attrKey={key}
              editable={editable}
              onReload={refresh}
            />
          ))}
        </Fold>
      )}

      <Fold title="Resources" note={resources.length ? String(resources.length) : "None yet"}>
        <ProjectResources
          projectId={projectId}
          resources={resources}
          editable={editable}
          onReload={refresh}
        />
      </Fold>

      <BusinessPlanSection
        attrs={attrs}
        projectId={projectId}
        projectName={projectName}
        editable={editable}
        onReload={refresh}
        showMarketLens={false}
      />
    </section>
  );
}
