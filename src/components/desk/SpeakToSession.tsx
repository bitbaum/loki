"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { deskWindowId } from "@/hooks/use-desk";
import { putJson } from "@/lib/api/fetch";
import { DRAFT_MAX, type DeskDevice, type DeskShowing } from "@/lib/desk/rules";

/**
 * This device as the microphone of another one (R26): the words land in the
 * box of the session that is open there, unsent. The session is named, and
 * nothing goes to it until the person sends it.
 */
export function SpeakToSession({ device, showing }: { device: DeskDevice; showing: DeskShowing }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const name = showing.title ?? "the session";

  const put = async () => {
    const words = text.trim();
    if (!words || busy) return;
    setBusy(true);
    const res = await putJson("/api/v1/desk/session", {
      channel: showing.source === "machine" ? "local" : "cloud",
      tab: showing.tab,
      draft: { text: words, by: deskWindowId(), add: true },
    }).catch(() => null);
    const rev = res?.ok ? ((await res.json()) as { rev: number | null }).rev : null;
    setBusy(false);
    if (rev !== null) {
      setText("");
      setSaid(`In the box of ${name} on ${device.name}. Send it there.`);
    } else if (res?.ok) {
      setSaid("Not passed on: it looks like it holds a password or a key. Type it there instead.");
    } else {
      setSaid("It did not go through. Your words are still here. Try again.");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <DictationField
        value={text}
        onValueChange={setText}
        label={`To: ${name} on ${device.name}`}
        placeholder="Speak or type."
        rows={3}
        maxLength={DRAFT_MAX}
        voice={LOKI_VOICE}
      />
      <button
        type="button"
        className="ui-btn-primary min-h-11"
        disabled={busy || !text.trim()}
        onClick={() => void put()}
      >
        Put it in the box there
      </button>
      <p role="status" className="min-h-6 text-sm text-text-secondary">
        {said}
      </p>
    </div>
  );
}
