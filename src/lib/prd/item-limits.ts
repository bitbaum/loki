/** Apart from revise-item.ts, which a browser cannot load: it reads model answers. */
export const ITEM_COMMENT_MAX = 1000;
/** A new item's text: a decision is put in the plan as it was said. */
export const ITEM_BODY_MAX = 4000;
/** An item's number as a request may name it: "R12", "R0.1a", "R48213". */
export const ITEM_ID_SHAPE = /^[A-Z]{1,3}\d{1,5}(\.\d{1,3})?[a-z]?$/;
/** A repository's ROADMAP.md is its plan when it has no other (roadmap.ts). */
export const ROADMAP_SLUG = "roadmap";
export const ROADMAP_FILE = "ROADMAP.md";
/** Numbers made from a line's words (roadmap.ts) start here, clear of the ones people give. */
export const WORDS_ID_FROM = 10_000;
