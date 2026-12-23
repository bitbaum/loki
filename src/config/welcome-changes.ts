/**
 * Welcome builds: a few builds for an account that has brought no AI tool of
 * its own yet. They run on FREE MODELS ONLY, on a key that cannot spend
 * (lib/build-engine/free-engine.ts): a person who does not pay costs CHF 0
 * (owner, 23 Dec 2026). With no free model available, no welcome build starts
 * and the person builds on their own key.
 *
 * And ONE cap in francs on everything Loki's paid key spends. Since that rule
 * only the operator's own runs and a subscriber's plan builds count against
 * it. System → Capacity shows it. The hard floor is the spending cap set at
 * the vendor on the key itself.
 */

/** Builds a new account may run on free models before choosing its own tool. Per account, ever. */
export const WELCOME_BUILDS = 3;

/** The rule in the person's words: pricing, sign-up and settings all say this. */
export const WELCOME_BUILDS_RULE = "Welcome builds use free models or your own key.";

/**
 * The most Loki's PAID engine spends in a calendar month, in total: plan
 * builds and the operator's own runs, every account together. Welcome builds
 * are not in it: they cannot spend. The owner's CHF 10 is the whole budget,
 * not a budget per kind (Skif, 2026-12-06).
 *
 * Enforced by reservation (db/queries/loki-key-spend.ts): a run on the key
 * starts only if what is already spent or reserved this month, plus this
 * run's reserve, fits under the cap; the check and the reservation happen
 * under one database lock, so concurrent starts cannot overshoot it. A
 * run counts at the larger of its reserve and its reported cost until it is
 * finished with its final usage in; then at its recorded cost.
 *
 * At the cap: the operator's runs fall back to their own engine (the box's
 * subscription); everyone else gets no Loki key until the month turns.
 */
/** CHF 8, not the whole CHF 10: G's ceiling of CHF 10 a month is for all AI
 *  and API spend together, and the Loki key is one part of it (Skif S5). */
export const LOKI_KEY_MONTHLY_CAP_CHF = 8;

/**
 * What one run on Loki's key is held against the cap until its cost is
 * recorded, in USD at list rates. Set above a typical build so a run that
 * costs more than it reserved is the exception; the vendor-side spending cap
 * on the key itself is the hard floor beneath both numbers.
 */
export const LOKI_KEY_RUN_RESERVE_USD = 2;

/**
 * Run cost is recorded in USD at API list rates (orchestration_runs.cost_usd);
 * the cap is in francs. One hand-set rate, named, visible — never a live feed
 * that nobody can read back. 1.0, not the ~0.8 spot rate: a weaker franc or
 * VAT on the provider invoice must not push the cap past what G set (Skif S5).
 */
export const CHF_PER_USD = 1.0;

/** The variable the box reads Loki's own paid key from (the app's env). Only
 *  the operator's runs get it (lib/build-engine/unit-env.ts). */
export const LOKI_BUILD_ENGINE_KEY_VAR = "LOKI_BUILD_ENGINE_ANTHROPIC_KEY";
