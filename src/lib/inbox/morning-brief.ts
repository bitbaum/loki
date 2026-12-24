/**
 * The morning brief at the top of the Inbox (redesign PRD 6.3, item R8): up
 * to four lines, one sentence each, each opening the place where you act.
 *
 *   Overnight    what Loki finished while you were away
 *   Needs you    the top decision and how many more
 *   Being built  the sessions working now: project, AI tool, machine by name;
 *                or that nothing is, and when that was checked
 *   Machines     only a machine in trouble, with its reading and the time
 *
 * A line with nothing to say is left out; the brief never shows a line that
 * has no data. Pure: it is given the same status model and needs-you list the
 * rest of the app reads, and writes sentences.
 */
import type { Status } from "@/lib/status/model";
import { workLine } from "@/lib/status/work-line";

export type BriefLineId = "overnight" | "needs-you" | "being-built" | "machines";

export type BriefLine = {
  id: BriefLineId;
  /** The line's name, at its start. */
  label: string;
  /** The sentence. */
  text: string;
  /** A quieter second half ("Checked 08:55."), or null. */
  aside: string | null;
  /** Where the line opens, and that place's name. */
  href: string;
  where: string;
  /** bad: act on it; ok: something happened; quiet: nothing to do. */
  tone: "bad" | "ok" | "quiet";
};

export type OvernightFacts = {
  /** Runs that ended in the night's window. */
  succeeded: number;
  failed: number;
  /** Runs that ended some other way (stopped, partly done). */
  other: number;
};

export type MorningBriefInput = {
  /** Null when the runs could not be read: the line is left out. */
  overnight: OvernightFacts | null;
  /** The front door's list, most urgent first, and how many it stands for. */
  needsYou: { top: { label: string; href: string | null } | null; total: number } | null;
  /** Null when the status could not be read: both lines from it are left out. */
  status: Pick<Status, "machines" | "readAt"> | null;
  /** How a time of day is written for the reader. */
  clock: (ms: number) => string;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Disk 97% full, 6.7 GB free · read 08:55. Clean up." → the fact, and what follows it. */
function factAndRest(care: string): [string, string | null] {
  const text = care.replace(/[.\s]+$/, "");
  const cut = / · |[.;:] | — /.exec(text);
  if (!cut) return [text, null];
  const rest = text.slice(cut.index + cut[0].length);
  return [text.slice(0, cut.index), `${rest.charAt(0).toUpperCase()}${rest.slice(1)}.`];
}

export function morningBrief(input: MorningBriefInput): BriefLine[] {
  const lines: BriefLine[] = [];

  const o = input.overnight;
  if (o && o.succeeded + o.failed + o.other > 0) {
    const total = o.succeeded + o.failed + o.other;
    const parts = [
      o.succeeded > 0 ? `${o.succeeded} done` : null,
      o.failed > 0 ? `${o.failed} failed` : null,
      o.other > 0 ? `${o.other} stopped part-way` : null,
    ].filter(Boolean);
    lines.push({
      id: "overnight",
      label: "Overnight",
      text:
        o.failed === total
          ? `${total === 1 ? "The one run" : `All ${total} runs`} failed.`
          : o.succeeded === total
            ? `Loki finished ${count(total, "run", "runs")}.`
            : `Loki finished ${count(total, "run", "runs")}: ${parts.join(", ")}.`,
      aside: null,
      href: "/activity",
      where: "Activity",
      tone: o.failed > 0 ? "bad" : "ok",
    });
  }

  const n = input.needsYou;
  if (n && n.top && n.total > 0) {
    lines.push({
      id: "needs-you",
      label: "Needs you",
      text: `${n.top.label.replace(/[.\s]+$/, "")}.`,
      aside: n.total > 1 ? `Start there; ${n.total - 1} more below.` : "That is the only one.",
      href: n.top.href ?? "/inbox",
      where: "Open",
      tone: "bad",
    });
  }

  const s = input.status;
  if (s) {
    const work = workLine(s, input.clock);
    if (work.running.length === 0) {
      lines.push({
        id: "being-built",
        label: "Being built",
        text: work.text,
        aside: work.builderOffline ? null : `Checked ${input.clock(Date.parse(s.readAt))}.`,
        href: "/terminal",
        where: "Terminal",
        tone: "quiet",
      });
    } else {
      lines.push({
        id: "being-built",
        label: "Being built",
        text: work.text,
        aside: null,
        href: "/terminal",
        where: "Terminal",
        tone: "ok",
      });
    }

    const trouble = s.machines.find((m) => m.care.length > 0);
    if (trouble) {
      const [fact, rest] = factAndRest(trouble.care[0]!.text);
      lines.push({
        id: "machines",
        label: "Compute",
        text: `${trouble.name ?? "A machine"}: ${fact}.`,
        aside: rest,
        href: "/compute",
        where: "Compute",
        tone: trouble.care[0]!.level === "bad" ? "bad" : "quiet",
      });
    } else {
      // No machine needs care, but an AI tool on one is out (redesign PRD
      // 7.9, rule 4): said with the run's own words, so work is not sent to
      // a tool that will refuse it.
      const out = s.machines
        .flatMap((m) => (m.aiTools ?? []).map((tool) => ({ machine: m.name, tool })))
        .find(({ tool }) => tool.usage.state === "out");
      if (out && out.tool.usage.state === "out") {
        lines.push({
          id: "machines",
          label: "Compute",
          text: `${out.tool.name}${out.machine ? ` on ${out.machine}` : ""} is out for now.`,
          aside: out.tool.usage.note,
          href: "/compute",
          where: "Compute",
          tone: "quiet",
        });
      }
    }
  }

  return lines;
}

/** "Good morning", by the reader's own hour. */
export function briefGreeting(hour: number): string {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * The night the brief reports on: from 20:00 the evening before to 08:00 (or
 * to now, earlier in the morning), in the reader's zone. Given as the epoch
 * ms of both ends.
 */
export function overnightWindow(now: Date, timeZone: string): { from: number; to: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const sinceMidnight = (get("hour") * 3600 + get("minute") * 60 + get("second")) * 1000;
  const midnight = now.getTime() - sinceMidnight;
  // Before 20:00 the night is the one that ended this morning; from 20:00 on
  // it is the one that has just begun.
  const from =
    sinceMidnight >= 20 * 3_600_000 ? midnight + 20 * 3_600_000 : midnight - 4 * 3_600_000;
  const to = Math.min(now.getTime(), from + 12 * 3_600_000);
  return { from, to };
}
