"use client";

import Link from "next/link";
import { ChatThread, Composer } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { useSessionAsk } from "@/hooks/use-session-ask";

/** Questions on the side, in a Loki conversation of their own: the one beside
 *  it stays as it is, and this one can be gone on with on its own page. */
export function SideChat() {
  const chat = useSessionAsk(null);
  const empty = chat.messages.length === 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {empty && !chat.live ? (
          <p className="text-sm text-text-tertiary">
            A question on the side. It stays out of the conversation next to it.
          </p>
        ) : (
          <ChatThread
            messages={chat.messages}
            onReply={(text) => void chat.reply(text)}
            live={chat.live ? { text: chat.live.preview, steps: chat.live.steps } : null}
          />
        )}
        {chat.error && (
          <p className="ui-error mt-2" role="alert">
            {chat.error}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2 border-t border-border-subtle p-2.5">
        <Composer
          placeholder="Ask something on the side"
          ariaLabel="Ask something on the side"
          voice={LOKI_VOICE}
          density="compact"
          attach={false}
          sending={chat.sending}
          onStop={chat.stop}
          onSend={(text) => chat.ask(text.trim())}
        />
        {chat.conversationId && (
          <Link
            href={`/loki?c=${chat.conversationId}`}
            className="flex min-h-11 items-center text-sm text-text-secondary underline"
          >
            Go on with this in Loki
          </Link>
        )}
      </div>
    </div>
  );
}
