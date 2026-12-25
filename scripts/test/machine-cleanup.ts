/**
 * Cleaning up a machine on a real folder tree (redesign PRD 7.4, R74): unpushed
 * work, a folder a session uses, a link that leads out and a backup all stay,
 * even when the confirmed plan is asked for; only the plan that was confirmed
 * runs, once, and while it is fresh.
 *
 * Run: npx tsx scripts/test/machine-cleanup.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCleanupAnswer } from "@/lib/machines/cleanup-answer";
import { cleanupWords } from "@/lib/machines/cleanup-record";

for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"]) {
  delete process.env[k];
}

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "loki-clean-")));
process.env.HOME = home; // the record is written under the home folder

const git = (dir: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-C",
      dir,
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "-c",
      "core.hooksPath=/dev/null",
    ].concat(args),
    { stdio: ["ignore", "pipe", "pipe"] },
  );
const write = (file: string, text = "x") => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

async function main() {
  assert.equal(os.homedir(), home, "the test must not touch the real home folder");
  const { planCleanup, runCleanup, lastCleanupRecord, walkedSize, cacheFolders } =
    await import("../../desktop/src/main/machine-cleanup");

  const remote = path.join(home, "remote.git");
  const devRoot = path.join(home, "dev");
  const primary = path.join(devRoot, "heidi");
  const worktrees = path.join(home, ".loki", "worktrees");
  fs.mkdirSync(remote);
  git(remote, "init", "-q", "--bare");
  fs.mkdirSync(primary, { recursive: true });
  git(primary, "init", "-q", "-b", "main");
  write(path.join(primary, ".gitignore"), ".next\nnode_modules\n.env\n");
  git(primary, "add", ".");
  git(primary, "commit", "-q", "-m", "init");
  git(primary, "remote", "add", "origin", remote);
  git(primary, "push", "-q", "origin", "main");
  const lane = (name: string) => {
    const dir = path.join(worktrees, `heidi-${name}`, name);
    git(primary, "worktree", "add", "-q", "-b", `fc/${name}`, dir, "origin/main");
    return dir;
  };
  const finished = lane("aaaaaaaa");
  write(path.join(finished, ".next", "cache.bin"), "y".repeat(100_000));
  fs.symlinkSync(primary, path.join(finished, "node_modules"));
  const edited = lane("bbbbbbbb");
  write(path.join(edited, "notes.md"));
  const unpushed = lane("cccccccc");
  write(path.join(unpushed, "work.md"));
  git(unpushed, "add", ".");
  git(unpushed, "commit", "-q", "-m", "only here");
  const inUse = lane("dddddddd");
  const secret = lane("eeeeeeee");
  write(path.join(secret, ".env"), "KEY=written by hand");
  const changing = lane("ffffffff");
  write(path.join(primary, ".next", "build.bin"), "z".repeat(50_000));
  write(path.join(home, ".cache", "pnpm", "store"), "p".repeat(50_000));
  write(path.join(home, "keep", "photo"));
  fs.symlinkSync(path.join(home, "keep"), path.join(home, ".cache", "yarn"));
  write(path.join(home, ".loki", "backups", "2026.tar"));

  const places = { home, worktrees, devRoot, personalComputer: false, podman: false };
  const use = { folders: [path.join(inUse, "src")], working: false };
  // Two days later everything here is old enough.
  let now = Date.now() + 2 * 86_400_000;
  const clock = () => now;

  const plan = await planCleanup(places, use, clock);
  const going = plan.remove.map((r) => path.relative(home, r.path)).sort();
  assert.deepEqual(going, [
    ".cache/pnpm",
    ".loki/worktrees/heidi-aaaaaaaa/aaaaaaaa",
    ".loki/worktrees/heidi-ffffffff/ffffffff",
    "dev/heidi/.next",
  ]);
  assert.ok(plan.bytes > 150_000, "what goes is measured");
  const why = (p: string) => plan.kept.find((k) => k.path === p)?.why ?? "";
  assert.match(why(edited), /uncommitted/);
  assert.match(why(unpushed), /no remote branch/);
  assert.match(why(inUse), /session uses it/);
  assert.match(why(secret), /uncommitted/, "a hand-written .env that git ignores is work");
  assert.match(why(path.join(home, ".cache", "yarn")), /outside the folders/);
  const backup = plan.kept.find((k) => k.path === path.join(home, ".loki", "backups"))!;
  assert.match(backup.why, /backup/);
  assert.ok(backup.bytes !== null, "a backup is shown with its size");

  // What the page is given back: the whole plan, or an error, never a part.
  const shown = readCleanupAnswer({ ok: true, text: JSON.stringify({ plan }) });
  assert.equal(shown.status, "plan");
  const odd = { ...plan, remove: [...plan.remove, { id: "x", kind: "database", path: "/" }] };
  assert.equal(
    readCleanupAnswer({ ok: true, text: JSON.stringify({ plan: odd }) }).status,
    "error",
  );

  // Another plan, and a stale one, do nothing.
  const inUseNow = async () => use;
  assert.deepEqual(await runCleanup("00000000", places, inUseNow, clock), {
    ok: false,
    why: "another plan",
  });
  now += 16 * 60_000;
  assert.deepEqual(await runCleanup(plan.id, places, inUseNow, clock), { ok: false, why: "stale" });
  now -= 16 * 60_000;
  assert.ok(fs.existsSync(finished));

  // Confirmed. Work left in a folder after the plan was made keeps it.
  write(path.join(changing, "new-work.md"));
  const done = await runCleanup(plan.id, places, inUseNow, clock);
  assert.ok(done.ok);
  assert.equal(done.record.removed, 3);
  assert.equal(done.record.left, 1);
  assert.ok(!fs.existsSync(finished) && !fs.existsSync(path.join(home, ".cache", "pnpm")));
  assert.ok(!fs.existsSync(path.join(primary, ".next")));
  for (const kept of [changing, edited, unpushed, inUse, secret, primary]) {
    assert.ok(fs.existsSync(kept), `${kept} must stay`);
  }
  assert.ok(fs.existsSync(path.join(primary, ".gitignore")), "a link is not followed");
  assert.ok(fs.existsSync(path.join(home, "keep", "photo")));
  assert.deepEqual(lastCleanupRecord(), done.record);
  assert.match(cleanupWords(done.record), /^Cleaned up 3 things.* 1 was left/);
  assert.deepEqual(await runCleanup(plan.id, places, inUseNow, clock), {
    ok: false,
    why: "already confirmed",
  });

  // Nothing known about what is in use: nothing goes.
  const blind = await planCleanup(places, { folders: null, working: true }, clock);
  assert.deepEqual(blind.remove, []);
  // On a person's own computer: Loki's own folders, the caches named one by
  // one, and the trash that person filled. A look-alike or a link stays.
  write(path.join(home, ".cache", "pnpm", "store"), "p".repeat(50_000));
  write(path.join(home, ".cache", "photos-app", "album"));
  write(path.join(home, ".local", "share", "Trash", "files", "old.iso"), "t".repeat(50_000));
  const personal = { ...places, devRoot: null, personalComputer: true };
  const own = await planCleanup(personal, use, clock);
  const mayGo = [path.join(home, ".cache", "pnpm"), path.join(home, ".local", "share", "Trash")];
  assert.ok(
    own.remove.every((r) => r.path.startsWith(path.join(home, ".loki")) || mayGo.includes(r.path)),
  );
  for (const dir of mayGo)
    assert.ok(
      own.remove.some((r) => r.path === dir),
      `${dir} may go`,
    );
  assert.ok(
    own.kept.some((k) => k.path === path.join(home, ".cache", "yarn")),
    "a link stays",
  );
  assert.ok(Array.isArray(own.largest), "and what takes the most room is shown");
  assert.deepEqual(readCleanupAnswer({ ok: true, text: JSON.stringify({ plan: own }) }), {
    status: "plan",
    plan: own,
  });
  // Thrown away today: it may still be wanted.
  const today = await planCleanup(personal, use, Date.now);
  assert.ok(!today.remove.some((r) => r.kind === "trash"));
  // Shared machines never touch anybody's trash.
  assert.ok(!(await planCleanup(places, use, clock)).remove.some((r) => r.kind === "trash"));
  assert.ok((await walkedSize(path.join(home, ".cache", "pnpm")))! >= 50_000);
  assert.deepEqual(
    cacheFolders("/u", "darwin").filter((d) => !d.startsWith("/u/")),
    [],
  );
  console.log("machine-cleanup: ok");
}

main()
  .then(() => fs.rmSync(home, { recursive: true, force: true }))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
