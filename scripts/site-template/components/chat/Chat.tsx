"use client";

import { readEventStream } from "@bitbaum/ai-kit/sse";
import { localConversationStore } from "@bitbaum/chatkit";
import { ChatApp, ChatTurnError, type ChatTransport } from "@bitbaum/chatkit/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { call, problemOf } from "@/lib/call";
import { REMEMBERED, TURN_MAX, type ChatEvent, type Turn } from "@/lib/chat";
import { SITE } from "@/lib/site";
import { useChatLabels } from "./useChatLabels";

const STARTERS = ["about", "start", "privacy"] as const;

/** Ask anything. What this product's assistant knows is written in lib/chat.ts. */
export function Chat() {
  const t = useTranslations("Chat");
  const problem = useTranslations("Problems");
  const locale = useLocale();
  const labels = useChatLabels();
  // On this device only: nobody else reads along.
  const [store] = useState(() => localConversationStore({ key: `${SITE.slug}-chat` }));

  const transport = useCallback<ChatTransport>(
    async ({ text, history, signal, update }) => {
      const turns: Turn[] = history.flatMap(({ role, content }) =>
        content.trim() ? [{ role, content: content.trim().slice(0, TURN_MAX) }] : [],
      );
      const messages = [
        ...turns.slice(-REMEMBERED),
        { role: "user", content: text.slice(0, TURN_MAX) },
      ];
      const response = await call("/api/chat", "POST", { messages }, signal).catch(
        (error: unknown) => {
          if (signal.aborted) throw error;
          const kind = problemOf(error);
          throw new ChatTurnError(problem(kind), { kind, retry: kind !== "not_configured" });
        },
      );
      let content = "";
      await readEventStream<ChatEvent>(response.body!, (event) => {
        if (event.type === "error") throw new ChatTurnError(problem("busy"), { kind: "busy" });
        content += event.text;
        update({ text: content });
      });
      if (!content) throw new ChatTurnError(problem("unknown"));
      return { content };
    },
    [problem],
  );

  return (
    <ChatApp
      name={t("title")}
      store={store}
      transport={transport}
      fill="parent"
      locale={locale}
      placeholder={t("placeholder")}
      startersTitle={t("empty")}
      starters={STARTERS.map((key) => t(`starter.${key}`, { site: SITE.title }))}
      footnote={t("footnote")}
      labels={labels.app}
      talk={{ labels: labels.talk }}
      composer={{
        attach: false, // experience-exempt: the free models read words only
        voice: { transcribeUrl: "/api/transcribe" },
        labels: labels.composer,
      }}
      thread={{ labels: labels.thread }}
    />
  );
}
