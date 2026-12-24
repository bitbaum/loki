"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { AuthCard, AuthHeading, AuthSubmitButton } from "@/components/auth/AuthShell";
import { LOKI_VOICE } from "@/components/composer/voice";
import { FIRST_SITE } from "@/config/first-site";

/**
 * "What do you want built?": the one question between a new account and a
 * first built thing (redesign PRD R17.2). A website needs nothing else: Loki
 * writes it on its own server, with no repository and no computer, so its
 * button is the filled one and it goes straight there. Anything else needs a
 * computer first, and code or a site that already exists has its own form.
 */
export function FirstWant({
  initial,
  saving,
  error,
  onWebsite,
  onOther,
  onHaveCode,
}: {
  /** What the person said on the homepage, if they did. */
  initial: string;
  saving: boolean;
  error: string;
  onWebsite: (words: string) => void;
  onOther: (words: string) => void;
  onHaveCode: () => void;
}) {
  const [words, setWords] = useState(initial);
  const [nudge, setNudge] = useState(false);
  const said = words.trim();

  function build() {
    if (said.length < FIRST_SITE.wordsMin) return setNudge(true);
    onWebsite(said.slice(0, FIRST_SITE.wordsMax));
  }

  return (
    <>
      <AuthHeading
        title="What do you want built?"
        description="Say it in your own words, or tap the microphone."
      />
      <AuthCard>
        <DictationField
          id="onboarding-want"
          value={words}
          onValueChange={(next) => {
            setWords(next);
            setNudge(false);
          }}
          rows={4}
          ariaLabel="What do you want built?"
          placeholder="A website for my bakery, with opening hours and a map"
          voice={LOKI_VOICE}
          disabled={saving}
        />
        {nudge && (
          <p className="ui-error" role="alert">
            Say a little more first: what it is, and who it is for.
          </p>
        )}
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
        <AuthSubmitButton
          loading={saving}
          label="Build my website"
          loadingLabel="Opening…"
          onClick={build}
        />
        <button
          type="button"
          className="ui-auth-secondary-btn w-full"
          disabled={saving}
          onClick={() => onOther(said)}
        >
          {said ? "It is something else" : "Look around first"}
        </button>
        <button
          type="button"
          className="ui-auth-muted-link min-h-11 w-full justify-center text-sm"
          disabled={saving}
          onClick={onHaveCode}
        >
          I already have code or a website
        </button>
      </AuthCard>
    </>
  );
}
