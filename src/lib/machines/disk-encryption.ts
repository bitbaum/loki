/**
 * Whether this Linux disk is encrypted. LUKS shows as lsblk TYPE=crypt, and
 * as a dm-crypt uuid starting with CRYPT-. Either reading is enough.
 * Null means neither place could be read.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function diskEncryptedFromReadings(input: {
  lsblkTypes?: readonly string[] | null;
  dmUuids?: readonly string[] | null;
}): boolean | null {
  const types = input.lsblkTypes ?? null;
  const uuids = input.dmUuids ?? null;
  if (types === null && uuids === null) return null;
  if (types?.some((type) => type.trim() === "crypt")) return true;
  if (uuids?.some((uuid) => uuid.trim().toUpperCase().startsWith("CRYPT-"))) return true;
  if (types !== null || uuids !== null) return false;
  return null;
}

export function readDmCryptUuids(sysBlock = "/sys/block"): string[] | null {
  try {
    const names = readdirSync(sysBlock).filter((name) => name.startsWith("dm-"));
    const uuids: string[] = [];
    for (const name of names) {
      try {
        uuids.push(readFileSync(join(sysBlock, name, "dm", "uuid"), "utf8").trim());
      } catch {
        /* this mapper has no uuid */
      }
    }
    return uuids;
  } catch {
    return null;
  }
}
