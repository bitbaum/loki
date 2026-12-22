"use client";

import { InstallHelpCard } from "./InstallHelpCard";
import { useCallback, useEffect, useRef, useSyncExternalStore, Suspense } from "react";
import {
  Bell,
  ChevronLeft,
  FolderKanban,
  KeyRound,
  Lock,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { List, ListRow } from "@/components/ui/list-row";
import { cn } from "@/lib/utils";
import { ProfileSettings } from "./ProfileSettings";
import { AccountSettings, type AccountSecurity } from "./AccountSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { PrivacySettings } from "./PrivacySettings";
import { LocationSettings } from "./LocationSettings";
import { VoiceSettings } from "./VoiceSettings";
import { AiBudgetSettings } from "./AiBudgetSettings";
import { AiQuotaSettings } from "./AiQuotaSettings";
import { AiFleetSettings } from "./AiFleetSettings";
import { OwnModelSettings } from "./OwnModelSettings";
import { BuildEngineChoice } from "./BuildEngineChoice";
import { ProviderOrderSettings } from "./ProviderOrderSettings";
import { SwitchPolicySettings } from "./SwitchPolicySettings";
import { AgentTokenSettings } from "./AgentTokenSettings";
import { ProviderInventorySettings } from "./ProviderInventorySettings";
import { BeaconSettings } from "./BeaconSettings";
import { StandingApprovals } from "@/components/today/StandingApprovals";
import {
  STANDING_APPROVAL_OPTIONS,
  sanitizeStandingApprovals,
} from "@/lib/actions/standing-approval-options";
import { BillingSettings, type BillingView } from "./BillingSettings";
import { ProjectsSettings } from "./ProjectsSettings";
import { TeamSettings } from "./TeamSettings";
import { NotificationSettings } from "./NotificationSettings";
import { PhonePushCard } from "./PhonePushCard";
import { TelegramSettings } from "./TelegramSettings";
import type { UserPreferencesData } from "@/db/queries/user-preferences";
import type { Plan } from "@/db/schema/users";
import type { UserProject } from "@/db/schema";
import type { InvitationView } from "@/db/queries/invitations";

type Props = {
  user: {
    id: string;
    name: string;
    username: string;
    image: string;
    email: string | null;
    hasPassword: boolean;
    plan: Plan;
    /** A builder on Loki's cloud (the founder's, or their own private one):
     *  Settings → AI then offers "also for building" on a key. */
    cloudBuilder: boolean;
    /** The operator of this server: Settings → AI adds the server's own vendor counters. */
    operator: boolean;
  };
  /** Plan, expiry, the pass ledger and the Bitcoin checkout links — server-derived. */
  billing: BillingView;
  userPrefs: UserPreferencesData;
  projects: UserProject[];
  teamProjects: UserProject[];
  projectLimit: number | null;
  invitations: InvitationView[];
  /** Whether the OrangeCat OIDC provider is mounted (env-gated, server-derived). */
  orangecatEnabled: boolean;
  /** AccountKit runtime: passkeys and the second factor on the Account tab. */
  security?: AccountSecurity | null;
};

/** Every section, with the line its row says on a phone — what is in it, in
 *  the words a person would look for. */
const TABS = [
  { id: "you", label: "You", icon: User, about: "Name, sign-in, look, your data" },
  { id: "notifications", label: "Notifications", icon: Bell, about: "Phone, Telegram, digests" },
  {
    id: "ai",
    label: "AI tools and models",
    icon: Sparkles,
    about: "Your tools, your models, what is left",
  },
  {
    id: "projects",
    label: "Projects and automation",
    icon: FolderKanban,
    about: "Projects, your limit, what runs alone",
  },
  {
    id: "team",
    label: "Team and plan",
    icon: Users,
    about: "People, your plan, payments",
  },
  { id: "developer", label: "Developer", icon: KeyRound, about: "Loki Desktop and tokens" },
  { id: "admin", label: "Admin", icon: Lock, about: "This server: its own AI counters" },
] as const;

type TabId = (typeof TABS)[number]["id"];

// Every address Settings ever had still opens: the section it is in now, and
// the place inside it (an element with that id, scrolled into view). The
// twelve old sections became seven with the 2026-12 redesign (PRD section 4).
const HASH_TO_TAB: Record<string, TabId> = {
  profile: "you",
  account: "you",
  appearance: "you",
  look: "you",
  voice: "you",
  location: "you",
  privacy: "you",
  data: "you",
  // "Use your own model" links — from the budget refusal, docs, other apps.
  model: "ai",
  "own-model": "ai",
  byok: "ai",
  keys: "ai",
  // The AI tools on each machine and the order they are tried in.
  agent: "ai",
  // "Allowance" on the Tonight card — the night's settings.
  autopilot: "projects",
  billing: "team",
  plan: "team",
  tokens: "developer", // the runner status banner deep-links to #tokens
  "agent-token": "developer",
  "agent-tokens": "developer",
};

// The section the URL hash names, or null for none — on a phone that is the
// list of sections; from lg up, You. Pure, so it can be the store's
// client snapshot (see useSyncExternalStore in SettingsTabs).
function resolveInitialTab(): TabId | null {
  if (typeof window === "undefined") return null;
  const raw = window.location.hash.slice(1).toLowerCase();
  if (!raw) return null;
  const directMatch = TABS.find((t) => t.id === raw);
  if (directMatch) return directMatch.id;
  return HASH_TO_TAB[raw] ?? null;
}

/** Fired when a tab click rewrites the hash with replaceState (no hashchange). */
const TAB_EVENT = "settings-tab";

function subscribeToTab(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  window.addEventListener("popstate", onChange);
  window.addEventListener(TAB_EVENT, onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(TAB_EVENT, onChange);
  };
}

/** What the server renders — it cannot see a hash. */
function serverTab(): TabId | null {
  return null;
}

export function SettingsTabs({
  user,
  billing,
  userPrefs,
  projects,
  teamProjects,
  projectLimit,
  invitations,
  orangecatEnabled,
  security = null,
}: Props) {
  /**
   * The open tab IS the URL hash — one source of truth, read through
   * useSyncExternalStore so server and client agree.
   *
   * It used to be `useState(resolveInitialTab)`: the server, which has no
   * hash, rendered Profile; the browser, reading #ai, rendered AI; React threw
   * a hydration mismatch on every deep link into Settings and rebuilt the
   * tree. The store below gives React the server's answer (none) while
   * hydrating and the hash's answer right after, so deep links such as
   * /settings#agent (RunnerStatusBanner) and /settings#ai (the free-budget
   * refusal's "connect your own model") open the right tab with no mismatch —
   * and hash changes while already here (Back, in-app links) still follow.
   */
  const hashTab = useSyncExternalStore(subscribeToTab, resolveInitialTab, serverTab);

  /**
   * Choosing a section writes the hash, so the address can be shared,
   * bookmarked or reloaded onto it. On a phone the section is a page of its
   * own, so it is PUSHED — the back gesture returns to the list of sections,
   * as it does in every phone's settings. The rail (lg up) REPLACES, so
   * switching sections there does not stack history. Neither fires an event,
   * so the store is told directly.
   */
  const pushed = useRef(false);
  const selectTab = useCallback((id: TabId, push: boolean) => {
    if (push) {
      window.history.pushState(null, "", `#${id}`);
      pushed.current = true;
    } else {
      window.history.replaceState(null, "", `#${id}`);
    }
    window.dispatchEvent(new Event(TAB_EVENT));
  }, []);
  const backToList = useCallback(() => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", window.location.pathname);
    window.dispatchEvent(new Event(TAB_EVENT));
  }, []);

  // Admin is the operator's; nobody else is shown it or can open it by address.
  const tabs = TABS.filter((tab) => tab.id !== "admin" || user.operator);
  const openTab = hashTab && tabs.some((tab) => tab.id === hashTab) ? hashTab : null;
  // From lg up there is always a section open; You when none is named.
  const shown: TabId = openTab ?? "you";

  // An old address that named a place inside a section (#account, #billing,
  // #tokens): the section is open; bring that place into view.
  useEffect(() => {
    const raw = window.location.hash.slice(1).toLowerCase();
    if (!raw || raw === shown) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(raw)?.scrollIntoView({ block: "start" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [shown, openTab]);

  return (
    <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
      {/* The rail, lg up: all 7 sections at once (6 for anyone but the operator). */}
      <nav className="hidden lg:flex lg:flex-col lg:gap-0.5 lg:self-start" aria-label="Settings">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => selectTab(tab.id, false)}
            aria-current={shown === tab.id ? "page" : undefined}
            className={`ui-settings-navitem ${shown === tab.id ? "ui-settings-navitem-active" : ""}`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Below lg with nothing chosen: the list of sections, each a row that
          opens it — the tab strip it replaced ran off the screen at "Not". */}
      {openTab === null && (
        <List aria-label="Settings" className="lg:hidden">
          {tabs.map((tab) => (
            <ListRow
              key={tab.id}
              onClick={() => selectTab(tab.id, true)}
              icon={tab.icon}
              title={tab.label}
              secondary={tab.about}
              chevron
            />
          ))}
        </List>
      )}

      <div className={cn("ui-settings-pane min-w-0", openTab === null && "max-lg:hidden")}>
        <div className="lg:hidden">
          <button type="button" onClick={backToList} className="ui-settings-back">
            <ChevronLeft className="h-5 w-5" aria-hidden />
            Settings
          </button>
        </div>
        {/* The section's own name, as phone settings apps do: the top bar and
            the back control both said "Settings", and several sections
            opened straight onto a sub-heading ("What you have left", "Members"),
            so nothing said where you were. */}
        <h2 className="mb-4 text-xl font-semibold text-text-primary">
          {TABS.find((t) => t.id === shown)?.label}
        </h2>
        <div>
          {shown === "you" && (
            <div className="ui-pcols">
              <div className="ui-pcol">
                <Part id="profile" title="Profile">
                  <ProfileSettings
                    user={{
                      id: user.id,
                      name: user.name,
                      username: user.username,
                      image: user.image,
                    }}
                  />
                </Part>
                <Part id="account" title="Sign-in">
                  <AccountSettings
                    user={{ email: user.email, hasPassword: user.hasPassword, name: user.name }}
                    orangecatEnabled={orangecatEnabled}
                    security={security}
                  />
                </Part>
              </div>
              <div className="ui-pcol">
                <Part id="appearance" title="Look">
                  <AppearanceSettings />
                </Part>
                <Part id="voice" title="Voice">
                  <VoiceSettings initialPrefs={userPrefs} />
                </Part>
                <Part id="location" title="Location">
                  <LocationSettings initialPrefs={userPrefs} />
                </Part>
                <Part id="privacy" title="Your PIN and your data">
                  <PrivacySettings />
                </Part>
                <Part id="install" title="Put Loki on your home screen">
                  <InstallHelpCard />
                </Part>
              </div>
            </div>
          )}
          {shown === "notifications" && (
            <div className="ui-pcols">
              <div className="ui-pcol">
                <InstallHelpCard />
                <PhonePushCard />
                <TelegramSettings operator={user.operator} />
              </div>
              <div className="ui-pcol">
                <NotificationSettings />
              </div>
            </div>
          )}
          {shown === "ai" && (
            <div className="ui-pcols">
              <div className="ui-pcol">
                {/* What is left on every source, then the levers in the order a
                  person reaches for them: the keys (and what Auto picks from
                  them), the AI tool builds run on. */}
                <div className="space-y-6">
                  <AiBudgetSettings />
                  <OwnModelSettings cloudBuilder={user.cloudBuilder} />
                  {user.cloudBuilder && <BuildEngineChoice />}
                </div>
              </div>
              <div className="ui-pcol">
                {/* The AI tools on each machine, and the order they are tried
                  in. It was the "Agent" section. */}
                <Part id="agent" title="AI tools on your machines">
                  <div className="space-y-6">
                    <ProviderInventorySettings />
                    <ProviderOrderSettings initialPrefs={userPrefs} />
                    <SwitchPolicySettings />
                  </div>
                </Part>
              </div>
            </div>
          )}
          {shown === "projects" && (
            <div className="space-y-10">
              <ProjectsSettings
                projects={projects}
                teamProjects={teamProjects}
                projectLimit={projectLimit}
              />
              <div className="ui-pcols">
                <div className="ui-pcol">
                  <Part id="autopilot" title="What runs by itself">
                    <BeaconSettings />
                  </Part>
                </div>
                <div className="ui-pcol">
                  <Part id="standing-approvals" title="Standing approvals">
                    <StandingApprovals
                      options={STANDING_APPROVAL_OPTIONS.map((o) => ({ ...o }))}
                      initial={sanitizeStandingApprovals(userPrefs.standingApprovals)}
                    />
                  </Part>
                </div>
              </div>
            </div>
          )}
          {shown === "team" && (
            <div className="ui-pcols">
              <div className="ui-pcol">
                <Part id="billing" title="Plan and payments">
                  <Suspense>
                    <BillingSettings {...billing} operator={user.operator} />
                  </Suspense>
                </Part>
              </div>
              <div className="ui-pcol">
                <Part id="people" title="People">
                  <TeamSettings invitations={invitations} canInvite={user.operator} />
                </Part>
              </div>
            </div>
          )}
          {shown === "developer" && (
            <Part id="tokens" title="Loki Desktop and tokens" first>
              <AgentTokenSettings />
            </Part>
          )}
          {shown === "admin" && user.operator && (
            <div className="space-y-6">
              {/* The business side has its own place (redesign PRD 9.2). */}
              <List aria-label="Business">
                <ListRow
                  href="/admin"
                  icon={KeyRound}
                  title="Open Business"
                  secondary="Plans, revenue, sign-ups and the figures behind them"
                  chevron
                />
              </List>
              <AiFleetSettings />
              <AiQuotaSettings />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A part of a section that was a section of its own (Account, Billing…):
 * under its own heading, with the id its old address named, so a link to it
 * still lands on it.
 */
function Part({
  id,
  title,
  first = false,
  children,
}: {
  id: string;
  title: string;
  first?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24">
      {!first && (
        <h3 id={`${id}-title`} className="ui-settings-part-title">
          {title}
        </h3>
      )}
      {first && (
        <h3 id={`${id}-title`} className="sr-only">
          {title}
        </h3>
      )}
      {children}
    </section>
  );
}
