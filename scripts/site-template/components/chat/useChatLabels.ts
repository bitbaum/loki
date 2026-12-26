"use client";

import type {
  ChatAppLabels,
  ComposerLabelOverrides,
  ThreadLabels,
  VoiceModeLabels,
} from "@bitbaum/chatkit/react";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

const SPOKEN = [
  "title",
  "listening",
  "thinking",
  "speaking",
  "pressListening",
  "pressSpeaking",
  "pressThinking",
  "end",
  "again",
] as const;

/** chatkit's words in the reader's language. What it does is chatkit's; what it says is ours. */
export function useChatLabels(): {
  app: Partial<ChatAppLabels>;
  thread: Partial<ThreadLabels>;
  composer: ComposerLabelOverrides;
  talk: Partial<VoiceModeLabels>;
} {
  const t = useTranslations("Chat");
  const said = useTranslations("Dictation.problem");
  return useMemo(() => {
    const dictation = {
      mic: said("mic"),
      silence: said("silence"),
      unavailable: said("unavailable"),
      busy: said("busy"),
      fileTooLarge: said("fileTooLarge"),
      signIn: said("signIn"),
    };
    return {
      app: {
        chats: t("chats"),
        openChats: t("openChats"),
        closeChats: t("closeChats"),
        newChat: t("newChat"),
        talk: t("talk.title"),
        untitled: t("newChat"),
        more: t("more"),
        temporary: t("temporary"),
        temporaryNote: t("temporaryNote"),
        rename: t("rename"),
        renameField: t("renameField"),
        delete: t("delete"),
        deleteAsk: (title) => t("deleteAsk", { title }),
        save: t("save"),
        cancel: t("cancel"),
        search: t("search"),
        today: t("today"),
        yesterday: t("yesterday"),
        earlier: t("earlier"),
        noChats: t("noChats"),
        noMatch: (query) => t("noMatch", { query }),
        loadingChats: t("loading"),
        listFailed: t("notOpened"),
        tryAgain: t("retry"),
        answering: t("answering"),
        chatActions: (title) => t("chatActions", { title }),
        queued: t("queued"),
        unqueue: (text) => t("unqueue", { text }),
        dismiss: t("dismiss"),
        problems: { load: t("notOpened"), save: t("notSaved"), open: t("notOpened") },
      },
      thread: {
        copy: t("copy"),
        copied: t("copied"),
        listen: t("listen"),
        stop: t("stop"),
        share: t("share"),
        retry: t("retry"),
        working: t("answering"),
        thinking: t("answering"),
        stopped: t("stopped"),
        unanswered: t("stopped"),
        jump: t("jump"),
        failed: t("failed"),
        loading: t("loading"),
      },
      composer: {
        send: t("send"),
        stop: t("stop"),
        queue: t("queue"),
        voice: t("voice"),
        voiceStop: t("voiceStop"),
        cancelRecording: t("cancel"),
        confirmRecording: t("voiceStop"),
        listening: t("listening"),
        transcribing: t("transcribing"),
        dismiss: t("dismiss"),
        retryTake: t("retry"),
        dictation,
      },
      talk: {
        ...Object.fromEntries(SPOKEN.map((key) => [key, t(`talk.${key}`)])),
        ended: {
          silence: t("talk.silence"),
          microphone: t("talk.microphone"),
          "no-answer": t("talk.noAnswer"),
        },
        dictation,
      },
    };
  }, [t, said]);
}
