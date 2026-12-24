import { WALK_COPY } from "@/config/walkthrough";
import { isExample } from "@/lib/walkthrough/figures";
import type { Block, Leaf, Screen, Tone } from "@/lib/walkthrough/model";

/**
 * A mock-up drawn from data, in the product's own tokens, so a proposed
 * screen looks like the product it proposes. `wide` draws the same blocks in
 * a browser-shaped frame for the desktop view.
 */
const TONE: Record<Tone, string> = {
  good: "text-status-positive",
  warn: "text-status-warning",
  bad: "text-status-negative",
  muted: "text-text-tertiary",
};

function LeafView({ b }: { b: Leaf }) {
  // R953: a number nobody measured says so where it stands.
  const example = isExample(b) ? (
    <span className="text-text-tertiary ms-1 text-xs font-normal tracking-normal" data-example>
      {WALK_COPY.plan.numbers.example}
    </span>
  ) : null;
  switch (b.kind) {
    case "title":
      return (
        <p className="text-text-primary text-base font-semibold tracking-tight">
          {b.text}
          {example}
        </p>
      );
    case "big":
      return (
        <p className="text-text-primary text-xl leading-tight font-semibold tracking-tight">
          {b.text}
          {example}
        </p>
      );
    case "text":
      return (
        <p className={`text-xs leading-snug ${b.tone ? TONE[b.tone] : "text-text-secondary"}`}>
          {b.text}
          {example}
        </p>
      );
    case "code":
      return (
        <p className="text-text-primary text-base font-semibold tracking-[0.14em] tabular-nums">
          {b.text}
          {example}
        </p>
      );
    case "tabs":
      return (
        <div className="border-border bg-card grid auto-cols-fr grid-flow-col gap-1 rounded-lg border p-1">
          {b.items.map((it, i) => (
            <span
              key={it}
              className={`rounded-md px-1 py-1.5 text-center text-xs font-medium ${
                i === b.active ? "bg-muted text-text-primary" : "text-text-tertiary"
              }`}
            >
              {it}
            </span>
          ))}
          {example}
        </div>
      );
    case "row":
      return (
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-primary min-w-0 text-sm font-medium">{b.label}</span>
          <span className="flex shrink-0 items-center gap-2">
            {b.value && (
              <span className={`text-xs ${b.tone ? TONE[b.tone] : "text-text-secondary"}`}>
                {b.value}
              </span>
            )}
            {example}
            {b.action && (
              <span className="border-border bg-muted text-text-primary rounded-md border px-2.5 py-1 text-xs font-medium">
                {b.action}
              </span>
            )}
          </span>
        </div>
      );
    case "button": {
      const style =
        b.style === "accent"
          ? "bg-primary text-primary-foreground border-primary"
          : b.style === "plain"
            ? "bg-muted text-text-primary border-border"
            : "bg-primary text-primary-foreground border-primary";
      return (
        <span className={`self-start rounded-md border px-3 py-1.5 text-xs font-medium ${style}`}>
          {b.label}
          {example}
        </span>
      );
    }
    case "choice":
      return (
        <div
          className={`flex flex-col gap-0.5 rounded-lg border px-2.5 py-2 ${
            b.selected ? "border-foreground" : "border-border"
          }`}
        >
          <span className="text-text-primary text-sm font-medium">
            {b.label}
            {example}
          </span>
          {b.detail && <span className="text-text-secondary text-xs">{b.detail}</span>}
        </div>
      );
    case "switch":
      return (
        <div className="flex items-center justify-between gap-2">
          <span className="text-text-primary min-w-0 text-sm font-medium">
            {b.label}
            {example}
          </span>
          <span
            className={`relative h-5 w-9 shrink-0 rounded-full ${b.on ? "bg-foreground" : "bg-border"}`}
          >
            <span
              className={`bg-background absolute top-0.5 h-4 w-4 rounded-full ${
                b.on ? "start-[18px]" : "start-0.5"
              }`}
            />
          </span>
        </div>
      );
  }
}

function BlockView({ b }: { b: Block }) {
  if (b.kind !== "card") return <LeafView b={b} />;
  return (
    <div
      className={`bg-card flex flex-col gap-1.5 rounded-xl border p-3 ${
        b.emphasis ? "border-foreground" : "border-border"
      }`}
    >
      {b.blocks.map((c, i) => (
        <LeafView key={i} b={c} />
      ))}
    </div>
  );
}

export function MockScreen({
  screen,
  wide = false,
  label,
  picked = null,
  onPick,
  pickLabel,
  changed,
  fill = false,
}: {
  /** Places that a change just touched: outlined in the status colour for a moment. */
  changed?: readonly number[];
  /** Take the width given instead of a phone's or a browser's. */
  fill?: boolean;
  screen: Screen;
  wide?: boolean;
  label: string;
  /** The part the person pointed at, by its place on the screen. */
  picked?: number | null;
  /** Given, every part can be pointed at: pressing it again lets go. */
  onPick?: (index: number | null) => void;
  pickLabel?: (index: number) => string;
}) {
  return (
    <figure
      aria-label={label}
      data-mock={wide ? "wide" : "phone"}
      className={`border-border bg-background flex w-full flex-col gap-2.5 border p-3 ${
        fill ? "rounded-2xl" : wide ? "max-w-xl rounded-xl" : "max-w-80 rounded-3xl"
      }`}
    >
      {wide && (
        <div className="flex gap-1" aria-hidden="true">
          <span className="bg-border h-2 w-2 rounded-full" />
          <span className="bg-border h-2 w-2 rounded-full" />
          <span className="bg-border h-2 w-2 rounded-full" />
        </div>
      )}
      {screen.blocks.map((b, i) =>
        onPick ? (
          <button
            key={i}
            type="button"
            data-mock-part={i}
            aria-pressed={picked === i}
            aria-label={pickLabel?.(i)}
            onClick={() => onPick(picked === i ? null : i)}
            data-changed={changed?.includes(i) ? "" : undefined}
            className={`flex flex-col rounded-xl text-start outline-2 outline-offset-2 transition-[outline-color] duration-500 ${
              picked === i
                ? "outline-foreground"
                : changed?.includes(i)
                  ? "outline-status-positive"
                  : "hover:outline-border outline-transparent"
            }`}
          >
            <BlockView b={b} />
          </button>
        ) : (
          <div
            key={i}
            data-changed={changed?.includes(i) ? "" : undefined}
            className={`flex flex-col rounded-xl outline-2 outline-offset-2 transition-[outline-color] duration-500 ${
              changed?.includes(i) ? "outline-status-positive" : "outline-transparent"
            }`}
          >
            <BlockView b={b} />
          </div>
        ),
      )}
    </figure>
  );
}
