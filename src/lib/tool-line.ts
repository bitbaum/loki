/**
 * One tool call as one human line — "Ran tests", "Edited Header.tsx",
 * "Pushed the branch" — for the folded step in the conversation view.
 *
 * 6 Dec 2026 (owner, on a phone): the line read
 * `Ran cd ~/dev/loki; v=$(node -p "requi…`, a shell command cut mid-word.
 * The full command stays one tap away in the step's detail; the line says
 * what happened. Pure: a tool call in, words out.
 */
import type { TranscriptItem } from "./claude-transcript";

type Tool = Pick<Extract<TranscriptItem, { kind: "tool" }>, "name" | "summary" | "status">;

/** They start a line and name no program. */
const SHELL_WORDS = new Set(
  "cd export set echo for do done then else fi case esac test [ [[ { ( true false sleep".split(" "),
);

/** Commands people name by what they do, first match wins: [pattern, done, running]. */
const COMMANDS: Array<[RegExp, string, string]> = [
  [/\bgit\s+push\b/, "Pushed the branch", "Pushing the branch"],
  [/\bgit\s+commit\b/, "Committed", "Committing"],
  [/\bgit\s+(merge|pull)\b/, "Merged", "Merging"],
  [/\bgit\s+(fetch)\b/, "Fetched from GitHub", "Fetching from GitHub"],
  [/\bgit\s+(checkout|switch)\b/, "Switched branch", "Switching branch"],
  [/\bgit\s+(status|diff|log|show)\b/, "Checked git", "Checking git"],
  [/\bgh\s+pr\b/, "Worked on the pull request", "Working on the pull request"],
  [/\b(tsc|type-?check)\b/, "Checked types", "Checking types"],
  [/\b(eslint|lint)\b/, "Ran lint", "Running lint"],
  [/\b(verify)\b/, "Ran the checks", "Running the checks"],
  [
    /\b(test|tests|jest|vitest|playwright|pytest)\b|\btest[:-]|\.test\.|-browser\.ts/,
    "Ran tests",
    "Running tests",
  ],
  [/\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b/, "Installed packages", "Installing packages"],
  [/\b(next\s+build|npm run build|pnpm( run)? build|vite build)\b/, "Built", "Building"],
  [/\b(curl|wget)\b/, "Fetched a page", "Fetching a page"],
  [/\b(grep|rg|find)\b/, "Searched the code", "Searching the code"],
  [/^\s*(cat|head|tail|less|sed -n|wc)\b/, "Read a file", "Reading a file"],
  [/^\s*(ls|tree|pwd)\b/, "Looked around", "Looking around"],
  [/^\s*(sleep)\b/, "Waited", "Waiting"],
];

const FILE_TOOLS: Record<string, [string, string]> = {
  Read: ["Read", "Reading"],
  Edit: ["Edited", "Editing"],
  MultiEdit: ["Edited", "Editing"],
  Write: ["Wrote", "Writing"],
  NotebookEdit: ["Edited", "Editing"],
};

const OTHER_TOOLS: Record<string, [string, string]> = {
  Glob: ["Found files", "Finding files"],
  Grep: ["Searched the code", "Searching the code"],
  WebFetch: ["Read a web page", "Reading a web page"],
  WebSearch: ["Searched the web", "Searching the web"],
  Task: ["Asked a helper", "Asking a helper"],
  TodoWrite: ["Updated the plan", "Updating the plan"],
};

/** The program a shell line runs, past `cd …;`, env settings and sudo. */
function program(command: string): string | null {
  // `v=$(node -p …)` runs node: a substitution is a command of its own.
  const parts = command
    .replace(/\$\(|`/g, ";")
    .split(/&&|\|\||;|\|/)
    .map((p) => p.trim());
  for (const part of parts) {
    // The shell's own words say how it runs, not what: the program comes after.
    const words = part
      .replace(/^(?:(?:do|then|else|if|while|until|time|!)\s+)+/, "")
      .split(/\s+/)
      .filter((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    const first = words[0] === "sudo" || words[0] === "timeout" ? words[1] : words[0];
    if (!first || SHELL_WORDS.has(first)) continue;
    if (/^[0-9-]/.test(first)) continue;
    return first.replace(/^.*\//, "").replace(/[^\w.+-]/g, "") || null;
  }
  return null;
}

export function humanToolLine(tool: Tool): string {
  const running = tool.status === "running";
  const summary = (tool.summary ?? "").trim();
  const file = FILE_TOOLS[tool.name];
  if (file) {
    const name = summary.split("/").filter(Boolean).pop();
    return name ? `${file[running ? 1 : 0]} ${name}` : `${file[running ? 1 : 0]} a file`;
  }
  const other = OTHER_TOOLS[tool.name];
  if (other) return other[running ? 1 : 0];
  if (tool.name === "Bash") {
    for (const [re, done, now] of COMMANDS) if (re.test(summary)) return running ? now : done;
    const prog = program(summary);
    if (running) return prog ? `Running ${prog}` : "Running a command";
    return prog ? `Ran ${prog}` : "Ran a command";
  }
  return running ? `Using ${tool.name}` : `Used ${tool.name}`;
}
