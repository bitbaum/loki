import { SectionHeading } from "@/components/ui/section-heading";
import { plainWords } from "@/lib/project-display";
import { FixSignalButton } from "./ProjectActionButtons";
import { HEALTH_SIGNAL_CONFIG, type getHealthSignals } from "./project-badges";

/**
 * What is wrong with the project, above how its build is going: a plain
 * heading and one row per problem, the problem in a sentence and the button
 * that fixes it beside it (design reset rules 4, 8 and 9). Nothing wrong,
 * nothing drawn.
 */
export function ProjectNeedsFixing({
  signals,
  projectId,
  workspaceKey,
  readonly,
}: {
  signals: ReturnType<typeof getHealthSignals>;
  projectId: string;
  workspaceKey: string;
  readonly: boolean;
}) {
  if (signals.length === 0) return null;
  return (
    <section aria-labelledby="project-flags-title">
      <SectionHeading id="project-flags-title" title="Needs fixing" />
      <ul className="ui-project-flag-list">
        {signals.map((signal) => {
          const signalKey = HEALTH_SIGNAL_CONFIG.find((c) => c.kind === signal.kind)?.key;
          return (
            <li key={signal.kind} className="ui-project-flag">
              <div className="min-w-0 flex-1">
                <p className="ui-project-flag-title">
                  <span className="ui-dot ui-dot-negative" aria-hidden />
                  {signal.label}
                </p>
                <p className="ui-project-flag-text">{plainWords(signal.value)}</p>
              </div>
              {!readonly && signalKey && (
                <FixSignalButton
                  projectId={projectId}
                  workspaceKey={workspaceKey}
                  signalKey={signalKey}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
