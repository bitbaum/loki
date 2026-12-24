"use client";

import { useState } from "react";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { List, ListRow } from "@/components/ui/list-row";
import { sendOnDesk, useDesk } from "@/hooks/use-desk";
import { alsoOpenOn, type DeskDevice, type DeskShowing } from "@/lib/desk/rules";
import { DEVICE_ICON, deviceStateWords, screenWords, sentWords } from "./device-words";

/**
 * "Open on another device" for the session on screen (R25): its devices, and
 * each of their windows when one has several. Not drawn for a person who uses
 * Loki on one device only.
 */
export function OpenOnDevice({ showing }: { showing: DeskShowing }) {
  const { devices } = useDesk();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const others = devices.filter((d) => !d.here);
  if (others.length === 0) return null;
  const also = alsoOpenOn(devices, showing);

  const send = async (device: DeskDevice, window?: string) => {
    setSaid("Sending.");
    setSaid(sentWords(await sendOnDesk(device.id, showing, window), device.name));
  };

  return (
    <>
      <button
        type="button"
        className="ui-btn-secondary w-full"
        onClick={() => {
          setSaid(null);
          setOpen(true);
        }}
      >
        Open on another device
      </button>
      {also.length > 0 && <p>Also open on {also.map((d) => d.name).join(", ")}.</p>}
      {open && (
        <DetailSheet
          title="Open on another device"
          subtitle={showing.title ?? undefined}
          onClose={() => setOpen(false)}
        >
          <List aria-label="Your devices">
            {others.flatMap((d) =>
              d.windows.length > 1
                ? d.windows.map((w, i) => (
                    <ListRow
                      key={w.id}
                      icon={DEVICE_ICON[d.kind]}
                      title={`${d.name}, window ${i + 1}`}
                      secondary={
                        w.showing
                          ? `Shows ${w.showing.title ?? "a session"}`
                          : screenWords(w.screen)
                      }
                      onClick={() => void send(d, w.id)}
                    />
                  ))
                : [
                    <ListRow
                      key={d.id}
                      icon={DEVICE_ICON[d.kind]}
                      title={d.name}
                      secondary={deviceStateWords(d)}
                      onClick={() => void send(d)}
                    />,
                  ],
            )}
          </List>
          <p role="status" className="min-h-6 text-sm text-text-secondary">
            {said}
          </p>
        </DetailSheet>
      )}
    </>
  );
}
