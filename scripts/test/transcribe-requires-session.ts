/**
 * /api/beacon/transcribe spends Groq or local Whisper. It must refuse a
 * caller with no session, and still keep the per-IP limit.
 *
 * Run: npx tsx scripts/test/transcribe-requires-session.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync("src/app/api/beacon/transcribe/route.ts", "utf8");
const alias = readFileSync("src/app/api/control/transcribe/route.ts", "utf8");

assert.match(route, /checkRateLimit\(`transcribe:/, "IP limit stays");
assert.match(route, /getApiUserId\(\)/, "session is read");
assert.match(
  route,
  /if \(!userId\) return NextResponse\.json\(\{ error: "Unauthorized" \}, \{ status: 401 \}\)/,
  "no session is 401",
);
assert.ok(
  route.indexOf("if (!userId)") < route.indexOf("req.formData()"),
  "401 happens before any audio is read or Whisper is called",
);
assert.match(alias, /export \{ POST \} from "@\/app\/api\/beacon\/transcribe\/route"/);

console.log("transcribe-requires-session: 5 checks");
