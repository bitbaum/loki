import { PublicPage } from "@/components/public/PublicPage";

export const metadata = {
  title: "Terms",
  description: "What Loki promises, what it doesn't, and what's expected from you.",
};

/** The sections, for the list beside the text. */
const CONTENTS = [
  { id: "honest-framing", label: "Honest framing" },
  { id: "your-account", label: "Your account" },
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
      facts="Last updated 3 June 2026"
      contents={CONTENTS}
    >
      <section id="honest-framing">
        <h2>Honest framing</h2>
        <p>
          Loki is a pre-incorporation product run by Cato. It is provided as-is, free of charge,
          under active development. These terms exist so the relationship is clear; they will be
          replaced with a proper agreement when the product is offered as a paid service by an
          incorporated entity.
        </p>
      </section>

      <section id="your-account">
        <h2>Your account</h2>
        <p>
          You authenticate via GitHub OAuth. By signing in you confirm you are the owner of that
          GitHub account. Don&apos;t share your sign-in credentials or agent tokens: anyone with a
          valid token can dispatch agents on the machine the token is installed on.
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
          <a href="/privacy" className="ui-public-link">
            Privacy
          </a>
          ).
        </p>
        <p>
          The Loki source code is published under the license shown at{" "}
          <a href="/license" className="ui-public-link">
            /license
          </a>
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
          Agent dispatch invokes external AI companies using your API keys. Loki is not responsible
          for charges incurred against those keys. Set your own quotas with each AI company.
        </p>
      </section>

      <section id="security-disclosure">
        <h2>Security disclosure</h2>
        <p>
          If you find a security issue, please <strong>do not file a public GitHub issue.</strong>{" "}
          Reach Cato via the email address on the GitHub profile with &ldquo;Loki security&rdquo; in
          the subject. We&apos;ll acknowledge within 72 hours.
        </p>
      </section>

      <section id="changes">
        <h2>Changes</h2>
        <p>
          These terms may be updated; the &ldquo;last updated&rdquo; date at the top reflects the
          current version. Material changes will be announced via the release notes feed and, where
          we have your email, by email.
        </p>
      </section>
    </PublicPage>
  );
}
