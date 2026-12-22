import { db } from "@/db";
import { userPreferences } from "@/db/schema";
import { eq } from "drizzle-orm";
import { isThemeModeValue, type ThemeModeValue } from "@/config/theme";
import { DEFAULT_TIMEZONE } from "@/lib/constants";
import { WEATHER_CITY } from "@/lib/constants/today";
import { ACTION_TYPE } from "@/lib/constants/statuses";
import { sanitizeStandingApprovals } from "@/lib/actions/standing-approval-options";
import { DEFAULT_STANCE, isStance, type Stance } from "@/lib/models/auto-picks";

export type UserPreferencesData = {
  homeCity: string | null;
  homeTimezone: string | null;
  homeLocale: string | null;
  currentCity: string | null;
  currentTimezone: string | null;
  currentCityUntil: string | null;
  writingVoice: string | null;
  memoryEnabled: boolean;
  /** Preferred provider order, comma-separated agent ids. Null = fleet default. */
  agentOrder: string | null;
  /** How Auto spends on the person's own keys — see lib/models/auto-picks.ts. */
  modelStance: Stance;
  /** ISO — "back in N minutes" said at awaySince, promised for awayUntil. Null = not away. */
  awaySince: string | null;
  awayUntil: string | null;
  /**
   * Action types the operator approved in advance — Loki carries these out
   * without a per-item tap. Always passed through sanitizeStandingApprovals
   * before it authorises anything (see lib/actions/standing-approval.ts).
   */
  standingApprovals: string[];
};

export function getActiveCity(prefs: UserPreferencesData | null): string {
  if (prefs?.currentCity) {
    // Expiry is optional — only skip if explicitly set AND already past.
    if (!prefs.currentCityUntil || new Date(prefs.currentCityUntil) >= new Date()) {
      return prefs.currentCity;
    }
  }
  return prefs?.homeCity ?? WEATHER_CITY;
}

export function getActiveTimezone(prefs: UserPreferencesData | null): string {
  if (prefs?.currentTimezone) {
    // Same expiry logic as getActiveCity — tied to currentCityUntil.
    if (!prefs.currentCityUntil || new Date(prefs.currentCityUntil) >= new Date()) {
      return prefs.currentTimezone;
    }
  }
  return prefs?.homeTimezone ?? DEFAULT_TIMEZONE;
}

/**
 * What a user with no preferences row has.
 *
 * Exported because the settings page needs the same answer, and used to spell
 * it out again inline — so adding a field broke a page in a different directory
 * for the mechanical reason that two copies of one default drifted. One
 * definition, both readers.
 *
 * `standingApprovals` matches the COLUMN default the migration gives every
 * row, so a user behaves identically before and after their preferences are
 * first written. A mismatch here would be a silent behaviour change on the
 * first unrelated settings save.
 */
export const EMPTY_USER_PREFERENCES: UserPreferencesData = {
  homeCity: null,
  homeTimezone: null,
  homeLocale: null,
  currentCity: null,
  currentTimezone: null,
  currentCityUntil: null,
  writingVoice: null,
  memoryEnabled: true,
  agentOrder: null,
  modelStance: DEFAULT_STANCE,
  awaySince: null,
  awayUntil: null,
  standingApprovals: [ACTION_TYPE.CREATE_EVENT],
};

export async function getUserPreferences(userId: string): Promise<UserPreferencesData> {
  const row = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1)
    .then((r) => r[0] ?? null);

  if (!row) return { ...EMPTY_USER_PREFERENCES };

  return {
    homeCity: row.homeCity,
    homeTimezone: row.homeTimezone,
    homeLocale: row.homeLocale,
    currentCity: row.currentCity,
    currentTimezone: row.currentTimezone,
    currentCityUntil: row.currentCityUntil,
    writingVoice: row.writingVoice,
    memoryEnabled: row.memoryEnabled,
    agentOrder: row.agentOrder,
    modelStance: isStance(row.modelStance) ? row.modelStance : DEFAULT_STANCE,
    awaySince: row.awaySince?.toISOString() ?? null,
    awayUntil: row.awayUntil?.toISOString() ?? null,
    standingApprovals: row.standingApprovals ?? [],
  };
}

export async function upsertUserPreferences(
  userId: string,
  patch: Partial<UserPreferencesData>,
): Promise<UserPreferencesData> {
  const existing = await getUserPreferences(userId);
  const merged = { ...existing, ...patch };

  await db
    .insert(userPreferences)
    .values({ userId, ...toRow(merged) })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: { ...toRow(merged), updatedAt: new Date() },
    });

  return merged;
}

function toRow(d: UserPreferencesData) {
  return {
    homeCity: d.homeCity,
    homeTimezone: d.homeTimezone,
    homeLocale: d.homeLocale,
    currentCity: d.currentCity,
    currentTimezone: d.currentTimezone,
    currentCityUntil: d.currentCityUntil,
    writingVoice: d.writingVoice,
    memoryEnabled: d.memoryEnabled,
    agentOrder: d.agentOrder,
    modelStance: d.modelStance,
    // Narrowed on write as well as on read: the column is an authorisation
    // record, and the only values that may ever land in it are the eligible ones.
    standingApprovals: sanitizeStandingApprovals(d.standingApprovals),
  };
}

/**
 * The light/dark choice made in Loki (user_preferences.theme) — read by the
 * site widget for its owner (api/widget/owner/changes), written by Loki's
 * theme control (api/me/theme). Kept apart from the preferences object: it is
 * a display choice, not something the settings form edits.
 */
export async function getUserTheme(userId: string): Promise<ThemeModeValue | null> {
  const [row] = await db
    .select({ theme: userPreferences.theme })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  return isThemeModeValue(row?.theme) ? row.theme : null;
}

export async function setUserTheme(userId: string, theme: ThemeModeValue): Promise<void> {
  await db
    .insert(userPreferences)
    .values({ userId, theme })
    .onConflictDoUpdate({ target: userPreferences.userId, set: { theme } });
}
