/**
 * The one POST to Loki's feedback ingest. The panel's Send and Watch's
 * automatic fix both file through it, so the clamps and the error reading
 * exist once.
 *
 * Every field is clamped to the server's own cap (api/feedback/route.ts
 * FeedbackBody — scripts/test/widget-server-caps-mirror.ts compares them). The
 * ingest rejects the WHOLE submission with a bare "Invalid submission" naming
 * no field, so one character over a cap silently loses someone's report.
 */
import type { FeedbackCapture } from "./feedback-capture";
import type { SelectedEl } from "./picker";
import type { ReportMoment } from "./moments-contract";

export type ReportFields = {
  token: string;
  suggestion: string;
  /** Explicitly save a review note without starting development. */
  intent?: "note" | "fix";
  capture?: FeedbackCapture;
  contact?: string;
  /** When the person started this note (ms); the page load when unknown. */
  openedAt?: number;
  scope: "element" | "page" | "site";
  screenshots?: string[];
  selectedElements?: SelectedEl[];
  ownerPass?: string;
  /** A project member's pass (member-pass.ts): the note is theirs. */
  memberPass?: string;
  /** Watch's remark signature, when the note IS a finding's fix (owner only). */
  noticeKey?: string;
  /** What was seen while each thing was said — clamped by moments-contract. */
  moments?: ReportMoment[];
};

export type ReportAnswer = {
  claimUrl?: string;
  owner?: boolean;
  building?: boolean;
  buildNote?: string;
  savedOnly?: boolean;
  /** The owner's build, in Loki ("Watch the fix") — the receipt links to it. */
  followUrl?: string;
  /** Filed as a project member's own (their pass was honoured). */
  member?: boolean;
  /** What happened to a member's note, in Loki's words. */
  say?: string;
};

/** When this page loaded the widget: the form cannot have been read faster than this. */
const LOADED_AT = Date.now();
/** The hidden field's value: a person never fills it (lib/feedback/spam-guard.ts). */
let honeypot = "";
function setHoneypot(v: string) {
  honeypot = v.slice(0, 200);
}

/** The honeypot input: out of sight and out of the tab order, so only a bot fills it. */
export function makeHoneypot(): HTMLInputElement {
  const trap = document.createElement("input");
  trap.type = "text";
  trap.name = "website";
  trap.tabIndex = -1;
  trap.autocomplete = "off";
  trap.setAttribute("aria-hidden", "true");
  trap.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px;opacity:0;";
  trap.addEventListener("input", () => setHoneypot(trap.value));
  return trap;
}

/** File a report about the page the person is on. Throws the server's own
 *  words when it refuses, so the panel can show them. */
export async function sendReport(apiBase: string, fields: ReportFields): Promise<ReportAnswer> {
  const { capture, ...report } = fields;
  const res = await fetch(`${apiBase}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...report,
      context: capture?.diagnostics,
      contact: fields.contact?.trim().slice(0, 200) || undefined,
      website: honeypot || undefined,
      elapsedMs: Math.max(0, Date.now() - (fields.openedAt ?? LOADED_AT)),
      page: capture?.page ?? location.pathname.slice(0, 300),
      url: capture?.url ?? location.href.slice(0, 1000),
      pageTitle: (capture?.title ?? document.title.slice(0, 300)) || undefined,
      screenshots: fields.screenshots?.length ? fields.screenshots : undefined,
      selectedElements: capture
        ? capture.selected.length
          ? capture.selected
          : undefined
        : fields.selectedElements?.length
          ? fields.selectedElements
          : undefined,
      noticeKey: fields.noticeKey ? fields.noticeKey.slice(0, 300) : undefined,
      moments: fields.moments?.length ? fields.moments : undefined,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as ReportAnswer;
}
