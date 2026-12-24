/** Ideas in the person's own words (R30). Pure and client-safe. */
export const IDEA_TYPES = [
  "feature",
  "product",
  "business",
  "funding",
  "research",
  "infrastructure",
  "rule",
  "content",
] as const;
export type IdeaType = (typeof IDEA_TYPES)[number];
export const IDEA_STATUSES = ["captured", "in-plan", "parked", "dropped"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export type IdeaSource = "typed" | "chat";
/** The plan item it became. */
export type IdeaLink = { projectId: string; slug: string; item: string };
export type IdeaStep = { status: IdeaStatus; at: string; reason?: string };

export const IDEA_WORDS_MAX = 4000;

export const IDEA_STATUS_WORDS: Record<IdeaStatus, string> = {
  captured: "New",
  "in-plan": "In the plan",
  parked: "Parked",
  dropped: "Dropped",
};
export const IDEA_SOURCE_WORDS: Record<IdeaSource, string> = {
  typed: "Kept on this page",
  chat: "From a chat",
};

export type Idea = {
  id: string;
  words: string;
  source: IdeaSource;
  projectId: string | null;
  type: IdeaType | null;
  status: IdeaStatus;
  link: IdeaLink | null;
  history: IdeaStep[];
  createdAt: string;
};

/**
 * "Idea: …", "I have an idea, …", "Ich habe eine Idee: …". Only when the
 * sentence says it is one: a question about an idea stays a question.
 */
const SAYS_IDEA =
  /^(?:(?:hey |ok |okay )?loki[,:]?\s+)?(?:(?:new |another |an |my |neue )?(?:idea|idee)\s*(?:[:,.\u2014-]|for\b|für\b)|(?:i (?:just )?(?:have|had|got)|i've got|here(?:'s| is)) (?:an|another) idea\b|(?:save|note|capture|keep) (?:this|an|my) idea\b|ich (?:habe|hab|hatte) (?:eine|noch eine) idee\b)([\s\S]*)$/i;

export function saysIdea(text: string): boolean {
  const rest = SAYS_IDEA.exec(text.trim())?.[1];
  // "I have an idea" alone announces one; the idea itself comes next.
  return rest !== undefined && rest.replace(/[^\p{L}\p{N}]/gu, "").length >= 8;
}

/** Its first sentence, for a list row and a plan item's title. */
export function ideaTitle(words: string, max = 120): string {
  const plain = words
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:new |my )?(?:idea|idee)\s*[:,\u2014-]\s*)/i, "");
  const first = plain.split(/(?<=[.!?])\s/)[0]!.replace(/[.]+$/, "");
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}
