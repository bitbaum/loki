/**
 * The building-in-public records a project keeps IN ITS OWN REPOSITORY:
 * `ROADMAP.md` and `CHANGELOG.md` at the root, in the dialect documented in
 * docs/architecture/building-in-public-records.md.
 *
 * Why the repo and not only the database. Audited 2026-09-28: the only
 * producers were the `goals` table and the `dev_log` column. 19 of 34 projects
 * had goals, nearly all of them one machine-seeded placeholder ("Make <x>
 * development and verification public", 0 of 3 steps done); the changelogs
 * were dev-log run notes. Meanwhile four products kept a local copy of their
 * roadmap that the SSOT forbids, and two had no pages at all. A record that
 * lives next to the code, is reviewed in the same pull request as the change
 * it describes, and is public because the repository is, cannot rot the same
 * way. So the map reads the files, and the file is the record wherever it
 * exists; goals and the dev log remain the record for projects without one.
 *
 * Pure parsing lives here with no I/O so it can be unit-tested; the fetch is
 * the small function at the bottom.
 */

/** One `###` item of ROADMAP.md. */
export type RepoRoadmapItem = {
  title: string;
  /** The one line the file's author wrote under the title. */
  line: string | null;
  status?: string | null;
  progress?: number | null;
  targetDate?: string | null;
  milestones?: Array<{ title: string; done?: boolean }> | null;
};
/** One bullet (or prose paragraph) of an entry, whole: every continuation line joined. */
export type RepoChangelogItem = {
  /** The `**Bold lead.**` a bullet opens with, when it has one. */
  lead: string | null;
  /** The rest of the bullet, as plain text. */
  text: string;
};
/** A `###` sub-section of an entry (Added / Fixed / Changed); `heading` null before the first. */
export type RepoChangelogSection = { heading: string | null; items: RepoChangelogItem[] };
export type RepoChangelogEntry = {
  date: string;
  /** Whatever the heading says besides the date ("Scoped portal", "0.8.0"), or null. */
  title: string | null;
  /** Every item as one line of plain text, newline-separated — the map's shape. */
  done: string;
  /** The same items with their sub-headings, for a page that renders the structure. */
  sections: RepoChangelogSection[];
};

export type RepoRecords = {
  roadmap: RepoRoadmapItem[];
  changelog: RepoChangelogEntry[];
  /** Blob URLs of the files that produced them, for provenance links. */
  source: { roadmap: string | null; changelog: string | null };
  /**
   * What the project is, in its README's own opening paragraph — plain text,
   * or null when the README has none worth showing (missing, boilerplate,
   * headings only). The map's `what` reads this first; see readmeLead().
   */
  lead: string | null;
  /** Blob URL of the README the lead came from, or null. */
  leadSource: string | null;
};

/** Bucket heading → the status word the map publishes. Anything else is used verbatim. */
function statusForBucket(title: string): string {
  const t = title.trim().toLowerCase();
  if (/^(now|in progress|doing|building|shipping now|current)\b/.test(t)) return "in progress";
  if (/^(next|planned|soon|up next)\b/.test(t)) return "planned";
  if (/^(later|someday|future|beyond|after that)\b/.test(t)) return "later";
  if (/^(shipped|done|delivered|live|completed)\b/.test(t)) return "done";
  return t;
}

