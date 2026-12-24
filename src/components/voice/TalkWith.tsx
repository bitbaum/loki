"use client";

import { useEffect } from "react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Section } from "@/components/ui/section-heading";
import { useSessionIndex } from "@/components/terminal/use-session-index";
import type { TalkTarget } from "@/hooks/use-session-talk";

const ALL = "all";

/** Whom the conversation is with: every project, or one open session (R60). */
export function TalkWith({
  target,
  onTarget,
}: {
  target: TalkTarget | null;
  onTarget: (target: TalkTarget | null) => void;
}) {
  const { sessions } = useSessionIndex();
  const open = sessions.flatMap((s) =>
    s.tab && s.liveness === "live_pty"
      ? [
          {
            tab: s.tab,
            channel: s.machine === "local" ? ("local" as const) : ("cloud" as const),
            name: s.title ?? s.tab,
          },
        ]
      : [],
  );
  const id = (t: Pick<TalkTarget, "tab" | "channel">) => `${t.channel}:${t.tab.toLowerCase()}`;
  // Opened from a link, the session is known by its tab until the list is read.
  const named = target && open.find((s) => id(s) === id(target));
  const name = named?.name;
  useEffect(() => {
    if (target && name && name !== target.name) onTarget({ ...target, name });
  }, [target, name, onTarget]);
  if (open.length === 0 && !target) return null;
  const options = target && !named ? [target, ...open] : open;
  return (
    <Section
      title="Talk with"
      right={
        <ChoiceMenu
          bare
          label="Talk with"
          value={target ? id(target) : ALL}
          options={[
            { value: ALL, label: "All projects" },
            ...options.map((s) => ({ value: id(s), label: s.name })),
          ]}
          onChange={(v) => onTarget(options.find((s) => id(s) === v) ?? null)}
        />
      }
    >
      <p className="ui-settings-lede">
        {target
          ? "What you say goes to this session. Loki tells you what it does, and reads its questions so you can approve or deny them."
          : "Loki tells you about all your projects. Choose a session to work with that one."}
      </p>
    </Section>
  );
}
