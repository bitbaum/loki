"use client";

import { DictationField, type DictationFieldProps } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";

/** Every field of the PRD page that takes words takes them spoken too (R47). */
export function PrdWords(props: DictationFieldProps) {
  return <DictationField voice={LOKI_VOICE} {...props} />;
}
