---
title: The Computer Is the Bottleneck
summary: What happened when GitHub's free machines disappeared for a month, why compute is becoming the scarce part of building with agents, and how Loki is building a way to find, share and trust machines.
excerpt: Writing code became cheap. Running it on a real computer is the part that is running out.
publishedAt: 2026-12-15
tags: compute,github,agents,infrastructure
featured: false
author: Loki
readingTimeMin: 39
---


On 15 November 2026 the public lost sight of bitbaum's organisation on GitHub, and the machines that tested and shipped its software stopped. The month that followed showed how much one company had been doing for free, how scarce computing power has become, and what is missing for anyone who runs AI agents and does not want a single provider to be able to stop them. This is that account, and a description of what [Loki](/how-it-works), the studio's system for running agents, is building as a result.

## What GitHub was providing

GitHub is usually described as the place where code is kept. For a studio that builds with AI agents it was doing eight separate jobs, and most of them are invisible until they stop.

```mermaid
flowchart LR
  A[One account] --> B[Keep the code]
  A --> C[Review]
  A --> D[Test changes]
  A --> E[Merge]
  A --> F[Release]
  A --> G[Keep secrets]
  A --> H[Dependencies]
  A --> I[Webhooks]
```

*One account switch stops eight jobs at once*

| Job | What GitHub does | What it takes to replace |
| --- | --- | --- |
| Keep the code | Hosts every repository and its history | A git server, and backups |
| Review changes | Pull requests, comments, approvals | A review tool people will actually open |
| Test changes | Actions: fresh machines on demand | Machines, a queue, and isolation between jobs |
| Merge | Auto-merge once the checks pass | A trusted referee that sees every check |
| Build and release | Artifacts, packages, release downloads | Storage and bandwidth |
| Keep secrets | Hands keys to deployment jobs and masks them in logs | A secret store and a rule for who may read it |
| Watch dependencies | Dependabot reports known vulnerabilities and proposes fixes | An advisory feed and something to act on it |
| Signal other systems | Webhooks when anything changes | Polling, which is slow and wasteful |

The most valuable of these is the third. For public repositories, GitHub's standard machines are [free, with 4 processor cores and 16 GB of memory](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). A project on the free plan can run [20 jobs at once](https://docs.github.com/en/actions/reference/limits). That is a small data centre, available in seconds, at no charge.