/** Strip the inline markdown a record line may carry so it reads as prose. */
export function plainText(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text: string, href: string) =>
      /^https?:\/\//.test(href) ? `${text} (${href})` : text,
    )
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[^*\w])[*_]([^*_]+)[*_](?=[^*\w]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseRoadmapMarkdown(md: string): RepoRoadmapItem[] {
  const items: RepoRoadmapItem[] = [];
  let status: string | null = null;
  let current: RepoRoadmapItem | null = null;
  // The milestone a wrapped line continues. Milestones are written as wrapped
  // markdown — the second line indented under the first — and only the line
  // carrying the checkbox used to be read, so "…redirect into the" was
  // published without the "first organization" that finished it.
  let lastStep: { title: string; done: boolean } | null = null;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      lastStep = null;
      continue;
    }
    if (lastStep && /^\s+\S/.test(line) && !/^\s*(?:[-*+]|\d+[.)])\s/.test(line)) {
      const more = plainText(line);
      if (more) lastStep.title = `${lastStep.title} ${more}`;
      continue;
    }
    lastStep = null;
    const bucket = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (bucket) {
      status = statusForBucket(bucket[1]);
      current = null;
      continue;
    }
    const item = /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (item) {
      const title = plainText(item[1]);
      if (!title) continue;
      current = { title, line: null, status, progress: null, targetDate: null, milestones: [] };
      items.push(current);
      continue;
    }
    if (!current) continue;
    const target = /^\s*\*{0,2}target\*{0,2}\s*:\s*\*{0,2}\s*(.+?)\s*\*{0,2}\s*$/i.exec(line);
    if (target) {
      current.targetDate = plainText(target[1]) || null;
      continue;
    }
    const step = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (step) {
      const title = plainText(step[2]);
      if (title) {
        lastStep = { title, done: step[1] !== " " };
        current.milestones!.push(lastStep);
      }
      continue;
    }
    // The first prose line under the title is the item's one-liner; anything
    // after it is detail for the file's own readers.
    if (current.line === null && line.trim() && !/^[-*#>]/.test(line.trim())) {
      current.line = plainText(line) || null;
    }
  }
  for (const it of items) {
    const steps = it.milestones ?? [];
    if (it.status === "done") it.progress = 100;
    else if (steps.length)
      it.progress = Math.round((steps.filter((m) => m.done).length / steps.length) * 100);
  }
  return items;
}

/** "2026-07-03 (c)" → null; "2026-09-30 — Scoped portal" → "Scoped portal"; "[0.8.0] - 2026-08-14" → "0.8.0". */
function entryTitle(heading: string, date: string): string | null {
  const rest = plainText(heading.replace(date, " "))
    .replace(/[[\]]/g, "")
    .replace(/^[\s—–:·-]+|[\s—–:·-]+$/g, "")
    .replace(/^\([a-z]\)$/i, "")
    .trim();
  return rest || null;
}

/** A whole bullet's markdown → its bold lead (if it opens with one) and the rest, as plain text. */
function toItem(raw: string): RepoChangelogItem | null {
  const md = raw.replace(/\s+/g, " ").trim();
  // A lead is bold that ends at a word boundary: "**Prompts is a grid**, and"
  // is emphasis inside a sentence, not a lead, and splitting it would print
  // "grid , and".
  const bold = /^(\*\*|__)(.+?)\1(?:\s+(.*))?$/.exec(md);
  const lead = bold ? plainText(bold[2]) || null : null;
  const text = plainText(bold ? (bold[3] ?? "") : md);
  return lead || text ? { lead, text } : null;
}

function itemLine(item: RepoChangelogItem): string {
  return [item.lead, item.text].filter(Boolean).join(" ");
}

/**
 * CHANGELOG.md → dated entries, newest first, nothing dropped.
 *
 * Every bullet is kept WHOLE. Entries are written as wrapped markdown — a
 * bullet's second line is indented under its first — and this parser used to
 * keep only the line carrying the dash, so the public page printed "Five
 * essays in Thoughts showed" and stopped. It also dropped `###` sub-headings,
 * dropped any entry written as prose instead of bullets (a month-long summary
 * vanished, so the page jumped from August 14 to September 22), cut each
 * entry at 700 characters, and kept only the newest 40 entries. None of that
 * is the parser's call: the file's author decides what is in the record.
 * scripts/test/changelog-own-file.ts holds Loki's own file to this.
 *
 * Nested bullets remain detail on the line above them and are dropped.
 */
