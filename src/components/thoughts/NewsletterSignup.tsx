"use client";

import { useState } from "react";

// Minimal email capture for the Thoughts surface. POSTs to /api/newsletter
// (public, rate-limited, idempotent). Capture only — no sending pipeline
// exists, and the copy promises nothing beyond "new essays by email".
export function NewsletterSignup({ source }: { source: string }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status === "loading") return;
    setStatus("loading");
    setError("");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, source }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setStatus("error");
        setError(body.error ?? "That didn't go through. Please try again.");
        return;
      }
      setStatus("success");
    } catch {
      setStatus("error");
      setError("That didn't go through. Check your connection and try again.");
    }
  }

  if (status === "success") {
    return (
      <div role="status" className="space-y-1 border-t border-border-subtle pt-6">
        <p className="text-base text-text-primary">You&apos;re on the list.</p>
        <p className="text-sm text-text-secondary">
          New essays land in your inbox when they publish.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-border-subtle pt-6">
      <div>
        <p className="text-section font-semibold text-text-primary">Get new essays by email</p>
        <p className="text-sm text-text-secondary">Only the essays, when there is a new one.</p>
      </div>
      {/* The email field and button every public page uses (HeroWaitlist). */}
      <div className="ui-hero-waitlist-form max-w-xl sm:flex-row">
        <input
          type="email"
          name="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          inputMode="email"
          className="ui-hero-waitlist-input"
          aria-label="Email address"
        />
        <button
          type="submit"
          className="ui-public-cta-lg shrink-0 sm:w-auto"
          disabled={status === "loading"}
        >
          {status === "loading" ? "Subscribing…" : "Subscribe"}
        </button>
      </div>
      {status === "error" && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
