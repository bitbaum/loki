/** The file that says where a project's whole check runs (src/lib/checks-place.ts). */
export const CHECKS_PLACE_FILE = "scripts/ci/where-checks-run.json";

/** What an agent is asked when a project has no such setting yet. */
export const ADD_CHECKS_PLACE_PROMPT = [
  `Give this project one setting for where its whole check runs: the file ${CHECKS_PLACE_FILE}.`,
  'Its content: {"whole": "github", "why": "GitHub checks every pull request."}. "whole" is "github" or "here"; with "here", an optional "machine" names the one computer that may run it (compared with the host name).',
  "Make everything that can start the whole check (the full test command, the push hook) read that file first. Started in the wrong place it refuses in plain words, says why, and names the smaller command to run instead. It never refuses on a CI machine (CI or GITHUB_ACTIONS is set), and a reason given in an environment variable lets it through.",
  'If this project has no check on GitHub for pull requests, write "here" instead of "github".',
  "Add a test for the rule, and open one pull request.",
].join("\n");