export function parseChangelogMarkdown(md: string): RepoChangelogEntry[] {
  const entries: RepoChangelogEntry[] = [];
  type OpenSection = { heading: string | null; items: string[] };
  let current: { date: string; title: string | null; sections: OpenSection[] } | null = null;
  // What the last non-blank line belonged to: a top-level bullet (its
  // continuations join it), a nested bullet (dropped, with its continuations),
  // or a prose paragraph (consecutive lines join).
  let mode = null as "bullet" | "nested" | "prose" | null;
  let afterBlank = false;

  const lastSection = (sections: OpenSection[]): OpenSection => {
    if (sections.length === 0) sections.push({ heading: null, items: [] });
    return sections[sections.length - 1];
  };
  const open = <M extends "bullet" | "prose">(sections: OpenSection[], text: string, as: M): M => {
    lastSection(sections).items.push(text);
    return as;
  };
  const append = (sections: OpenSection[], text: string) => {
    const items = lastSection(sections).items;
    if (items.length === 0) items.push(text);
    else items[items.length - 1] += ` ${text}`;
  };
  const flush = () => {
    if (!current) return;
    const sections = current.sections
      .map((s) => ({
        heading: s.heading,
        items: s.items.map(toItem).filter((i): i is RepoChangelogItem => i !== null),
      }))
      .filter((s) => s.items.length > 0);
    const done = sections.flatMap((s) => s.items.map(itemLine)).join("\n");
    if (done) entries.push({ date: current.date, title: current.title, done, sections });
    current = null;
  };

  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      const date = /(\d{4}-\d{2}-\d{2})/.exec(heading[1]);
      current = date
        ? { date: date[1], title: entryTitle(heading[1], date[1]), sections: [] }
        : null;
      mode = null;
      afterBlank = false;
      continue;
    }
    if (!current) continue;
    const sections = current.sections;
    if (!line.trim()) {
      afterBlank = true;
      if (mode === "prose") mode = null;
      continue;
    }
    const sub = /^#{3,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (sub) {
      sections.push({ heading: plainText(sub[1]) || null, items: [] });
      mode = null;
    } else if (/^(?:[-*+]|\d+[.)])\s+/.test(line)) {
      mode = open(sections, line.replace(/^(?:[-*+]|\d+[.)])\s+/, ""), "bullet");
    } else if (/^\s+(?:[-*+]|\d+[.)])\s+/.test(line)) {
      // A nested bullet is detail on the line above it.
      if (mode === "bullet" || mode === "nested") mode = "nested";
    } else if (/^\s/.test(line)) {
      if (mode === "bullet" || mode === "prose") append(sections, line.trim());
      else if (mode !== "nested") mode = open(sections, line.trim(), "prose");
    } else {
      const text = line.replace(/^>\s?/, "");
      // Unindented text right under a bullet is markdown's lazy continuation.
      if ((mode === "bullet" && !afterBlank) || mode === "prose") append(sections, text);
      else mode = open(sections, text, "prose");
    }
    afterBlank = false;
  }
  flush();
  // Stable sort: same-day entries keep the file's order.
  return entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** `https://github.com/owner/repo(.git)` → `owner/repo`, else null. */
