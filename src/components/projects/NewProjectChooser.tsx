"use client";

import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { FolderGit2, Globe, Laptop, Sparkles } from "lucide-react";
import { useMachineNames } from "@/hooks/use-machine-names";
import { UNNAMED_COMPUTER } from "@/lib/machine-name";
import { Modal } from "@/components/ui/modal";
import { List, ListRow } from "@/components/ui/list-row";
import { PageActionButton } from "@/components/ui/page-action";
import { NewPreviewButton } from "./NewPreviewButton";
import { NewProjectButton } from "./NewProjectButton";

type Form = "site" | "add" | null;

/**
 * The /projects page's ONE primary action (design reset rule 5): a round `+`
 * that asks how the new project comes in. Three doors (redesign PRD 6.4,
 * sheet `u-new-project-*`): from GitHub, a folder on a computer, from
 * scratch. Each says what it needs. Each opens
 * its own page. The small form with a name only is for the deep link that
 * carries a name already (`autoOpen`).
 *
 * "Build a site for someone" is a fourth row for an account the fleet builds
 * sites for (lib/execution-access); nobody else is offered it, because that
 * form ended in a refusal.
 */
export function NewProjectChooser({
  canBuildSite,
  savedCode = "",
  autoOpen = false,
  initialName,
  initialDescription,
  variant = "page-action",
}: {
  canBuildSite: boolean;
  /** The access code the owner chose last time, for "Build a site". */
  savedCode?: string;
  /** /projects?new=1 — open the name form straight away (OrangeCat's deep link). */
  autoOpen?: boolean;
  initialName?: string;
  initialDescription?: string;
  /** "button": the same choice from an empty list, as a plain button. */
  variant?: "page-action" | "button";
}) {
  const [choosing, setChoosing] = useState(false);
  const [form, setForm] = useState<Form>(autoOpen ? "add" : null);
  const titleId = useId();

  const machineNames = useMachineNames();
  // The computer by its own name when it has reported one; no name is made up.
  const folderNeeds =
    machineNames.local === UNNAMED_COMPUTER
      ? "Needs Loki Desktop on that computer"
      : `${machineNames.local} · needs Loki Desktop`;
  const start = () => setChoosing(true);
  const pick = (next: Form) => {
    setChoosing(false);
    setForm(next);
  };
  const closed = (open: boolean) => {
    if (!open) setForm(null);
  };

  return (
    <>
      {variant === "page-action" ? (
        <PageActionButton label="New project" onClick={start} />
      ) : (
        <button type="button" onClick={start} className="ui-btn-secondary min-h-11">
          New project
        </button>
      )}
      {choosing &&
        // To <body>: the phone top bar this button sits in hides while a
        // dialog is open, and would take the sheet with it.
        createPortal(
          <Modal
            onClose={() => setChoosing(false)}
            position="bottom-mobile"
            size="sm"
            padded={false}
            labelledBy={titleId}
            className="p-2"
          >
            <p id={titleId} className="ui-choice-sheet-title">
              New project
            </p>
            <List className="mx-0">
              <ListRow
                href="/control/import"
                icon={FolderGit2}
                title="From GitHub"
                secondary="Needs GitHub connected"
              />
              <ListRow
                href="/control/import-local"
                icon={Laptop}
                title="A folder on a computer"
                secondary={folderNeeds}
              />
              <ListRow
                href="/control/new-from-scratch"
                icon={Sparkles}
                title="From scratch"
                secondary="Say what to build · nothing to connect"
              />
              {canBuildSite && (
                <ListRow
                  onClick={() => pick("site")}
                  icon={Globe}
                  title="Build a site for someone"
                  secondary="A first website, private behind a code"
                />
              )}
            </List>
          </Modal>,
          document.body,
        )}
      {canBuildSite && (
        <NewPreviewButton savedCode={savedCode} open={form === "site"} onOpenChange={closed} />
      )}
      <NewProjectButton
        autoOpen={autoOpen}
        initialName={initialName}
        initialDescription={initialDescription}
        open={form === "add"}
        onOpenChange={closed}
      />
    </>
  );
}
