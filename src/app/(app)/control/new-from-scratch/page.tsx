"use client";

// "New project, from scratch": a name and what to build. Loki makes a place
// for the code and the project, and opens the project, whose page starts the
// first version. No GitHub account is needed.

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { NewProjectPage } from "@/components/projects/NewProjectPage";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Field } from "@/components/ui/form";
import { Segmented } from "@/components/ui/segmented";
// The light half only: the starters' file bodies (the fleet starter is ~0.5 MB)
// must never reach a client bundle.
import {
  PROVISION_TEMPLATES,
  type ProvisionTemplateId as TemplateId,
} from "@/config/project-templates";
import { LinkGithubButton } from "@/components/onboarding/LinkGithubButton";
import { PROJECT_BRIEF_MAX } from "@/config/project-brief";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";

type CreateResponse = {
  ok: boolean;
  project?: { id: string };
  error?: string;
  hasGithub?: boolean;
};

/**
 * ARRIVING FROM SOMEWHERE ELSE.
 *
 * Loki is the execution plane of an entity; OrangeCat is its economy. Someone
 * who has just described what they want to build, over there, should not have
 * to type it again over here — retyping is where a handoff is lost.
 *
 * So this page accepts the brief in the URL:
 *
 *   /control/new-from-scratch?name=<repo>&brief=<what to build>
 *
 * Prefill only. Nothing is created, nothing is sent, and every field stays
 * editable — an inbound link may not act on someone's behalf, it may only save
 * them the typing. OrangeCat's Cat has had the mirror of this for a while
 * (`/dashboard/cat?q=`), which is what makes the round trip possible.
 *
 * Capped because a URL is attacker-controlled: a caller cannot use this to
 * paste a novel into the form.
 */
const MAX_PREFILL = { name: 100, brief: PROJECT_BRIEF_MAX };

function NewFromScratchForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState(() =>
    (params?.get("name") ?? "").trim().slice(0, MAX_PREFILL.name),
  );
  const [description, setDescription] = useState(() =>
    (params?.get("brief") ?? "").trim().slice(0, MAX_PREFILL.brief),
  );
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [template, setTemplate] = useState<TemplateId>("bare");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [needsGithub, setNeedsGithub] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError("");
    setNeedsGithub(false);
    try {
      const res = await fetch("/api/projects/create-with-github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          visibility,
          init_readme: true,
          template,
        }),
      });
      const body = (await res.json().catch(() => null)) as CreateResponse | null;
      if (!res.ok || !body?.ok || !body.project) {
        setError(body?.error ?? "The project was not made. Try again.");
        // No GitHub linked: the fix is one button that returns here, not a
        // sentence naming another page to go and find.
        setNeedsGithub(body?.hasGithub === false);
        setSubmitting(false);
        return;
      }
      // The project's own page has the next step on it.
      router.push(`/projects/${body.project.id}`);
    } catch {
      setError("Loki could not be reached. Check your connection and try again.");
      setSubmitting(false);
    }
  }

  return (
    <NewProjectPage
      way="scratch"
      subtitle="Name it and say what you want to build"
      next={[
        "Loki makes a private place for the code and sets the project up.",
        "It writes the first task from your words. You read it before anything runs.",
        "The first version is built, and you change it by saying so.",
      ]}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Project name" required>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="catsitting-marketplace"
            aria-label="Project name"
            autoFocus
            required
            maxLength={80}
            className="ui-input w-full"
          />
        </Field>

        <Field
          label="What do you want to build?"
          hint="In your own words. Loki uses this to choose how to build it and to make the first version."
        >
          <DictationField
            value={description}
            onValueChange={setDescription}
            ariaLabel="What do you want to build?"
            placeholder="A peer-to-peer marketplace where cat owners find trusted sitters nearby."
            maxLength={PROJECT_BRIEF_MAX}
            rows={6}
            className="w-full"
            voice={LOKI_VOICE}
          />
        </Field>

        {/* Closed: nobody has to choose a starter. The defaults are a private
            place for the code, and Loki picks what fits. */}
        <details>
          <summary className="ui-link-muted min-h-11 cursor-pointer content-center">
            More choices
          </summary>
          <div className="mt-2 space-y-4">
            <Field label="Who can see the code">
              <Segmented
                label="Who can see the code"
                options={[
                  { id: "private", label: "Only you" },
                  { id: "public", label: "Anyone" },
                ]}
                value={visibility}
                onChange={(id) => setVisibility(id === "public" ? "public" : "private")}
              />
            </Field>
            <Field
              label="Start from"
              hint={PROVISION_TEMPLATES.find((t) => t.id === template)?.description}
            >
              <ChoiceMenu<TemplateId>
                label="Start from"
                bare
                align="start"
                value={template}
                options={PROVISION_TEMPLATES.map((t) => ({
                  value: t.id,
                  label: t.label,
                  hint: t.description,
                }))}
                onChange={setTemplate}
              />
            </Field>
          </div>
        </details>

        {/* The refusal is said HERE, beside the button that was pressed. It
                used to be drawn at the top of the card, 611px above the button
                on a phone: the tap looked like it did nothing. */}
        {error && (
          <div role="alert" className="ui-error rounded-md p-3 text-sm">
            {error}
          </div>
        )}
        {needsGithub && <LinkGithubButton callbackUrl="/control/new-from-scratch" />}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
          <Link href="/projects" className="ui-btn-ghost">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="ui-btn-primary inline-flex items-center gap-2 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating…
              </>
            ) : (
              <>Create project</>
            )}
          </button>
        </div>
      </form>
    </NewProjectPage>
  );
}

/**
 * `useSearchParams` requires a Suspense boundary or the build fails on this
 * route. The fallback is deliberately nothing: the form appears a tick later,
 * and a skeleton that flashes for one frame is worse than no skeleton.
 */
export default function NewFromScratchPage() {
  return (
    <Suspense fallback={null}>
      <NewFromScratchForm />
    </Suspense>
  );
}
