import { signupsOpen } from "@/lib/auth/signup-gate";
import { startAction } from "@/lib/public-story";
import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";

export const metadata = {
  title: "Quickstart",
  description:
    "Create an account, choose where your agents run, and turn an idea into a repository and a site.",
};

/** The steps, with the device each one actually needs. The homepage sends
 *  phone visitors here ("See how it works"), and two of these steps are
 *  computer work — so the list says it first, not something you infer after
 *  reading them. The note under the list reads its
 *  step numbers from this table, so they cannot drift apart again (it once said
 *  "Steps 3–5" while only 3–4 were marked). */
const STEPS = [
  { n: 1, id: "sign-in", label: "Create your account", desktop: false },
  { n: 2, id: "decide", label: "Choose where agents run", desktop: false },
  { n: 3, id: "install-runner", label: "Install Loki Desktop", desktop: true },
  { n: 4, id: "agent-cli", label: "Install an agent", desktop: true },
  { n: 5, id: "idea", label: "Start from an idea", desktop: false },
  { n: 6, id: "dispatch", label: "Give an existing project work", desktop: false },
  { n: 7, id: "watch", label: "Watch from anywhere", desktop: false },
] as const;

/** The sections, for the list beside the text. */
const CONTENTS = [
  { id: "sign-in", label: "Create your account" },
  { id: "decide", label: "Choose where agents run" },
  { id: "install-runner", label: "Install Loki Desktop" },
  { id: "agent-cli", label: "Install an agent" },
  { id: "idea", label: "Start from an idea" },
  { id: "dispatch", label: "Give an existing project work" },
  { id: "watch", label: "Watch from anywhere" },
  { id: "need-help", label: "Need help?" },
] as const;

