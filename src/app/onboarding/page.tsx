"use client";

import { OnboardingWelcome } from "@/components/auth/OnboardingWelcome";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { GitBranch } from "lucide-react";
import { normalizeUsername } from "@/lib/username";
import { postJson, patchJson, throwApiError, getJson } from "@/lib/api/fetch";
import { normalizeSiteUrl } from "@/lib/site-url";
import { ROUTES } from "@/config/auth";
import {
  clearFirstWords,
  firstSiteHref,
  newProjectHref,
  readFirstWords,
  saveFirstWords,
} from "@/lib/first-words";
import { EXECUTOR_COPY } from "@/config/executor-copy";
import { APP_DOMAIN } from "@/config/brand";
import {
  AuthCard,
  AuthField,
  AuthInput,
  AuthSubmitButton,
  AuthHeading,
  AuthProgressBar,
  AuthPrefixField,
  AuthLoadingCenter,
} from "@/components/auth/AuthShell";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
import { ConnectMachineStep } from "@/components/onboarding/ConnectMachineStep";
import { FirstWant } from "@/components/onboarding/FirstWant";
import { InstallHelpCard } from "@/components/settings/InstallHelpCard";
import { PhonePushCard } from "@/components/settings/PhonePushCard";
import { TelegramSettings } from "@/components/settings/TelegramSettings";
import { RepoPicker } from "@/components/onboarding/RepoPicker";
import type { GitHubRepo } from "@/app/api/github/repos/route";

type OnboardingStep = "username" | "want" | "project" | "site" | "connect" | "reach";

/** What the site step shows: the snippet, and the way onto the site. */
type SiteSetup = {
  entityProjectId: string;
  snippet: string;
  openSiteUrl: string | null;
  canInstall: boolean;
};

type OnboardingBootstrap = {
  complete?: boolean;
  suggestedUsername?: string;
  isTeamInvitee?: boolean;
  isReturningUser?: boolean;
  projectCount?: number;
  needsSessionRefresh?: boolean;
};

function stepIndex(step: OnboardingStep, withSite: boolean): number {
  if (step === "username") return 0;
  if (step === "want" || step === "project") return 1;
  if (step === "site") return 2;
  return (withSite ? 3 : 2) + (step === "reach" ? 1 : 0);
}

