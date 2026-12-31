/**
 * A project's page on OrangeCat, held against what Loki says of the project.
 *
 * WHY THIS EXISTS
 * Loki could create an OrangeCat project once and then never looked at it
 * again, and a page made by hand over there could not be linked at all. On
 * 2026-12-31 three of the studio's own products had pages on OrangeCat and the
 * public map said `orangecat: null` for each. A page that is written once and
 * never compared goes out of date without anybody seeing it.
 *
 * So there are two sides and one comparison. Loki's side is the project's own
 * words: its public line, its Story, where it stands, where it is served and
 * where its source is. OrangeCat's side is what its public API answers for the
 * page. Where they differ, the owner is shown old next to new and decides.
 *
 * WHAT IT NEVER DOES
 * It writes no sentence of its own. Every word it proposes was written by the
 * owner (the line, the Story) or is the reviewed meaning of the stage they
 * chose. It never proposes to empty a field, and it sends nothing: sending is
 * the approved action's job (orangecat-profile-send.ts).
 *
 * Pure: no database, no network. scripts/test/orangecat-profile.ts holds it.
 */

import { weigh } from "@bitbaum/bip-kit/source";
import { ORANGECAT_PUBLIC_ORIGIN } from "@/config/orangecat";
import {
  ACTION_STATUS,
  PROJECT_STAGE_MEANING,
  resolveProjectStage,
} from "@/lib/constants/statuses";
import { PROJECT_ATTR, PUBLIC_IDENTITY_ATTRS } from "@/config/project-attrs";
import { publicText, publicUrl } from "@/lib/register/public-copy";

