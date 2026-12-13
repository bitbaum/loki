# R24 — Builder profile

State: **started**: the profile counts the work, from public projects only.
The parts that read OrangeCat (name, photo, bio, follow, message) are not
built.

## Built

- **Shipping, counted by Loki, never typed** (`src/lib/profile-shipping.ts`,
  on `/u/<handle>`): the number of public projects, the changes shipped in
  the last 30 days, and twelve weeks of shipping as a small chart with the
  same in words under it for someone who cannot see it. Counted from work
  that finished successfully on the person's public projects; the line under
  the chart says so.
- With no public project the section is absent; with nothing shipped it says
  "Nothing shipped in the last 12 weeks".

Test: `profile-shipping` (which runs count; the 30 days and the twelve weeks;
nothing shipped; a time in the future or unreadable is left out).

## Fixed on the way (it is on `main` too)

- **The profile's "Fleet activity" list named every project of the person**,
  whether public or not: a run on a private project, or on client work the
  client had not agreed to show, put that project's name on a public page.
  The list now holds only runs of the projects the page itself shows
  (`publicRunsOnly`).

## Not built

- Name, photo and bio read from the person's OrangeCat profile; **Follow**
  and **Message** opening OrangeCat; the follower count; the "Also on
  OrangeCat" card. They need OrangeCat's API from Loki with the owner's
  sign-in, which this build did not call.
- Trust pills; "Work updates" written by Loki (three lines from real
  activity); "Works with"; posting shipped updates to the OrangeCat wall
  (off by default).
- The owner's switches in Settings (the profile, each project, work updates).
- The page redrawn to `bp3-profile-*`; pictures (it is drawn on the server
  from the database).
