import { ChevronDown } from "lucide-react";

/** A part of a long page that stays closed until it is wanted: what it is and,
 *  on the right, how much is in it. Native <details>, so no script. */
export function Fold({
  title,
  note,
  open = false,
  children,
}: {
  title: string;
  /** What is inside, in a few words ("2 of 4 answered"). */
  note?: string | null;
  open?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="ui-disclosure" open={open}>
      <summary className="ui-disclosure-summary min-h-11">
        <span className="min-w-0 flex-1 font-medium text-text-primary">{title}</span>
        {note && <span className="shrink-0 text-xs text-text-tertiary">{note}</span>}
        <ChevronDown className="ui-disclosure-chevron" aria-hidden="true" />
      </summary>
      <div className="ui-disclosure-body">{children}</div>
    </details>
  );
}