export function githubRepoPath(gitUrl: string | null | undefined): string | null {
  if (!gitUrl) return null;
  const m = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(gitUrl.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * Where a repository's files are read and linked: GitHub first, the Gitea
 * mirror when GitHub fails.
 *
 * GitHub hid the bitbaum org from anyone signed out from 2026-11-15 (every
 * raw and blob URL answered 404), so for a month every read went to the
 * mirror. Since 2026-12-17 GitHub is primary again (bitbaum/loki#1847, the
 * owner: "GitHub primary, Gitea standby") and it serves the org's public
 * repositories to anyone. The mirror stays as the standby: a read that fails
 * on GitHub, or a file GitHub does not show (a private repository), is asked
 * of the mirror, and the link then points where the file was actually read.
 * `HEAD` follows each repository's default branch (main or master) on both.
 */
export const SOURCE_GITHUB = "https://github.com";
export const SOURCE_GITHUB_RAW = "https://raw.githubusercontent.com";
export const SOURCE_MIRROR = "https://git.orangecat.ch";

type RecordFile = "roadmap" | "changelog" | "readme";
const RECORD_FILE_NAMES: Record<RecordFile, string> = {
  roadmap: "ROADMAP.md",
  changelog: "CHANGELOG.md",
  readme: "README.md",
};
type FileUrls = Record<RecordFile, string>;

function urlsOn(
  rawBase: (name: string) => string,
  blobBase: (name: string) => string,
): { raw: FileUrls; blob: FileUrls } {
  const pick = (f: (name: string) => string) =>
    Object.fromEntries(
      (Object.keys(RECORD_FILE_NAMES) as RecordFile[]).map((k) => [k, f(RECORD_FILE_NAMES[k])]),
    ) as FileUrls;
  return { raw: pick(rawBase), blob: pick(blobBase) };
}

/** The record files on GitHub (`raw`, `blob`) and on the mirror (`mirror`). */
export function recordUrls(repoPath: string): {
  raw: FileUrls;
  blob: FileUrls;
  mirror: { raw: FileUrls; blob: FileUrls };
} {
  const github = urlsOn(
    (name) => `${SOURCE_GITHUB_RAW}/${repoPath}/HEAD/${name}`,
    (name) => `${SOURCE_GITHUB}/${repoPath}/blob/HEAD/${name}`,
  );
  const mirror = urlsOn(
    (name) => `${SOURCE_MIRROR}/${repoPath}/raw/branch/HEAD/${name}`,
    (name) => `${SOURCE_MIRROR}/${repoPath}/src/branch/HEAD/${name}`,
  );
  return { ...github, mirror };
}

/** The longest lead the map carries: a paragraph, never the whole README. */
export const README_LEAD_MAX = 600;

/**
 * Scaffolding a generator writes, not a description anyone chose. A README
 * whose first paragraph is one of these has no lead.
 */
const BOILERPLATE =
  /\b(bootstrapped with|create-next-app|create-react-app|this is a next\.js (project|app)|lorem ipsum)\b|^todo\b/i;

/**
 * Sentences a README opens with that speak to a contributor, not to someone
 * deciding what the project is: where the repo's docs live, what it is built
 * with. Dropped from the lead, the rest kept.
 */
const FOR_CONTRIBUTORS =
  /\b[\w.-]+\.md\b|\bsrc\/\w|^built with\b|^(see|read) (the )?(docs|agents|contributing|consolidation ledger)\b/i;

/**
 * Notes a README keeps above its first paragraph, about the file rather than
 * the project: "last_modified_date: 2026-12-23", "Last modified: …. Summary: …",
 * "Public product name: …". On 2026-12-26 these were what the map said
 * Diplodoctor, Skif and BiasLens are.
 */
const ABOUT_THE_FILE =
  /^(created|modified|updated|last[ _-](modified|updated|reviewed))[\w -]*:|^(summary|public product name|canonical product repository)\s*:/i;

/** "Try Loki · Read the docs · Download Desktop": only links, and marks between them. */
const isLinkRow = (block: string) =>
  /\]\(/.test(block) && !/[\p{L}\p{N}]/u.test(block.replace(/!?\[[^\]]*\]\([^)]*\)/g, ""));

/**
 * The README's opening paragraph, as plain text: what the project says it is,
 * reviewed in the same pull request as the code it describes.
 *
 * Why: the stored description is typed once, at registration, and then rots.
 * Audited 2026-10-18 against the fifteen projects bitbaum.orangecat.ch shows:
 * Diplodoctor's row still described cross-border medical tourism while its
 * README (and its running site) is a lab-report reader; evig's said "Admin
 * platform — 30+ sections, 165 tables"; Causius had none at all. The public
 * chat routed visitors on those words. The README was right in every case.
 *
 * Skips everything that is not a prose paragraph — headings, badges, images,
 * HTML, quotes, lists, tables, code, rows of links, notes about the file — and
 * generator boilerplate. Links keep
 * their text only; the lead is cut at a sentence end within README_LEAD_MAX.
 */
