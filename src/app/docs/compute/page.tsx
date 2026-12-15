import Link from "next/link";
import { PublicSurface } from "@/components/public/PublicSurface";
import { PublicHeaderActions } from "@/components/public/PublicHeaderActions";
import { COMPUTE_EXPLAINED } from "@/config/compute-explained";

export const metadata = {
  title: "Compute, in plain words",
  description:
    "What a machine, an AI tool, a model, Loki Cloud and the rest mean, each in one sentence, with more if you want it.",
};

/**
 * The page the Compute screens link to when a word needs explaining. Every
 * entry is one sentence; the rest opens in place, so the page reads in a
 * minute and still answers the second question.
 */
export default function ComputeExplainedPage() {
  return (
    <PublicSurface right={<PublicHeaderActions />}>
      <main className="ui-public-prose mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-16">
        <h1 className="ui-public-title mb-2">Compute, in plain words</h1>
        <p className="ui-public-meta mb-6 sm:mb-8">
          Every word on Loki&apos;s Compute page, in one sentence each. Open one to read more.
        </p>
        {COMPUTE_EXPLAINED.map((group) => (
          <section key={group.id} aria-labelledby={group.id} className="mb-8">
            <h2 id={group.id}>{group.title}</h2>
            <div className="flex flex-col gap-2">
              {group.entries.map((e) => (
                <details key={e.id} id={e.id} className="ui-card-shell p-4">
                  <summary className="cursor-pointer">
                    <strong>{e.term}.</strong> {e.short}
                  </summary>
                  {e.more.map((line) => (
                    <p key={line} className="mt-2">
                      {line}
                    </p>
                  ))}
                </details>
              ))}
            </div>
          </section>
        ))}
        <p>
          <Link href="/docs">All guides</Link>
        </p>
      </main>
    </PublicSurface>
  );
}