For private repositories the picture changes. The machines are half the size (2 cores, 8 GB) and metered. The free plan includes [2,000 minutes a month](https://docs.github.com/en/billing/concepts/product-billing/github-actions) of the small Linux machine, and each further minute costs [$0.006, or $0.062 on a Mac](https://docs.github.com/en/billing/reference/actions-runner-pricing). Open source gets a gift. Everyone else gets a meter.

```deep In simple terms: what all these words mean
Think of software as a recipe book that is being rewritten all day by several cooks.

| Word | What it means | In the kitchen |
| --- | --- | --- |
| Code | The instructions a computer follows | The recipes |
| Repository | A project's code with its whole history | One recipe book, with every old version |
| Change, or pull request | A proposed edit, waiting to be accepted | A rewritten page, not yet glued in |
| To run | To make a computer carry out instructions | To actually cook the dish |
| To test | To run small experiments that show the code does what it should | Cooking it once and tasting it |
| To check | All the tests and inspections a change must pass | The head chef's whole list: taste, spelling, allergens |
| To build | To turn code into the thing that will be served | Preparing the finished dish from the recipe |
| To deploy | To put the new version where people use it | Putting it on the menu |
| To merge | To accept a change into the main copy | Gluing the new page into the book |
| Runner | A computer that waits for jobs and does them | A kitchen with a cook waiting for orders |
| Actions | GitHub's service for sending jobs to runners | The order system that hands out the tickets |
| Forge | A place that keeps code, receives changes and decides what gets in | The publisher's office for the recipe book |
| Secret | A password or key a job needs | The key to the till |
| Server | A computer that stays on and answers others | A kitchen that never closes |

When a day of testing "used 126 machine-hours", that means computers spent that long cooking and tasting, mostly dishes that had already been tasted.
```

## How the flag happened, and what it cost

GitHub gave no reason, and a support ticket opened that evening has had no reply from a person. What follows is the studio's reading of its own records.

Agents work in parallel, each on its own change, and no person sits in the middle pressing "merge". In early August a small automation was added to every project: wake on a timer, merge whatever had passed, go back to sleep. By late October it was waking every hour in 56 projects, which is 1,344 wake-ups a day, nearly all finding nothing to do. Around it grew jobs that started other jobs, a second round of testing after a change had merged, and a browser check on top.

|  | June and July | November |
| --- | --- | --- |
| Changes landing per day | about 31 (July) | about 144 |
| Automated runs per day | about 100 | about 2,100 |

The work grew about five times and the machinery around it about twenty times. On the last full day before the flag it used about 126 machine-hours. At the list price for private repositories that single day would have cost about $45. Because the repositories were public, no bill arrived to say so.

```deep Under the hood: where the runs came from
The merge sweep was added on 4 and 5 August and ran hourly from 21 October. On top of it came re-arm chains (`workflow_run` triggers), separate "wake" sweeps from 27 October, tests running on the pull request and again on the main branch, and a browser smoke test that alone ran about 147 times a day in October. Counted per workflow, November averaged about 2,100 runs a day; counted by triggering event, about 4,100. At the worst moment 42 jobs ran at once.
```

### What stopped

Testing and shipping moved to what the studio owned: a four-core laptop that was also running the agents, and two small rented servers. Software still went out, slowly. The wait to get a change into Loki shows it.

| Period | Changes merged | Typical wait, proposed to merged |
| --- | --- | --- |
| 1 to 14 November, before | 201 | about 19 minutes |
| 17 November to 13 December, own machines | 44 | about 7.8 hours |
| 1 to 13 December, after tuning (part of the row above) | 19 | about 2.6 hours |

Two weeks before the flag, 201 changes landed. In the four weeks after it, 44. An agent can write a change in minutes; it was now waiting most of a working day for a machine to say whether the change was any good.

![Merged changes by the week they were opened, and the median wait for each. The wait was about ten minutes until the flag, then more than nine days for that week's changes.](/thoughts/computer-weekly-wait.svg)

Read the chart from the top. It counts changes that were eventually merged, by the week they were opened. Before 15 November between 56 and 152 such changes were opened a week, and the median one waited ten or twenty minutes. In the week after the flag 24 changes were opened; 11 of them merged, 12 were abandoned, and the median merged one waited 224 hours, more than nine days. All eleven merged in November, on the studio's own machines, weeks before GitHub's checking returned: the wait was the time it took to build a replacement, not a wait for GitHub. The wait then fell as that replacement was tuned, and returned to ten minutes when GitHub's checking came back.

![For each period, the share of changes merged within an hour, six hours, a day, or longer.](/thoughts/computer-wait-buckets.svg)

The second chart shows why a median hides the damage. Before the flag, 5 changes in 201 waited a day or more. During it, 17 in 44 did.

### Coming back without doing it again

By 14 December the organisation was visible again and Actions could be switched back on. The appeal to GitHub had promised one test run per change, a time limit on every job, no jobs that trigger other jobs, nothing on a timer more often than hourly, and a counter that stops everything if volume climbs. A check on the first day back found two of these untrue: automation in 27 projects lacked a time limit or a rule for replacing an older run, and the counter did not exist. Both are now in place. The counter runs hourly and switches Actions off for the whole organisation above 500 runs a day. A busy day, 14 December, had 144.

### What the fuller checks caught

When the complete checks ran again on GitHub, they found faults that the lighter checks of the gap had let through.

| Where | What was wrong |
| --- | --- |
| Heidi, a language app | Two layouts spilled off a narrow phone screen; a button shrank below a comfortable tap size; a sign-up refusal that appeared on test servers only |
| Solon, a governance app | On phones a tall map pushed content below it; links vanished if the map data failed to load; a time-zone error on machines outside UTC |
| OrangeCat | Locked libraries with published security advisories |
| Substrata, a data site | Three datasets older than allowed, because a monthly refresh had not run |
| Another app | A link marked by colour alone, which some people cannot see |

Some other failures turned out to be out-of-date tests. Those are worth fixing too, but they are not product faults.

The checking tools can be wrong as well. A check that compares a live page before and after each release, and undoes a release that made it worse, turned out to be unable to undo anything: the script stopped one line before the undo. It had also reported a working page as not loading. Both faults have a fix with a test that runs the real step.

```deep In simple terms: why fuller checks find more
Proofreading only the changed page is quick. It misses the sentence on another page that the change has just made wrong. And a smoke alarm nobody has ever tested may be a plastic disc on the ceiling.
```

## Why one provider is a risk

The terms are clear, and most people who depend on them have not read them. GitHub [may suspend or terminate access](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service) "at any time, with or without cause, with or without notice". Actions [should not be used](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features) for activity that places a disproportionate burden on its servers, and that rule applies even to jobs running on your own machines. Public projects may use the free machines, but "excessive usage may result in the restriction of access". None of these is unreasonable for a company giving away computers. Each is a single switch held by someone else.

The switch is not the only risk. In April 2026 GitHub's technology chief wrote that the company [had started a plan to grow capacity tenfold](https://github.blog/news-insights/company-news/an-update-on-github-availability/) in October 2025 and by February was designing for thirty times its scale, pointing to development driven by agents. The same post reports a merge queue bug that produced incorrect merges in 658 repositories. In November 2026 one incident [affected up to 65% of Actions runs](https://github.blog/news-insights/company-news/github-availability-report-november-2026/).

Others have acted. The Zig language [moved to Codeberg](https://ziglang.org/news/migrating-from-github-to-codeberg/) in November 2025, citing Actions bugs. The author of the Ghostty terminal announced in April 2026 that he was [leaving because of outages](https://mitchellh.com/writing/ghostty-leaving-github). Gentoo has begun [moving its mirrors](https://www.gentoo.org/news/2026/02/16/codeberg.html).

Leaving is not free either. The alternatives each give up something.

| Where to go | What you get | What you give up |
| --- | --- | --- |
| [GitLab.com](https://about.gitlab.com/pricing/) | The same bundle | Free plan has 400 test minutes a month and five users |
| [Codeberg](https://docs.codeberg.org/getting-started/faq/) | A non-profit host | Made for free software; [voted to ban "vibe-coded" projects](https://blog.codeberg.org/protecting-our-floss-commons-from-llms.html) |
| [Forgejo](https://forgejo.org/docs/latest/admin/actions/) or [Gitea](https://about.gitea.com/pricing/) on your server | Full control | You supply the machines and secure them |
| [Radicle](https://radicle.dev/) | No central server at all | A [network encryption flaw](https://radicle.dev/2026/09/23/disclosure-of-vulnerability-in-network-protocol) awaits a fix |
| [Tangled](https://tangled.org/blog/forge/) | Federated, self-hostable | Young; private repositories not yet available |

A second group keeps GitHub and replaces only its machines: [Blacksmith](https://www.blacksmith.sh/pricing), [Depot](https://depot.dev/pricing), [Namespace](https://namespace.so/pricing), [WarpBuild](https://www.warpbuild.com/pricing), [Ubicloud](https://www.ubicloud.com/docs/about/pricing), [Buildkite](https://buildkite.com/pricing/) and [RunsOn](https://runs-on.com/pricing/). Several charge well under GitHub's per-minute price. They make testing cheaper or faster. They do not help when the account that feeds them is hidden. And the market is not easy: [BuildJet shut down](https://buildjet.com/for-github-actions/blog/we-are-shutting-down) in March 2026, saying GitHub's own improvements had closed the gap.

## Why compute is becoming the bottleneck

Writing code used to be the slow part. With agents it is increasingly the cheap part, and everything after it has to run on a real computer: install, compile, test, open a browser, take a screenshot, deploy.

GitHub's own yearly report shows the shift. Between March and September 2026 the share of pull requests [started by agents rose from 17% to over 40%](https://github.blog/news-insights/octoverse/octoverse-commits-pushes-reach-new-highs-in-2026-as-developers-build-with-agents/), and that counts only the agents GitHub can detect. Over the year to September, Actions ran 45.4 billion jobs, against 14 billion the year before.

| Period | GitHub Actions jobs |
| --- | --- |
| Year to September 2024 | 8.0 billion |
| Year to September 2025 | 14.0 billion |
| Year to September 2026 | 45.4 billion |

*GitHub Actions jobs more than tripled in a year (Octoverse 2026)*

| Signal | Figure | Source |
| --- | --- | --- |
| One-year contract for an H100 chip, October 2025 to March 2026 | up about 40%, to $2.35 an hour | [SemiAnalysis](https://newsletter.semianalysis.com/p/the-great-gpu-shortage-rental-capacity) |
| On-demand GPU capacity, April 2026 | "sold out across all GPU types" | same |
| Memory (DRAM) contract prices, first quarter 2026 | up 93 to 98% in three months | [TrendForce](https://www.trendforce.com/presscenter/news/20260601-13070.html) |
| Memory prices, fourth quarter 2026 (forecast) | still up, 10 to 15% | [TrendForce](https://www.trendforce.com/presscenter/news/20260930-13258.html) |
| Amazon's 2026 investment plan | about $220 billion | [earnings call](https://www.fool.com/earnings/call-transcripts/2026/10/30/amazon-amzn-q3-2026-earnings-call-transcript/) |
| Alphabet's 2026 investment plan | $195 to 205 billion, "supply constrained" | [earnings call](https://www.fool.com/earnings/call-transcripts/2026/10/29/alphabet-googl-q3-2026-earnings-call-transcript/) |

People running agents meet the shortage in two places. One is the model: Claude and Codex subscriptions both meter use in [five-hour or weekly windows](https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work), and the limits move when the vendor [finds more hardware](https://www.anthropic.com/news/higher-limits-spacex). The other is the machine under the agent. Several agents each running a build and a browser will exhaust a laptop quickly, and a small server sooner.

The month after the flag was a small, concrete version of this. The studio had no shortage of changes. It had a shortage of places to check them.

## Where else compute can come from

There are four places to look: rent a whole machine, rent a sandbox by the second, buy time on a marketplace, or use machines that already exist and sit idle.

### Renting a machine

The simplest answer is a rented server. Prices below are for roughly 4 cores and 8 to 16 GB, before tax.

| Offer | Size | Price |
| --- | --- | --- |
| [Hetzner CX33](https://www.hetzner.com/cloud/cost-optimized/) | 4 shared cores, 8 GB | €8.99 a month, shown unavailable on the day checked |
| [Hetzner CCX23](https://www.hetzner.com/cloud/general-purpose/) | 4 dedicated cores, 16 GB | €73.49 to €86.49 a month, shown unavailable |
| [Hetzner AX42](https://www.hetzner.com/dedicated-rootserver/ax42/) | 8-core physical server, 64 GB | €99 a month and €49 to set up |
| [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | 2 Arm cores, 12 GB | Free, and idle machines may be taken back |
| [AWS m7a.xlarge](https://instances.vantage.sh/aws/ec2/m7a.xlarge) | 4 cores, 16 GB | about $169 a month; about $70 as interruptible "spot" |

Even the cheap end has tightened. In June 2026 Hetzner [raised prices for new orders](https://www.hetzner.com/pressroom/standardization-and-price-adjustment-of-our-server-products/), citing a massive increase in procurement costs, before cutting some again in Helsinki in November. Spot machines cost less because they can be withdrawn with [two minutes' notice](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/spot-instance-termination-notices.html).

### Sandboxes for agents

A newer kind of supplier sells small isolated computers by the second, made for running code an AI wrote. The hourly figures assume 4 virtual cores and 8 GB in full use.

| Service | About per hour | Isolation |
| --- | --- | --- |
| [E2B](https://e2b.dev/pricing) | $0.33 | Firecracker micro-VM |
| [Daytona](https://www.daytona.io/pricing) | $0.33 | containers or VMs |
| [Cloudflare Containers](https://developers.cloudflare.com/containers/pricing/) | $0.40 | micro-VM per instance |
| [Modal](https://modal.com/pricing) | $0.48 | gVisor or micro-VM |

Thirty-three cents an hour is very little for a ten-minute test. Left on all month it is about $240, several times a rented server of the same size.

### Marketplaces for graphics chips

For running models, the scarce part is the GPU, and here a real peer market exists. Owners of hardware list it, others rent it by the hour.

| Marketplace | RTX 4090 per hour | H100 per hour | Who supplies the machines |
| --- | --- | --- | --- |
| [Akash](https://akash.network/pricing/gpus/) | $0.34 | $2.55 | Providers who bid on your job |
| [Vast.ai](https://docs.vast.ai/guides/reference/faq/security) (median listing, 15 December) | $0.44 | $3.20 | Third-party hosts |
| [RunPod](https://www.runpod.io/pricing) (its secure tier) | $0.89 | $2.89 to $4.39 | Vetted data centres; a cheaper community tier exists |
| [Salad](https://salad.com/pricing) | $0.16 to $0.44 | not listed | Home gaming computers |

Others in the field include [io.net](https://theblock.co/post/291315/solana-based-depin-io-net-ceo-claims-network-was-attacked-in-detailed-postmortem), [Golem](https://docs.golem.network/docs/providers/provider-installation) and [Render](https://know.rendernetwork.com/basics/how-much-does-rndr-cost). For pooling your own hardware there are [exo](https://github.com/exo-explore/exo) and [llama.cpp's RPC mode](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/tools/rpc/README.md), which splits one model across several computers, and [Petals](https://github.com/bigscience-workshop/petals/wiki/Security,-privacy,-and-AI-safety) does the same across volunteers.

### Volunteers did this first

The idea is old. SETI@home, launched in 1999, [signed up more than five million people](https://en.wikipedia.org/wiki/SETI@home) to search radio signals on idle home computers, and sent each piece of work to at least two of them to catch cheating. In April 2020 Folding@home [passed 2.4 exaflops](https://en.wikipedia.org/wiki/Folding@home) as people lent machines to study the coronavirus. Idle computers add up to a great deal. The catch is that both projects worked on data that was not secret.

### Which machine for which work

| Work | What it needs most | A good place for it |
| --- | --- | --- |
| Style checks, type checks, small tests | A few processor cores, 4 to 8 GB | Any spare computer |
| Building a web application | 4 or more cores, 8 to 16 GB | A desktop, a rented server, GitHub's free machines |
| Testing in a real browser | About 2 GB per browser, plus its system libraries | The same as building |
| Deploying | A connection to the server, and the key | Only a machine you trust |
| Running the agents themselves | Memory, and staying responsive | Your own computer, ideally not also the test machine |
| Running a small AI model (8 billion parameters, compressed) | About 6 GB of graphics memory | A gaming graphics card |
| Running a large one (70 billion, compressed) | About 40 GB of graphics memory | Several cards, or a rented data-centre chip |

Where to look, cheapest first: the free machines you are allowed to use, computers you already own that sit idle, free cloud tiers, the computers of people you trust, a rented server, and for work with nothing secret in it, spot instances and marketplaces. A rented physical server with 8 cores and 64 GB, at [€99 a month](https://www.hetzner.com/dedicated-rootserver/ax42/), is often the point where a small team stops waiting.

Private projects on GitHub also have 2,000 free minutes a month, so measure before buying. Here, GitHub's own billing records show the private projects used 1,315 minutes in October and 1,777 in the first fourteen days of November, a pace of about 3,800 a month. One project accounted for 1,481 of the November figure, so the first move is to look at that one.

```deep In simple terms: what a graphics card is for
An ordinary processor is a few very clever workers who do one thing after another. A graphics chip is thousands of simple workers who all do the same small sum at once. It was built to colour millions of dots on a screen, and AI models turn out to be millions of small sums too. Its own memory is the size of the workbench: if the model does not fit on it, the work crawls or does not start.
```

## Airbnb for computers: what carries over and what breaks

The comparison suggests itself: a spare room earns money on Airbnb, a parked car earns money on Uber, so an idle computer should earn money too. Much of it holds. Airbnb describes itself as [a system that allows millions of strangers to trust one another](https://www.sec.gov/Archives/edgar/data/1559720/000119312520294801/d81668ds1.htm), through reviews, messaging, risk scoring and payments it handles itself. Uber is [matching, pricing, payment and two-way ratings](https://www.sec.gov/Archives/edgar/data/1543151/000119312519103850/d647752ds1.htm). A compute market needs every one of these.

Then it breaks. A guest in a flat cannot be silently copied; data on someone else's computer can.

| Question | A room or a car | A computer |
| --- | --- | --- |
| Can the owner see what the guest does? | Mostly not | Yes. The owner controls the machine |
| Would the guest notice harm? | Usually | Copying leaves no mark |
| Do ratings protect the guest? | Largely | They do not protect a password |
| Can the guest harm the owner? | Damage you can see | Escape from the sandbox, unseen |
| What if it is withdrawn mid-use? | Find another | Work is lost unless it was saved |
| Is the result what was paid for? | Obvious | May need to be computed twice |

These are not theoretical. Vast.ai's own guide says [hosts can technically access files on their machines](https://docs.vast.ai/guides/instances/manage-instances). In the other direction, a researcher reported in 2026 that a renter there could [take over a host machine](https://8rank.ai/game/vast-cloud-sync-host-write) through a file sync feature, patched that November. llama.cpp's RPC server had a [remote code execution flaw rated 9.8](https://github.com/ggml-org/llama.cpp/security/advisories/GHSA-j8rj-fmpv-wcxw). In 2024 io.net reported that about 1.8 million fake GPUs [tried to join its network](https://theblock.co/post/291315/solana-based-depin-io-net-ceo-claims-network-was-attacked-in-detailed-postmortem).

The lesson is not that sharing computers is a bad idea. It is that trust has to be decided per job, not per marketplace. The useful question is whether the job carries something that must not leak.

| If the job carries | It may run on | Why |
| --- | --- | --- |
| A secret or private code | Your own machines, or people you trust | Whoever runs a job can read it |
| Nothing secret, and needs no special chip | Free or shared machines | Anyone may see it, so any safe machine will do |
| Nothing secret, and needs a graphics card or a lot of memory | Shared or rented machines | The chip decides, not the trust |

*What a job carries decides where it may run*

This is the rule Loki is building to. It is a design decision today, not yet enforced by running code on other people's machines.

## What Loki is building, in detail

Loki's premise is that the computers a person already has, plus any they rent or are lent, should behave as one place where agents work. You should not have to remember which machine holds which project, and no single company should be able to take all of them away. Each part below is marked **live**, **built but not switched on**, or **not built**.

### The runner (live)

A machine joins by running Loki's runner, either inside the desktop app or as a service on a server. Both share the same code. The runner only ever calls out, so no port has to be opened on a home network.

```mermaid
flowchart LR
  M1[Laptop] --> SV[Loki server]
  M2[Friend's PC] --> SV
  M3[Rented server] --> SV
  P[Your phone] --> SV
```

*Every machine calls out every 25 seconds; nothing calls in*

- It long-polls the server for commands, holding each request for up to 25 seconds. A server-sent event stream, fed by Postgres LISTEN/NOTIFY, wakes it the moment a command is written and carries keystrokes on a fast lane.
- It reports every five minutes and at once when something happens: open sessions, installed AI tools and whether each is signed in, memory, disk, swap, load, processor cores, graphics cards and software versions. Screen contents are not included.
- It owns each agent's terminal itself, so a browser or phone can watch and type. A live terminal streams only while somebody is watching.
- Two agents on one project each get their own git worktree. If that cannot be made, the second agent is refused rather than let loose on the first one's files.
- After a restart it reopens sessions and resumes their conversations.

A request becomes a typed row in a queue. Where it runs is a stored decision, and if that machine is offline the request waits in plain sight. A project pinned to a computer is never rerouted. A project that only prefers its computer may fall back to the cloud when the computer is offline, but only if its code can be cloned there and it has not been locked to the computer. When a result comes back it says whether the runner could verify that the agent actually received the prompt.

```deep In simple terms: the runner
A runner is like a courier who keeps phoning the office to ask "anything for me?" Nobody needs the courier's home address or a key to their door. When there is a job, it is handed over on that call, and the courier reports back when it is done. You can watch from your phone and add a word.
```

### Seeing the machines (live, partly)

The Machines page lists each computer with its state, memory, disk, AI tools and running sessions, including sessions Loki did not start. A reading that did not arrive shows as "Not reported", never as zero, because a scheduler that reads missing as empty will overload a machine. Cleaning up a full disk, moving work between machines and health history are not built.

### Choosing a computer (built but not switched on)

Today a session starts on the machine its project is set to. The rule that would choose for you is written and tested, and nothing calls it yet. It runs in six steps.

```mermaid
flowchart TD
  A[All machines] --> B[Remove what cannot do it]
  B --> C[Yours, then shared, then rented]
  C --> D[Fastest and freest wins]
  D --> E[Say why in one sentence]
```

*Filter first, then rank, and say why*

1. Remove every machine that has not reported recently, is not allowed this kind of job or its secrets, is being used by its owner (for other people's machines), is full, has the wrong chip, is too small, is low on memory or disk, fails a health limit, or lacks a tool that may not be added.
2. Order what is left: your own machines, then shared ones, then rented ones.
3. Within a tier, take the fastest by measured power and the share of its cores that is free now (a stand-in for finishing soonest, not a forecast of it), and the cheaper one on a tie.
4. If nothing fits, wait, and say why for each machine.
5. Give one plain sentence with every answer.
6. Allow a missing tool to travel with the job and be removed afterwards. The rule exists; no runner can do it yet.

Each kind of job declares what it needs. The numbers are first proposals, to be corrected by measurement.

| Job | Free memory | Smallest machine | Notable |
| --- | --- | --- | --- |
| Small check | 1 GB | small |  |
| Coding session | 2 GB | medium | long-running |
| Look at a page in a real browser | 2 GB | small | needs a headless browser |
| Run an AI model | 2 GB | small | needs a graphics card |
| Build or deploy | what a heavy step needs | medium | deploy carries secrets |

Small means under 4 cores or 8 GB; large means at least 8 cores and 12 GB.

A second rule chooses the AI tool, model and effort along with the machine. It first removes anything not signed in, out of quota, not approved for billing or too small for the context. It then scores the rest: fit for the task 0.4, quality evidence 0.2, remaining quota 0.2, cost 0.1, independence for review 0.05, staying where it is 0.05. A running job moves only if the alternative wins by 0.15. None of these weights has been measured, and there is no quality evidence yet, so this is a starting point and not a result.

```deep In simple terms: choosing a computer
It is how a good dispatcher picks a van. Cross off the ones that are broken, busy or too small. Use your own before borrowing, and borrow before renting. Of those left, take the one that will get there first. If none will do, say why for each, instead of sending a bicycle with a piano.
```

### Using someone else's computer (rules only)

Five ways of sharing are written as rules:

| Mode | A job starts |
| --- | --- |
| Trusted | without asking, for named people |
| Ask | only after a yes; ten minutes of silence is a no |
| Idle | while the machine is idle |
| Allowance | up to a number of hours a day |
| Paid | never for now: paid sales are switched off |

In every mode the owner comes first. When the owner returns, the job moves or waits. Pricing options are also written (free for trusted people, compute credits, an owner's price, a suggested median, demand pricing between half and double), and no code charges or pays anyone.

The part that makes sharing safe is **not built**. The design: on Linux the guest works inside gVisor, a second kernel layer between the job and the real one; on a Mac or Windows, inside a small virtual machine. Only the shared project is visible, with outside limits on processor, memory, processes, disk and time, and no route into the owner's home network. The AI tool and its sign-in stay outside the guest's shell. Eight attack tests must pass on real hardware before any guest gets a terminal. Even then the guest cannot be protected from the owner, who can read what runs on their own machine.

### Making it secure, from first principles

Security here is two separate problems, and they do not have the same answer. The lender fears the job. The person sending the job fears the lender. A virtual machine solves the first and does nothing for the second, because the lender controls the virtual machine.

**Protecting the lender can be done on ordinary computers.**

| Danger | Answer |
| --- | --- |
| The job breaks out and reads the lender's files | A small virtual machine ([Firecracker](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md)) or a second kernel ([gVisor](https://gvisor.dev/docs/architecture_guide/security/)) |
| It attacks the home network or sends data out | No network by default, a short list of allowed addresses, enforced outside the guest |
| It eats the whole machine | Hard limits on processor, memory, disk and time |
| It leaves something behind | A fresh disk for every job, thrown away after |

This lowers the risk a great deal. No isolation is free of bugs.

**Protecting the job from the lender cannot be done on ordinary computers.** So the design does not try to hide things. It arranges not to send them. Whoever runs a job can read it, exactly as a data centre can read what runs on its servers; what differs is that a data centre is trusted by contract and law, and a stranger's computer is not. Anyone can still lend a machine for work that is not secret, and the studio's own pool, [the runner](#the-runner-live) and [the placement rules](#choosing-a-computer-built-but-not-switched-on) are where that starts.

1. A lent machine gets no passwords or keys. It builds and tests; a machine you trust verifies, signs and deploys.
2. Where a job must prove who it is, it gets a [token that lasts for that job only](https://docs.github.com/en/actions/concepts/security/openid-connect), never a stored key.
3. Code that must stay private is not sent. It runs on your own machines or those of people you trust.
4. Results are not taken on faith. Where a build is [reproducible](https://reproducible-builds.org/docs/definition/), a second machine builds it and compares. A "tests passed" from a single stranger is one word and easy to fake, so it is re-run at random and is never enough to deploy.

```mermaid
flowchart TD
  A[Lent machine: sealed, no keys, no network] --> B[Your machine: rebuilds, compares, signs]
  B --> C[Users get only what was signed]
```

*A lent machine builds; only a trusted one can deploy*

```deep Under the hood: could special hardware hide the job?
Server chips offer "confidential computing": memory encrypted from the machine's owner, with a signed statement of what is running. AMD offers it on EPYC, Intel on [Xeon](https://www.intel.com/content/www/us/en/support/articles/000099708/processors/intel-xeon-processors.html), NVIDIA on [data-centre cards](https://docs.nvidia.com/datacenter/cloud-native/confidential-containers/latest/supported-platforms.html). Ordinary desktop processors and gaming cards are not on those lists. Even on servers it has been broken by attackers with physical access: [TEE.fail](https://tee.fail/) in 2025 used equipment under $1,000 to forge Intel's proof and extract keys from AMD guests, and [DDRop](https://ddropattack.eu/) in 2026 did it with about $159 in parts. A proof of this kind is weakest exactly when the attacker owns the box, which is the lending case. It may one day make rented data-centre machines safer to use. It does not make a friend's PC secret.
```

```deep In simple terms: lending your computer
You can lend your workshop to a stranger safely: give them one locked room, no keys to the house, and clear it out afterwards. What you cannot do is work in a stranger's workshop and stop them looking over your shoulder. So you never take your secrets there. You take them only the work that anyone may see.
```

### Models on your own hardware (not built)

Two routes were studied. Ollama runs a model on one computer, listens only to that computer by default and documents no sign-in, so the plan is for Loki Desktop to carry requests over its own signed-in connection rather than open Ollama to a network. llama.cpp can split a model across several machines, but describes this as a proof of concept never to be run on an open network. Claude's and ChatGPT's consumer terms forbid making an account available to other people, so sharing compute does not mean sharing subscriptions.

## Testing without depending on one provider (live)

This part exists because of the flag. A small server running the studio's own git software, Gitea, watches the repositories. For private projects it runs the checks and merges. For most public ones GitHub now tests, builds and deploys again, because its machines are free and fast.

The key idea is the **receipt**. A computer runs a project's checks and records that this exact content passed. The record is keyed to git's fingerprint of the files (the tree), not to the commit. When the merge server sees a change whose result would have that same fingerprint, it accepts the receipt and does not run the checks again.

```mermaid
flowchart TD
  A[Change arrives] --> B([Seen these files?])
  B -- yes --> C[Accept receipt]
  B -- no --> D[Run checks]
  C --> F[Merge and deploy]
  D --> F
```

*Check once, accept the identical files*

```deep In simple terms: receipts
If a parcel was inspected and sealed, and the seal is unbroken, nobody opens it again. Change one comma inside and the seal no longer matches, so it is inspected again.
```

```deep Under the hood: what makes a receipt trustworthy
One is written only from a clean copy that already contains the latest main branch, after installing exactly what the lock file lists, with a passing run that changed no files. It counts only on the machine that made it and only for 24 hours. If the main branch moves, the fingerprint changes and the checks run again. Outside contributions additionally need a sign-off and a maintainer's approval, and a guard refuses any change that adds a timer or a duplicate check.
```

```deep Under the hood: deploying and going back
Each release is copied into its own directory, then a single link is switched to it and the service restarted. The server is polled for up to a minute; if it does not answer correctly, the link is switched back. The last three releases are kept.
```

### What a forge is, and whether this one is good engineering

A forge is the place where code lives and changes are judged: it stores repositories, receives proposed changes, has them checked and lets the good ones in. GitHub is a forge. So are GitLab, Forgejo and Gitea.

An honest verdict on the studio's own: it was built in a hurry to replace something that had vanished. A few of its parts are good. The rest is a patch.

| Keep | Replace |
| --- | --- |
| Receipts: the same files are never tested twice | Two copies of every repository, which drift apart |
| A guard that refuses new timers and duplicate checks | One small server doing one thing at a time |
| Releases that switch with one link and switch back | A long chain of shell scripts and several access keys |
| Groups that say which machines may test which project | A timer as the backstop for merging |
| An alarm on the number of runs a day |  |

### The design being moved to

Starting from first principles, four things are needed: a home for code, a referee for changes, a store for secrets and machines to do the work. GitHub does the first three well. The missing piece was machines for private work, and independence on the day GitHub is not there.

|  | Normal day | If GitHub drops out |
| --- | --- | --- |
| Code and review | GitHub | The studio's own forge, from its copy |
| Who hands out jobs | GitHub Actions | The forge, running the same check script |
| Public work | GitHub's free machines | Your own machines |
| Private work | Your machines, as GitHub self-hosted runners | Your machines |
| Who places work | Loki | Loki |

Two rules make this hold. Each project describes its checks in one script that either side can run, so nothing has to be rewritten on a bad day. And the fallback is exercised regularly, because a spare that is never used will not work when needed. Self-hosted runners alone would not be enough: GitHub still hands them their jobs, so if Actions is restricted on an account, they sit idle.

GitHub [advises strongly against](https://docs.github.com/en/actions/reference/security/secure-use) self-hosted runners on public repositories, where anyone can propose a change that would then run on your machine. A [$0.002 per minute fee](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/) for self-hosted runners was announced for March 2026 and then postponed. It could return, which is one more reason not to depend on them alone.

```deep In simple terms: the fallback
You normally use a big delivery company because it is fast and often free. You also keep a bicycle in the hall, oiled, and you ride it now and then. The day the company refuses your parcels, they still arrive, only slower.
```

### How fast it is now, and how to make it faster

Splitting the work pays at once. Heidi's test run took about 28 minutes as a single job and about 12 to 15 minutes once split across five machines running side by side.

On the first day back, the path from a proposed change to a live one took a day of measuring to make quick. Every duration is the difference between two timestamps.

| Release | 1st | 2nd | 3rd | 4th | 5th |
| --- | --- | --- | --- | --- | --- |
| Testing a change | 14m 52s | 8m 50s | 5m 2s | 4m 45s | 16m 30s |
| Passed, waiting to merge | 4m 9s | 11s | 10s | 2m 0s | 10s |
| Merged to live | 11m 1s | 5m 55s | 6m 29s | 22m 39s | 3m 9s |

![Five releases on 14 December as two stacked stages: opened to merged, and merged to live, with the cause of each long stretch.](/thoughts/computer-release-stages.svg)

Each long bar has one cause, and a different fix each time. The first release carried 23 minutes of a duplicate check whose result nothing read; removing it was the cheapest speed-up of the day. The fourth waited 18 minutes for a lock held open by a finished job. The fifth lost 12 and a half minutes installing a browser from a slow package mirror. More machines would have fixed none of those.

The bad numbers stay in on purpose. The fourth release waited 18 minutes for a lock that a finished job had never released. The fifth spent twelve and a half minutes downloading fonts from a slow mirror. A later release that evening went from proposed to merged in 6 minutes 30 seconds.

Nearly all of what remains is testing. Unit tests are split across three machines that do about equal work, yet one took over two minutes longer because its machine was slow to get ready: 75 seconds to start a database, 40 to install packages, 52 to install a browser. The next steps, not yet taken, are test machines prepared in advance, style check results remembered between runs, and timing from merge to live recorded automatically.

### A checklist: stop wasting test machines

These are the faults that were found here. Anyone using Actions, or running agents, can check for them in an hour.

- [ ] Every job has a time limit, so a stuck one cannot run for six hours.
- [ ] A newer version of a change cancels the test of the older one.
- [ ] Changes are tested once, when proposed, and not again after merging.
- [ ] Nothing wakes on a timer just to look around; things start because something happened.
- [ ] No job starts another in a chain that nobody can follow.
- [ ] Downloaded packages and browsers are cached between runs.
- [ ] Slow test suites are split across several machines.
- [ ] Someone is told when the number of runs a day jumps. Here an alert goes to a phone above 400 runs, and a switch turns Actions off above 500.
- [ ] Deployments wait their turn and are never cancelled halfway.

* In simple terms: why this matters

  It is a tap left running. Each drop costs almost nothing, no bill arrives on a public project, and nobody notices until the water company shuts the pipe.

## Who else does this

Running agents on your own computers and steering them from a phone is no longer unusual, and Loki should not be described as the only way to do it. These were checked on 15 December 2026.

| Product | Where the agent runs | Models from | Price |
| --- | --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/remote-control) | Anthropic's cloud or your machine | Claude | [Pro $20, Max from $100 a month](https://claude.com/pricing) |
| [Codex](https://learn.chatgpt.com/docs/remote-connections.md) | OpenAI's cloud; phone drives your desktop | OpenAI | [Plus $20, Pro from $100](https://learn.chatgpt.com/docs/pricing) |
| [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/about-cloud-agent) | GitHub, or your own runners | GitHub's list | [from $10](https://github.com/features/copilot/plans) |
| [Devin](https://devin.ai/blog/introducing-devin-outposts) | Its cloud, or your machines with its cloud thinking | several | [free tier, $20, $200](https://devin.ai/pricing) |
| [Factory](https://factory.com/pricing) | Your machine or theirs | several | free with your own key; from $20 |
| [Happy](https://github.com/slopus/happy) | Your machine | several | free, open source |
| [Paseo](https://paseo.sh/) | Several of your machines | several | free, open source |
| [Orca](https://github.com/stablyai/orca) | Desktop, remote servers, cloud machines | any command-line agent | free |
| [T3 Code](https://github.com/pingdotgg/t3code) | Your machine or a remote one | several | free, open source |

The field is also moving quickly and not everyone survives: the company behind [Vibe Kanban shut down](https://vibekanban.com/blog/shutdown) in April 2026.

What Loki is aiming at is narrower and harder than remote control: one place that knows every computer you can use, whether owned, rented, lent or hosted, chooses among them and among models for each job, applies one rule about secrets to all of them, and keeps working if a single provider drops out. As the status table below shows, the choosing and the sharing are not switched on yet. Until they are, this is a direction and not an advantage.

## Who benefits

If your code is open source and GitHub is content with you, use GitHub. Free 4-core machines are very hard to beat.

The case is different for private work. At list price, 100 ten-minute test runs a day on GitHub's small machine is about 30,000 minutes a month, or about $180 before the free allowance. A rented physical server with 8 cores and 64 GB costs €99 a month, though someone then has to run it.

| Who | What they have | What a shared pool would give them |
| --- | --- | --- |
| A single builder with private code | A laptop that the agents slow to a crawl | Overflow to a second machine without moving the project |
| A small team | Desktops idle at night | Their own night shift, with secrets staying inside |
| An agency with client work | Code that must not leak | A rule, per job, about which machines may see it |
| A researcher or student | No graphics card | Open models on a lent or rented one |
| Someone with a good machine | Hours it sits idle | A way to lend it to people they trust, and later perhaps be paid |

The last row is the furthest away.

## The business

No money moves through Loki yet, and the reason is specific. Money needs a stranger's job to run safely on a lender's machine, and that locked environment is designed, not built (see [Where it stands](#where-it-stands)). Between people who already trust each other, payment is optional, which is why the first step is a pool of your own and named machines. What follows is the proposed model, with prices left open.

| Needed before a lender is paid | State |
| --- | --- |
| A locked environment for guests' jobs | Designed, not built |
| Measuring what a job used | Partly: the runner reports load and memory, not per-job use |
| Sharing modes and prices | Built as rules, off |
| Taking payment and paying out | Not built; the studio already runs a payments package for its products |
| Trust: who may use whose machine | Rules written, not enforced |

### The problems being paid for

| Problem | Who feels it | What they would pay for |
| --- | --- | --- |
| Test machines are being wasted, and nobody says so | Anyone running agents | Finding the waste, fixing it, proving the saving |
| Private work is metered | Small teams and agencies | Using machines they already own |
| Client code must not travel | Agencies | A rule that is enforced, with a record |
| One provider can stop everything | Anyone who ships daily | A fallback that is kept working |

### First product: the waste audit

The audit reads an organisation's run history, finds timers that find nothing, duplicate and superseded runs, missing time limits and caching, opens pull requests to fix them, and then measures what was actually saved. It needs no one's spare computer and no sandbox, so it can be sold before the harder parts exist.

Parts of this already exist and should be credited. GitHub publishes a sample agent, [CI Coach](https://raw.githubusercontent.com/githubnext/agentics/main/workflows/ci-coach.md), that reads recent runs and opens pull requests, one repository at a time. [cicd-optimizer](https://github.com/mrckurz/cicd-optimizer) finds and patches similar faults. [CICube](https://cicube.io/) and [Depot](https://depot.dev/docs/github-actions/observability/github-actions-metrics) report and recommend. [Trunk](https://trunk.io/pricing) charges 30% of the money its test skipping saves. A search did not turn up an established service that does all four steps across a whole organisation: audit from history, target pure waste, open the fixes and measure the saving. That gap is the offer, and it is narrow.

### How it could earn

| Offer | Who pays | Basis |
| --- | --- | --- |
| Free for one person on their own machines | Nobody | How people arrive |
| One-off audit report | Nobody | Shows the value |
| Continuous audit with fixes | Teams | Monthly, per organisation; or a share of measured savings on private projects |
| Teams and agencies | Teams | Monthly: several people and machines, rules about where client code may run, history |
| Rented capacity | Users | Per minute, only where a job carries no secrets |
| Lending marketplace | Borrowers | A cut of what lenders earn; last, after the sandbox |

A share of savings only works on private projects, because public ones pay nothing for machines.

### What a lender could earn, honestly

The arithmetic below uses published prices. It is not measured earnings, and it ignores electricity and any platform cut.

| Machine lent | Price others charge | If rented all month | If busy 40% of the time |
| --- | --- | --- | --- |
| 8-core computer, as four test slots | [$0.00125 a minute](https://www.ubicloud.com/docs/about/pricing) per slot | about $216 | about $86 |
| One RTX 4090 graphics card | [$0.34 to $0.44 an hour](https://akash.network/pricing/gpus/) | $245 to $317 | $98 to $127 |

A single computer is therefore pocket money. A graphics card is worth lending. The business is the same shape as Airbnb's first rooms: each lender earns a modest amount, and the platform earns a small share of a great many of them. As an example only, a 10% share of $250 a card is $25 a month, so the model needs thousands of cards before it pays for people. That is a real business elsewhere: [Vast.ai](https://docs.vast.ai/guides/instances/manage-instances) and [Akash](https://akash.network/pricing/gpus/) already run marketplaces like it. It is a poor business for a studio that cannot yet run strangers' jobs safely, which is why the order of work puts the locked environment first and the market last.

Others selling machine time below GitHub's price show that people will pay for it. They also mean that cheapness alone is not a business. What Loki adds is choosing the machine, enforcing the rule about secrets and keeping the pipeline clean.

### What could go wrong

- GitHub could build a good audit into its product, or change what self-hosted runners cost.
- Margins on machine time are thin. [BuildJet shut down](https://buildjet.com/for-github-actions/blog/we-are-shutting-down).
- One escape from a sandbox would damage trust in the whole pool.
- GitHub's rule against disproportionate load applies to self-hosted runners too.
- A marketplace is worth nothing until both sides show up.

* In simple terms: how this makes money

  First, a mechanic's inspection: "your engine is burning fuel while parked, here is the fix, and here is what you saved." Later, a car pool: when your car is full, a friend's takes the extra load, and someone keeps the rules about what may ride in whose car.

## Where it stands

Built means the code exists and runs today. Off means the code exists but is not switched on.

| Piece | What it does | State | What is missing |
| --- | --- | --- | --- |
| Runner | A small program on a computer or cloud server that takes jobs; watch and type from a phone | Live | More kinds of job |
| Machines page | Lists each computer, its memory, AI tools and sessions | Live, partly | Per-job measurements, a history |
| Own git server | Tests, merges and accepts receipts when GitHub is not there | Live | Proposing changes without GitHub |
| Code kept without a GitHub repository | A new project's code stays in Loki | Written, not released | Release, and a way to move it later |
| Choosing a computer and a model | Picks the machine for each job and says why | Built as rules, off | Switching it on for your own machines first |
| Sharing modes and prices | Who may use a machine, for what, at what price | Built as rules, off | Enforcement, and payment |
| Locked environment for guests | A sealed space so a stranger's job cannot reach the lender | Designed | Everything: building it and attacking it on real hardware |
| A job on another person's machine | Lending and borrowing for real | Not built | The three rows above |
| Robots, starting with robot vacuum cleaners | Another kind of machine that can be lent or rented | Not started; its own project | Choosing a first device, the safety rules |

The order of work follows from the table. First, let the choosing rule actually place jobs on a person's own machines, where no new trust is needed. Then release code keeping. Then build the locked environment and attack it on real hardware. Only after that does anyone else's job run on your computer, starting with people you name. A paid market comes last, if at all.

## Turning it into something

Being hidden was a bad month. It also did what no planning exercise had done: it showed which parts of the work depended on someone else's goodwill, and put a number on each. The wait went from 19 minutes to most of a working day. The fix for that is not to leave GitHub. It is to make sure that no one place, GitHub included, is the only place the work can run.


## Read more from the studio

- [The Local Fleet Runner and the Remote Control Plane](/thoughts/the-local-fleet-runner-and-remote-control-plane-architecture): how a machine joins Loki.
- [From Loki to the Shared Robotics Economy](/thoughts/from-cockpit-to-the-shared-robotics-economy): where lending machines goes next.
- [Shipped Is Not Witnessed](/thoughts/shipped-is-not-witnessed): why a green check is not the same as a working site.
- [Loki's roadmap](/roadmap) and [changelog](/changelog): what is built, as the records say.
- [Download Loki](/download) to put a runner on your own computer, or [OrangeCat](https://orangecat.ch) for the studio's products.