/** The fields of an OrangeCat page Loki keeps true. Each is one its PATCH takes. */
export const PROFILE_FIELDS = ["description", "work_status", "website_url", "source_url"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

/** Each field as the page names it to the owner. */
export const PROFILE_FIELD_LABEL: Record<ProfileField, string> = {
  description: "What it is",
  work_status: "Where it stands",
  website_url: "Website",
  source_url: "Source",
};

const PAGE_ATTRS: ReadonlySet<string> = new Set<string>([
  ...PUBLIC_IDENTITY_ATTRS,
  PROJECT_ATTR.STATUS,
]);

/** Whether saving this field of a project can make its OrangeCat page say something else. */
export function attrTouchesOrangeCatPage(key: string): boolean {
  return PAGE_ATTRS.has(key.trim().toLowerCase().replace(/\s+/g, "_"));
}

/** OrangeCat's own limits (its src/lib/validation/projects.ts): nothing is sent that it refuses. */
const ORANGECAT_DESCRIPTION_MAX = 2000;
const ORANGECAT_WORK_STATUS_MAX = 280;

const URL_FIELDS: ReadonlySet<ProfileField> = new Set<ProfileField>(["website_url", "source_url"]);

/** One side of the comparison: what a page says, field by field. Null = says nothing. */
export type ProfileSide = Record<ProfileField, string | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROJECT_PATH =
  /\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

const bareHost = (hostname: string) => hostname.toLowerCase().replace(/^www\./, "");

/**
 * The OrangeCat project an address names, or null.
 *
 * Only an address ON OrangeCat counts. A look-alike host with the same path
 * would otherwise be read as a page there, and the owner would be told that
 * Loki had checked something it never opened.
 */
export function orangeCatProjectIdFrom(
  pasted: string,
  origin: string = ORANGECAT_PUBLIC_ORIGIN,
): string | null {
  const input = pasted.trim();
  if (!input) return null;
  if (UUID.test(input)) return input.toLowerCase();
  const address = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  if (!URL.canParse(address) || !URL.canParse(origin)) return null;
  const url = new URL(address);
  if (bareHost(url.hostname) !== bareHost(new URL(origin).hostname)) return null;
  const id = PROJECT_PATH.exec(url.pathname)?.[1];
  return id ? id.toLowerCase() : null;
}

/** What Loki knows of a project that a public page may say. */
export type LokiProfileSource = {
  /** The one line under the name: the reviewed public line, else the owner's own headline. */
  line: string | null;
  problem: string | null;
  solution: string | null;
  mission: string | null;
  vision: string | null;
  /** The stage the owner chose, as stored ("production", "Development, payments pending"). */
  stage: string | null;
  /** Where it is served. */
  liveUrl: string | null;
  /** Its repository, and only when anyone may read it. */
  repoUrl: string | null;
  /** Its public page on Loki, when it has one. */
  lokiUrl: string | null;
};

const said = (text: string | null | undefined): string | null => publicText(text);

/** A text that fits OrangeCat's limit, cut at the end of a sentence and never inside a word. */
function within(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const sentence = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "));
  if (sentence > max / 2) return head.slice(0, sentence + 1);
  return head.replace(/\s+\S*$/, "").trimEnd();
}

/**
 * The description: the line, then the Story in the order a reader meets it
 * (what hurts, what was built, why, where it goes). Whole paragraphs, the
 * owner's own, with nothing put between them. One that does not fit is left
 * out whole, from the end: a description that stops inside a thought reads as
 * a broken page.
 */
function descriptionOf(source: LokiProfileSource): string | null {
  const parts: string[] = [];
  for (const raw of [source.line, source.problem, source.solution, source.mission, source.vision]) {
    const part = said(raw);
    if (part && !parts.some((have) => sameText(have, part))) parts.push(part);
  }
  if (parts.length === 0) return null;
  let out = within(parts[0]!, ORANGECAT_DESCRIPTION_MAX);
  for (const part of parts.slice(1)) {
    if (out.length + 2 + part.length > ORANGECAT_DESCRIPTION_MAX) break;
    out = `${out}\n\n${part}`;
  }
  return out;
}

/**
 * Where it stands, from the stage the owner chose: the meaning Loki shows
 * beside that stage in its own picker. A stage Loki cannot read says nothing,
 * and nothing is then proposed.
 */
function workStatusOf(source: LokiProfileSource): string | null {
  const stage = resolveProjectStage(source.stage);
  return stage ? within(PROJECT_STAGE_MEANING[stage], ORANGECAT_WORK_STATUS_MAX) : null;
}

/** What Loki says of the project, in the fields of an OrangeCat page. */
export function lokiProfileSide(source: LokiProfileSource): ProfileSide {
  return {
    description: descriptionOf(source),
    work_status: workStatusOf(source),
    website_url: publicUrl(source.liveUrl?.trim()),
    // The repository when anyone may read it, else the project's own page here.
    source_url: publicUrl(source.repoUrl?.trim()) ?? publicUrl(source.lokiUrl?.trim()),
  };
}

/** A page on OrangeCat, as its public API answers for it. */
export type OrangeCatProfile = {
  id: string;
  title: string | null;
  /** The actor it belongs to over there, when the answer says. */
  actorId: string | null;
  side: ProfileSide;
};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** OrangeCat's row for a project, read into the two things Loki needs of it. */
export function orangeCatProfileFrom(row: unknown): OrangeCatProfile | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const r = row as Record<string, unknown>;
  const id = text(r.id);
  if (!id || !UUID.test(id)) return null;
  return {
    id: id.toLowerCase(),
    title: text(r.title),
    actorId: text(r.actor_id),
    side: {
      description: text(r.description),
      work_status: text(r.work_status),
      website_url: text(r.website_url),
      source_url: text(r.source_url),
    },
  };
}

/**
 * Whose page it is, as far as Loki can tell.
 *
 * `yours`: OrangeCat names the actor it belongs to, and it is the one this
 * account signs in to OrangeCat as. `other`: it names a different one.
 * `unknown`: one of the two is missing, and the page must say that Loki did
 * not check rather than show a tick it has not earned.
 */
export type ProfileOwnership = "yours" | "other" | "unknown";

