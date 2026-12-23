/**
 * A contact as a person reads it. A raw channel address such as
 * "whatsapp:+41790000000" is never the line on the page.
 */

const CHANNEL_WORD: Record<string, string> = {
  whatsapp: "WhatsApp",
  phone: "Phone",
  sms: "Text",
  email: "Email",
  telegram: "Telegram",
};

/** Keep the country code and the last two digits; hide the rest. */
export function maskContactNumber(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  const plus = digits.startsWith("+") ? "+" : "";
  const body = digits.replace(/\D/g, "");
  if (body.length < 4) return "number hidden";
  const head = body.slice(0, Math.min(2, body.length - 2));
  const tail = body.slice(-2);
  return `${plus}${head} … ${tail}`;
}

export function contactChannelWord(channel: string | null | undefined): string {
  const key = (channel ?? "").trim().toLowerCase();
  return CHANNEL_WORD[key] ?? "Contact";
}

/**
 * The name when we have one, otherwise "WhatsApp contact". The second line
 * is the channel and a masked number, never the raw address.
 */
export function shownContact(input: {
  name?: string | null;
  channel?: string | null;
  address?: string | null;
}): { title: string; line: string | null } {
  const raw = (input.address ?? "").trim();
  const prefixed = /^(whatsapp|phone|sms|telegram|email):\s*(.+)$/i.exec(raw);
  const channel = (prefixed?.[1] ?? input.channel ?? "").trim().toLowerCase() || null;
  const address = (prefixed?.[2] ?? raw).replace(/^e164:/i, "").trim();
  const word = contactChannelWord(channel);
  const name = input.name?.trim() || null;
  const looksLikeAddress = !name || /^(whatsapp|phone|sms|telegram):/i.test(name) || name === raw;
  const title = looksLikeAddress
    ? channel === "whatsapp"
      ? "WhatsApp contact"
      : `${word} contact`
    : name;
  if (!address) return { title, line: channel ? word : null };
  if (channel === "email" || address.includes("@")) {
    const [local, domain] = address.split("@");
    const masked = local && domain ? `${local.slice(0, 1)}…@${domain}` : "address hidden";
    return { title, line: `${word} · ${masked}` };
  }
  return { title, line: `${word} · ${maskContactNumber(address)}` };
}
