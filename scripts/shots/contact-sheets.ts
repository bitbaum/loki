/**
 * Lays the pictures of page-shots.ts side by side, so a hundred pages can be
 * looked at in a dozen images: eight phones or four computer screens a sheet,
 * each under its name.
 *
 *   npx tsx scripts/shots/contact-sheets.ts <pictures dir> <sheets dir>
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const [from = "shots", to = "sheets"] = process.argv.slice(2);

/** "inbox-390-light.png" → its page, width and theme; full-page pictures out. */
function parse(file: string) {
  const m = file.match(/^(.+)-(\d{3,4})(-light)?\.png$/);
  return m ? { file, name: m[1]!, width: Number(m[2]), theme: m[3] ? "light" : "dark" } : null;
}

async function main() {
  fs.mkdirSync(to, { recursive: true });
  // In the order they were taken: the app's own pages, then the public ones.
  const order: string[] = JSON.parse(fs.readFileSync(path.join(from, "order.json"), "utf8"));
  const pictures = fs.readdirSync(from).flatMap((f) => parse(f) ?? []);
  const groups = Map.groupBy(pictures, (p) => `${p.width}-${p.theme}`);
  const browser = await chromium.launch();
  for (const [group, all] of groups) {
    all.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    const phone = all[0]!.width < 768;
    const [size, columns, width] = phone ? [8, 4, 390] : [4, 2, 960];
    for (let i = 0; i < all.length; i += size) {
      const cells = all.slice(i, i + size).map((p) => {
        const src = `data:image/png;base64,${fs.readFileSync(path.join(from, p.file)).toString("base64")}`;
        return `<figure><figcaption>${p.name}</figcaption><img src="${src}" width="${width}"></figure>`;
      });
      const page = await browser.newPage({
        viewport: { width: columns * (width + 16) + 16, height: 800 },
      });
      await page.setContent(
        `<style>body{margin:16px;display:grid;grid-template-columns:repeat(${columns},${width}px);gap:16px;background:#777;font:600 20px system-ui}figure{margin:0}figcaption{padding:4px}img{display:block}</style>${cells.join("")}`,
        { waitUntil: "load" },
      );
      const n = String(i / size + 1).padStart(2, "0");
      await page.screenshot({
        path: path.join(to, `${group}-${n}.jpg`),
        type: "jpeg",
        quality: 72,
        fullPage: true,
      });
      await page.close();
    }
  }
  await browser.close();
  fs.copyFileSync(path.join(from, "report.json"), path.join(to, "report.json"));
  console.log(`contact-sheets: ${fs.readdirSync(to).length} files in ${pathToFileURL(to).href}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
