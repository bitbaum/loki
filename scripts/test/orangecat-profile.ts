/**
 * A project's page on OrangeCat, held against the project.
 *
 * WHY THIS EXISTS
 *
 * Loki made an OrangeCat page once and never looked at it again, and a page
 * made by hand could not be linked: on 2026-12-31 the public map said three of
 * the studio's own products had no page on OrangeCat while each had one. This
 * holds the parts of the repair that can go wrong without anybody seeing:
 *
 *   - which addresses count as a page on OrangeCat (a look-alike host must not);
 *   - that the proposed text is the owner's own words and nothing else;
 *   - that an empty field here never proposes to blank a page there;
 *   - that "whose page is it" says "not checked" when it was not checked;
 *   - that only what the owner ticked is sent, and what they kept is not asked
 *     about again until the project says something new;
 *   - that "OrangeCat could not be asked" is never read as "the page is gone".
 *
 * No database and no network: the reads take a fake fetch.
 *
 * Run: npx tsx scripts/test/orangecat-profile.ts
 */
import {
  PAGE_UPDATE_KIND,
  attrTouchesOrangeCatPage,
  differencesOf,
  keptMarksFrom,
  lokiProfileSide,
  markOf,
  narrowToAccepted,
  orangeCatProfileFrom,
  orangeCatProjectIdFrom,
  pageUpdatePayload,
  pageUpdateReason,
  pageUpdateTitle,
  parsePageUpdatePayload,
  patchBodyOf,
  profileDifferences,
  profileOwnership,
  sameProposal,
  type LokiProfileSource,
  type ProfileSide,
} from "@/lib/integrations/orangecat-profile";
import {
  forgetOrangeCatReads,
  githubRepoIsPublic,
  readOrangeCatProfile,
  rememberOrangeCatProfile,
} from "@/lib/integrations/orangecat-profile-read";
import { buildOrangeCatProjectPayload } from "@/lib/integrations/orangecat-project-payload";

let pass = 0;
let fail = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    pass++;
  } else {
    fail++;
    console.error(`✗ ${label}: expected ${b}, got ${a}`);
  }
}

const ID = "03daf622-f773-4979-8f0f-277f91d8066b";
const PROJECT = "11111111-2222-4333-8444-555555555555";

// ── Which addresses name a page on OrangeCat ─────────────────────────────────
eq(orangeCatProjectIdFrom(`https://orangecat.ch/projects/${ID}`), ID, "the address of a page");
eq(orangeCatProjectIdFrom(`  https://www.orangecat.ch/projects/${ID}/  `), ID, "www and a slash");
eq(
  orangeCatProjectIdFrom(`https://orangecat.ch/projects/${ID}/updates?tab=1#top`),
  ID,
  "a page under the project, with a query",
);
eq(orangeCatProjectIdFrom(`orangecat.ch/projects/${ID}`), ID, "pasted without https");
eq(orangeCatProjectIdFrom(ID.toUpperCase()), ID, "the bare id, in any case");
eq(
  orangeCatProjectIdFrom(`https://orangecat.ch.evil.example/projects/${ID}`),
  null,
  "a look-alike host is not OrangeCat",
);
eq(orangeCatProjectIdFrom(`https://example.com/projects/${ID}`), null, "another site");
eq(orangeCatProjectIdFrom("https://orangecat.ch/projects/tlonix"), null, "no id in it");
eq(orangeCatProjectIdFrom(`https://orangecat.ch/profiles/${ID}`), null, "not a project");
eq(orangeCatProjectIdFrom(""), null, "nothing pasted");

// ── What Loki says, in the fields of an OrangeCat page ───────────────────────
const source: LokiProfileSource = {
  line: "A Linux that explains itself.",
  problem: "A new computer asks you to learn it before it is any use.",
  solution: "Tlonix tells you what it is doing, in plain words.",
  mission: null,
  vision: "A computer anyone can change.",
  stage: "production",
  liveUrl: "https://tlonix.com",
  repoUrl: "https://github.com/bitbaum/tlonix",
  lokiUrl: "https://loki.orangecat.ch/fleet/tlonix",
};
const loki = lokiProfileSide(source);
eq(
  loki.description,
  [
    "A Linux that explains itself.",
    "A new computer asks you to learn it before it is any use.",
    "Tlonix tells you what it is doing, in plain words.",
    "A computer anyone can change.",
  ].join("\n\n"),
  "the description is the line and the Story, in order, with nothing added",
);
eq(loki.work_status, "Live and in real use.", "where it stands is the stage's own meaning");
eq(loki.website_url, "https://tlonix.com", "the website is where it is served");
eq(loki.source_url, "https://github.com/bitbaum/tlonix", "the source is the public repository");

