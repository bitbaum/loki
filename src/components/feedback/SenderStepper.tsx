import { cn } from "@/lib/utils";
import {
  FEEDBACK_STEPS,
  stageWords,
  stepIndex,
  type FeedbackLang,
  type FeedbackStage,
} from "@/config/feedback-status";

/**
 * Received → Approved → Building → Ready to see → Live, in the sender's
 * language. A declined report shows its own line instead of steps; a delayed
 * one keeps the step it was on and says so. Words come from one place
 * (config/feedback-status.ts).
 */
export function SenderStepper({
  stage,
  lang,
  previous,
}: {
  stage: FeedbackStage;
  lang: FeedbackLang;
  /** For `delayed`: the step it stopped at. */
  previous?: FeedbackStage;
}) {
  if (stage === "declined") return null;
  const at = stepIndex(stage === "delayed" ? (previous ?? "building") : stage);
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" aria-label="Progress">
      {FEEDBACK_STEPS.map((step, i) => (
        <li
          key={step}
          aria-current={i === at ? "step" : undefined}
          className={cn(
            "flex items-center gap-1",
            i < at && "text-text-secondary",
            i === at &&
              (stage === "delayed" ? "text-status-warning" : "font-medium text-text-primary"),
            i > at && "text-text-muted",
          )}
        >
          <span aria-hidden="true">
            {i < at || (i === at && stage === "live") ? "●" : i === at ? "◉" : "○"}
          </span>
          {stageWords(step, lang).title}
        </li>
      ))}
    </ol>
  );
}
