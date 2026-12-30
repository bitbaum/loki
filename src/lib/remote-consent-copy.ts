/**
 * Words on the host consent card. A pronoun is never put in a name slot.
 * The same account says where the request came from. Another person is named.
 */

export type ConsentCopyAsk = {
  machineName: string;
  permission: "view" | "control";
  /** True when the viewer is signed in as the owner of this computer. */
  sameAccount: boolean;
  /** Display name of a different person. Ignored when sameAccount is true. */
  requesterName?: string | null;
  /** Friendly name of the computer the request came from, else its hostname. */
  viewerPlace?: string | null;
  /** Browser the request came from, when it was a browser. */
  viewerBrowser?: string | null;
};

export function browserFromUserAgent(ua: string): string | null {
  if (/Edg\//.test(ua)) return "Edge";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua) || /CriOS\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return null;
}

function placeOf(ask: ConsentCopyAsk): string {
  const place = ask.viewerPlace?.trim() || "";
  const browser = ask.viewerBrowser?.trim() || "";
  if (place && browser) return `${place} (${browser})`;
  if (place) return place;
  if (browser) return browser;
  return "another device";
}

export function consentCopy(ask: ConsentCopyAsk): { title: string; body: string; rule: string } {
  const control = ask.permission === "control";
  const machine = ask.machineName.trim() || "this computer";
  if (ask.sameAccount) {
    return {
      title: control
        ? "Let your other computer control this one?"
        : "Show this screen on your other computer?",
      body: control
        ? `Your Loki account is asking from ${placeOf(ask)} to control ${machine}.`
        : `Your Loki account is asking from ${placeOf(ask)} to see ${machine}.`,
      rule: control
        ? "Control. They can see this screen and use its keyboard and mouse. This lasts only for this session."
        : "View only. They can see this screen. They can’t use the keyboard or mouse. This lasts only for this session.",
    };
  }
  const name = ask.requesterName?.trim() || "Someone";
  return {
    title: control ? `${name} wants to control this computer` : `${name} wants to see this screen`,
    body: control
      ? `${name} is asking to control ${machine}.`
      : `${name} is asking to see ${machine}.`,
    rule: control
      ? "Control. They can see this screen and use its keyboard and mouse. This lasts only for this session."
      : "View only. They can see this screen. They can’t use the keyboard or mouse. This lasts only for this session.",
  };
}

/** One line for the banner that stays up while the screen is shared. */
export function bannerLine(ask: ConsentCopyAsk, away: boolean): string {
  const who = ask.sameAccount ? "Your other computer" : ask.requesterName?.trim() || "Someone";
  if (away) return `${who} is viewing this computer while you’re away`;
  if (ask.permission === "control") return `${who} is controlling this computer`;
  return `${who} is viewing this computer`;
}