export default function QuickstartPage() {
  const paused = !signupsOpen();
  const start = startAction(!paused);
  const needsComputer = STEPS.filter((s) => s.desktop);
  const first = needsComputer[0]?.n;
  const last = needsComputer[needsComputer.length - 1]?.n;
  const computerSteps = first === last ? `${first}` : `${first}–${last}`;

  return (
    <PublicPage
      title="Quickstart"
      back={<Link href="/docs">Docs</Link>}
      lede="Create an account, choose where your agents run, and turn an idea into a repository and a site."
      contents={CONTENTS}
      foldContents={false}
    >
      {/* In the order they are done, each saying where it can be done: two
          lists by device read 1, 2, 5, 6, 7, 3, 4 on a phone (R134-13.20). */}
      <nav className="ui-public-steps" aria-label="The steps">
        <ol className="ui-public-steps-list">
          {STEPS.map((step) => (
            <li key={step.id}>
              <a href={`#${step.id}`} className="ui-public-steps-link">
                <span className="ui-public-steps-num">{step.n}</span>
                <span className="min-w-0 flex-1">{step.label}</span>
                {step.desktop && <span className="ui-public-step-badge">Needs a computer</span>}
              </a>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-text-muted">
          Reading this on a phone? Steps {computerSteps} need a computer, and only if your agents
          will run on it. Everything else works from here.
        </p>
      </nav>

      <section id="sign-in">
        <h2>1. Create your account</h2>
        {/* One story (lib/public-story): with sign-ups paused this step
              cannot be done yet, and the page says so before describing it. */}
        {paused && (
          <p role="note">
            Sign-up is paused for now.{" "}
            <Link href={start.href} className="ui-public-link">
              {start.label}
            </Link>{" "}
            and we&apos;ll invite you when it reopens. This step is what you do then.
          </p>
        )}
        <p>
          Open{" "}
          <Link href="/sign-up" className="ui-public-link">
            Create an account
          </Link>{" "}
          and choose <strong>Create an account with OrangeCat</strong>. One OrangeCat account signs
          you in to OrangeCat, Loki and Solon. You can also continue with GitHub, Google or X, or
          set a password just for Loki. Then choose a name and say what you want built. A website
          needs nothing more: Loki writes it while you watch.
        </p>
      </section>

      <section id="decide">
        <h2>2. Choose where agents run</h2>
        <p>
          Loki itself runs in your browser. The agents that write the code need a computer that is
          switched on and signed in to them. You choose which one per project:
        </p>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Loki Cloud</strong>: Loki&apos;s own always-on server. Nothing to install. It is
            open to some accounts for now; if yours has it, you can skip steps {computerSteps}.
          </li>
          <li>
            <strong>A computer you own</strong>, through the{" "}
            <Link href="/download" className="ui-public-link">
              Loki Desktop
            </Link>{" "}
            app. You need it when your account does not have Loki Cloud, or when the work should use
            files, tools or sign-ins that are on your computer.
          </li>
        </ul>
        <p>
          If a project&apos;s computer is offline, its work waits in a queue you can see. Loki never
          moves work to another machine on its own.
        </p>
      </section>

      <section id="install-runner">
        <h2>
          3. Install Loki Desktop
          <span className="ui-public-step-badge">Needs a computer</span>
        </h2>
        <ol className="list-decimal pl-6 space-y-3">
          <li>
            Open{" "}
            <Link href="/download" className="ui-public-link">
              Download Loki Desktop
            </Link>
            . It detects your system and shows the current install steps, including any security
            prompt you will see on first launch. There are builds for Linux, Windows and Apple
            Silicon Macs.
          </li>
          <li>
            Open Loki Desktop and press <em>Continue in your browser</em>. Your browser asks whether
            this computer is yours. Say yes, and it is ready. Do the same on every computer you want
            to use.
          </li>
          <li>
            A Linux server needs no app. Press <em>Add a computer</em> on the Compute page, run the
            command it shows on the server, and type the code the server answers with.
          </li>
        </ol>
      </section>

      <section id="agent-cli">
        <h2>
          4. Install an agent
          <span className="ui-public-step-badge">Needs a computer</span>
        </h2>
        <p>
          Loki Desktop does not include the agents themselves. Install one and sign in to it on this
          computer, following that AI tool&apos;s own instructions. Loki works with Claude Code,
          Codex, Cursor, Antigravity and Grok. One is enough to start.
        </p>
        <p>
          Terminal shows which agents each computer can use, because that can differ from one to the
          next.
        </p>
      </section>

      <section id="idea">
        <h2>5. Start from an idea</h2>
        <p>This is the shortest way from a sentence to a working project.</p>
        <ol className="list-decimal pl-6 space-y-3">
          <li>
            <strong>Describe it.</strong> On Projects, press <em>New project</em>, give it a name
            and say in a sentence or two what it is for. Loki can fill in the rest of the profile
            from what you wrote.
          </li>
          <li>
            <strong>Answer a few questions, or don&apos;t.</strong> Loki may ask up to five short
            questions about what your description left open. Every one can be skipped, and you can
            skip straight to the build.
          </li>
          <li>
            <strong>Press Make it happen.</strong> Loki runs four steps in order and shows each one
            as it goes: filling the profile, planning the milestones, making a place for the code,
            and putting an agent on it. It keeps going if you lock your phone or leave the page.
          </li>
          <li>
            <strong>Loki keeps the code.</strong> You need no account anywhere else: the code lives
            in a repository Loki holds for you, on GitHub, for free. It is yours: once you have seen
            the site, Project settings offers to move it to your own GitHub, and from then on you
            manage it there. You choose a starter: Next.js, Python with FastAPI, Hono on Cloudflare
            Workers, plain HTML, or empty.
          </li>
          <li>
            <strong>Your site goes up.</strong> For the Next.js and empty starters, Loki can put the
            site at <code>&lt;name&gt;.orangecat.ch</code> and update it after every change. When it
            cannot set that up for your account, it tells you and gives you the one command that
            does. It never claims a site that is not there. Sites from the other starters are hosted
            wherever you choose.
          </li>
        </ol>
        <p>
          Already have a website you want changed? Start from{" "}
          <Link href="/change" className="ui-public-link">
            Change a website
          </Link>{" "}
          instead: paste its address and say in plain words what should change.
        </p>
      </section>

      <section id="dispatch">
        <h2>6. Give an existing project work</h2>
        <p>
          For a project that already has a repository, set <strong>Runs on</strong> in the
          project&apos;s settings: Loki Cloud if your account has it, or your own computer. Then
          open the project, write what you want done, and send it. If that computer is offline, the
          request waits in the queue until it is back.
        </p>
        <p>
          To work in a session yourself, open the Terminal and choose Loki Cloud or your computer,
          which is listed by its name. That choice does not change where the project&apos;s own work
          runs.
        </p>
      </section>

      <section id="watch">
        <h2>7. Watch from anywhere</h2>
        <p>
          Loki works the same on your phone while an agent runs. On a project, press{" "}
          <em>Watch it work</em> to follow the run as a readable thread: what the agent was asked,
          the steps it takes, and what it hands back. Projects shows where every project stands, and
          Terminal shows the live session if you want to step in.
        </p>
      </section>

      <section id="need-help">
        <h2>Need help?</h2>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <Link href="/support" className="ui-public-link">
              Get help
            </Link>
            : bugs, feature requests, or questions.
          </li>
          <li>
            <Link href="/roadmap" className="ui-public-link">
              Roadmap
            </Link>
            : what&apos;s shipping next.
          </li>
          <li>
            <Link href="/whitepaper" className="ui-public-link">
              Whitepaper
            </Link>
            : how Loki works underneath, in more depth.
          </li>
        </ul>
      </section>
    </PublicPage>
  );
}
