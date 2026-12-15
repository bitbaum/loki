import { readFileSync } from "node:fs";
import { loadToken } from "../desktop/src/main/token-store";
import { APP_URL } from "../src/config/brand";
import { workNote, type WorkPage } from "../src/lib/work-handoff";

async function main() {
  const [command, project, before] = process.argv.slice(2);
  if (!["read", "share"].includes(command))
    throw new Error("Use read [project] [cursor] or share < approved-note.json");
  if (process.env.NEXT_PUBLIC_APP_DOMAIN || process.env.LOKI_WEB_URL)
    throw new Error("Custom hosts need their own authenticated client.");
  const token = loadToken();
  if (!token) throw new Error("Sign in through Loki Desktop.");
  const url = new URL("/api/agents/handoffs", APP_URL);
  if (project) url.searchParams.set("project", project);
  if (before) url.searchParams.set("before", before);
  let body: string | undefined;
  if (command === "share") {
    if (process.stdin.isTTY) throw new Error("Supply one approved JSON work note on stdin.");
    const parsed = workNote.safeParse(JSON.parse(readFileSync(0, "utf8")));
    if (!parsed.success) throw new Error("Invalid or sensitive note. Nothing sent.");
    body = JSON.stringify(parsed.data);
  }
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    body,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    redirect: "error",
  });
  if (!response.ok) throw new Error("Loki returned " + response.status);
  const result = await response.json();
  if (body) {
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  const page = result as WorkPage;
  for (const x of page.entries) {
    process.stdout.write(
      (
        x.at +
        "  " +
        x.project +
        " " +
        (x.item ?? "") +
        " · " +
        x.kind +
        " · " +
        x.speaker +
        " → " +
        x.target +
        " " +
        (x.model ?? "") +
        "\n" +
        x.text +
        "\n\n"
      ).replace(/[\p{Cc}]/gu, (c) => (c === "\n" ? c : " ")),
    );
  }
  if (page.next) process.stdout.write("Older cursor: " + page.next + "\n");
}
main().catch((error) => {
  process.stderr.write((error instanceof SyntaxError ? "Invalid JSON." : error.message) + "\n");
  process.exitCode = 1;
});
