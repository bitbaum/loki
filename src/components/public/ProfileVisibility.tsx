"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { patchJson } from "@/lib/api/fetch";

/**
 * On a person's own profile only: who can open it, and the one button that
 * changes that (redesign PRD R24). A profile is private until its owner says
 * otherwise here, where they see exactly what others would.
 */
export function ProfileVisibility({ isPublic }: { isPublic: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change() {
    setBusy(true);
    setError("");
    try {
      const res = await patchJson("/api/me", { profilePublic: !isPublic });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setError("That didn't go through. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ui-profile-owner">
      <p>
        {isPublic
          ? "Anyone with the link can open this page."
          : "Only you can see this page. Public, it shows everyone what you see here."}
      </p>
      <button
        type="button"
        className={isPublic ? "ui-btn-secondary min-h-11" : "ui-btn-primary min-h-11"}
        disabled={busy}
        onClick={change}
      >
        {busy ? "Saving…" : isPublic ? "Make it private" : "Make it public"}
      </button>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
