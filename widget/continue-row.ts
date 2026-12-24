/**
 * The row under the composer that leads out of the card and into Loki.
 *
 * The panel is for saying what you want; developing it — with the project,
 * its files and a run to watch — is Loki's chat or terminal. The owner asked
 * for exactly this ("switch to Loki so I can develop it there with either
 * chat or terminal") and the widget had no answer. Now the thread travels
 * with them. Someone without a pass gets one link, because the same trip
 * signs them in and finds out whether the site is theirs.
 */
import { h } from "./dom";
import { continueUrl, handoffText } from "./continue";
import type { ThreadItem } from "./thread";

export function createContinueRow(opts: {
  apiBase: string;
  token: string;
  thread: () => readonly ThreadItem[];
  owner: () => boolean;
}) {
  const el = h("div", "continue");
  const label = h("span", "continue-label", "Continue in Loki");
  const chat = h("a", "continue-link", "Chat →");
  const term = h("a", "continue-link", "Terminal →");
  const walk = h("a", "continue-link", "Let Loki walk it →");
  const mine = h("a", "continue-link", "This is my site — continue in Loki →");
  for (const a of [chat, term, walk, mine]) {
    a.target = "_blank";
    a.rel = "noopener";
  }
  chat.title = "Loki's chat on this project, with this conversation in the message box";
  term.title = "The project's terminal in Loki";
  walk.title = "Loki clicks through this page as a visitor would and lists what is wrong";
  mine.title = "Sign in with Loki; this conversation goes with you";
  el.append(label, chat, term, walk, mine);

  /** Re-aim the links at the thread as it is now, and show the right ones. */
  function sync() {
    const thread = opts.thread();
    const text = handoffText(thread, { title: document.title, url: location.href });
    for (const [a, view] of [
      [chat, "chat"],
      [term, "terminal"],
      [walk, "walk"],
      [mine, "chat"],
    ] as const) {
      a.href = continueUrl({
        apiBase: opts.apiBase,
        token: opts.token,
        view,
        text,
        here: location.href,
      });
    }
    // Once there is something to take along: on an empty thread the owner's
    // two doors were one more row under the composer before a word was said
    // (owner, 2026-10-17), and a visitor's link would only be a second
    // sign-in button. The owner gets every door; a visitor the one.
    const owner = opts.owner();
    const said = thread.some((i) => i.kind === "you");
    for (const part of [label, chat, term, walk]) part.style.display = owner ? "" : "none";
    mine.style.display = owner ? "none" : "";
    el.style.display = said ? "" : "none";
  }

  return { el, sync };
}
