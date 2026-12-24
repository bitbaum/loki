/**
 * Where a project's checks run, changed from Loki (PRD compute-continuity
 * R949): the change arrives as one pull request, and never on the main copy.
 */
import assert from "node:assert/strict";
import { placeIn, proposeChecksPlace, readChecksPlace, withPlace } from "@/lib/checks-place";
import type { GithubCall } from "@/lib/prd/proposals";

const FILE = JSON.stringify({ whole: "github", decided: "2026-12-14", why: "Free.", note: "kept" });
const now = new Date("2026-12-24T10:00:00Z");
const repo = "corner/shop";

type Sent = { path: string; method: string; body: unknown };
/** A repository that answers; `over` replaces an answer by "METHOD path-start". */
function github(over: Record<string, { status: number; json: unknown }> = {}) {
  const sent: Sent[] = [];
  const answers: Record<string, { status: number; json: unknown }> = {
    "GET /repos/corner/shop/contents/": {
      status: 200,
      json: { content: Buffer.from(FILE).toString("base64"), sha: "file1" },
    },
    "GET /repos/corner/shop/pulls": { status: 200, json: [] },
    "GET /repos/corner/shop/git/ref/heads/main": { status: 200, json: { object: { sha: "tip" } } },
    "POST /repos/corner/shop/git/refs": { status: 201, json: {} },
    "PUT /repos/corner/shop/contents/": { status: 200, json: {} },
    "POST /repos/corner/shop/pulls": { status: 201, json: { html_url: "https://example.test/9" } },
    "DELETE /repos/corner/shop/git/refs/": { status: 204, json: null },
    "GET /repos/corner/shop": { status: 200, json: { default_branch: "main" } },
    ...over,
  };
  const call: GithubCall = async (path, init) => {
    const method = init?.method ?? "GET";
    if (init) sent.push({ path, method, body: init.body });
    const key = Object.keys(answers)
      .filter((k) => `${method} ${path}`.startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    assert.ok(key, `nobody answers ${method} ${path}`);
    return answers[key]!;
  };
  return { call, sent };
}

async function main() {
  // The three choices, read back from what is written; what else the file says is kept.
  for (const place of [
    { whole: "github" as const },
    { whole: "here" as const, machine: null },
    { whole: "here" as const, machine: "atelier" },
  ]) {
    const text = withPlace(FILE, place, "2026-12-24");
    assert.deepEqual(placeIn(text), place);
    assert.equal((JSON.parse(text) as { note: string }).note, "kept");
  }
  // Back to GitHub leaves no computer's name behind.
  const back = withPlace('{"whole":"here","machine":"atelier"}', { whole: "github" }, "2026-12-24");
  assert.ok(!back.includes("atelier"));

  const ok = github();
  assert.deepEqual(await readChecksPlace(ok.call, repo), {
    state: "ok",
    place: { whole: "github" },
    waiting: null,
  });
  assert.equal(ok.sent.length, 0, "reading changes nothing");

  const done = await proposeChecksPlace(ok.call, repo, { whole: "here", machine: "atelier" }, now);
  assert.deepEqual(done, { ok: true, url: "https://example.test/9" });
  const put = ok.sent.find((s) => s.method === "PUT")!.body as { branch: string; content: string };
  assert.match(put.branch, /^loki\/where-checks-run-/);
  assert.deepEqual(placeIn(Buffer.from(put.content, "base64").toString()), {
    whole: "here",
    machine: "atelier",
  });
  const pull = ok.sent.find((s) => s.path.endsWith("/pulls"))!.body as Record<string, string>;
  assert.equal(pull.base, "main");
  assert.equal(pull.head, put.branch);

  // One change at a time, and none that changes nothing.
  const waits = github({
    "GET /repos/corner/shop/pulls": {
      status: 200,
      json: [
        {
          html_url: "https://example.test/8",
          title: "chore(checks): the whole check runs on any computer",
          head: { ref: "loki/where-checks-run-abc" },
        },
      ],
    },
  });
  const read = await readChecksPlace(waits.call, repo);
  assert.equal(read.state === "ok" && read.waiting?.place, "any computer");
  assert.equal((await proposeChecksPlace(waits.call, repo, { whole: "github" }, now)).ok, false);
  const same = github();
  assert.equal((await proposeChecksPlace(same.call, repo, { whole: "github" }, now)).ok, false);
  assert.equal(waits.sent.length + same.sent.length, 0);

  // No file: nothing there asks it, so nothing is written. Not readable is not "none".
  const none = github({ "GET /repos/corner/shop/contents/": { status: 404, json: null } });
  assert.deepEqual(await readChecksPlace(none.call, repo), { state: "no-setting" });
  const here = { whole: "here" as const, machine: null };
  assert.equal((await proposeChecksPlace(none.call, repo, here, now)).ok, false);
  assert.equal(none.sent.length, 0);
  const down = github({ "GET /repos/corner/shop/contents/": { status: 503, json: null } });
  assert.deepEqual(await readChecksPlace(down.call, repo), { state: "unreadable" });

  // GitHub refused the pull request: Loki's own branch does not stay behind.
  const refused = github({ "POST /repos/corner/shop/pulls": { status: 422, json: null } });
  assert.equal((await proposeChecksPlace(refused.call, repo, here, now)).ok, false);
  assert.equal(refused.sent.at(-1)!.method, "DELETE");
  assert.match(refused.sent.at(-1)!.path, /refs\/heads\/loki\/where-checks-run-/);

  console.log("checks-place: ok");
}

void main();
