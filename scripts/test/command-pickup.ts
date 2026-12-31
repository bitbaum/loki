/**
 * How long a command waits before the computer it is for has it.
 *
 * Drives the real polling loop (desktop/src/main/poller.ts) against a
 * stand-in for Loki, its bridge and the screen helper, and measures the time
 * from "queued" to "answered".
 *
 * Why: on 31 Dec 2026 a request to show a screen was picked up 94 seconds
 * after it was queued. Every new command woke the loop by ending the poll
 * that was on its way. When the server had already claimed a command for
 * that poll, the reply went nowhere and the command sat claimed until its
 * 90-second lease ran out. Nothing measured pickup time.
 *
 * Run: npx tsx scripts/test/command-pickup.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer as createSocketServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "loki-command-pickup-"));
process.env.HOME = home;
// The done-markers of handled commands go where the test can throw them away.
process.env.TMPDIR = home;
mkdirSync(join(home, ".loki"), { recursive: true });
mkdirSync(join(home, ".config", "loki"), { recursive: true });
// Taking the screen permission back also tells the desktop's own permission
// store, through `flatpak`. A stand-in comes first on the path, so the test
// never changes the permissions of the computer it runs on.
mkdirSync(join(home, "bin"), { recursive: true });
const flatpakSaid = join(home, "flatpak-said");
writeFileSync(join(home, "bin", "flatpak"), `#!/bin/sh\necho "$@" >> "${flatpakSaid}"\n`);
chmodSync(join(home, "bin", "flatpak"), 0o755);
process.env.PATH = `${join(home, "bin")}:${process.env.PATH ?? ""}`;
// Proven before anything runs: were the real program found instead, this
// harmless word makes it fail here, long before the revoke further down.
execFileSync("flatpak", ["stand-in-check"], { stdio: "ignore" });
assert.match(
  readFileSync(flatpakSaid, "utf8"),
  /^stand-in-check$/m,
  "the stand-in is the flatpak this test runs",
);
const machine = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
writeFileSync(join(home, ".loki", "machine-id"), `${machine}\n`);
writeFileSync(join(home, ".config", "loki", "loki-desktop-token"), "ck_test\n");

/** The loop rests this long between looks when nothing wakes it. */
const IDLE_MS = 2_000;
/** The lease a claimed command used to wait out when its reply was lost. */
const LEASE_MS = 90_000;

type Row = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  queuedAt: number;
  claimed: boolean;
  takenByPoller?: string;
  handedOver: number;
  answeredAt?: number;
  answer?: { ok?: boolean; error?: string; warning?: string };
};
type Poll = { at: number; poller: string; holding: string[]; endedByAsker: boolean };

const rows: Row[] = [];
const polls: Poll[] = [];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms: number): Promise<number> {
  const began = Date.now();
  for (let i = 0; i < ms / 10 && !ok(); i++) await sleep(10);
  assert(ok(), `${what} (waited ${Date.now() - began} ms)`);
  return Date.now() - began;
}

// What the stand-in does with the next poll, for one poll.
let holdReplyMs = 0;
let loseReply = false;
let handAgain: string | null = null;
let onPoll: (() => void) | null = null;

/** The server's rule, as src/db/queries/pending-commands.ts has it. */
function claim(poller: string, holding: string[]): Row | null {
  // Claimed for this very process, unanswered and not in its hands: the
  // reply that carried it never arrived. A poll that names no process (an
  // older Loki Desktop) is handed nothing a second time.
  const lost = poller
    ? rows.find(
        (row) =>
          row.claimed &&
          row.takenByPoller === poller &&
          !row.answeredAt &&
          !holding.includes(row.id),
      )
    : undefined;
  if (lost) return lost;
  const next = rows.find((row) => !row.claimed && !row.answeredAt);
  if (next) {
    next.claimed = true;
    next.takenByPoller = poller;
  }
  return next ?? null;
}

