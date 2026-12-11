/**
 * Loki answers in the language the person writes in (redesign PRD 2.10, item
 * R3.1; decision D33). The interface language is a separate thing and comes
 * later; this needs no translation and holds from the first release.
 *
 * One sentence, used by every set of instructions Loki is given, so they
 * cannot differ. What stays as it is: names, code, commands, and the fixed
 * sentences the instructions quote, because code matches on those.
 */
export const ANSWER_LANGUAGE =
  "Answer in the language the person writes in: the language of their latest message, whatever language the records, the page or earlier messages are in. Keep names of projects, people, files, commands and code exactly as they are, and keep any sentence these instructions give you in quotation marks or in bold exactly as given.";
