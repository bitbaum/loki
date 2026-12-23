---
name: loki-projects
description: Send a coding task to one of the person's Loki projects and read what its agent answered. Use when they ask Loki to build, fix or check something in a project, or ask how that work is going.
---

# Work on a project through Loki

1. Call `loki_projects` and use the project's exact name. If two could fit, ask.
2. Write the task so an agent that has not seen this conversation can do it: the
   goal, what counts as done, and what to leave alone.
3. If the task deletes data, force-pushes or changes production data, repeat it
   back and get a yes first.
4. Call `loki_dispatch`. Keep the default shared session for ongoing work. Use
   `session: "fresh"` for a one-off question that must not disturb it.
5. Say it was sent, and give the `openUrl` link. Sent is not finished: the person
   gets a notification when the work ends, so do not poll.

When they ask how it is going, call `loki_sessions` for the session's name, then
`loki_session_read`. That is raw terminal output: report what it says, and call
the work finished only if the output does.

For questions about their projects, people or schedule, use `ask_loki`.
