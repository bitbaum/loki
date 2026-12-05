// A throwaway Postgres for local DB tests where there is no Postgres, no
// Docker and no sudo (the agent box): PGlite (Postgres compiled to WASM)
// behind a minimal wire-protocol TCP shim, so postgres.js — Loki's driver and
// the sites engine's — connects to it like any server. Loopback only, no auth,
// no SSL. One PGlite, many connections: a connection holds the lock from its
// first message to Sync/Query/Flush, and for as long as it is inside a
// transaction, so transactions do not interleave.
//
// Not a production database and not a dependency: point it at any installed
// @electric-sql/pglite (scripts/dev/sites-local.sh finds one).
// Usage: node scripts/dev/pglite-pg.mjs <pglite dist/index.js> <datadir> <port>
import net from "node:net";
import { pathToFileURL } from "node:url";

const [modPath, dataDir, portArg] = process.argv.slice(2);
const { PGlite } = await import(pathToFileURL(modPath).href);
if (!modPath || !dataDir) {
  console.error("usage: pglite-pg.mjs <pglite dist/index.js> <datadir> [port]");
  process.exit(2);
}
const db = await PGlite.create(dataDir);
await db.query("select 1");
const port = Number(portArg || 54329);

let lockOwner = null;
const waiters = [];
function acquire(conn) {
  if (lockOwner === null || lockOwner === conn) {
    lockOwner = conn;
    return Promise.resolve();
  }
  return new Promise((r) => waiters.push({ conn, r }));
}
function release(conn) {
  if (lockOwner !== conn) return;
  lockOwner = null;
  const next = waiters.shift();
  if (next) {
    lockOwner = next.conn;
    next.r();
  }
}

function msg(type, body) {
  const b = Buffer.alloc(5 + body.length);
  b.write(type, 0, "latin1");
  b.writeInt32BE(4 + body.length, 1);
  body.copy(b, 5);
  return b;
}
const cstr = (s) => Buffer.concat([Buffer.from(s), Buffer.from([0])]);

/** Last ReadyForQuery status byte in a backend response, or null. */
function readyStatus(buf) {
  let i = 0,
    st = null;
  while (i + 5 <= buf.length) {
    const t = String.fromCharCode(buf[i]);
    const len = buf.readInt32BE(i + 1);
    if (t === "Z" && len === 5) st = String.fromCharCode(buf[i + 5]);
    i += 1 + len;
  }
  return st;
}

let connId = 0;
net
  .createServer((sock) => {
    const conn = ++connId;
    let buf = Buffer.alloc(0);
    let started = false;
    let busy = false;
    let pending = []; // frontend messages awaiting a Sync/Query boundary

    async function pump() {
      if (busy) return;
      busy = true;
      try {
        for (;;) {
          if (!started) {
            if (buf.length < 8) break;
            const len = buf.readInt32BE(0);
            if (buf.length < len) break;
            const code = buf.readInt32BE(4);
            buf = buf.subarray(len);
            if (code === 80877103 || code === 80877104) {
              sock.write("N"); // no SSL / GSS
              continue;
            }
            started = true;
            sock.write(
              Buffer.concat([
                msg("R", Buffer.from([0, 0, 0, 0])),
                msg("S", Buffer.concat([cstr("server_version"), cstr("17.5")])),
                msg("S", Buffer.concat([cstr("client_encoding"), cstr("UTF8")])),
                msg("S", Buffer.concat([cstr("server_encoding"), cstr("UTF8")])),
                msg("S", Buffer.concat([cstr("DateStyle"), cstr("ISO, MDY")])),
                msg("S", Buffer.concat([cstr("integer_datetimes"), cstr("on")])),
                msg("S", Buffer.concat([cstr("standard_conforming_strings"), cstr("on")])),
                msg("K", Buffer.from([0, 0, 0, conn, 0, 0, 0, 1])),
                msg("Z", Buffer.from("I")),
              ]),
            );
            continue;
          }
          if (buf.length < 5) break;
          const type = String.fromCharCode(buf[0]);
          const len = buf.readInt32BE(1);
          if (buf.length < 1 + len) break;
          const m = buf.subarray(0, 1 + len);
          buf = buf.subarray(1 + len);
          if (type === "X") {
            release(conn);
            sock.end();
            return;
          }
          pending.push(m);
          if (type !== "S" && type !== "Q" && type !== "H") continue;
          const batch = Buffer.concat(pending);
          pending = [];
          await acquire(conn);
          let out;
          try {
            out = Buffer.from(await db.execProtocolRaw(new Uint8Array(batch)));
          } catch (e) {
            console.error(`conn ${conn}:`, e?.message ?? e);
            out = Buffer.alloc(0);
          }
          const st = readyStatus(out);
          if (st === "I" || st === null) release(conn);
          if (!sock.destroyed) sock.write(out);
        }
      } finally {
        busy = false;
      }
    }

    sock.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      pump().catch((e) => console.error(e));
    });
    sock.on("close", () => release(conn));
    sock.on("error", () => release(conn));
  })
  .listen(port, "127.0.0.1", () => console.log(`pglite shim on 127.0.0.1:${port} (${dataDir})`));
