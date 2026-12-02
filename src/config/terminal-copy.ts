/**
 * SSOT for the words a person reads inside an open session (/terminal): the
 * line above the message box, the fold under a message Loki sent, and the
 * session sheet's agent switch.
 *
 * "Waiting" is kept for one meaning only: the session is waiting for YOU —
 * the word Home and the session list use (src/lib/session-list.ts,
 * src/lib/running-now.ts). The live line used to say "Waiting for the agent"
 * while the agent was busy, and the owner could not tell "it is busy" from
 * "it needs me" (audit, 2026-11-12).
 */
export const TERMINAL_CHAT_COPY = {
  /** The agent is mid-turn; a spinner and the turn clock sit beside it. */
  working: (agent: string) => `${agent} is working`,
  /** Mid-turn, but nothing new for a while. */
  quiet: "No recent update from the agent",
  /** The agent answered and nothing is running: it is the person's turn.
   *  Not "Done": Done is the run-status SSOT's word for a change that is
   *  merged, deployed and live, which a finished turn does not prove. */
  yourTurn: "Your turn — reply below",
  /** The agent's answer ends by asking the person something (Needs you). */
  asking: (agent: string) => `${agent} is asking you — reply below`,
  reconnecting: "Reconnecting to the session…",
  /** The conversation on screen is the last one received; a fresh one is on
   *  its way. Said beside the state, never instead of it. */
  catchingUp: "reconnecting",
  stopped: "Stopped",
  /** Claude Code compacted the conversation: its summary, folded to a line. */
  compacted: "Earlier conversation summarised",
} as const;

/**
 * A message Loki typed into the session on the owner's behalf (a task, a
 * feedback fix). The bubble shows the task; the fold holds the whole text the
 * agent received. "Dispatch details" named Loki's plumbing, not the thing.
 */
export const LOKI_SENT_COPY = {
  byline: "Sent by Loki",
  fold: "Full instructions Loki sent",
} as const;

/** The session sheet's "switch this session to another agent". */
export const AGENT_SWITCH_COPY = {
  section: "Switch this session to…",
  /** The armed second tap: says what stops. */
  confirm: (to: string, from: string | null) =>
    from ? `Switch to ${to}? ${from} stops here` : `Switch to ${to}?`,
  switching: "Switching…",
  noSession: "Open a session first.",
  noProject: "This session has no project, so it can't switch.",
} as const;

/** The session sheet's "Runs on" row for the owner's own computer. */
export const RUNS_ON_COPY = {
  machineOffline: "Offline: open Fleet Runner on it",
} as const;

/** The session list's request failed or timed out and nothing is kept from
 *  an earlier visit: said instead of "nothing is running", which it does not
 *  know (lib/terminal-tabs-fallback). */
export const TERMINAL_LIST_RETRYING = "The server is slow to answer — trying again…";
