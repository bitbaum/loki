import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { INVESTOR_DETAILS } from "@/config/marketing-content";

export const metadata = {
  title: "Terms",
  description: "What Loki promises, what it doesn't, and what's expected from you.",
};

/** The sections, for the list beside the text. */
const CONTENTS = [
  { id: "honest-framing", label: "Honest framing" },
  { id: "your-account", label: "Your account" },
  { id: "plans-and-paying", label: "Plans and paying" },
  { id: "sharing-and-marketplace", label: "Sharing and the marketplace" },
  { id: "acceptable-use", label: "Acceptable use" },
  { id: "marketplace", label: "Marketplace" },
  { id: "what-you-keep", label: "What you keep" },
  { id: "no-warranty", label: "No warranty" },
  { id: "security-disclosure", label: "Security disclosure" },
  { id: "changes", label: "Changes" },
] as const;

export default function TermsPage() {
  return (
    <PublicPage
      title="Terms of use"
      lede="What Loki promises, what it does not, and what is expected from you."
      facts="Last updated 24 December 2026"
      contents={CONTENTS}
    >
      <section id="honest-framing">
        <h2>Honest framing</h2>
        <p>
          Loki is a pre-incorporation product run by Cato. It is provided as-is and is under active
          development. These terms exist so the relationship is clear; they will be replaced with a
          proper agreement when a registered company offers the product.
        </p>
      </section>

      <section id="your-account">
        <h2>Your account</h2>
        <p>
          You sign in with OrangeCat, Google, GitHub, a passkey, a Lightning wallet, or an email
          address and password. By signing in you confirm that the account is yours. Don&apos;t
          share your sign-in or your agent tokens: anyone with a valid token can start agents on the
          computer it is installed on.
        </p>
      </section>

      <section id="plans-and-paying">
        <h2>Plans and paying</h2>
        <p>
          Loki is free to use within the limits of the Free plan. A paid plan is a pass for 30 days,
          paid in Bitcoin on OrangeCat at the price shown before you pay. It starts when the payment
          arrives, does not renew by itself, and never costs more than you paid. What each plan
          includes is on the{" "}
          <Link href="/pricing" className="ui-public-link">
            pricing page
          </Link>
          . If you paid and the plan is not on, write to us and we put it right.
        </p>
      </section>

      <section id="sharing-and-marketplace">
        <h2>Sharing and the marketplace</h2>
        <p>
          You can let another person use your computer, or use theirs. It is an agreement between
          the two of you. Loki brings you together and runs the work apart from the owner&apos;s
          files, but does not check people, hold money or guarantee either side. The owner of a
          computer can see the work that runs on it, so never send passwords or private data. Offer
          only a computer that is yours to offer.
        </p>
      </section>

      <section id="acceptable-use">
        <h2>Acceptable use</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            Use Loki to coordinate AI agents on your own projects, your employer&apos;s projects (if
            authorized), and other work you have the right to operate on.
          </li>
          <li>
            Don&apos;t use Loki to launch agents against systems you don&apos;t have permission to
            modify. This is a control plane, not an attack platform.
          </li>
          <li>
            Don&apos;t abuse the platform by automating it for purposes that break the terms of the
            AI companies your agents call (Anthropic, xAI, etc.). Their terms apply to your use of
            their models through Loki.
          </li>
          <li>
            Don&apos;t attempt to compromise other users&apos; data or infrastructure. The project
            is open about its boundaries; report vulnerabilities (see Security below) rather than
            exploit them.
          </li>
        </ul>
      </section>

      <section id="marketplace">
        <h2>Marketplace</h2>
        <p>
          Offering a computer to others, or using someone else&apos;s, has its own{" "}
          <a href="/terms/marketplace" className="ui-public-link">
            marketplace rules
          </a>
          .
        </p>
      </section>

      <section id="what-you-keep">
        <h2>What you keep</h2>
        <p>
          You own your data: projects, prompts, agent outputs, dashboards, everything you create. We
          hold it on your behalf so the product can function. You can export or delete it at any
          time (see{" "}
          <Link href="/privacy" className="ui-public-link">
            Privacy
          </Link>
          ).
        </p>
        <p>
          The Loki source code is published under the license shown at{" "}
          <Link href="/license" className="ui-public-link">
            /license
          </Link>
          .
        </p>
      </section>

      <section id="no-warranty">
        <h2>No warranty</h2>
        <p>
          The service is provided &ldquo;as is&rdquo; without warranty of any kind, express or
          implied. The maintainer is not liable for damages arising from use of the service,
          including but not limited to lost data, lost time, incorrect agent output, or interactions
          with third-party AI companies. Use it because it&apos;s useful, not because someone
          promised you a service level.
        </p>
        <p>
          Agents call outside AI companies. With your own sign-in or key, that company bills you and
          Loki is not responsible for its charges: set your own limits there. Loki&apos;s own chat
          and the builds in your plan run on Loki&apos;s access.
        </p>
      </section>

      <section id="security-disclosure">
        <h2>Security disclosure</h2>
        <p>
          If you find a security issue, please <strong>do not file a public GitHub issue.</strong>{" "}
          Write to{" "}
          <a href={`mailto:${INVESTOR_DETAILS.contact}`} className="ui-public-link">
            {INVESTOR_DETAILS.contact}
          </a>{" "}
          with &ldquo;Loki security&rdquo; in the subject. We&apos;ll acknowledge within 72 hours.
        </p>
      </section>

      <section id="changes">
        <h2>Changes</h2>
        <p>
          These terms may be updated; the &ldquo;last updated&rdquo; date at the top reflects the
          current version. Material changes will be announced in the changelog and, where we have
          your email, by email.
        </p>
      </section>
    </PublicPage>
  );
}