eq(
  lokiProfileSide({ ...source, repoUrl: null }).source_url,
  "https://loki.orangecat.ch/fleet/tlonix",
  "no public repository: the project's own page on Loki",
);
eq(
  lokiProfileSide({ ...source, repoUrl: null, lokiUrl: null }).source_url,
  null,
  "neither: no source is claimed",
);
eq(
  lokiProfileSide({ ...source, liveUrl: "http://localhost:3000" }).website_url,
  null,
  "a local address is never a website",
);
eq(
  lokiProfileSide({ ...source, stage: "Development, payments pending" }).work_status,
  "Being built. Not usable by anyone else yet.",
  "a stage written with a note is still read",
);
eq(lokiProfileSide({ ...source, stage: "soon" }).work_status, null, "an unreadable stage: nothing");
eq(
  lokiProfileSide({ ...source, problem: "A Linux that explains itself." }).description?.split(
    "\n\n",
  ).length,
  3,
  "the same sentence is not said twice",
);

const empty: LokiProfileSource = {
  line: null,
  problem: null,
  solution: null,
  mission: null,
  vision: null,
  stage: null,
  liveUrl: null,
  repoUrl: null,
  lokiUrl: null,
};
eq(
  lokiProfileSide(empty),
  { description: null, work_status: null, website_url: null, source_url: null },
  "a project that says nothing proposes nothing",
);

// OrangeCat takes 2000 characters. A paragraph that does not fit is left out
// whole: a description that stops inside a thought reads as a broken page.
const long = lokiProfileSide({
  ...source,
  problem: "p".repeat(900),
  solution: "s".repeat(900),
  vision: "v".repeat(900),
}).description!;
eq(long.length <= 2000, true, "the description fits OrangeCat's limit");
eq(long.endsWith("s".repeat(900)), true, "and ends with a whole paragraph");
eq(long.includes("v"), false, "the one that did not fit is left out whole");

// ── OrangeCat's answer ───────────────────────────────────────────────────────
const row = {
  id: ID,
  title: "Tlonix",
  actor_id: "AAAAAAAA-0000-4000-8000-000000000001",
  description: "Hand-written over there.",
  work_status: "",
  website_url: "https://tlonix.com/",
  source_url: null,
  status: "active",
};
const profile = orangeCatProfileFrom(row)!;
eq(profile.title, "Tlonix", "the page's title");
eq(profile.side.work_status, null, "an empty field says nothing");
eq(orangeCatProfileFrom({ title: "no id" }), null, "an answer with no id is not a page");
eq(orangeCatProfileFrom(null), null, "no answer is not a page");

// ── Whose page it is ─────────────────────────────────────────────────────────
eq(profileOwnership(profile, "aaaaaaaa-0000-4000-8000-000000000001"), "yours", "the same actor");
eq(profileOwnership(profile, "bbbbbbbb-0000-4000-8000-000000000002"), "other", "another actor");
eq(profileOwnership(profile, null), "unknown", "not connected: not checked, and said so");
eq(
  profileOwnership({ actorId: null }, "aaaaaaaa-0000-4000-8000-000000000001"),
  "unknown",
  "OrangeCat did not say who owns it: not checked, and said so",
);

// ── Where the two sides differ ───────────────────────────────────────────────
const differences = profileDifferences(loki, profile.side);
eq(
  differences.map((d) => d.field),
  ["description", "work_status", "source_url"],
  "the website differs only by a closing slash, which is no difference",
);
eq(differences[0]?.old, "Hand-written over there.", "old is what OrangeCat says");
eq(differences[1]?.old, null, "a field OrangeCat leaves empty has no old value");

// ── What a yes would lose ────────────────────────────────────────────────────
// A yes replaces the field whole. Until 2026-12-31 the row showed old next to
// new and the owner had to find what their own text said that Loki's did not.
const handWritten: ProfileSide = {
  description:
    "Klangy plays music that fits the moment. It was started in a kitchen in Zurich in the winter of 2026. Every recording is free to share.",
  work_status: "Open for everybody since December.",
  website_url: "https://old.example.org",
  source_url: null,
};
const replacing: ProfileSide = {
  description: "Klangy plays music that fits the moment, from recordings anybody may share.",
  work_status: "Live, and used every day.",
  website_url: "https://example.org",
  source_url: null,
};
const losing = profileDifferences(replacing, handWritten);
eq(
  losing.map((d) => [d.field, d.drops]),
  [
    ["description", ["It was started in a kitchen in Zurich in the winter of 2026."]],
    ["work_status", ["Open for everybody since December."]],
    ["website_url", []],
  ],
  "the owner's sentences that would go are named; an address is only replaced",
);
eq(
  differences.map((d) => d.drops),
  [[], [], []],
  "a text Loki's words cover, a label of two words and an empty field lose nothing",
);
eq(
  differencesOf(parsePageUpdatePayload(pageUpdatePayload(PROJECT, ID, losing))!).map(
    (d) => d.drops,
  ),
  losing.map((d) => d.drops),
  "the question that waits under Approvals names the same sentences",
);
eq(
  pageUpdateReason(losing).includes(
    "Where it stands: OrangeCat says “Open for everybody since December.”, Loki says “Live, and used every day.”. This would leave out a sentence written there.",
  ),
  true,
  "the reason says that something would be lost",
);
eq(
  pageUpdateReason(differences).includes("leave out"),
  false,
  "and says nothing of it when nothing would be",
);