let stream: ServerResponse | null = null;
function queue(type: string, payload: Record<string, unknown>): Row {
  const row: Row = {
    id: randomUUID(),
    type,
    payload,
    queuedAt: Date.now(),
    claimed: false,
    handedOver: 0,
  };
  rows.push(row);
  // The bridge tells every computer of the account that a command arrived.
  stream?.write(
    `event: change\ndata: ${JSON.stringify({ t: "pending_commands", op: "INSERT", k: row.id })}\n\n`,
  );
  return row;
}

const loki = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? "/", "http://stand-in");
  if (url.pathname === "/bridge") {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write(": connected\n\n");
    stream = res;
    return;
  }
  if (req.method === "GET" && url.pathname === "/api/control/commands") {
    const poll: Poll = {
      at: Date.now(),
      poller: url.searchParams.get("poller") ?? "",
      holding: (url.searchParams.get("holding") ?? "").split(",").filter(Boolean),
      endedByAsker: false,
    };
    polls.push(poll);
    res.on("close", () => {
      if (!res.writableFinished) poll.endedByAsker = true;
    });
    const wait = holdReplyMs;
    const lose = loseReply;
    const again = handAgain;
    holdReplyMs = 0;
    loseReply = false;
    handAgain = null;
    onPoll?.();
    onPoll = null;
    if (wait) await sleep(wait);
    // Claimed when the reply is written, whether or not anybody still listens:
    // the real route does not learn that the asker went away.
    const row = again
      ? (rows.find((r) => r.id === again) ?? null)
      : claim(poll.poller, poll.holding);
    if (row) row.handedOver++;
    if (lose) {
      // The reply is lost on the way.
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        command: row ? { id: row.id, type: row.type, payload: row.payload } : null,
      }),
    );
    return;
  }
  if (req.method === "PATCH" && url.pathname.startsWith("/api/control/commands/")) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const row = rows.find((r) => r.id === url.pathname.split("/").pop());
    if (row && !row.answeredAt) {
      row.answeredAt = Date.now();
      row.answer = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Row["answer"];
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end("{}");
});

// The screen helper in the person's desktop session: a start waits there for
// the person's answer, a stop is done at once.
const helperAsked: Array<{ type: string; sessionId: string; at: number }> = [];
let answerStart: (() => void) | null = null;
const helper = createSocketServer((socket: Socket) => {
  let buf = "";
  socket.on("error", () => socket.destroy());
  socket.on("data", (chunk) => {
    buf += String(chunk);
    if (!buf.includes("\n")) return;
    const msg = JSON.parse(buf.slice(0, buf.indexOf("\n"))) as { type: string; sessionId: string };
    helperAsked.push({ type: msg.type, sessionId: msg.sessionId, at: Date.now() });
    const done = () => socket.end(JSON.stringify({ ok: true }) + "\n");
    if (msg.type === "remote_start") answerStart = done;
    else done();
  });
});

let n = 0;
const check = async (name: string, fn: () => Promise<string | void>) => {
  const measured = await fn();
  n++;
  console.log(`  ✓ ${name}${measured ? ` — ${measured}` : ""}`);
};

