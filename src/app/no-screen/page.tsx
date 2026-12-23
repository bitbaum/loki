import Link from "next/link";
import { PublicPage } from "@/components/public/PublicPage";
import { NoScreenDemo } from "@/components/public/NoScreenDemo";
import { FinalCta } from "@/components/public/FinalCta";
import {
  NO_SCREEN_APP_PATH,
  NO_SCREEN_COMMANDS,
  NO_SCREEN_ESSAY_PATH,
  NO_SCREEN_PAGE,
} from "@/config/no-screen";

export const metadata = {
  title: "No-screen mode",
  description: NO_SCREEN_PAGE.lede,
};

const WHO_LABEL = { you: "You", loki: "Loki", later: "Later, unasked" } as const;

const CONTENTS = [
  { id: "sample", label: "What it sounds like" },
  { id: "how", label: "How it works" },
  { id: "unasked", label: "What you hear without asking" },
  { id: "listening", label: "Why it is pleasant to listen to" },
  { id: "commands", label: "What you can say" },
  { id: "limits", label: "What it is not, yet" },
] as const;

/**
 * /no-screen — the public page for the mode. The sample exchange is the
 * briefing composer's own sentences (lib/voice/briefing), so what the page
 * promises is what the headphones say.
 */
export default function NoScreenPage() {
  return (
    <PublicPage
      title={NO_SCREEN_PAGE.title}
      lede={NO_SCREEN_PAGE.lede}
      actions={
        <>
          <Link href={NO_SCREEN_APP_PATH} className="ui-public-cta">
            {NO_SCREEN_PAGE.cta}
          </Link>
          <Link href={NO_SCREEN_ESSAY_PATH} className="ui-public-cta-ghost">
            {NO_SCREEN_PAGE.essayCta}
          </Link>
          <p className="ui-public-meta w-full">{NO_SCREEN_PAGE.ctaNote}</p>
        </>
      }
      contents={CONTENTS}
      after={<FinalCta />}
    >
      <section id="sample">
        <h2>What it sounds like</h2>
        <NoScreenDemo />
        <div className="ui-public-ear">
          {NO_SCREEN_PAGE.sample.map((turn, i) => (
            <div key={i} className={`ui-public-ear-turn ui-public-ear-turn-${turn.who}`}>
              <span className="ui-public-ear-who">{WHO_LABEL[turn.who]}</span>
              <p className="ui-public-ear-line">{turn.line}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how">
        <h2>How it works</h2>
        <ol className="ui-pp-points" data-wide>
          {NO_SCREEN_PAGE.steps.map((step) => (
            <li key={step.title}>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
          <li>
            <h3>{NO_SCREEN_PAGE.button.title}</h3>
            <p>{NO_SCREEN_PAGE.button.body}</p>
          </li>
        </ol>
      </section>

      <section id="unasked">
        <h2>What you hear without asking</h2>
        <ul className="list-disc space-y-2 pl-6">
          {NO_SCREEN_PAGE.hears.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section id="listening">
        <h2>Why it is pleasant to listen to</h2>
        <p>
          A voice is a slow channel, and an AI voice that talks too much is the fastest way to make
          someone take the headphones out. Every part of this is built to be left on for an hour.
        </p>
        <ul className="ui-pp-points" data-wide>
          {NO_SCREEN_PAGE.listen.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="commands">
        <h2>What you can say</h2>
        <ul className="ui-pp-points" data-wide>
          {NO_SCREEN_COMMANDS.map((c) => (
            <li key={c.kind}>
              <h3>&ldquo;{c.say[0]}&rdquo;</h3>
              <p>{c.does}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="limits">
        <h2>What it is not, yet</h2>
        <ul className="ui-pp-points" data-wide>
          {NO_SCREEN_PAGE.limits.map((limit) => (
            <li key={limit.title}>
              <h3>{limit.title}</h3>
              <p>{limit.body}</p>
            </li>
          ))}
        </ul>
        <p>
          How it is built, and where it fails:{" "}
          <Link href={NO_SCREEN_ESSAY_PATH} className="ui-public-link">
            the essay
          </Link>
          .
        </p>
      </section>
    </PublicPage>
  );
}