export function profileOwnership(
  profile: Pick<OrangeCatProfile, "actorId">,
  subject: string | null | undefined,
): ProfileOwnership {
  const mine = subject?.trim().toLowerCase();
  const theirs = profile.actorId?.trim().toLowerCase();
  if (!mine || !theirs) return "unknown";
  return mine === theirs ? "yours" : "other";
}

const squeezed = (value: string) => value.replace(/\s+/g, " ").trim();

function sameText(a: string | null, b: string | null): boolean {
  return squeezed(a ?? "") === squeezed(b ?? "");
}

/** An address as it is compared: a closing slash, ".git" and the host's case say nothing. */
function addressKey(value: string | null): string {
  const raw = (value ?? "").trim();
  if (!raw || !URL.canParse(raw)) return raw.toLowerCase();
  const url = new URL(raw);
  const path = url.pathname.replace(/\.git$/i, "").replace(/\/+$/, "");
  return `${url.protocol}//${url.host.toLowerCase()}${path}${url.search}`;
}

/** Whether two values of one field say the same thing. */
export function sameFieldValue(field: ProfileField, a: string | null, b: string | null): boolean {
  return URL_FIELDS.has(field) ? addressKey(a) === addressKey(b) : sameText(a, b);
}

/**
 * A short mark of a value, to remember "the owner saw this and kept
 * OrangeCat's words" without storing the words a second time. FNV-1a with the
 * length: two different texts of one project giving the same mark would only
 * mean a difference is not shown once.
 */
