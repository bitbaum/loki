"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import type { MachineCard } from "@/app/api/machines/route";
import { MACHINES_COPY } from "@/config/machines";
import { patchJson } from "@/lib/api/fetch";
import { MACHINE_NAME_MAX as NAME_MAX, MACHINE_NOTE_MAX as NOTE_MAX } from "@/lib/machines/names";

const C = MACHINES_COPY.profile;

type Change = { name?: string | null; note?: string | null };

const machineUrl = (key: string) => `/api/machines/${encodeURIComponent(key)}`;

/** Saves a name or note; says what is wrong in the answer's own words. */
function useDescribe(url: string, onSaved: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (change: Change) => {
    setSaving(true);
    setError(null);
    const res = await patchJson(url, change).catch(() => null);
    if (res?.ok) onSaved();
    else {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? C.failed);
    }
    setSaving(false);
  };
  return { saving, error, save };
}

/** A computer that has just shown up: what is it called? One question. */
export function NameNewMachine({
  machine,
  onSaved,
}: {
  machine: Pick<MachineCard, "name" | "about">;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const { saving, error, save } = useDescribe(machineUrl(machine.about.key), onSaved);
  return (
    <form
      className="ui-mrow gap-3 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save({ name: name.trim() || machine.name });
      }}
    >
      <label className="flex flex-col gap-2">
        <span className="font-medium text-text-primary">{C.newTitle(machine.name)}</span>
        <span className="text-sm text-text-secondary">{C.newWhy}</span>
        <input
          className="ui-input min-h-11"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={machine.name}
          maxLength={NAME_MAX}
          autoComplete="off"
        />
      </label>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="ui-btn-primary min-h-11 self-start" disabled={saving}>
        {saving ? C.saving : name.trim() ? C.save : C.keep(machine.name)}
      </button>
    </form>
  );
}

/** Its name and note, changed where they are shown. */
export function EditMachine({
  machine,
  onSaved,
  onCancel,
  url = machineUrl(machine.about.key),
  nameHint = C.nameHint,
}: {
  machine: { name: string; about: Pick<MachineCard["about"], "key" | "chosen" | "note"> };
  onSaved: () => void;
  onCancel: () => void;
  url?: string;
  nameHint?: string;
}) {
  const [name, setName] = useState(machine.about.chosen ?? "");
  const [note, setNote] = useState(machine.about.note ?? "");
  const { saving, error, save } = useDescribe(url, onSaved);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save({ name: name.trim() || null, note: note.trim() || null });
      }}
    >
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {C.name}
        <input
          className="ui-input min-h-11"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={machine.name}
          maxLength={NAME_MAX}
          autoComplete="off"
          autoFocus
        />
        <span className="text-text-tertiary">{nameHint}</span>
      </label>
      <DictationField
        name="note"
        value={note}
        onValueChange={setNote}
        label={C.note}
        placeholder={C.noteHint}
        className="text-sm text-text-secondary"
        maxLength={NOTE_MAX}
        rows={2}
        voice={LOKI_VOICE}
      />
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="ui-btn-primary min-h-11" disabled={saving}>
          {saving ? C.saving : C.save}
        </button>
        <button type="button" className="ui-btn-ghost min-h-11" onClick={onCancel}>
          {C.cancel}
        </button>
      </div>
    </form>
  );
}
