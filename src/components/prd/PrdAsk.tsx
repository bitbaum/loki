"use client";

import { useState } from "react";
import { ChatThread, Composer, type ChatMessageData } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { PRD_COPY } from "@/config/prd-copy";
import { postJson } from "@/lib/api/fetch";
import { PRD_QUESTION_MAX } from "@/lib/prd/ask";

/** Ask the plan, or one item of it (R5.1): typed or spoken, answered from the page's facts. */
export function PrdAsk({
  projectId,
  slug,
  item = null,
}: {
  projectId: string;
  slug: string;
  item?: string | null;
}) {
  const copy = PRD_COPY.ask;
  const [messages, setMessages] = useState<ChatMessageData[]>([]);
  const [busy, setBusy] = useState(false);
  const ask = async (question: string, before: ChatMessageData[]) => {
    const at = Date.now();
    const asked: ChatMessageData[] = [...before, { id: `q${at}`, role: "user", content: question }];
    setMessages(asked);
    setBusy(true);
    let answer: ChatMessageData = {
      id: `a${at}`,
      role: "assistant",
      content: copy.failed,
      failed: true,
    };
    try {
      const res = await postJson(`/api/v1/projects/${projectId}/prd/ask`, {
        slug,
        item,
        question,
        before: before
          .filter((m) => !m.failed)
          .slice(-6)
          .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) })),
      });
      const body = (await res.json().catch(() => null)) as {
        answer?: string;
        error?: string;
      } | null;
      if (res.ok && body?.answer)
        answer = { id: `a${at}`, role: "assistant", content: body.answer };
      else if (body?.error) answer = { ...answer, content: body.error };
    } catch {
      // Said in the answer's place, with Retry.
    }
    setMessages([...asked, answer]);
    setBusy(false);
  };
  const retry = () => {
    const last = messages.findLastIndex((m) => m.role === "user");
    if (last >= 0) void ask(messages[last]!.content, messages.slice(0, last));
  };
  return (
    <section
      className="ui-prd-card flex flex-col gap-3 px-4 py-3"
      aria-label={item ? copy.item : copy.title}
    >
      <h3 className="ui-prd-kicker">{item ? copy.item : copy.title}</h3>
      {messages.length > 0 && (
        <ChatThread messages={messages} live={busy ? { text: "" } : null} onRetry={retry} />
      )}
      <Composer
        placeholder={copy.placeholder}
        ariaLabel={copy.placeholder}
        voice={LOKI_VOICE}
        sending={busy}
        onSend={(text) => {
          const question = text.trim();
          if (busy || question.length > PRD_QUESTION_MAX) return false;
          void ask(question, messages);
          return true;
        }}
      />
      <p className="ui-prd-note">{copy.means}</p>
    </section>
  );
}
