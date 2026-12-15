Last verified: 2026-12-15

# ChatGPT desktop app settings, 15 Dec 2026

**What this is:** 20 screenshots of the Settings of the ChatGPT desktop app
(Linux build, German interface) and one of chatgpt.com, taken by G on
15 Dec 2026. Codex is no longer a separate product in them: it is the
"Programmierung" (Programming) section of the ChatGPT app.

**Redacted, because this repository is public:** the pairing code in 03, the
QR code in 02, and the browser tabs and bookmarks in 01 (cropped). Nothing
else was changed.

**Not looked at:** the app outside Settings; the settings pages above
"Tastaturkürzel" in the sidebar (General, Voice, Memory, Configuration,
Personalization, Mini and Pets, Trusted contact are visible only as names);
Plugins, Passwords, Usage and billing, Data controls; "Codex Cloud (older
version)"; the phone app. Sub-dialogs behind "Verwalten" (Manage) buttons were
not opened.

## What the screens show

### 1. One account, many devices, each can drive the others

| Shot | Shows |
|---|---|
| [01](01-web-add-device-pin-entry.png) | chatgpt.com → Settings → Connections: "Connect this browser to a computer Codex runs on". Three steps and an 8-character PIN field (4-4). SSH is offered as the alternative in the same sentence. |
| [02](02-app-pair-phone-qr.png) | In the app, "Confirm on your device to control this computer remotely", tab **Phone**: a QR code. |
| [03](03-app-pair-computer-code.png) | Same dialog, tab **Computer**: an 8-character code with copy and refresh, and one sentence saying where to type it on the other computer. |
| [04](04-connections-control-other-devices.png) | Connections has three tabs: **Control this PC**, **Control other devices**, **SSH**. Empty state with one button, "Set up". |
| [05](05-control-other-devices-explainer.png) | The explainer before authorising: three benefits (continue where you left off; get notified when a task finishes or needs you; start something new by sending a message) and one button, "Authorise on chatgpt.com". |
| [06](06-connections-ssh-empty.png), [07](07-connections-ssh-add.png) | SSH: "Add" lists hosts it found (github.com, gitlab.com, read from the SSH config) with checkboxes, plus "Add manually". |
| [08](08-connections-control-this-pc.png) | The result: a list of devices that may control this PC ("Linux Computer, last connected 1 min"; an Android phone, 5 min), each with "Revoke access", one master switch "Allow connections", and "Keep this PC awake" while plugged in and remote access is on. |

The shape: the computer where the code lives is the place the work runs. A
phone, a browser tab or a second computer is a remote control for it. Pairing
is a code or a QR, never a key or a config file. Every grant is a row with a
revoke button.

### 2. Programming settings

| Shot | Shows |
|---|---|
| [09](09-model-providers.png) | **Model providers**: "Connect ChatGPT to a model provider or gateway". A default provider for new chats (existing chats keep theirs), a list with OpenAI as built-in, and "Add". |
| [10](10-hooks.png), [11](11-hooks-user-config.png) | **Hooks**: lifecycle hooks from the config file and from plugins, shown by source ("User configuration, 9 hooks"; "Unknown source, 1 problem"). Per event (before tool use, permission request, after tool use, session start, user prompt, stop) each hook has a switch and a link to its file. They are the hooks already in the config file on disk; the app reads them and lets you switch them. |
| [12](12-code-review-agent.png) | **Code review → Review agent**: pick a repository (GitHub), automatic review on/off, trigger ("when a PR is opened"), "full review: keep looking until nothing new is found", and "use credits for reviews after the usage limit". |
| [13](13-codex-cloud-environments.png) | **Codex Cloud**: environments (repositories + tools + settings) and a "personal vault". One environment, `loki`, four repositories, "not published", "Private", with "Continue setup" and "Delete". |
| [14](14-git.png) | **Git**: branch prefix (`codex/`), merge method (merge commit / squash), always force-push with lease, **draft PRs by default (on)**, review inline or in a separate chat, free-text instructions for commit messages and for PR titles/descriptions. |
| [15](15-worktrees.png) | **Worktrees**: per-repository rules ("6 saved"), a root folder, fetch upstream before creating, **delete old worktrees automatically after saving a restore snapshot**, keep the newest 15 (pinned and active chats keep theirs), ask before deleting. Below: every managed worktree by repository, with its linked chat and a delete button. |

### 3. Acting outside the code