async function main() {
  await new Promise<void>((done) => loki.listen(0, "127.0.0.1", done));
  const addr = loki.address();
  const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  process.env.LOKI_WEB_URL = base;
  process.env.LOKI_BRIDGE_URL = `${base}/bridge`;
  await new Promise<void>((done) => helper.listen(join(home, ".loki", "screen-helper.sock"), done));

  const quiet = { log: console.log, warn: console.warn, info: console.info };
  const said: string[] = [];
  console.log = (...args) =>
    String(args[0]).startsWith("  ✓") ? quiet.log(...args) : said.push(args.join(" "));
  console.warn = (...args) => said.push(args.join(" "));
  console.info = (...args) => said.push(args.join(" "));

  const poller = await import("../../desktop/src/main/poller");
  poller.startPoller();
  try {
    await until(
      "the loop polls and the bridge is connected",
      () => polls.length > 0 && !!stream,
      5000,
    );
    const me = polls[0]!.poller;
    assert.match(me, /^[0-9a-f-]{36}$/, "every poll says which process asks");

    await check("a command queued while the loop rests is picked up at once", async () => {
      // Just after a look that found nothing: the next one is two seconds away.
      const seen = polls.length;
      await until("the next look", () => polls.length > seen, IDLE_MS + 1500);
      await sleep(100);
      const row = queue("no-such-command", {});
      // The next look is at least 1900 ms away, so anything under 1500 ms
      // was woken. Generous on purpose: four test files share one runner.
      const took = await until("it is answered", () => !!row.answeredAt, 1800);
      assert(took < 1500, `picked up in ${took} ms, not at the next look`);
      assert.equal(row.answer?.ok, false, "an unknown command is refused, and that is an answer");
      return `${took} ms (a look is every ${IDLE_MS} ms)`;
    });

    await check("a wake never ends the poll that is on its way", async () => {
      // The server is answering a poll when a command arrives for the
      // account. It claims that command for this very poll.
      const seen = polls.length;
      holdReplyMs = 400;
      const arrived: Row[] = [];
      onPoll = () => {
        arrived.push(queue("no-such-command", {}));
      };
      await until("the held poll arrives", () => arrived.length > 0, IDLE_MS + 1500);
      const row = arrived[0]!;
      const held = polls[seen]!;
      const took = await until("it is answered", () => !!row.answeredAt, 3000);
      assert.equal(held.endedByAsker, false, "the poll was left to finish");
      assert.equal(row.handedOver, 1, "handed over once, in that poll's own reply");
      assert(took < 2500, `answered in ${took} ms`);
      return `${took} ms, where it used to wait out a ${LEASE_MS / 1000}-second lease`;
    });

    await check("a reply lost on the way is asked for again, not waited out", async () => {
      const seen = polls.length;
      loseReply = true;
      const row = queue("no-such-command", {});
      const took = await until("it is answered", () => !!row.answeredAt, 8000);
      assert.equal(row.handedOver, 2, "claimed in the lost reply, handed over again in the next");
      assert(
        polls.slice(seen).every((poll) => poll.poller === me),
        "the same process asks again, so the server knows whose claim it is",
      );
      assert(took < 5000, `answered in ${took} ms`);
      assert(took < LEASE_MS / 10);
      return `${took} ms after it was queued`;
    });

    await check("a question to the person does not hold up the next command", async () => {
      const sessionId = randomUUID();
      const start = queue("remote_start", { sessionId, permission: "view" });
      await until("the helper is asking the person", () => answerStart !== null, 3000);
      // Somebody asks for something else on that computer meanwhile.
      const other = queue("no-such-command", {});
      const took = await until("the other command is answered", () => !!other.answeredAt, 3000);
      assert.equal(start.answeredAt, undefined, "the question is still open");
      assert(took < 1500, `answered in ${took} ms while the question was open`);
      const after = polls.filter((poll) => poll.at >= other.queuedAt);
      assert(
        after.some((poll) => poll.holding.includes(start.id)),
        "each poll says the question is in hand",
      );

      // An older server hands the open question over again when its lease
      // runs out. It is in hand: the person is not asked a second time.
      const seen = polls.length;
      handAgain = start.id;
      await until("the next look", () => polls.length > seen + 1, IDLE_MS * 2 + 1500);
      assert.equal(
        helperAsked.filter((ask) => ask.type === "remote_start").length,
        1,
        "asked once, however often it is handed over",
      );

      // The one who asked gives up: the Stop gets through to the question.
      const stop = queue("remote_stop", { sessionId });
      const stopped = await until(
        "the stop reaches the helper",
        () => helperAsked.some((ask) => ask.type === "remote_stop" && ask.sessionId === sessionId),
        3000,
      );
      assert.equal(start.answeredAt, undefined);
      await until("the stop is answered", () => !!stop.answeredAt, 2000);

      answerStart?.();
      await until("the question's own answer arrives", () => !!start.answeredAt, 3000);
      assert.equal(start.answer?.ok, true);
      return `other command in ${took} ms, Stop in ${stopped} ms, with the question open`;
    });

    await check("work that goes on beside the loop is not handed over again", async () => {
      // An update downloads for minutes and answers when it is done. The loop
      // moves on at once, and the command is unanswered all that time.
      const hook = await import("../../desktop/src/main/app-update-hook");
      let finish: (() => void) | null = null;
      hook.setAppUpdater(
        () =>
          new Promise((done) => {
            finish = () => done({ answer: { state: "by-hand", why: "system" } });
          }),
      );
      const update = queue("app_update", {});
      await until("the update is under way", () => finish !== null, 3000);
      const seen = polls.length;
      // Somebody asks for something else on that computer meanwhile.
      const other = queue("no-such-command", {});
      const took = await until("the other command is answered", () => !!other.answeredAt, 3000);
      assert(took < 1500, `answered in ${took} ms while the update went on`);
      // Two more looks: a loop that is handed the update again and again
      // never rests, and makes dozens in this time.
      await until("two more looks", () => polls.length > seen + 2, IDLE_MS * 2 + 1500);
      await sleep(IDLE_MS + 300);
      const during = polls.slice(seen);
      assert.equal(update.answeredAt, undefined, "the update is still going on");
      assert.equal(update.handedOver, 1, "handed over once, however long it takes");
      assert(
        during.every((poll) => poll.holding.includes(update.id)),
        "each poll says the update is in hand",
      );
      assert(during.length <= 8, `the loop rested between looks (${during.length} polls)`);

      (finish as (() => void) | null)?.();
      await until("the update's own answer arrives", () => !!update.answeredAt, 3000);
      assert.equal(update.answer?.ok, true);
      const after = polls.length;
      await until("the next look", () => polls.length > after, IDLE_MS + 1500);
      assert(!polls.at(-1)!.holding.includes(update.id), "answered, so no longer in hand");
      return `other command in ${took} ms, ${during.length} looks while the update went on`;
    });

    await check(
      "taking the screen permission back reaches the helper that shows the screen",
      async () => {
        // The permission the person once gave at this computer, as it is saved.
        const saved = ["remote-view-token", "remote-control-token"].map((name) =>
          join(home, ".loki", name),
        );
        for (const file of saved) writeFileSync(file, "restore\n");
        const revoke = queue("remote_revoke", {});
        const took = await until(
          "the helper hears of it",
          () => helperAsked.some((ask) => ask.type === "remote_revoke"),
          IDLE_MS + 1500,
        );
        await until("the revoke is answered", () => !!revoke.answeredAt, 2000);
        assert.equal(revoke.answer?.ok, true);
        assert(
          saved.every((file) => !existsSync(file)),
          "the saved permission is gone: the next view asks again",
        );
        const told = readFileSync(flatpakSaid, "utf8");
        assert.match(told, /permission-set kde-authorized screencast loki-desktop no/);
        assert.match(told, /permission-set kde-authorized remote-desktop loki-desktop no/);
        return `${took} ms`;
      },
    );

    await check("nothing was handled twice and nothing was lost", async () => {
      assert(
        rows.every((row) => row.answeredAt),
        "every command got its answer",
      );
      const started = said.filter((line) => /claimed remote_start/.test(line)).length;
      assert.equal(started, 1, "the question was started once");
      // The open question waited for its person; everything else was quick.
      const quick = rows.filter((row) => row.type !== "remote_start");
      const slowest = Math.max(...quick.map((row) => (row.answeredAt ?? 0) - row.queuedAt));
      assert(slowest < 8000, `slowest pickup ${slowest} ms`);
      return `${rows.length} commands, slowest pickup ${slowest} ms`;
    });
  } catch (error) {
    quiet.log(said.slice(-25).join("\n"));
    throw error;
  } finally {
    Object.assign(console, quiet);
    poller.stopPoller();
    stream?.end();
    loki.close();
    helper.close();
  }
  console.log(`command-pickup: ${n} checks passed`);
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
