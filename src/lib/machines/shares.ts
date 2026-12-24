/**
 * Sharing one of your own computers with a person you invite (R12.5, R77,
 * R80). The rules, with no database and no secret in them.
 *
 * Two promises the page makes are kept here. A guest is told a computer's
 * name, whether it is on and whether it takes work, and nothing else about it.
 * And a guest never queues a command: a command is only ever claimed for the
 * account that queued it (db/queries/pending-commands). A guest's work is a
 * guest job (lib/guest-work), which the computer runs sealed off from its
 * owner's files, and only after it tested that seal (R921).
 */
import type { SharingMode } from "@/lib/compute/sharing";
import { maskEmail, normalizeInviteEmail } from "@/lib/project-invites";
import { MACHINE_ONLINE_MS } from "./identity";

/**
 * Whether anyone can be invited to a computer, and whether a guest's work may
 * run. The operator's switch: off, no computer is handed a guest's job. What
 * was shared can always be ended.
 */
export const computerSharingOpen = (env: Record<string, string | undefined> = process.env) =>
  env.LOKI_COMPUTER_SHARING === "1";

export const SHARING_NOT_OPEN = "Sharing a computer is not available yet.";

/** The ways to share that cost nobody anything. */
export const SHARE_MODES = ["ask", "idle", "trusted"] as const satisfies readonly SharingMode[];
export type ShareMode = (typeof SHARE_MODES)[number];

/** Links and people on one computer at a time. */
export const SHARES_PER_MACHINE = 20;

/** The link a person opens to accept. The raw token lives only in this URL. */
export const machineSharePath = (token: string) => `/invite/machine/${token}`;

export type ShareRow = {
  id: string;
  ownerUserId: string;
  machineId: string;
  /** Null: an open link, taken once by whoever accepts first. */
  email: string | null;
  mode: string;
  guestUserId: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  /** When an accepted share stops by itself; null means when somebody ends it. */
  endsAt: Date | null;
  revokedAt: Date | null;
};

export type ShareState = "waiting" | "active" | "expired" | "ended";

export function shareState(
  s: Pick<ShareRow, "acceptedAt" | "revokedAt" | "expiresAt" | "endsAt" | "guestUserId">,
  now: number,
): ShareState {
  if (s.revokedAt) return "ended";
  // A guest whose account is gone holds nothing any more.
  if (s.acceptedAt) {
    const over = s.endsAt !== null && s.endsAt.getTime() <= now;
    return s.guestUserId && !over ? "active" : "ended";
  }
  return s.expiresAt.getTime() <= now ? "expired" : "waiting";
}

/** An unknown word in the row is the most careful mode, never the widest. */
export const shareModeOf = (mode: string): ShareMode =>
  (SHARE_MODES as readonly string[]).includes(mode) ? (mode as ShareMode) : "ask";

export type ShareVerdict =
  | { ok: true }
  | {
      ok: false;
      reason: "ended" | "used" | "expired" | "own" | "wrong-account" | "yours";
      message: string;
    };

/** May the signed-in person take this invitation? */
export function mayAcceptShare(
  s: ShareRow,
  person: { userId: string; email: string | null },
  now: number,
): ShareVerdict {
  const no = (reason: Exclude<ShareVerdict, { ok: true }>["reason"], message: string) =>
    ({ ok: false, reason, message }) as const;
  if (s.ownerUserId === person.userId)
    return no(
      "own",
      "This is your computer. Send the link to the person you want to share it with.",
    );
  const state = shareState(s, now);
  if (state === "active" && s.guestUserId === person.userId)
    return no("yours", "This computer is already shared with you.");
  if (state === "ended") return no("ended", "This invitation was withdrawn.");
  if (state === "active") return no("used", "This invitation has already been used.");
  if (state === "expired") return no("expired", "This invitation has expired.");
  if (
    s.email !== null &&
    (!person.email || normalizeInviteEmail(person.email) !== normalizeInviteEmail(s.email))
  )
    return no(
      "wrong-account",
      `This invitation is for ${maskEmail(s.email)}. Sign in with that account to accept it.`,
    );
  return { ok: true };
}

/** What the owner sees of one share. */
export type OwnerShare = {
  id: string;
  computer: string;
  who: string;
  mode: ShareMode;
  state: "waiting" | "active";
  /** When it stops by itself: the link while nobody took it, else the share. */
  expiresAt: string | null;
};

export function ownerShare(
  s: ShareRow & { guestName: string | null; guestEmail: string | null },
  now: number,
): OwnerShare | null {
  const state = shareState(s, now);
  if (state !== "waiting" && state !== "active") return null;
  const address = s.guestEmail ?? s.email;
  return {
    id: s.id,
    computer: s.machineId,
    who:
      s.guestName?.trim() ||
      (address
        ? maskEmail(address)
        : state === "active"
          ? "Someone you invited"
          : "Anyone with the link"),
    mode: shareModeOf(s.mode),
    state,
    expiresAt: (state === "active" ? s.endsAt : s.expiresAt)?.toISOString() ?? null,
  };
}

/**
 * What a guest sees: built field by field, so a reading added to the machine
 * later cannot reach another account by itself. No id of the computer, no
 * folder, no session, no size, no AI tool.
 */
export type GuestShare = {
  id: string;
  name: string;
  owner: string;
  online: boolean;
  /** Its owner takes guests, and it proved that it can seal their work off. */
  runs: boolean;
  /** Packages can be installed there. */
  packages: boolean;
  /** When it stops by itself; null: when one of the two ends it. */
  endsAt: string | null;
};

export function guestShare(
  s: ShareRow & {
    machineName: string | null;
    ownerName: string | null;
    lastSeenAt: Date;
    runs: boolean;
    packages: boolean;
  },
  guestUserId: string,
  now: number,
): GuestShare | null {
  if (s.guestUserId !== guestUserId || shareState(s, now) !== "active") return null;
  return {
    id: s.id,
    name: s.machineName ?? "A computer",
    owner: s.ownerName?.trim() || "Its owner",
    online: now - s.lastSeenAt.getTime() <= MACHINE_ONLINE_MS,
    runs: s.runs,
    packages: s.packages,
    endsAt: s.endsAt?.toISOString() ?? null,
  };
}
