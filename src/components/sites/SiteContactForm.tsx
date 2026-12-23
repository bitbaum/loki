"use client";

/**
 * How visitors reach the business (/sites/[id]): phone, email, address, hours,
 * filled in with what the site already says. Saving puts them on the site at
 * once, as written (PUT /api/sites/[id]/contact), without asking a model.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { FIRST_SITE_COPY as C } from "@/config/first-site";
import type { ContactField, SiteContact } from "@/lib/sites/contact";

export function SiteContactForm({
  siteId,
  contact,
  missing,
  disabled,
  onSaved,
}: {
  siteId: string;
  contact: SiteContact;
  missing: ContactField[];
  disabled: boolean;
  onSaved: () => Promise<void>;
}) {
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [address, setAddress] = useState(contact.address ?? "");
  const [hours, setHours] = useState((contact.hours ?? []).join("\n"));
  const [state, setState] = useState<"idle" | "saving">("idle");
  const [problem, setProblem] = useState<string | null>(null);

  // Nobody can reach them at all: open, and say so.
  const unreachable = (["phone", "email", "address"] as const).every((f) => missing.includes(f));

  const save = async () => {
    setState("saving");
    setProblem(null);
    const res = await fetch(`/api/sites/${siteId}/contact`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone, email, address, hours: hours.split("\n") }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    if (!res?.ok) {
      setState("idle");
      setProblem(body?.error ?? C.contactFailed);
      return;
    }
    // The page gets the new version, and this form is made again from it.
    await onSaved();
    setState("idle");
  };

  const fields = [
    { id: "phone", label: C.contactPhone, value: phone, set: setPhone, type: "tel", max: 40 },
    { id: "email", label: C.contactEmail, value: email, set: setEmail, type: "email", max: 120 },
    { id: "address", label: C.contactAddress, value: address, set: setAddress, max: 200 },
  ];

  return (
    <details open={unreachable} className="ui-card-shell p-4" data-birth-contact>
      <summary className="text-text-primary min-h-6 cursor-pointer text-sm font-medium">
        {unreachable ? C.contactNone : C.contactTitle}
      </summary>
      <form
        className="mt-3 flex flex-col gap-3"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="text-text-secondary text-sm">{C.contactLead}</p>
        {fields.map((f) => (
          <label key={f.id} className="text-text-secondary flex flex-col gap-1 text-sm">
            {f.label}
            <input
              type={f.type ?? "text"}
              value={f.value}
              maxLength={f.max}
              onChange={(e) => f.set(e.target.value)}
              className="ui-input"
              disabled={disabled}
            />
          </label>
        ))}
        <label className="text-text-secondary flex flex-col gap-1 text-sm">
          {C.contactHours}
          <textarea
            rows={3}
            value={hours}
            maxLength={600}
            onChange={(e) => setHours(e.target.value)}
            placeholder={C.contactHoursHint}
            className="ui-input"
            disabled={disabled}
          />
        </label>
        <button
          type="submit"
          className="ui-btn-secondary min-h-11 gap-2 self-start"
          disabled={disabled || state === "saving"}
        >
          {state === "saving" && <Loader2 className="ui-spinner-sm" aria-hidden />}
          {state === "saving" ? C.contactSaving : C.contactSave}
        </button>
        {problem && (
          <p role="alert" className="text-status-negative text-sm">
            {problem}
          </p>
        )}
      </form>
    </details>
  );
}
