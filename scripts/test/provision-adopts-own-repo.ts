/**
 * A provision that GitHub refuses with 422 "name already exists" links the
 * repository Loki itself made for that project, and nothing else.
 * Run: npx tsx scripts/test/provision-adopts-own-repo.ts
 *
 * 2026-11-19: Hendlar's provision created bitbaum/hendlar (starter commit and
 * all), then Loki restarted before the link was written. Every retry since
 * asked GitHub to create it again and got 422, so the project could never
 * start. The fix reads the repo back and adopts it — only when it carries the
 * exact stamp Loki puts on its own repos, so a hand-made repository of the
 * same name is never taken over.
 */
import assert from "node:assert/strict";
import {
  findLokiStartedRepo,
  isLokiStartedRepo,
  isNameTakenRefusal,
  lokiRepoDescription,
} from "../../src/lib/github-provision";

const ours = {
  name: "hendlar",
  owner: { login: "bitbaum" },
  description: "Started from Loki · Hendlar",
};

// ---- which refusals are "name taken" -------------------------------------
assert.equal(isNameTakenRefusal(422, "name already exists on this account"), true);
assert.equal(
  isNameTakenRefusal(422, "Repository creation failed."),
  false,
  "other 422s fail as before",
);
assert.equal(isNameTakenRefusal(403, "name already exists on this account"), false);
assert.equal(isNameTakenRefusal(422, undefined), false);

// ---- the stamp -------------------------------------------------------------
assert.equal(lokiRepoDescription("Hendlar"), "Started from Loki · Hendlar");
assert.equal(isLokiStartedRepo(ours, "Hendlar", "bitbaum"), true);
assert.equal(
  isLokiStartedRepo({ ...ours, owner: { login: "BitBaum" } }, "Hendlar", "bitbaum"),
  true,
);
assert.equal(
  isLokiStartedRepo({ ...ours, description: "my own thing" }, "Hendlar", "bitbaum"),
  false,
  "a repo a person made by hand is never adopted",
);
assert.equal(isLokiStartedRepo({ ...ours, description: null }, "Hendlar", "bitbaum"), false);
assert.equal(
  isLokiStartedRepo({ ...ours, owner: { login: "catomean" } }, "Hendlar", "bitbaum"),
  false,
  "only the fleet's org",
);
assert.equal(
  isLokiStartedRepo(ours, "Hendlar Portal", "bitbaum"),
  false,
  "the slug must be the one this project would get",
);

// ---- reading it back (fetch stubbed) -------------------------------------
const realFetch = globalThis.fetch;
async function withFetch<T>(
  answer: (url: string) => Response | Promise<Response>,
  fn: () => Promise<T>,
): Promise<{ value: T; urls: string[] }> {
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    urls.push(url);
    return answer(url);
  }) as typeof fetch;
  try {
    return { value: await fn(), urls };
  } finally {
    globalThis.fetch = realFetch;
  }
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const repoBody = {
  id: 1,
  name: "hendlar",
  full_name: "bitbaum/hendlar",
  html_url: "https://github.com/bitbaum/hendlar",
  ssh_url: "git@github.com:bitbaum/hendlar.git",
  clone_url: "https://github.com/bitbaum/hendlar.git",
  private: true,
  owner: { login: "bitbaum" },
  description: "Started from Loki · Hendlar",
};

(async () => {
  {
    const { value, urls } = await withFetch(
      () => json(repoBody),
      () => findLokiStartedRepo("t", "Hendlar"),
    );
    assert.equal(value?.full_name, "bitbaum/hendlar");
    assert.equal(urls.length, 1);
    assert.match(urls[0]!, /\/repos\/bitbaum\/hendlar$/);
  }
  {
    const { value } = await withFetch(
      () => json({ ...repoBody, description: "hand made" }),
      () => findLokiStartedRepo("t", "Hendlar"),
    );
    assert.equal(value, null, "not stamped by Loki → not adopted");
  }
  {
    const { value } = await withFetch(
      () => json({ message: "Not Found" }, 404),
      () => findLokiStartedRepo("t", "Hendlar"),
    );
    assert.equal(value, null);
  }
  {
    const { value } = await withFetch(
      () => {
        throw new Error("network down");
      },
      () => findLokiStartedRepo("t", "Hendlar"),
    );
    assert.equal(value, null, "unknown is never adoption");
  }
  console.log("provision-adopts-own-repo: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