const said: ProfileSide = {
  description: "Their own words.",
  work_status: "Beta.",
  website_url: "https://example.org",
  source_url: "https://github.com/someone/thing.git",
};
eq(
  profileDifferences(lokiProfileSide(empty), said),
  [],
  "an empty project never proposes to blank a page somebody wrote",
);
eq(
  profileDifferences({ ...said, description: "Their  own\nwords." }, said),
  [],
  "spacing is no difference",
);
eq(
  profileDifferences({ ...said, source_url: "https://GitHub.com/someone/thing" }, said),
  [],
  "a .git ending and the host's case are no difference",
);

// ── The approval: what the owner is shown is what is sent ────────────────────
const payload = pageUpdatePayload(PROJECT, ID, differences);
eq(payload.kind, PAGE_UPDATE_KIND, "the payload says what it is");
const stored = parsePageUpdatePayload(JSON.parse(JSON.stringify({ ...payload, origin: "loki" })))!;
eq(differencesOf(stored), differences, "it reads back as it was written");
eq(sameProposal(stored, differences), true, "the same question is not asked twice");
eq(sameProposal(stored, differences.slice(1)), false, "a changed question is a new one");
eq(parsePageUpdatePayload({ kind: "profile_update", projectKey: "x" }), null, "another kind");
eq(
  parsePageUpdatePayload({ ...payload, projectId: "not-an-id" }),
  null,
  "a payload that names no project is not acted on",
);
eq(
  Object.keys(
    parsePageUpdatePayload({
      ...payload,
      fields: { ...payload.fields, bitcoin_address: { old: null, new: "bc1…" } },
    })!.fields,
  ),
  ["description", "work_status", "source_url"],
  "a field OrangeCat's PATCH is not asked for is dropped, whoever wrote it in",
);

eq(
  patchBodyOf(payload),
  {
    description: loki.description,
    work_status: "Live and in real use.",
    source_url: "https://github.com/bitbaum/tlonix",
  },
  "a yes to everything sends Loki's words for each field",
);

const narrowed = narrowToAccepted(payload, ["source_url"]);
eq(
  patchBodyOf(narrowed),
  { source_url: "https://github.com/bitbaum/tlonix" },
  "only what was ticked is sent",
);
eq(
  Object.keys(narrowed.kept).sort(),
  ["description", "work_status"],
  "what was left out is remembered",
);

// What the owner kept is not asked about again…
const afterSend = keptMarksFrom([{ status: "executed", payload: narrowed }]);
eq(
  profileDifferences(loki, { ...profile.side, source_url: loki.source_url }, afterSend),
  [],
  "kept fields are not asked about again",
);
// …until the project says something new about that field.
const moved = lokiProfileSide({ ...source, stage: "paused" });
eq(
  profileDifferences(moved, { ...profile.side, source_url: loki.source_url }, afterSend).map(
    (d) => d.field,
  ),
  ["work_status"],
  "a field Loki now says something new about is asked again",
);
eq(
  Object.keys(keptMarksFrom([{ status: "rejected", payload }])).sort(),
  ["description", "source_url", "work_status"],
  "a no to the whole approval keeps every field it asked about",
);
eq(
  keptMarksFrom([
    { status: "executed", payload: pageUpdatePayload(PROJECT, ID, differences.slice(0, 1)) },
    { status: "rejected", payload },
  ]).description,
  undefined,
  "the newest answer counts: a field sent since is no longer kept",
);
eq(
  keptMarksFrom([{ status: "expired", payload }]),
  {},
  "an approval that ended without an answer keeps nothing",
);
eq(
  Object.keys(keptMarksFrom([{ status: "expired", payload: narrowed }])).sort(),
  ["description", "work_status"],
  "but what the owner unticked on it was still their answer",
);
eq(keptMarksFrom([{ status: "draft", payload: narrowed }]), {}, "a waiting one decides nothing");
eq(
  markOf("source_url", "https://github.com/a/b.git") ===
    markOf("source_url", "https://github.com/a/b/"),
  true,
  "the mark of an address ignores what the comparison ignores",
);

