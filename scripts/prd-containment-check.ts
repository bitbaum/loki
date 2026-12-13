// The launch check of a handed-over PRD build (redesign PRD 2.7, R0.4).
//
// Reads the NAMES of the variables in this environment (never a value) and two
// facts about the filesystem, prints the record, and exits 1 when the session
// holds something it must not. Run it inside the terminal that will host the
// build:
//
//   npx tsx scripts/prd-containment-check.ts [--out <file>]
import { accessSync, constants, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { checkContainment, renderContainmentRecord } from "@/lib/prd-build/containment";

function readable(dir: string): boolean {
  try {
    accessSync(dir, constants.R_OK);
    readdirSync(dir);
    return true;
  } catch {
    return false;
  }
}

const result = checkContainment(Object.keys(process.env), {
  sshKeysReadable: readable(join(homedir(), ".ssh")),
  productionPathReadable: readable("/opt/loki/app"),
});
const record = renderContainmentRecord(result, new Date());
const outAt = process.argv.indexOf("--out");
if (outAt !== -1 && process.argv[outAt + 1]) writeFileSync(process.argv[outAt + 1], record);
process.stdout.write(record);
process.exit(result.pass ? 0 : 1);
