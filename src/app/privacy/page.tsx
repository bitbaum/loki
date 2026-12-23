import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { INVESTOR_DETAILS } from "@/config/marketing-content";
import { WAITLIST_PRIVACY_SECTION } from "@/config/waitlist";

export const metadata = {
  title: "Privacy",
  description: "What Loki collects, why, and what you can do about it.",
};

/** The sections, for the list beside the text. */
const CONTENTS = [
  { id: "plain-english", label: "Plain English" },
  { id: "what-we-collect", label: "What we collect" },
  { id: "what-we-don-t-collect", label: "What we don’t collect" },
  { id: "third-parties-we-rely-on", label: "Third parties we rely on" },
  { id: "your-rights", label: "Your rights" },
  { id: "waitlist", label: "Waitlist" },
  { id: "contact", label: "Contact" },
] as const;

export default function PrivacyPage() {
  return (
    <PublicPage
      title="Privacy"
      lede="What Loki collects, why, and what you can do about it."
      facts="Last updated 6 December 2026"
      contents={CONTENTS}
    >
      <section id="plain-english">
        <h2>Plain English</h2>
        <p>
          Loki is a personal project run by Cato. It is not yet a registered company. The product
          collects only what it needs to authenticate you, drive agents on your behalf, and let you
          sign in again on a different device.
        </p>
        <p>
          We don&apos;t sell your data, we don&apos;t share it with advertisers, and we don&apos;t
          have one. If you delete your account, your records are deleted with it.
        </p>
      </section>

      <section id="what-we-collect">
        <h2>What we collect</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Account identity</strong> — GitHub username, email, avatar URL (only what the
            GitHub OAuth scope returns). Stored to identify you across sign-ins.
          </li>
          <li>
            <strong>Agent tokens</strong> — opaque tokens you generate from Settings → Agent tokens
            to authenticate Loki Desktop desktop installs. Stored hashed, not in plaintext.
          </li>
          <li>
            <strong>Project records you create</strong> — projects, prompts, goals, events, habits,
            subscriptions, people, memory entries. These are your data. We process them to render
            your dashboards and route agent dispatch.
          </li>
          <li>
            <strong>Prompts and commits in your projects</strong> — on a computer that runs Loki,
            the prompts given to Claude Code and Codex in the folders of your projects, also the
            ones you typed yourself and earlier ones still in the tools&apos; own logs, with the
            commits made there. Passwords and keys it recognises are hidden before anything leaves
            the computer, and what was said in other folders is not sent. Only you see them. Set
            LOKI_PROMPT_LOG=off on the computer to send none.
          </li>
          <li>
            <strong>Agent run metadata</strong> — dispatch timestamps, outcomes, error states. Used
            to render the run history view and to recover from crashes.
          </li>
          <li>
            <strong>Operational logs</strong> — minimal request logs (path, status code, timing). No
            request bodies, no PII beyond the user ID the request was authenticated as. Retained 30
            days for debugging.
          </li>
          <li>
            <strong>Sign-in and shell addresses</strong> — the IP address a sign-in session and a
            shell audit entry came from, for security. Cleared after 90 days: expired sessions are
            deleted, and the audit entry keeps only who and when.
          </li>
        </ul>
      </section>

      <section id="what-we-don-t-collect">
        <h2>What we don&apos;t collect</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            No marketing / analytics tracking (no Google Analytics, no Meta Pixel, no LinkedIn tag).
          </li>
          <li>No session replay, no heatmaps, no behavioral analytics.</li>
          <li>
            No data from your local machine beyond what Loki Desktop explicitly syncs (project paths
            you register, agent outcomes). Your source code never leaves your computer.
          </li>
        </ul>
      </section>

      <section id="third-parties-we-rely-on">
        <h2>Third parties we rely on</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Hetzner</strong> — provides the server that hosts the web application. Sees
            request metadata as any host would.{" "}
            <a
              href="https://www.hetzner.com/legal/privacy-policy"
              className="ui-public-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              Hetzner privacy policy
            </a>
            .
          </li>
          <li>
            <strong>GitHub</strong> — handles sign-in via OAuth. Sees the fact that you
            authenticated to Loki.{" "}
            <a
              href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement"
              className="ui-public-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub privacy statement
            </a>
            .
          </li>
          <li>
            <strong>Postgres</strong> — self-hosted database on our own server. Stores your records.
          </li>
        </ul>
        <p>
          We are not currently using any analytics, advertising, A/B testing, or marketing
          platforms. If we add any, this page will be updated and existing users notified by email.
        </p>
      </section>

      <section id="your-rights">
        <h2>Your rights</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Access</strong> — your dashboard already shows everything we hold about you.
          </li>
          <li>
            <strong>Export</strong> — open an issue or email and we&apos;ll send your records as
            JSON.
          </li>
          <li>
            <strong>Delete</strong> — Settings → Delete account signs you out at once and purges
            your records after 30 days. Signing in again before then cancels it.
          </li>
          <li>
            <strong>Correct</strong> — edit any field inline in the dashboard.
          </li>
        </ul>
      </section>

      {/* Linked from the waitlist form ("Privacy" under its button). */}
      <section id="waitlist">
        <h2>Waitlist</h2>
        <p lang="en">{WAITLIST_PRIVACY_SECTION.en}</p>
        <h3 className="ui-public-prose-h3" lang="de">
          Warteliste
        </h3>
        <p lang="de">{WAITLIST_PRIVACY_SECTION.de}</p>
      </section>

      <section id="contact">
        <h2>Contact</h2>
        <p>
          For privacy questions, write to{" "}
          <a href={`mailto:${INVESTOR_DETAILS.contact}`} className="ui-public-link">
            {INVESTOR_DETAILS.contact}
          </a>
          , or use{" "}
          <Link href="/support" className="ui-public-link">
            Get help
          </Link>
          .
        </p>
      </section>

      <p className="ui-public-meta">
        This is a pre-incorporation product. When Loki becomes a registered entity (planned as a
        subsidiary of bitbaum AG), this policy will be updated to reflect the corporate structure.
        Existing rights will not be reduced by that transition.
      </p>
    </PublicPage>
  );
}