| Shot | Shows |
|---|---|
| [16](16-cloud-computer.png) | **Cloud computer**: cookies used by "ChatGPT Work", site approvals ("approve automatically"), email verification codes from the connected mailbox ("always ask"), per-site overrides. |
| [17](17-browser-top.png), [18](18-browser-middle.png), [19](19-browser-bottom.png) | **Browser** (built in): where links and local URLs open, history, screenshots of annotations ("always include"; costs plan allowance), **solve CAPTCHAs (off)**, password manager, contact details, extensions, downloads, camera/microphone, history access ("always ask"), **use tools a website offers, WebMCP included (on)**, per-site permissions for browsing and downloads (default "approval required"), and a developer switch for full Chrome DevTools Protocol access, labelled "Increased risk". |
| [20](20-computer-use.png) | **Computer use**: controls other apps through a browser extension. Chrome "not installed", "Install"; other browsers (Brave shown) below. |

## What it means for Loki

This is a reading, written the same day, and it is not an audit of Loki
feature by feature. "Loki's side" points at the document that owns the topic.

| Their move | Loki's side | Reading |
|---|---|---|
| Pair a device with a code or QR; list of devices with revoke | `architecture/machines-and-engines.md` (Compute), `connection-presence.md` | The best thing in the set. Nobody is asked for a key, a token or a terminal. Compare our "add a machine" flow against 01–08 step by step. |
| Three roles in one place: control this PC / control others / SSH | Compute page | Their model is device-to-device inside one account. Ours adds what theirs has no row for: other people's machines, booked builders, the box (`private-builders.md`, `builders-and-booking.md`). Keep that; borrow the plainness. |
| "Keep this PC awake" | Loki Desktop | One switch that removes a whole class of "why did it stop". Cheap. |
| Model providers and gateways, default per new chat | `models-and-money.md` (Settings → AI, own keys) | They now accept other vendors behind a gateway. Being multi-model is no longer something only we say. What they still do not have is the free pool and paying without a card. |
| Hooks shown by source, with a switch each and a problem count | none found for a hooks screen | They did not invent a hook system for the app; they show the files on disk. That is the single-source rule, on a screen. |
| Review agent per repository, "keep looking until nothing new" | fleet merge gates, `outside-review` rule | Review is a product setting there, with its own spending switch. |
| Draft PRs by default | fleet: a non-draft PR merges within minutes | Opposite defaults for opposite reasons: theirs assumes a human merges, ours assumes the pipeline does. Worth knowing when someone uses both on our repositories: a Codex PR here sits as a draft until someone marks it ready. |
| Worktrees: keep 15, restore snapshot before delete, list with linked chat | `worktree-per-agent.md` | We isolate; they also clean up and show. This laptop has dozens of Loki worktrees; I did not find a screen that lists them with their session (not checked in the running app). A list + snapshot-then-delete is the part to take. |
| Cloud environments = repositories + tools + a vault | `hosted-ephemeral-runner.md`, `private-builders.md` | Same idea as an account's builder, packaged as a thing you name and publish. |
| Built-in browser with per-site permissions; CAPTCHA solving off by default; WebMCP on by default | `own-browser.md`, `screen.md` | Their permission table (browse / download per site, default "ask") is a good model for the bounds of Loki's browser. WebMCP on by default is a bet that sites will offer tools to agents; our own sites could offer them. |
| Email verification codes read from the connected mailbox, "always ask" | none | They are closing the last manual step of signing in somewhere. The setting exists because it is dangerous. Note it, do not rush it. |
| Computer use through a browser extension, per browser | `own-browser.md` ("your browser", the Loki extension) | Same choice we made on 8 Dec 2026: act in the person's own browser through an extension. |

### Where they are going, in one paragraph

One app that is chat, coding agent, browser and remote control at once; the
person's own computer as the place work runs, reachable from every other
device they own; the cloud as a second place with named environments; and
every risky ability behind a visible switch with a careful default. It is all
built for one person and their devices. What is not on any of these screens
is other people: no seats, no builders you book, no machine that belongs to
someone else, no approvals queue for work done in your name, no money. That
is the ground Loki stands on.

### Three things worth doing, in order of value for effort

1. Pairing by code/QR with a device list and revoke, as the only way to add a
   machine or a phone.
2. A worktree screen: every worktree with its session, snapshot then delete,
   keep the newest N.
3. A "keep this computer awake while Loki can reach it" switch in Loki Desktop.

None of these is started by this document.
