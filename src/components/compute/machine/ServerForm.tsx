"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { MACHINES_COPY } from "@/config/machines";
import { patchJson, postJson } from "@/lib/api/fetch";
import { MACHINE_NAME_MAX, MACHINE_NOTE_MAX } from "@/lib/machines/names";
import {
  SERVER_CURRENCIES,
  formOf,
  readServerForm,
  type ServerForm as Form,
  type ServerView,
} from "@/lib/machines/own-servers";

const C = MACHINES_COPY.ownServer;
const P = MACHINES_COPY.profile;

export const serverUrl = (key: string) => `/api/machines/servers/${encodeURIComponent(key)}`;

/** What a server at another company is, written down by the person who rents it. */
export function ServerForm({
  server,
  onSaved,
  onCancel,
}: {
  /** Absent: a new one. */
  server?: ServerView;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Form>(() => formOf(server?.fields ?? null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (field: keyof Form) => (value: string) => {
    setError(null);
    setForm((f) => ({ ...f, [field]: value }));
  };
  const save = async () => {
    const read = readServerForm(form);
    if (!read.ok) return setError(read.error);
    setSaving(true);
    setError(null);
    const res = await (
      server ? patchJson(serverUrl(server.key), form) : postJson("/api/machines/servers", form)
    ).catch(() => null);
    setSaving(false);
    if (res?.ok) return onSaved();
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(body?.error ?? P.failed);
  };

  const field = (name: keyof Form, label: string, more?: React.ComponentProps<"input">) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm text-text-secondary">
      {label}
      <input
        className="ui-input min-h-11 w-full"
        value={form[name]}
        onChange={(e) => set(name)(e.target.value)}
        maxLength={60}
        autoComplete="off"
        {...more}
      />
    </label>
  );
  const number = { inputMode: "decimal", maxLength: 10 } as const;

  return (
    <form
      className="flex max-w-2xl flex-col gap-4"
      noValidate
      aria-label={server ? server.name : C.addTitle}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {field("name", C.name, { maxLength: MACHINE_NAME_MAX, autoFocus: true })}
      <div className="grid grid-cols-2 gap-3">
        {field("company", C.company)}
        {field("place", C.place)}
      </div>
      <div className="grid grid-cols-3 items-end gap-3">
        {field("cores", C.cores, number)}
        {field("memoryGb", C.memory, number)}
        {field("diskGb", C.disk, number)}
      </div>
      {field("graphics", C.graphics, { maxLength: 80 })}
      <div className="grid grid-cols-2 gap-3">
        {field("price", C.price, number)}
        <label className="flex min-w-0 flex-col gap-1 text-sm text-text-secondary">
          {C.currency}
          <select
            className="ui-input min-h-11 w-full"
            value={form.currency}
            onChange={(e) => set("currency")(e.target.value)}
          >
            {SERVER_CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <DictationField
        name="note"
        value={form.note}
        onValueChange={set("note")}
        label={P.note}
        className="text-sm text-text-secondary"
        maxLength={MACHINE_NOTE_MAX}
        rows={2}
        voice={LOKI_VOICE}
      />
      <p className="text-sm text-text-tertiary">{C.optional}</p>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="ui-btn-primary min-h-11" disabled={saving}>
          {saving ? P.saving : server ? C.save : C.saveNew}
        </button>
        <button type="button" className="ui-btn-ghost min-h-11" onClick={onCancel}>
          {P.cancel}
        </button>
      </div>
    </form>
  );
}

/** In "Add a computer": a server that Hetzner's key does not reach. */
export function AddServer({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4 border-t border-border-subtle pt-4">
      <p className="font-medium text-text-primary">{C.addTitle}</p>
      <p className="mb-3 text-sm text-text-secondary">{C.addWhy}</p>
      {open ? (
        <ServerForm onSaved={onSaved} onCancel={() => setOpen(false)} />
      ) : (
        <button type="button" className="ui-btn-secondary min-h-11" onClick={() => setOpen(true)}>
          {C.add}
        </button>
      )}
    </div>
  );
}