export default function OnboardingPage() {
  const router = useRouter();
  const { update, data: session } = useSession();
  // A new person is welcomed before the first form (redesign PRD 6.1.1).
  const [welcomed, setWelcomed] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [step, setStep] = useState<OnboardingStep>("username");
  const [isTeamInvitee, setIsTeamInvitee] = useState(false);
  const [username, setUsername] = useState("");
  const [projectName, setProjectName] = useState("");
  const [dirPath, setDirPath] = useState("");
  const [gitUrl, setGitUrl] = useState("");
  const [liveUrl, setLiveUrl] = useState("");
  const [site, setSite] = useState<SiteSetup | null>(null);
  const [installNote, setInstallNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [showManual, setShowManual] = useState(false);
  /** A repository was chosen from the picker. The confirmation row below is
   *  for THAT, not for "the name is not empty": it used to test the name, so
   *  the first letter typed into "Project name" replaced the field with a
   *  read-only row reading that one letter, and the rest of the name went
   *  nowhere. */
  const [repoPicked, setRepoPicked] = useState(false);
  const [showFolder, setShowFolder] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Hold the latest update() callback in a ref so the bootstrap effect can
  // call it without depending on its identity. Without this, every call to
  // update() triggers a session re-render → new update() reference → effect
  // re-fires → infinite loop of /api/onboarding pending requests (observed
  // 2026-06-05 during dogfood; 200+ requests in flight, all stuck pending).
  const updateRef = useRef(update);
  useEffect(() => {
    updateRef.current = update;
  }, [update]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        // Sync JWT from DB (fixes migrated accounts with stale cookies).
        await updateRef.current();
        const data = await getJson<OnboardingBootstrap>("/api/onboarding");
        if (cancelled) return;

        if (data.complete && (data.projectCount ?? 0) > 0) {
          if (data.needsSessionRefresh) await updateRef.current();
          router.replace(ROUTES.APP_HOME);
          return;
        }
        if (data.complete && (data.projectCount ?? 0) === 0) {
          if (data.needsSessionRefresh) await updateRef.current();
          setStep(data.isTeamInvitee ? "connect" : "want");
          setIsTeamInvitee(data.isTeamInvitee ?? false);
          return;
        }

        if (data.isReturningUser) {
          const res = await postJson("/api/onboarding", {});
          if (res.ok) {
            await updateRef.current();
            router.replace(ROUTES.APP_HOME);
            return;
          }
          // Heal couldn't auto-finish (typically: no valid username was
          // suggestable — taken, or unsuggestable from name/email). Fall
          // through to the normal step so the user can pick one explicitly,
          // and surface the reason instead of bouncing back here forever.
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          setError(body.error ?? "Pick a username to finish setup.");
        }

        if (data.suggestedUsername) {
          setUsername((prev) => prev || data.suggestedUsername || "");
        }
        if (data.isTeamInvitee) {
          setIsTeamInvitee(true);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not load onboarding");
        }
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
    // Intentionally empty deps: this is one-shot bootstrap. router is stable
    // from useRouter(); update() is held in a ref above. Adding either here
    // would re-fire the effect on every session change — the bug this fix
    // closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Finish, and go to `to`; without one, where what they did leads. */
  async function finishOnboarding(to?: string) {
    setSaving(true);
    setError("");
    try {
      const res = await postJson("/api/onboarding", {});
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed to complete onboarding");
      }
      await update();
      if (to) {
        clearFirstWords();
        router.push(to);
        return;
      }
      // Nothing said and nothing added: Ask Loki, where they can say it, and
      // not an Inbox that is still empty.
      // Someone who gave their website lands on that project instead: its
      // page has the live link with Loki on it, the widget's status, and
      // the first change waiting to be said.
      // Someone who said what they want lands on the
      // new-project form with that sentence already in it (lib/first-words).
      const words = readFirstWords();
      if (words && !site) {
        clearFirstWords();
        // They chose "something else" over a website a step ago.
        router.push(newProjectHref(words));
        return;
      }
      router.push(site ? `/projects/${site.entityProjectId}` : ROUTES.APP_HOME);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function saveUsername() {
    if (!username.trim()) return;
    setSaving(true);
    setError("");
    try {
      const res = await patchJson("/api/me", { username: normalizeUsername(username) });
      if (!res.ok) await throwApiError(res, "Failed to save username");
      await update();

      const status = await getJson<OnboardingBootstrap>("/api/onboarding");
      const teamInvitee = status.isTeamInvitee ?? false;
      setIsTeamInvitee(teamInvitee);
      // One question next, with a sentence from the homepage already in it.
      // The name / folder / GitHub form is only for someone who has code.
      setStep(teamInvitee ? "connect" : "want");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  function handleRepoSelect(repo: GitHubRepo) {
    setProjectName(repo.name);
    setGitUrl(repo.html_url);
    setRepoPicked(true);
    setShowManual(false);
  }

  async function saveProject(skip = false) {
    setSaving(true);
    setError("");
    try {
      if (!skip && projectName.trim()) {
        const web = normalizeSiteUrl(liveUrl);
        if (liveUrl.trim() && !web) throw new Error("That does not look like a website address.");
        const res = await postJson("/api/user-projects", {
          name: projectName.trim(),
          dirPath: dirPath.trim() || undefined,
          gitUrl: gitUrl.trim() || undefined,
          liveUrl: web ?? undefined,
        });
        // This used to ignore the answer: a 409 or a 403 advanced the step
        // and the person found out later that no project existed.
        if (!res.ok) await throwApiError(res, "Could not add the project");
        const project = (await res.json()) as { entityProjectId?: string | null };
        // A website means Loki can be ON it: mint the widget token now (its
        // origin is the site's, since the live URL is already set) and show
        // the one line that puts Loki there.
        if (web && project.entityProjectId) {
          const tok = await postJson(`/api/projects/${project.entityProjectId}/widget-token`, {});
          if (tok.ok) {
            const body = (await tok.json()) as {
              token?: { snippet?: string } | null;
              openSiteUrl?: string | null;
            };
            if (body.token?.snippet) {
              setSite({
                entityProjectId: project.entityProjectId,
                snippet: body.token.snippet,
                openSiteUrl: body.openSiteUrl ?? null,
                canInstall: Boolean(gitUrl.trim() || dirPath.trim()),
              });
              setStep("site");
              return;
            }
          }
        }
      }
      setStep("connect");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function copySnippet() {
    if (!site) return;
    try {
      await navigator.clipboard.writeText(site.snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Select the line and copy it yourself.");
    }
  }

  /** The agent adds the one line to the repo; the answer says what happened. */
  async function installWithAgent() {
    if (!site) return;
    setSaving(true);
    setInstallNote("");
    setError("");
    try {
      const res = await postJson(`/api/projects/${site.entityProjectId}/widget-token/install`, {
        mode: "install",
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; hint?: string };
      if (!res.ok) {
        setInstallNote([body.error, body.hint].filter(Boolean).join(" "));
        return;
      }
      setInstallNote(
        "An agent is adding it now. When it is on the site, open it and Loki is in the corner.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  if (bootstrapping) {
    return (
      <AuthPage>
        <AuthHeading title="Welcome" description="This page is opening." />
        <AuthLoadingCenter />
      </AuthPage>
    );
  }
  // Only for someone at the very start; a person sent back here with a
  // reason (a taken handle) sees the form and the reason, not a greeting.
  const onWelcome = step === "username" && !welcomed && !error;

  return (
    <AuthPage>
      {/* The welcome is not a step: the steps start after it. */}
      {!onWelcome && (
        <AuthProgressBar activeStep={stepIndex(step, site !== null)} steps={site ? 5 : 4} />
      )}

      {onWelcome ? (
        <OnboardingWelcome name={session?.user?.name} onStart={() => setWelcomed(true)} />
      ) : step === "username" ? (
        <>
          <AuthHeading
            title="Choose your handle"
            description="Your name on Loki. Keep this one or choose another."
          />
          <AuthCard>
            <AuthField label="Username" htmlFor="onboarding-username">
              <AuthPrefixField
                id="onboarding-username"
                prefix={`${APP_DOMAIN}/u/`}
                value={username}
                onChange={setUsername}
                onEnter={saveUsername}
                placeholder="yourname"
              />
            </AuthField>
            {error && <p className="ui-error">{error}</p>}
            <AuthSubmitButton
              loading={saving}
              disabled={!username.trim()}
              label="Continue →"
              loadingLabel="Saving…"
              onClick={saveUsername}
            />
            <p className="ui-auth-footer">
              Already have an account?{" "}
              <button
                type="button"
                className="ui-auth-hint-link"
                onClick={() => void signOut({ callbackUrl: ROUTES.SIGN_IN })}
              >
                Sign out
              </button>
              , sign in with your usual method, and link Google or GitHub in Settings.
            </p>
          </AuthCard>
        </>
      ) : step === "want" ? (
        <FirstWant
          initial={readFirstWords() ?? ""}
          saving={saving}
          error={error}
          onWebsite={(words) => finishOnboarding(firstSiteHref(words))}
          onOther={(words) => {
            // Nothing said: no more questions, straight to Ask Loki.
            if (!words) return void finishOnboarding(ROUTES.APP_HOME);
            // Kept for the end: finishing opens the new-project form with it.
            saveFirstWords(words);
            setStep("connect");
          }}
          onHaveCode={() => {
            clearFirstWords();
            setStep("project");
          }}
        />
      ) : step === "project" ? (
        <>
          <AuthHeading
            title="Add what you have"
            description="Your code or your website. Add more any time."
          />
          <AuthCard>
            <RepoPicker onSelect={handleRepoSelect} />

            {repoPicked && !showManual ? (
              <div className="space-y-3">
                <div className="ui-auth-confirmation-row">
                  <GitBranch className="h-4 w-4 ui-auth-icon-muted" />
                  <div className="min-w-0 flex-1">
                    <p className="ui-auth-repo-name">{projectName}</p>
                    {gitUrl && <p className="ui-auth-repo-desc">{gitUrl}</p>}
                  </div>
                </div>
                {/* The folder even for a picked repo: the desktop app on your own
                    machine works INTO this directory, so without it local work
                    has nowhere to run. Optional — Loki's computers clone the
                    gitUrl instead, and it's editable later on the project. */}
                <FolderField
                  open={showFolder}
                  onOpen={() => setShowFolder(true)}
                  value={dirPath}
                  onChange={setDirPath}
                />
                <button
                  type="button"
                  onClick={() => {
                    setRepoPicked(false);
                    setShowManual(true);
                  }}
                  className="ui-auth-muted-link"
                >
                  Enter details manually instead
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <AuthField label="Project name">
                  <AuthInput
                    autoFocus={showManual}
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="e.g. my-app"
                  />
                </AuthField>
                <FolderField
                  open={showFolder}
                  onOpen={() => setShowFolder(true)}
                  value={dirPath}
                  onChange={setDirPath}
                />
                {/* Optional, and said so: a person starting from an idea has
                    no code anywhere yet, and Loki keeps it for them. */}
                <AuthField label="Already have the code on GitHub? (optional)">
                  <AuthInput
                    value={gitUrl}
                    onChange={(e) => setGitUrl(e.target.value)}
                    placeholder="https://github.com/you/my-app"
                  />
                </AuthField>
              </div>
            )}

            {/* The website, for a project that is already online. It is what
                makes the next step possible: Loki on that site, watching, and
                the first change said from there — the whole product, from a
                phone, on day one. Shown for a picked repo and for manual entry
                alike; a project that is not online yet just leaves it empty. */}
            {(projectName || showManual) && (
              <AuthField label="Your website (optional)" htmlFor="onboarding-live-url">
                <AuthInput
                  id="onboarding-live-url"
                  value={liveUrl}
                  onChange={(e) => setLiveUrl(e.target.value)}
                  placeholder="yoursite.com"
                  inputMode="url"
                  autoComplete="url"
                />
                <p className="ui-auth-hint">
                  If it is online already, Loki can be on it: say what to change from the site
                  itself, and it gets built.
                </p>
              </AuthField>
            )}

            {error && <p className="ui-error">{error}</p>}

            <div className="ui-auth-row-actions">
              <button
                type="button"
                onClick={() => saveProject(true)}
                disabled={saving}
                className="ui-auth-secondary-btn flex-1"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={() => saveProject(false)}
                disabled={saving || !projectName.trim()}
                className="ui-auth-submit-btn flex-1"
              >
                {saving ? "Saving…" : "Continue →"}
              </button>
            </div>
          </AuthCard>
        </>
      ) : step === "site" && site ? (
        <>
          <AuthHeading
            title="Put Loki on your site"
            description="One line in your site's HTML. From then on, open your site and Loki is in the corner: say what to change there, and it gets built."
          />
          <AuthCard>
            <div className="space-y-3">
              <code className="ui-auth-snippet block select-all break-all">{site.snippet}</code>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={copySnippet} className="ui-auth-secondary-btn">
                  {copied ? "Copied" : "Copy the line"}
                </button>
                {site.canInstall && (
                  <button
                    type="button"
                    onClick={installWithAgent}
                    disabled={saving}
                    className="ui-auth-secondary-btn"
                  >
                    {saving ? "Sending…" : "Let an agent add it"}
                  </button>
                )}
              </div>
              {installNote && <p className="ui-auth-hint">{installNote}</p>}
              <p className="ui-auth-hint">
                Paste it before <code>&lt;/body&gt;</code> (or in <code>&lt;head&gt;</code>). It
                shows nothing to visitors but a small button; to you it is Loki.
              </p>
            </div>

            {error && <p className="ui-error">{error}</p>}

            <div className="ui-auth-row-actions">
              {site.openSiteUrl && (
                <a
                  href={site.openSiteUrl}
                  target="_blank"
                  rel="noopener"
                  className="ui-auth-secondary-btn flex-1 text-center"
                >
                  Open your site with Loki →
                </a>
              )}
              <button
                type="button"
                onClick={() => setStep("connect")}
                disabled={saving}
                className="ui-auth-submit-btn flex-1"
              >
                Continue →
              </button>
            </div>
          </AuthCard>
        </>
      ) : step === "reach" ? (
        <>
          <AuthHeading
            title="Hear when Loki needs you"
            description="Choose one, or none. You can change this in Settings at any time."
          />
          <InstallHelpCard />
          <PhonePushCard />
          <TelegramSettings operator={false} />
          <AuthCard>
            {error && <p className="ui-error">{error}</p>}
            <AuthSubmitButton
              loading={saving}
              disabled={false}
              label="Open Loki"
              loadingLabel="Opening…"
              onClick={() => void finishOnboarding()}
            />
          </AuthCard>
        </>
      ) : (
        <>
          <AuthHeading
            title={EXECUTOR_COPY.onboarding.stepTitle}
            description={
              isTeamInvitee
                ? EXECUTOR_COPY.onboarding.stepDescriptionTeam
                : EXECUTOR_COPY.onboarding.stepDescription
            }
          />
          <AuthCard>
            <ConnectMachineStep saving={saving} onComplete={() => setStep("reach")} />
            {error && <p className="ui-error mt-3">{error}</p>}
          </AuthCard>
        </>
      )}
    </AuthPage>
  );
}

/**
 * Where the code lives on this computer — asked only of someone who says it
 * lives there. It used to be an always-open "Local path (optional)" field on
 * the first project, and a person starting from an idea has no folder and no
 * idea what a path is (seen on the live site, 2026-10-17).
 */
function FolderField({
  open,
  onOpen,
  value,
  onChange,
}: {
  open: boolean;
  onOpen: () => void;
  value: string;
  onChange: (v: string) => void;
}) {
  if (!open) {
    return (
      <button type="button" onClick={onOpen} className="ui-auth-muted-link">
        The code is already in a folder on this computer
      </button>
    );
  }
  return (
    <AuthField label="Folder on this computer (optional)">
      <AuthInput
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="/home/you/my-app"
      />
    </AuthField>
  );
}
