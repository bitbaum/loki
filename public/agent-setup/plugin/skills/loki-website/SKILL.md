---
name: loki-website
description: Build, change or publish a website with Loki from a few sentences, with a link to open in moments. Use when the person wants a website or landing page for a business, project, event or themselves and has not asked for custom code.
---

# A website from a few sentences

1. Get the facts: what it is, who it is for, and what visitors should do. One
   question is enough. In a project, draft them from its README and ask the
   person to correct them.
2. Call `loki_build_site`. Pass only facts the person or their files gave. Never
   make up prices, opening hours, addresses, reviews or numbers.
3. Give them the preview link at once: it opens on a phone and fills in while
   Loki writes. Then call `loki_sites` until it says the site is ready.
4. If `loki_sites` says visitors cannot find a phone number, address or opening
   hours, ask for the ones that matter and pass them to `loki_site_contact`. That
   uses none of the limited changes.
5. Read the finished preview if you can, and tell them of anything that is wrong
   or missing.
6. For other changes, call `loki_change_site`. Changes are limited, so put small wishes
   together in one.
7. Ask whether to put it online. Call `loki_publish_site` only after a yes, then
   give the public address.

The first site is free, one per account. If it needs accounts, payments or a
shop, say so: that is a project of its own, not this.
