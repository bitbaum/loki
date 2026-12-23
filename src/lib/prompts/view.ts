/** What the pages show of a prompt and its commits (R138). Shapes only, client-safe. */
import type { PrdItemOrigin } from "@/lib/prd/sources";
import type { CommitChecks, PromptGrade } from "./outcome";

export type CommitView = {
  sha: string;
  subject: string;
  at: string;
  items: string[];
  url: string | null;
  checks: CommitChecks;
  /** "trailer": the commit names its prompt. "time": the session's last prompt. */
  promptBy: "trailer" | "time" | null;
};

export type PromptView = {
  id: string;
  ref: string | null;
  at: string;
  text: string;
  sender: "person" | "agent" | "loki" | null;
  how: "typed" | "sent" | "queued" | "scheduled" | null;
  tool: string;
  model: string | null;
  machine: string | null;
  branch: string | null;
  runId: string | null;
  sessionUrl: string | null;
  items: string[];
  itemsEdited: boolean;
  grade: PromptGrade;
  outcome: string;
  commits: CommitView[];
};

export type PromptTraceData = {
  prompts: PromptView[];
  /** An item's commits whose prompt is not known. */
  loose: CommitView[];
  more: boolean;
  /** With an item: what it is based on. */
  origin: PrdItemOrigin | null;
};
