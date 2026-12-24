/**
 * A person's devices and what each of them shows (R25, R27). Pure: the query,
 * the routes and the screens share these rules.
 */
import { z } from "zod";

export const DeskKind = z.enum(["computer", "phone", "tablet"]);
export type DeskKind = z.infer<typeof DeskKind>;

/** The session a window has open. */
export const DeskShowing = z.object({
  tab: z.string().trim().min(1).max(200),
  source: z.enum(["cloud", "machine"]),
  view: z.enum(["chat", "terminal", "browser"]).nullable(),
  title: z.string().trim().max(200).nullable(),
});
export type DeskShowing = z.infer<typeof DeskShowing>;

export const DeskScreen = z.object({
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
  /** The browser says there is another screen it does not describe. */
  more: z.boolean(),
});
export type DeskScreen = z.infer<typeof DeskScreen>;

export type DeskWindow = {
  showing: DeskShowing | null;
  /** When it opened the session it shows (ISO). */
  since: string;
  /** When it last said so (ISO). */
  seenAt: string;
  /** On screen, not behind another tab. */
  visible: boolean;
  /** Null: the browser does not say. Shown as that, never guessed. */
  screen: DeskScreen | null;
};

export type DeskGo = { href: string; title: string; from: string; at: string; window?: string };

/** A window that said nothing for this long is not open any more. A hidden
 *  tab speaks about once a minute. */
export const WINDOW_GONE_MS = 150_000;
/** A visible window speaks at least this often. */
export const HERE_EVERY_MS = 10_000;
/** While two devices are in use at once, so that a draft follows quickly. */
export const TOGETHER_EVERY_MS = 2_000;
/** A session sent to a device that takes it later than this is out of date. */
export const GO_KEPT_MS = 10 * 60_000;
/** A device nobody used for this long leaves the list. */
export const DEVICE_KEPT_MS = 60 * 24 * 60 * 60_000;
const CONTINUE_WITHIN_MS = 12 * 60 * 60_000;
export const DRAFT_MAX = 8_000;
export const WINDOWS_MAX = 12;

export type DeskDeviceWindow = DeskWindow & { id: string };
export type DeskDevice = {
  id: string;
  name: string;
  kind: DeskKind;
  /** This is the device that asks. */
  here: boolean;
  /** "open": a window is on screen; "away": open behind something else; "off". */
  state: "open" | "away" | "off";
  lastSeenAt: string;
  windows: DeskDeviceWindow[];
};

type Row = {
  deviceId: string;
  kind: string;
  label: string;
  name: string | null;
  windows: Record<string, DeskWindow>;
  lastSeenAt: Date;
};

export function openWindows(windows: Record<string, DeskWindow>, now: number): DeskDeviceWindow[] {
  return Object.entries(windows)
    .filter(([, w]) => now - Date.parse(w.seenAt) < WINDOW_GONE_MS)
    .map(([id, w]) => ({ ...w, id }))
    .sort((a, b) => Number(b.visible) - Number(a.visible) || b.since.localeCompare(a.since));
}

/** This device first, then the ones in use, then the last seen. */
export function deskDevices(rows: readonly Row[], me: string | null, now: number): DeskDevice[] {
  const order = { open: 0, away: 1, off: 2 } as const;
  return rows
    .filter((r) => now - r.lastSeenAt.getTime() < DEVICE_KEPT_MS)
    .map((r): DeskDevice => {
      const windows = openWindows(r.windows, now);
      const kind = DeskKind.safeParse(r.kind);
      return {
        id: r.deviceId,
        name: r.name ?? r.label,
        kind: kind.success ? kind.data : "computer",
        here: r.deviceId === me,
        state: windows.some((w) => w.visible) ? "open" : windows.length > 0 ? "away" : "off",
        lastSeenAt: r.lastSeenAt.toISOString(),
        windows,
      };
    })
    .sort(
      (a, b) =>
        Number(b.here) - Number(a.here) ||
        order[a.state] - order[b.state] ||
        b.lastSeenAt.localeCompare(a.lastSeenAt),
    );
}