eq(pageUpdateTitle("tlonix"), "Update the OrangeCat page of tlonix", "one title per project");
eq(
  pageUpdateReason(differences).includes("Where it stands: OrangeCat says nothing"),
  true,
  "the reason names each field and both sides",
);

// ── Which saves make Loki look ───────────────────────────────────────────────
eq(attrTouchesOrangeCatPage("problem"), true, "the Story is on the page");
eq(attrTouchesOrangeCatPage("status"), true, "so is where it stands");
eq(attrTouchesOrangeCatPage("business_model"), false, "the business model is not");

// ── Publishing sends the fuller page ─────────────────────────────────────────
eq(
  buildOrangeCatProjectPayload(
    { name: "tlonix", description: "ignored when the side is known", liveUrl: null },
    loki,
  ),
  {
    title: "tlonix",
    description: loki.description,
    status: "active",
    website_url: "https://tlonix.com",
    work_status: "Live and in real use.",
    source_url: "https://github.com/bitbaum/tlonix",
  },
  "a new page gets the Story, where it stands and the source",
);
const bare = buildOrangeCatProjectPayload(
  { name: "x", description: "One line", liveUrl: null },
  lokiProfileSide(empty),
);
eq(bare, { title: "x", description: "One line", status: "active" }, "no field is sent empty");

// ── Reading the outside ──────────────────────────────────────────────────────
type Answer = { status: number; body?: unknown } | "throw";
function fakeFetch(answer: Answer, seen: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(`${init?.method ?? "GET"} ${String(input)}`);
    if (answer === "throw") throw new Error("network down");
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
    });
  }) as typeof fetch;
}

async function reads() {
  const seen: string[] = [];
  forgetOrangeCatReads();
  const found = await readOrangeCatProfile(ID, {
    fetcher: fakeFetch({ status: 200, body: { data: row } }, seen),
    now: 0,
  });
  eq(found.found && found.profile.title, "Tlonix", "a public page is read");
  eq(seen, [`GET https://orangecat.ch/api/v1/projects/${ID}`], "one request, to the public API");

  // Read a moment ago: not asked again…
  await readOrangeCatProfile(ID, { fetcher: fakeFetch("throw", seen), now: 1000 });
  eq(seen.length, 1, "a second look within the half minute does not ask again");
  // …unless the sending step needs what is true now.
  const fresh = await readOrangeCatProfile(ID, {
    fresh: true,
    fetcher: fakeFetch({ status: 404, body: { error: "Not found" } }, seen),
    now: 2000,
  });
  eq(fresh, { found: false, why: "gone" }, "a 404 is a page that is not public");

  forgetOrangeCatReads();
  const unasked: Array<[Answer, string]> = [
    ["throw", "a network error"],
    [{ status: 500 }, "a server error"],
    [{ status: 200, body: { data: { title: "no id" } } }, "an answer Loki cannot read"],
    [{ status: 200, body: { data: { ...row, id: PROJECT } } }, "an answer about another page"],
  ];
  for (const [answer, label] of unasked) {
    eq(
      await readOrangeCatProfile(ID, { fetcher: fakeFetch(answer), now: 0 }),
      { found: false, why: "unreachable" },
      `${label} is "could not be asked", never "gone"`,
    );
  }
  const after = await readOrangeCatProfile(ID, {
    fetcher: fakeFetch({ status: 200, body: { data: row } }),
    now: 1,
  });
  eq(after.found, true, "what could not be asked is not remembered");

  // The sending step read the page just before it wrote. The look that follows
  // must see what was written, or the owner is asked about it a second time.
  if (after.found) {
    rememberOrangeCatProfile(
      { ...after.profile, side: { ...after.profile.side, work_status: "Live and in real use." } },
      10,
    );
  }
  const written = await readOrangeCatProfile(ID, { fetcher: fakeFetch("throw"), now: 20 });
  eq(
    written.found && written.profile.side.work_status,
    "Live and in real use.",
    "what Loki just wrote is what the next look sees",
  );

  eq(
    await githubRepoIsPublic("bitbaum/tlonix", { fetcher: fakeFetch({ status: 200 }), now: 0 }),
    true,
    "a repository a signed-out reader can open is public",
  );
  eq(
    await githubRepoIsPublic("bitbaum/private", { fetcher: fakeFetch({ status: 404 }), now: 0 }),
    false,
    "one they cannot is not",
  );
  eq(
    await githubRepoIsPublic("bitbaum/slow", { fetcher: fakeFetch("throw"), now: 0 }),
    null,
    "GitHub could not be asked: not known, and not guessed",
  );
}

reads()
  .then(() => {
    console.log(`${pass}/${pass + fail} orangecat-profile cases passed`);
    if (fail > 0) process.exit(1);
  })
  .catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
