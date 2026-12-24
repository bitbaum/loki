"use client";

import { useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { List, ListRow } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import { refreshDesk, sendOnDesk, useDesk } from "@/hooks/use-desk";
import { useMachineNames } from "@/hooks/use-machine-names";
import { deleteJson, patchJson } from "@/lib/api/fetch";
import { showingHref, type DeskDevice, type DeskShowing } from "@/lib/desk/rules";
import { machineNameFor } from "@/lib/machine-name";
import { DEVICE_ICON, deviceStateWords, screenWords, sentWords } from "./device-words";
import { SpeakToSession } from "./SpeakToSession";

/** The sessions on screen somewhere, each once. */
function shownSessions(devices: readonly DeskDevice[]): DeskShowing[] {
  const seen = new Map<string, DeskShowing>();
  for (const w of devices.flatMap((d) => d.windows))
    if (w.showing) seen.set(`${w.showing.source}:${w.showing.tab.toLowerCase()}`, w.showing);
  return [...seen.values()];
}

/**
 * My desk (R27): the devices a person has Loki open on, the session each one
 * shows, and what can be done with them from here. The same list on a phone.
 */
export function DeskPage() {
  const { devices, names, off } = useDesk();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = devices.find((d) => d.id === openId) ?? null;
  if (off)
    return <EmptyState icon={MonitorSmartphone} title="My desk needs an account of your own" />;
  if (!names) return <p className="text-sm text-text-secondary">Reading your devices.</p>;
  if (devices.length === 0)
    return <EmptyState icon={MonitorSmartphone} title="No device has Loki open yet" />;
  return (
    <>
      <Section title="My desk">
        <List aria-label="Your devices" columns>
          {devices.map((d) => {
            const showing = d.windows.find((w) => w.showing)?.showing;
            return (
              <ListRow
                key={d.id}
                icon={DEVICE_ICON[d.kind]}
                title={d.name}
                secondary={
                  showing
                    ? `${deviceStateWords(d)} · ${showing.title ?? "A session"}`
                    : deviceStateWords(d)
                }
                status={d.state === "open" ? "positive" : undefined}
                onClick={() => setOpenId(d.id)}
                chevron
              />
            );
          })}
        </List>
        {devices.length === 1 && (
          <p className="mt-3 text-sm text-text-secondary">
            Open Loki on your phone or another computer with the same account, and it appears here.
          </p>
        )}
      </Section>
      {open && (
        <DeviceSheet
          key={open.id}
          device={open}
          sessions={shownSessions(devices)}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}

function DeviceSheet({
  device,
  sessions,
  onClose,
}: {
  device: DeskDevice;
  sessions: DeskShowing[];
  onClose: () => void;
}) {
  const machines = useMachineNames();
  const [name, setName] = useState(device.name);
  const [said, setSaid] = useState<string | null>(null);
  const shown = device.windows.find((w) => w.showing)?.showing ?? null;
  const toSend = device.here ? [] : sessions.filter((s) => s !== shown);

  const change = async (what: Promise<Response>, done: () => void) => {
    const res = await what.catch(() => null);
    if (!res?.ok) return setSaid("That was not saved. Check your connection and try again.");
    refreshDesk();
    done();
  };
  const address = `/api/v1/desk/devices/${device.id}`;

  return (
    <DetailSheet title={device.name} subtitle={deviceStateWords(device)} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {device.windows.length > 0 && (
          <List aria-label="What it shows">
            {device.windows.map((w) => (
              <ListRow
                key={w.id}
                title={w.showing ? (w.showing.title ?? "A session") : "No session open"}
                secondary={[
                  w.showing && `Runs on ${machineNameFor(machines, w.showing.source)}`,
                  screenWords(w.screen),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                href={w.showing && !device.here ? showingHref(w.showing) : undefined}
                label={w.showing ? `Open ${w.showing.title ?? "the session"} here` : undefined}
                chevron={Boolean(w.showing) && !device.here}
              />
            ))}
          </List>
        )}
        {shown && !device.here && <SpeakToSession device={device} showing={shown} />}
        {toSend.length > 0 && (
          <Section title="Open a session there">
            <List>
              {toSend.map((s) => (
                <ListRow
                  key={`${s.source}:${s.tab}`}
                  title={s.title ?? "A session"}
                  secondary={`Runs on ${machineNameFor(machines, s.source)}`}
                  onClick={() =>
                    void sendOnDesk(device.id, s).then((r) => setSaid(sentWords(r, device.name)))
                  }
                />
              ))}
            </List>
          </Section>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void change(patchJson(address, { name }), () => setSaid("Saved."));
          }}
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-text-secondary">
            Its name
            <input
              className="ui-input min-h-11"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button type="submit" className="ui-btn-secondary min-h-11">
            Save
          </button>
        </form>
        {!device.here && (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => void change(deleteJson(address), onClose)}
            >
              Take it off the list
            </button>
            <p className="text-sm text-text-secondary">
              It stays signed in, and comes back when Loki is opened on it.
            </p>
          </div>
        )}
        <p role="status" className="min-h-6 text-sm text-text-secondary">
          {said}
        </p>
      </div>
    </DetailSheet>
  );
}
