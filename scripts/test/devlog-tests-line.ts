// A handoff on a project's page says what the agent reported about its
// tests (components/shared/DevLogList; redesign PRD 6.3): the line a
// mission's page alone used to show, in the same words.
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DevLogList } from "../../src/components/shared/DevLogList";

const entry = {
  date: "2026-12-10T09:00:00Z",
  done: "Added the checkout.",
  next: "Add receipts.",
  todos: "",
  health: "",
};
const html = (tests: string) =>
  renderToStaticMarkup(createElement(DevLogList, { entries: [{ ...entry, tests }] }));

const withTests = html("12 of 12 unit files green");
assert.match(withTests, /Added the checkout\./);
assert.match(withTests, /Next: <!-- -->Add receipts\.|Next: Add receipts\./);
// Said as the agent's word, not as a verified result.
assert.match(withTests, /Tests, as the agent reported them: (<!-- -->)?12 of 12 unit files green/);
// A handoff that says nothing about tests gets no empty line.
assert.doesNotMatch(html(""), /Tests, as the agent reported them/);
assert.doesNotMatch(html("   "), /Tests, as the agent reported them/);
console.log("devlog-tests-line: ok");