export function readmeLead(md: string): string | null {
  const body = md
    .replace(/\r/g, "")
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/```[\s\S]*?```/g, "");
  for (const block of body.split(/\n\s*\n/)) {
    // A heading written straight above its paragraph, with no blank line,
    // belongs to the paragraph's block; the heading goes, the prose stays.
    const raw = block
      .split("\n")
      .filter((line) => !/^\s*#/.test(line))
      .join("\n")
      .trim();
    if (!raw) continue;
    if (/^(#|!\[|\[!\[|<|>|\||[-*+] |\d+[.)] |={3,}|-{3,})/.test(raw)) continue;
    if (isLinkRow(raw)) continue;
    // Notes in lines of their own ("created_date: …"), one under the other.
    if (raw.split("\n").every((line) => ABOUT_THE_FILE.test(line.trim()))) continue;
    const text = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__)(.+?)\1/g, "$2")
      .replace(/(^|[^*\w])[*_]([^*_]+)[*_](?=[^*\w]|$)/g, "$1$2")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/<(https?:\/\/[^>\s]+)>/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
      .filter((sentence) => !FOR_CONTRIBUTORS.test(sentence) && !ABOUT_THE_FILE.test(sentence))
      .join(" ");
    // Nothing in it was about the project: the next paragraph may be.
    if (!text) continue;
    if (text.length < 30 || BOILERPLATE.test(text)) return null;
    if (text.length <= README_LEAD_MAX) return text;
    const cut = text.slice(0, README_LEAD_MAX);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    return end > 60 ? cut.slice(0, end + 1) : `${cut.slice(0, README_LEAD_MAX - 1).trimEnd()}…`;
  }
  return null;
}

/** Fold fetched files into records. Exported for tests; the fetch is below. */
export function recordsFromFiles(
  repoPath: string,
  files: { roadmap: string | null; changelog: string | null; readme?: string | null },
  /** Files read from the mirror because GitHub failed or did not show them. */
  fromMirror: Partial<Record<RecordFile, boolean>> = {},
): RepoRecords {
  const urls = recordUrls(repoPath);
  const link = (file: RecordFile) => (fromMirror[file] ? urls.mirror.blob : urls.blob)[file];
  const lead = files.readme ? readmeLead(files.readme) : null;
  return {
    roadmap: files.roadmap ? parseRoadmapMarkdown(files.roadmap) : [],
    changelog: files.changelog ? parseChangelogMarkdown(files.changelog) : [],
    source: {
      roadmap: files.roadmap ? link("roadmap") : null,
      changelog: files.changelog ? link("changelog") : null,
    },
    lead,
    leadSource: lead ? link("readme") : null,
  };
}

/*
 * Why a queue, a per-request clock and a stale-on-error cache (2026-12-14).
 * The map asked the mirror for 3 files × ~48 projects AT ONCE, each with a
 * 5 s budget covering headers and body. The mirror answers that burst
 * serially: from the laptop the big repos' headers came back after 2.4–4.3 s,
 * from the box (another datacentre) nearly every request ran out of clock.
 * Each failure looked exactly like "no ROADMAP.md", was cached for ten
 * minutes, and the public map published the stale `goals` rows instead of
 * the files — 0 of 35 projects read their repo in production. So: a few
 * requests at a time, a clock that starts when a request is actually sent,
 * a failure that is told apart from a 404, and the last good read kept
 * through a failure instead of being replaced by nothing.
 */
const FETCH_TIMEOUT_MS = 15_000;
const MAX_CONCURRENT_FETCHES = 6;
const CACHE_TTL_MS = 10 * 60 * 1000;
/** After a failed read, ask again this soon rather than in ten minutes. */
const RETRY_AFTER_FAILURE_MS = 60 * 1000;
const cache = new Map<string, { at: number; ttl: number; records: RepoRecords }>();
const inFlight = new Map<string, Promise<RepoRecords>>();

