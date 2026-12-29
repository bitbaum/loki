/**
 * Adding a computer with one yes in the browser: Loki Desktop's half, over a
 * real 127.0.0.1. Only the page it opened is answered, the grant and its
 * secret go to Loki once, and asking again ends the ask before.
 */
import assert from "node:assert/strict";
import {
  CHALLENGE_RE,
  DESKTOP_GRANT_RE,
  DESKTOP_VERIFIER_RE,
  DESKTOP_WINDOW_PATH,
  DESKTOP_WINDOW_URL,
  WINDOW_CODE_RE,
  challengeOf,
  newDesktopGrant,
  newDesktopVerifier,
  newWindowCode,
  readConnectAsk,
} from "../../src/lib/machines/desktop-connect";
import { DESKTOP_REFUSED, returnAddress } from "../../src/lib/machines/desktop-return";
import { pairingHash } from "../../src/lib/machines/pairing";
import { autostartEntry } from "../../desktop/src/main/autostart-entry";
import { connectInBrowser } from "../../desktop/src/main/connect";

const BASE = "https://loki.example";
const read = (url: string) => readConnectAsk(Object.fromEntries(new URL(url).searchParams));

async function main() {
  assert.match(newDesktopGrant(), DESKTOP_GRANT_RE);
  assert.match(newDesktopVerifier(), DESKTOP_VERIFIER_RE);
  assert.match(newWindowCode(), WINDOW_CODE_RE);
  assert.equal(challengeOf("x"), pairingHash("x"), "the server compares the same hash");

  assert.ok(DESKTOP_WINDOW_URL.endsWith(DESKTOP_WINDOW_PATH));

  const good = { port: "40000", state: "a".repeat(32), challenge: "b".repeat(64), name: "desk" };
  assert.equal(readConnectAsk(good)?.port, 40000);
  for (const bad of [
    { port: "80" },
    { port: "70000" },
    { port: "40000@evil.example" },
    { state: "short" },
    { challenge: "x" },
    { challenge: undefined },
  ])
    assert.equal(readConnectAsk({ ...good, ...bad }), null, JSON.stringify(bad));
  assert.equal(new URL(returnAddress({ port: 40000, state: "s" }, "g")).hostname, "127.0.0.1");

  // A yes: the browser brings the grant back, Loki gets it with the secret.
  const sent: Array<{ grant: string; verifier: string }> = [];
  const grant = newDesktopGrant();
  let challenge = "";
  const answer = await connectInBrowser({
    base: BASE,
    name: "Dell Latitude 5420",
    fetcher: (async (url: URL, init: RequestInit) => {
      assert.equal(String(url), `${BASE}/api/agent/pair/desktop`);
      sent.push(JSON.parse(String(init.body)));
      return Response.json({
        token: "ck_x",
        window: "win_x",
        machineId: "11111111-1111-4111-8111-111111111111",
        machineKey: `mk_${"ab".repeat(32)}`,
      });
    }) as unknown as typeof fetch,
    open: async (url) => {
      const ask = read(url);
      assert.ok(ask && url.startsWith(`${BASE}/add-computer?`));
      assert.match(ask.challenge, CHALLENGE_RE);
      assert.equal(ask.name, "Dell Latitude 5420");
      challenge = ask.challenge;
      const stranger = await fetch(returnAddress({ ...ask, state: "0".repeat(32) }, grant));
      assert.equal(stranger.status, 404, "another page's answer is nobody's");
      const back = await fetch(returnAddress(ask, grant), { redirect: "manual" });
      assert.equal(back.status, 302);
      assert.equal(back.headers.get("location"), `${BASE}/add-computer?done=1`);
    },
  });
  assert.deepEqual(answer, {
    ok: true,
    token: "ck_x",
    window: "win_x",
    machineId: "11111111-1111-4111-8111-111111111111",
    machineKey: `mk_${"ab".repeat(32)}`,
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.grant, grant);
  assert.equal(challengeOf(sent[0]!.verifier), challenge, "the secret behind the page's hash");

  // A no ends the waiting at once, and nothing is collected.
  const refused = await connectInBrowser({
    base: BASE,
    name: "a",
    fetcher: (() => assert.fail("nothing to collect after a no")) as unknown as typeof fetch,
    open: async (url) => {
      const ask = read(url);
      assert.equal(ask?.hearsNo, true);
      const res = await fetch(returnAddress(ask!, DESKTOP_REFUSED), { redirect: "manual" });
      assert.equal(res.headers.get("location"), `${BASE}/add-computer?refused=1`);
    },
  });
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? "" : refused.error, /said no/);

  // Asked again, the first ask ends; nobody says yes to the second in time.
  const first = connectInBrowser({ base: BASE, name: "a", open: () => {} });
  const second = connectInBrowser({ base: BASE, name: "a", open: () => {}, waitMs: 50 });
  assert.deepEqual(await first, { ok: false, error: "again" });
  assert.equal((await second).ok, false);

  // The folder of the .deb has a space in its name.
  assert.match(
    autostartEntry("/opt/Loki Desktop/loki-desktop", ["--background"]),
    /^Exec="\/opt\/Loki Desktop\/loki-desktop" --background$/m,
  );
  console.log("desktop-connect: ok");
}

void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
