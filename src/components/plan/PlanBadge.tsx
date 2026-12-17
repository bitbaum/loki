/**
 * Which plan this person is on, and one way up.
 *
 * SELF-CONTAINED ON PURPOSE. This file imports nothing from the app, so it can
 * be lifted into `@bitbaum/accountkit` beside Heidi's copy: the props are the
 * same, and only the class names are this product's. Everything it shows
 * arrives as props (`lib/plan-badge.ts` decides what the plan is called).
 *
 * No hooks and no client state: it renders the same on the server and inside a
 * client component.
 *
 * ONE PRIMARY CONTROL. Upgrade is the filled button and the plan's name is an
 * outline. `upgradeHref: null` means the highest plan: the link is not
 * rendered at all, because a button that cannot be pressed is still a thing
 * to read.
 *
 * `compact` is the top bar's form: the name and the link on one line, no
 * caption and no second line, so the bar keeps its height.
 */

export type PlanBadgeStatus = "free" | "active" | "expires-soon" | "own-key";

export type PlanBadgeProps = {
  planName: string;
  status: PlanBadgeStatus;
  upgradeHref: string | null;
  upgradeLabel: string;
  detail?: string | null;
  caption?: string | null;
  layout?: "row" | "stack";
  compact?: boolean;
};

export function PlanBadge({
  planName,
  status,
  upgradeHref,
  upgradeLabel,
  detail,
  caption,
  layout = "row",
  compact = false,
}: PlanBadgeProps) {
  if (compact) {
    return (
      <span className="ui-plan-badge ui-plan-badge-compact" data-plan-badge={status}>
        <span className="ui-plan-badge-name" data-plan-name="">
          {planName}
        </span>
        {upgradeHref && (
          <a href={upgradeHref} className="ui-plan-badge-up" data-plan-upgrade="">
            {upgradeLabel}
          </a>
        )}
      </span>
    );
  }
  return (
    <div className="ui-plan-badge" data-plan-badge={status} data-layout={layout}>
      {caption && <p className="ui-plan-badge-caption">{caption}</p>}
      <div className="ui-plan-badge-row">
        <span className="ui-plan-badge-name" data-plan-name="">
          {planName}
        </span>
        {upgradeHref && (
          <a href={upgradeHref} className="ui-plan-badge-up" data-plan-upgrade="">
            {upgradeLabel}
          </a>
        )}
      </div>
      {detail && (
        <p className="ui-plan-badge-detail" data-plan-detail="">
          {detail}
        </p>
      )}
    </div>
  );
}
