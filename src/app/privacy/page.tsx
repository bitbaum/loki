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
  { id: "where-your-code-goes", label: "Where your code goes" },
  { id: "feedback-button", label: "The feedback button" },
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
      facts="Last updated 24 December 2026"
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
            <strong>Account identity</strong>: what the sign-in you chose sends us. From OrangeCat,
            Google or GitHub that is an account id, a name, an email address and a picture; from a
            Lightning wallet its public key; with email, the address and your password, stored
            hashed. Stored to know you when you come back.
          </li>
          <li>
            <strong>Agent tokens</strong>: opaque tokens you generate from Settings → Agent tokens
            to sign in Loki Desktop and other tools. Stored hashed, not in plaintext.
          </li>
          <li>
            <strong>Project records you create</strong>: projects, prompts, goals, events, habits,
            subscriptions, people, memory entries. These are your data. We process them to render
            your dashboards and to send work to your agents.
          </li>
          <li>
            <strong>Conversations with Loki</strong>: what you write or say to Loki, its answers,
            and pictures and files you add.
          </li>
          <li>
            <strong>Your computers</strong>: for a computer you connect, its name, make and model,
            processor, memory, disk, graphics and system, how busy it is, and which AI tools are on
            it. Never its serial numbers.
          </li>
          <li>
            <strong>Payments</strong>: plans are paid for on OrangeCat. Loki receives which plan was
            paid, for how long, the amount and a payment reference. It never sees a card, a bank
            account or a wallet. This record is kept for the accounts after you delete yours, no
            longer tied to you.
          </li>
          <li>
            <strong>Sharing and the marketplace</strong>: who you share a computer with, what you
            offer or ask for, and the work that ran. Someone whose computer you use can see that
            work; what they see of you is the name on your account.
          </li>
          <li>
            <strong>Prompts and commits in your projects</strong>: on a computer that runs Loki, the
            prompts given to Claude Code and Codex in the folders of your projects, also the ones
            you typed yourself and earlier ones still in the tools&apos; own logs, with the commits
            made there. Passwords and keys it recognises are hidden before anything leaves the
            computer, and what was said in other folders is not sent. Only you see them. Set
            LOKI_PROMPT_LOG=off on the computer to send none.
          </li>
          <li>
            <strong>Agent run metadata</strong>: dispatch timestamps, outcomes, error states. Used
            to render the run history view and to recover from crashes.
          </li>
          <li>
            <strong>Operational logs</strong>: minimal request logs (path, status code, timing). No
            request bodies, no PII beyond the user ID the request was authenticated as. Retained 30
            days for debugging.
          </li>
          <li>
            <strong>Sign-in and shell addresses</strong>: the IP address a sign-in session and a
            shell audit entry came from, for security. Cleared after 90 days: expired sessions are
            deleted, and the audit entry keeps only who and when.
          </li>
        </ul>
      </section>

      <section id="where-your-code-goes">
        <h2>Where your code goes</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>On your own computer</strong>: your code stays there, except what your AI tool
            sends to its own company while it works.
          </li>
          <li>
            <strong>On Loki Cloud</strong>: the project is copied to Loki&apos;s server at Hetzner
            in Germany, and the agents work on it there.
          </li>
          <li>
            <strong>When Loki keeps the code for you</strong>: it is stored on GitHub, in a private
            place that Loki runs, until you take it to your own account.
          </li>
          <li>
            <strong>On a computer someone shares with you</strong>: what you send there can be seen
            by that computer&apos;s owner. Send only what may be public.
          </li>
        </ul>
      </section>

      <section id="feedback-button">
        <h2>If you used a Loki feedback button</h2>
        <p>
          Websites made with Loki can carry a small feedback button. We store what you wrote or
          said, a picture if you added one, the page and the part of it you pointed at, which
          browser you use, and a name or an email address only if you left one. The website&apos;s
          owner sees it and may give it to an AI agent to fix. If you asked Loki something or spoke,
          your words and an outline of the page went to an AI company listed below. To have it
          deleted, write to us with the website and roughly when you sent it.
        </p>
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
            you register, facts about the computer, agent outcomes).
          </li>
        </ul>
      </section>

      <section id="third-parties-we-rely-on">
        <h2>Third parties we rely on</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Hetzner</strong>: provides the server that hosts the web application. Sees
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
            <strong>OrangeCat, Google and GitHub</strong>: if you sign in with one of them, it knows
            that you signed in to Loki. OrangeCat also takes the payment for a plan. GitHub also
            stores the code of projects Loki keeps for you.
          </li>
          <li>
            <strong>AI companies</strong>: when you talk to Loki, your words and what Loki needs to
            answer go to the company whose model answers: Groq, OpenAI, or one reached through
            OpenRouter. With your own key they go to the company you chose. Coding agents send your
            project&apos;s code to their own company: Anthropic, OpenAI, Google, Cursor or xAI.
          </li>
          <li>
            <strong>Resend</strong>: sends our mail, so it gets your address and the mail when Loki
            writes to you.
          </li>
          <li>
            <strong>Telegram</strong>: only if you connect it, for the messages you send and get
            there.
          </li>
          <li>
            <strong>Postgres</strong>: self-hosted database on our own server. Stores your records.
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
            <strong>Access</strong>: your dashboard already shows everything we hold about you.
          </li>
          <li>
            <strong>Export</strong>: Settings has an export that downloads your records.
          </li>
          <li>
            <strong>Delete</strong>: Settings → Delete account signs you out at once and purges your
            records after 30 days. Signing in again before then cancels it.
          </li>
          <li>
            <strong>Correct</strong>: edit any field inline in the dashboard.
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
        This is a pre-incorporation product. When Loki becomes a registered company, this policy
        will be updated to say so. Existing rights will not be reduced by that transition.
      </p>
    </PublicPage>
  );
}