let active = 0;
const waiting: Array<() => void> = [];
async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  // A finished request hands its slot straight to the next waiter: freeing it
  // first let a newcomer take it before the waiter woke, so 7 ran at once.
  if (active >= MAX_CONCURRENT_FETCHES) await new Promise<void>((go) => waiting.push(go));
  else active += 1;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  }
}

/** A file's text; `null` when the repository does not have it; "failed" when we could not tell. */
type FileRead = string | null | "failed";

function fetchText(url: string, fetcher: typeof fetch): Promise<FileRead> {
  return withSlot(async () => {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (res.status === 404) return null;
      if (!res.ok) return "failed";
      const text = await res.text();
      return text.trim() ? text : null;
    } catch {
      return "failed";
    }
  });
}

/**
 * The record files of one GitHub repository, parsed: roadmap, changelog and
 * the README's opening paragraph. Cached in-process for ten minutes, served
 * stale while it refreshes, and kept through a failed read: the map is rebuilt on every request and every nightly reindex,
 * and 35 projects would otherwise be 70 mirror calls each
 * time. A private repository (404) yields empty records, not an error — the
 * map already says "nothing recorded" and that is the honest answer for it.
 */
export async function loadRepoRecords(
  gitUrl: string | null | undefined,
  fetcher: typeof fetch = fetch,
  now = Date.now(),
): Promise<RepoRecords | null> {
  const repoPath = githubRepoPath(gitUrl);
  if (!repoPath) return null;
  const hit = cache.get(repoPath);
  if (hit && now - hit.at < hit.ttl) return hit.records;
  // The map route and the nightly reindex may ask at the same moment.
  const pending = inFlight.get(repoPath);
  if (pending) return hit ? hit.records : pending;
  const load = (async () => {
    const urls = recordUrls(repoPath);
    // GitHub first; the mirror only for a file GitHub failed on or did not show.
    // "failed" is a string too, so a read counts only when it is neither.
    const isText = (f: FileRead): f is string => f !== null && f !== "failed";
    const read = async (file: RecordFile) => {
      const primary = await fetchText(urls.raw[file], fetcher);
      if (isText(primary)) return { text: primary as FileRead, mirror: false };
      const standby = await fetchText(urls.mirror.raw[file], fetcher);
      if (isText(standby)) return { text: standby as FileRead, mirror: true };
      // Neither has it: "not written" only when both said so, else a failure.
      return {
        text: (primary === null && standby === null ? null : "failed") as FileRead,
        mirror: false,
      };
    };
    const [r, c, m] = await Promise.all([read("roadmap"), read("changelog"), read("readme")]);
    const [roadmap, changelog, readme] = [r.text, c.text, m.text];
    const failed = [roadmap, changelog, readme].some((f) => f === "failed");
    if (failed && hit) {
      // Keep what we last read; a slow source is not a deleted file.
      cache.set(repoPath, { at: now, ttl: RETRY_AFTER_FAILURE_MS, records: hit.records });
      return hit.records;
    }
    const known = (f: FileRead) => (f === "failed" ? null : f);
    const records = recordsFromFiles(
      repoPath,
      { roadmap: known(roadmap), changelog: known(changelog), readme: known(readme) },
      { roadmap: r.mirror, changelog: c.mirror, readme: m.mirror },
    );
    cache.set(repoPath, {
      at: now,
      ttl: failed ? RETRY_AFTER_FAILURE_MS : CACHE_TTL_MS,
      records,
    });
    return records;
  })().finally(() => inFlight.delete(repoPath));
  inFlight.set(repoPath, load);
  // Once read, a page never waits on the mirror again: the last read is served
  // and the refresh happens behind it. A cold map takes seconds, and its
  // readers give up after 4–8 s (bip-kit, the site template).
  if (hit) {
    load.catch(() => {});
    return hit.records;
  }
  return load;
}

/** Test seam: resolves when every background refresh has finished. */
export async function repoRecordsSettled(): Promise<void> {
  await Promise.allSettled([...inFlight.values()]);
}

/** Test seam. */
export function clearRepoRecordsCache(): void {
  cache.clear();
  inFlight.clear();
}