export function markOf(field: ProfileField, value: string): string {
  const key = URL_FIELDS.has(field) ? addressKey(value) : squeezed(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return `${key.length.toString(36)}-${h.toString(36)}`;
}

/** What the owner chose to leave as OrangeCat has it: field → mark of what Loki said then. */
export type KeptMarks = Partial<Record<ProfileField, string>>;

/** One field where the two sides differ. `old` is OrangeCat's, `new` is Loki's. */
export type ProfileDifference = {
  field: ProfileField;
  label: string;
  old: string | null;
  new: string;
  /** Whole sentences of OrangeCat's text that Loki's words do not have. */
  drops: string[];
};

/**
 * One difference, with what a yes would lose.
 *
 * A yes replaces the field whole. A description written by hand over there
 * says things the project's own words here may not, and until 2026-12-31 the
 * owner was shown old next to new and left to find them. The sentences that
 * would go are named, so they are read before the field is ticked (`weigh` of
 * `@bitbaum/bip-kit/source`, the same reading every "update from source" in
 * the fleet uses). An address is replaced by an address: nothing to name.
 */
function differenceOf(field: ProfileField, old: string | null, mine: string): ProfileDifference {
  const drops = old && !URL_FIELDS.has(field) ? weigh(old, mine, "").drops : [];
  return { field, label: PROFILE_FIELD_LABEL[field], old, new: mine, drops };
}

/**
 * Where OrangeCat's page says something else than Loki.
 *
 * A field Loki says nothing about is never a difference: an empty Story must
 * not propose to blank a page somebody wrote. A field the owner already chose
 * to keep is not asked about again until Loki's own words for it change.
 */
export function profileDifferences(
  loki: ProfileSide,
  orangecat: ProfileSide,
  kept: KeptMarks = {},
): ProfileDifference[] {
  const out: ProfileDifference[] = [];
  for (const field of PROFILE_FIELDS) {
    const mine = loki[field];
    if (!mine) continue;
    if (sameFieldValue(field, mine, orangecat[field])) continue;
    if (kept[field] && kept[field] === markOf(field, mine)) continue;
    out.push(differenceOf(field, orangecat[field], mine));
  }
  return out;
}

/** What the project page shows of the link. Serialised as it is. */
export type OrangeCatProfileState =
  | {
      linked: false;
      /** This account signs in to OrangeCat: needed to check whose a page is. */
      connected: boolean;
    }
  | {
      linked: true;
      connected: boolean;
      orangecatProjectId: string;
      url: string;
      /** `publish`: Loki made the page. `hand`: it was there and was linked. */
      by: "publish" | "hand";
      /** `gone`: OrangeCat has no public page there. `unreachable`: it could not be asked. */
      page: "ok" | "gone" | "unreachable";
      title: string | null;
      ownership: ProfileOwnership;
      /** Where OrangeCat says something else, and the approval that would send Loki's words. */
      differences: ProfileDifference[];
      actionId: string | null;
    };

/* ────────────────────────────────────────────────────────────────────────────
 * The approval. A difference is a question to the owner, and it waits in the
 * same queue as everything else Loki would do in their name (the `actions`
 * table, type "other", told apart by `kind`). Its payload is the whole of what
 * the owner was shown: nothing is recomputed between the yes and the sending.
 * ──────────────────────────────────────────────────────────────────────────── */

export const PAGE_UPDATE_KIND = "orangecat_profile_update";

export type PageUpdatePayload = {
  kind: typeof PAGE_UPDATE_KIND;
  /** user_projects.id */
  projectId: string;
  orangecatProjectId: string;
  /** What is sent on a yes: OrangeCat's words as they were shown, and Loki's. */
  fields: Partial<Record<ProfileField, { old: string | null; new: string }>>;
  /** What the owner left as OrangeCat has it: the mark of what Loki said. */
  kept: KeptMarks;
};

export function pageUpdatePayload(
  projectId: string,
  orangecatProjectId: string,
  differences: readonly ProfileDifference[],
): PageUpdatePayload {
  const fields: PageUpdatePayload["fields"] = {};
  for (const d of differences) fields[d.field] = { old: d.old, new: d.new };
  return { kind: PAGE_UPDATE_KIND, projectId, orangecatProjectId, fields, kept: {} };
}

const isField = (name: string): name is ProfileField =>
  (PROFILE_FIELDS as readonly string[]).includes(name);

/** The payload of a stored action, when it is one of these and whole. */
export function parsePageUpdatePayload(raw: unknown): PageUpdatePayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (p.kind !== PAGE_UPDATE_KIND) return null;
  if (typeof p.projectId !== "string" || !UUID.test(p.projectId)) return null;
  if (typeof p.orangecatProjectId !== "string" || !UUID.test(p.orangecatProjectId)) return null;
  const fields: PageUpdatePayload["fields"] = {};
  const kept: KeptMarks = {};
  if (p.fields && typeof p.fields === "object" && !Array.isArray(p.fields)) {
    for (const [name, value] of Object.entries(p.fields as Record<string, unknown>)) {
      if (!isField(name) || !value || typeof value !== "object") continue;
      const v = value as Record<string, unknown>;
      if (typeof v.new !== "string" || !v.new.trim()) continue;
      fields[name] = { old: typeof v.old === "string" ? v.old : null, new: v.new };
    }
  }
  if (p.kept && typeof p.kept === "object" && !Array.isArray(p.kept)) {
    for (const [name, mark] of Object.entries(p.kept as Record<string, unknown>)) {
      if (isField(name) && typeof mark === "string") kept[name] = mark;
    }
  }
  return {
    kind: PAGE_UPDATE_KIND,
    projectId: p.projectId,
    orangecatProjectId: p.orangecatProjectId.toLowerCase(),
    fields,
    kept,
  };
}

/** The differences a waiting approval holds, as the page shows them. */
export function differencesOf(payload: PageUpdatePayload): ProfileDifference[] {
  return PROFILE_FIELDS.flatMap((field) => {
    const d = payload.fields[field];
    return d ? [differenceOf(field, d.old, d.new)] : [];
  });
}

