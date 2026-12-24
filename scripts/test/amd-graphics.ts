/** AMD cards are read from the kernel's own list (R956). Run: npx tsx scripts/test/amd-graphics.ts */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readAmdCards } from "../../desktop/src/main/amd-graphics";

const root = mkdtempSync(path.join(os.tmpdir(), "drm-"));
const card = (name: string, files: Record<string, string>) => {
  mkdirSync(path.join(root, name, "device"), { recursive: true });
  for (const [file, text] of Object.entries(files))
    writeFileSync(path.join(root, name, "device", file), `${text}\n`);
};
const gb = (n: number) => String(n * 1024 ** 3);
card("card0", { vendor: "0x1002", mem_info_vram_total: gb(16) });
card("card1", { vendor: "0x1002", mem_info_vram_total: gb(0.5) });
card("card2", { vendor: "0x8086" });
card("card3", { vendor: "0x1002", mem_info_vram_total: gb(24), product_name: "Radeon Pro" });
card("card0-HDMI-A-1", { vendor: "0x1002", mem_info_vram_total: gb(16) });

assert.deepEqual(readAmdCards(root), [
  { name: "AMD graphics card", memoryMb: 16384 },
  { name: "Radeon Pro", memoryMb: 24576 },
]);
assert.deepEqual(readAmdCards(path.join(root, "none")), []);
rmSync(root, { recursive: true, force: true });
console.log("amd-graphics: ok");