const sameSession = (
  a: Pick<DeskShowing, "tab" | "source">,
  b: Pick<DeskShowing, "tab" | "source">,
) => a.source === b.source && a.tab.toLowerCase() === b.tab.toLowerCase();

export type ContinueOffer = { device: DeskDevice; showing: DeskShowing };

/**
 * "Continue: Loki · on your laptop". The session another device opened last,
 * unless it is the one on this screen or this screen opened its own later.
 */
export function continueOffer(
  devices: readonly DeskDevice[],
  hereWindow: string,
  now: number,
): ContinueOffer | null {
  const here = devices.find((d) => d.here)?.windows.find((w) => w.id === hereWindow);
  const others = devices
    .filter((d) => !d.here)
    .flatMap((device) =>
      device.windows.flatMap((w) =>
        w.showing ? [{ device, showing: w.showing, at: w.since }] : [],
      ),
    )
    .filter((o) => now - Date.parse(o.at) < CONTINUE_WITHIN_MS)
    .sort((a, b) => b.at.localeCompare(a.at));
  const newest = others[0];
  if (!newest) return null;
  if (here?.showing && (sameSession(here.showing, newest.showing) || here.since > newest.at))
    return null;
  return { device: newest.device, showing: newest.showing };
}

/** Other devices that show this very session now. */
export function alsoOpenOn(
  devices: readonly DeskDevice[],
  showing: Pick<DeskShowing, "tab" | "source">,
): DeskDevice[] {
  return devices.filter(
    (d) => !d.here && d.windows.some((w) => w.showing && sameSession(w.showing, showing)),
  );
}

export function showingHref(s: DeskShowing): string {
  const q = new URLSearchParams({ tab: s.tab, source: s.source });
  if (s.view) q.set("view", s.view);
  return `/terminal?${q}`;
}

export type KeptDraft = { text: string; rev: number };

export type DraftStep =
  | { do: "nothing" }
  /** Put these words in the box; they are the kept ones, or hold them. */
  | { do: "show"; text: string }
  /** Keep what the box holds. */
  | { do: "send" };

/**
 * What a session's box does when it hears of the kept draft. Words are never
 * thrown away: when two devices wrote at the same moment, both stay.
 */
export function draftStep(
  text: string,
  /** The change this box last wrote or took, and what it held then. */
  synced: KeptDraft | null,
  kept: KeptDraft | null,
): DraftStep {
  const mine = text !== (synced?.text ?? "");
  const news = kept !== null && kept.rev > (synced?.rev ?? 0);
  if (!news) return mine ? { do: "send" } : { do: "nothing" };
  if (!mine || !text.trim() || kept.text.startsWith(text)) return { do: "show", text: kept.text };
  if (!kept.text.trim() || text.startsWith(kept.text)) return { do: "show", text };
  return { do: "show", text: `${kept.text}\n${text}` };
}

/** What a browser calls itself, from the words it sends about itself. */
export function deviceFrom(
  ua: string,
  more: { touchPoints?: number; desktopApp?: boolean } = {},
): { kind: DeskKind; label: string } {
  // An iPad says it is a Mac; a Mac has no touch screen.
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && (more.touchPoints ?? 0) > 1);
  if (ipad) return { kind: "tablet", label: "iPad" };
  if (/iPhone|iPod/.test(ua)) return { kind: "phone", label: "iPhone" };
  if (/Android/.test(ua))
    return /Mobile/.test(ua)
      ? { kind: "phone", label: "Android phone" }
      : { kind: "tablet", label: "Android tablet" };
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Macintosh/.test(ua)
      ? "Mac"
      : /CrOS/.test(ua)
        ? "Chromebook"
        : /Linux/.test(ua)
          ? "Linux"
          : null;
  const browser = more.desktopApp
    ? "Loki Desktop"
    : /Edg\//.test(ua)
      ? "Edge"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  return { kind: "computer", label: os ? `${browser} on ${os}` : browser };
}