/** Whether a waiting approval already asks exactly this. */
export function sameProposal(
  payload: PageUpdatePayload,
  differences: readonly ProfileDifference[],
): boolean {
  const waiting = differencesOf(payload);
  return (
    waiting.length === differences.length &&
    differences.every((d) => {
      const w = payload.fields[d.field];
      return !!w && w.new === d.new && (w.old ?? null) === (d.old ?? null);
    })
  );
}

/**
 * The approval narrowed to what the owner ticked. What they left out is kept
 * as OrangeCat has it, and is remembered so it is not asked again tomorrow.
 */
export function narrowToAccepted(
  payload: PageUpdatePayload,
  accepted: readonly ProfileField[],
): PageUpdatePayload {
  const fields: PageUpdatePayload["fields"] = {};
  const kept: KeptMarks = { ...payload.kept };
  for (const field of PROFILE_FIELDS) {
    const d = payload.fields[field];
    if (!d) continue;
    if (accepted.includes(field)) fields[field] = d;
    else kept[field] = markOf(field, d.new);
  }
  return { ...payload, fields, kept };
}

/** The body of the PATCH: the accepted fields and Loki's words for each. */
export function patchBodyOf(payload: PageUpdatePayload): Partial<Record<ProfileField, string>> {
  const body: Partial<Record<ProfileField, string>> = {};
  for (const field of PROFILE_FIELDS) {
    const d = payload.fields[field];
    if (d) body[field] = d.new;
  }
  return body;
}

/**
 * What the owner has kept, read from the approvals already behind them, newest
 * first. The newest answer about a field is the one that counts: a field sent
 * since then is no longer "kept", and a no to the whole approval keeps every
 * field it asked about.
 *
 * An approval that ended without an answer (withdrawn because the two sides
 * agreed again, or given up because OrangeCat refused the sending) says
 * nothing about the fields it asked. The fields the owner unticked on it were
 * still their answer, and are read.
 */
export function keptMarksFrom(
  behind: ReadonlyArray<{ status: string; payload: unknown }>,
): KeptMarks {
  const kept: KeptMarks = {};
  const settled = new Set<ProfileField>();
  for (const action of behind) {
    if (action.status === ACTION_STATUS.DRAFT) continue;
    const payload = parsePageUpdatePayload(action.payload);
    if (!payload) continue;
    const sent = action.status === ACTION_STATUS.EXECUTED;
    const refused = action.status === ACTION_STATUS.REJECTED;
    for (const field of PROFILE_FIELDS) {
      if (settled.has(field)) continue;
      const left = payload.kept[field];
      const asked = payload.fields[field];
      if (left) {
        settled.add(field);
        kept[field] = left;
      } else if (asked && (sent || refused)) {
        settled.add(field);
        if (refused) kept[field] = markOf(field, asked.new);
      }
    }
  }
  return kept;
}

/** The approval's title. One per project, so a second is never queued beside the first. */
export function pageUpdateTitle(projectName: string): string {
  return `Update the OrangeCat page of ${projectName}`.slice(0, 200);
}

const clipped = (value: string | null, max = 140): string => {
  const one = squeezed(value ?? "");
  if (!one) return "nothing";
  return one.length <= max ? `“${one}”` : `“${one.slice(0, max).replace(/\s+\S*$/, "")}…”`;
};

/** The approval's reason, for the list of what waits for a yes. */
export function pageUpdateReason(differences: readonly ProfileDifference[]): string {
  // Under Approvals a yes sends every field, and the two texts are clipped
  // here: what would be lost is said in so many words.
  const lines = differences.map((d) => {
    const lost =
      d.drops.length === 0
        ? ""
        : ` This would leave out ${d.drops.length === 1 ? "a sentence" : `${d.drops.length} sentences`} written there.`;
    return `${d.label}: OrangeCat says ${clipped(d.old)}, Loki says ${clipped(d.new)}.${lost}`;
  });
  return ["Its page on OrangeCat says something else than the project does here.", ...lines]
    .join(" ")
    .slice(0, 1800);
}
