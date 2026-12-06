# keller-wake.service keeps failing: finding (DLE-11, 5 Dec 2026)

Written from the repository. This lane runs in a sandbox with no `systemctl`
and no `journalctl`, so the unit's present state on the box was not read; the
commands at the end do that.

## What the unit is

`<name>-wake.service` is the sleep-when-idle proxy of a site
(`scripts/hetzner/lib.sh` `wake_proxy_unit`): `systemd-socket-proxyd` in front
of `<name>-app.service`, started by `<name>-wake.socket`.

## Why it fails

Two causes are recorded in the repository, both for keller.

1. **Started without its socket (19 Nov).** Anything that starts the proxy
   other than its socket (`systemctl restart keller-app` pulls it up through
   `BindsTo`) gives it no file descriptors. It prints "Didn't get any sockets
   passed in", exits 1 and pages. Fixed in the unit template
   (`Requires=`/`After=` the socket). The fix reaches the box only when
   `scripts/hetzner/sync-infra.sh` is run there and regenerates the unit.
2. **A failed unit that is a record, not an outage (1 Nov onward).** keller was
   taken offline on 1 Nov: its socket is disabled, its unit files are kept. A
   proxy that was failed at that moment stays failed forever, because nothing
   starts it again. The monitor's sweep then dispatches a fix agent for it,
   with an empty journal, again and again. Fixed twice in the repository:
   `retire-site.sh` now clears the failed state when it takes a site offline,
   and the sweep in `install-host-alerts.sh` clears a failed wake proxy whose
   socket is not enabled instead of paging.

It "keeps failing" because the fix for cause 2 is in the repository and, by the
evidence, not on the box: the session list on the box shows a
"keller-wake.service failure on bitbaum" dispatch from today, which the fixed
sweep cannot produce for a disabled socket. The monitor scripts on the box are
written by `install-host-alerts.sh`, which needs root and is run by hand.

## Who owns it

The box's operator (root on bitbaum). Nothing here is fixable from a lane or
by a merge: both fixes are already merged.

## Commands (as root on the box; each is safe to repeat)

```
systemctl is-enabled keller-wake.socket      # expect: disabled
systemctl status keller-wake.service         # expect: failed, old timestamp
systemctl reset-failed keller-wake.service   # clears the record; starts nothing
bash scripts/hetzner/install-host-alerts.sh  # installs the sweep that stops the repeat
```

If the socket is `enabled`, keller is meant to be live and cause 1 applies:
run `scripts/hetzner/sync-infra.sh` so the unit gets its `Requires=`, then
`systemctl restart keller-wake.socket`.

## Where the dispatch now lands

The incident dispatch starts its own session named `ops · <unit> failed`
instead of typing into the Loki project's session (same change, DLE-11).
