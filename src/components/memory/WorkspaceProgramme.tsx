import Link from "next/link";
import { ArrowUpRight, BookOpen, Target, Check } from "lucide-react";
import type { KnowledgeMap } from "@/lib/knowledge-map/model";

export function WorkspaceReading() {
  return (
    <nav className="ui-memory-reading" aria-label="Why and roadmap">
      <Link href="/thoughts/a-connected-workspace-that-earns-its-place">
        <BookOpen aria-hidden />
        <span>
          <strong>Why we’re building this</strong>
          <small>The research, the decisions, and why Loki</small>
        </span>
        <ArrowUpRight aria-hidden />
      </Link>
      <Link href="/roadmap#now">
        <Target aria-hidden />
        <span>
          <strong>What happens next</strong>
          <small>The current roadmap and acceptance criteria</small>
        </span>
        <ArrowUpRight aria-hidden />
      </Link>
    </nav>
  );
}

export function WorkspacePlan({ programme }: { programme: KnowledgeMap["programme"] }) {
  return (
    <section className="ui-memory-plan" aria-label="Workspace roadmap">
      <div>
        <p className="ui-memory-kicker">The plan behind the workspace</p>
        <h3>Context and trustworthy execution.</h3>
        <p>
          A useful map connects to real work. Verification must establish whether that work
          succeeded.
        </p>
        <Link href="/thoughts/proof-before-autonomy" className="ui-btn-ghost">
          How we verify work <ArrowUpRight aria-hidden />
        </Link>
      </div>
      <div>
        {programme?.tracks.map((track) => (
          <details key={track.title}>
            <summary>
              {track.title}
              <span>
                {track.steps.filter((step) => step.done).length}/{track.steps.length} steps recorded
                complete
              </span>
            </summary>
            <ol>
              {track.steps.map((step) => (
                <li key={step.title}>
                  <span aria-label={step.done ? "Recorded complete" : "Planned"}>
                    {step.done ? <Check aria-hidden /> : <span className="ui-memory-step-dot" />}
                  </span>
                  <span>{step.title}</span>
                </li>
              ))}
            </ol>
          </details>
        ))}
        <Link href="/roadmap#now" className="ui-btn-secondary">
          Open the roadmap <ArrowUpRight aria-hidden />
        </Link>
      </div>
    </section>
  );
}
