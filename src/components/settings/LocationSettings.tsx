"use client";

import { useState, useSyncExternalStore } from "react";
import { Loader2, MapPin, Navigation, X } from "lucide-react";
import { patchJson } from "@/lib/api/fetch";
import type { UserPreferencesData } from "@/db/queries/user-preferences";
import { TOAST_SHORT_MS } from "@/lib/constants/timings";
import { DateInput } from "@/components/ui/date-input";
import { ChoiceMenu } from "@/components/ui/choice-menu";

/**
 * The time zones this browser knows, and this device's own.
 *
 * Both are the browser's answer, and the server's differs: Node and a browser
 * list different zones, and the server has no device. This part used to be
 * drawn only after a tap, in the browser, and read both while rendering. Since
 * Settings has seven sections it is on the page from the first load, and the
 * two answers disagreed: React threw the server's page away on every visit
 * to Settings (found 11 Dec 2026, the first time the page was opened in a
 * browser from this branch).
 *
 * So the server and the first render in the browser both get "nothing yet"
 * (an empty list, no device zone), and the browser's own answer arrives right
 * after. Each is read once and kept: a store's answer must not change between
 * two reads.
 */
const NO_ZONES: string[] = [];
let browserZones: string[] | null = null;
function zonesOfThisBrowser(): string[] {
  if (browserZones === null) {
    try {
      browserZones = Intl.supportedValuesOf("timeZone");
    } catch {
      browserZones = NO_ZONES;
    }
  }
  return browserZones;
}
let deviceZone: string | null = null;
function zoneOfThisDevice(): string {
  if (deviceZone === null) {
    try {
      deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      deviceZone = "";
    }
  }
  return deviceZone;
}
const never = () => () => {};

/** The list a select offers: the browser's zones, and always the one chosen. */
function zoneOptions(zones: string[], chosen: string): string[] {
  return chosen && !zones.includes(chosen) ? [chosen, ...zones] : zones;
}

type Props = { initialPrefs: UserPreferencesData };

export function LocationSettings({ initialPrefs }: Props) {
  // savedPrefs mirrors what's actually on the server — updated after each successful save.
  const [savedPrefs, setSavedPrefs] = useState(initialPrefs);

  // Home base
  const [homeCity, setHomeCity] = useState(initialPrefs.homeCity ?? "");
  // No home timezone yet: start from the device's, so one tap on Save sets it
  // instead of a search through ~420 zone names.
  const zones = useSyncExternalStore(never, zonesOfThisBrowser, () => NO_ZONES);
  const deviceTz = useSyncExternalStore(never, zoneOfThisDevice, () => "");
  // Null until the person picks: then it is the saved zone, or this device's.
  const [homeTimezonePick, setHomeTimezone] = useState<string | null>(null);
  const homeTimezone = homeTimezonePick ?? initialPrefs.homeTimezone ?? deviceTz;
  const [homeSaving, setHomeSaving] = useState(false);
  const [homeError, setHomeError] = useState("");
  const [homeSaved, setHomeSaved] = useState(false);

  // Current location
  const [currentCity, setCurrentCity] = useState(initialPrefs.currentCity ?? "");
  const [currentTimezone, setCurrentTimezone] = useState(initialPrefs.currentTimezone ?? "");
  const [currentCityUntil, setCurrentCityUntil] = useState(initialPrefs.currentCityUntil ?? "");
  const [currentSaving, setCurrentSaving] = useState(false);
  const [currentError, setCurrentError] = useState("");
  const [currentSaved, setCurrentSaved] = useState(false);

  const isCurrentExpired =
    !!savedPrefs.currentCity &&
    !!savedPrefs.currentCityUntil &&
    new Date(savedPrefs.currentCityUntil) < new Date();

  const homeDirty =
    homeCity !== (savedPrefs.homeCity ?? "") || homeTimezone !== (savedPrefs.homeTimezone ?? "");

  const currentDirty =
    currentCity !== (savedPrefs.currentCity ?? "") ||
    currentTimezone !== (savedPrefs.currentTimezone ?? "") ||
    currentCityUntil !== (savedPrefs.currentCityUntil ?? "");

  const saveHome = async () => {
    setHomeSaving(true);
    setHomeError("");
    setHomeSaved(false);
    try {
      const res = await patchJson("/api/me/preferences", {
        homeCity: homeCity.trim() || null,
        homeTimezone: homeTimezone || null,
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setHomeError(d.error ?? "Failed to save");
        return;
      }
      const saved = {
        homeCity: homeCity.trim() || null,
        homeTimezone: homeTimezone || null,
      };
      setSavedPrefs((p) => ({ ...p, ...saved }));
      setHomeSaved(true);
      setTimeout(() => setHomeSaved(false), TOAST_SHORT_MS);
    } catch {
      setHomeError("Network error — try again");
    } finally {
      setHomeSaving(false);
    }
  };

  const saveCurrent = async () => {
    setCurrentSaving(true);
    setCurrentError("");
    setCurrentSaved(false);
    try {
      const res = await patchJson("/api/me/preferences", {
        currentCity: currentCity.trim() || null,
        currentTimezone: currentTimezone || null,
        currentCityUntil: currentCityUntil || null,
      });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setCurrentError(d.error ?? "Failed to save");
        return;
      }
      const saved = {
        currentCity: currentCity.trim() || null,
        currentTimezone: currentTimezone || null,
        currentCityUntil: currentCityUntil || null,
      };
      setSavedPrefs((p) => ({ ...p, ...saved }));
      setCurrentSaved(true);
      setTimeout(() => setCurrentSaved(false), TOAST_SHORT_MS);
    } catch {
      setCurrentError("Network error — try again");
    } finally {
      setCurrentSaving(false);
    }
  };

  const clearCurrent = async () => {
    setCurrentCity("");
    setCurrentTimezone("");
    setCurrentCityUntil("");
    setCurrentSaving(true);
    try {
      await patchJson("/api/me/preferences", {
        currentCity: null,
        currentTimezone: null,
        currentCityUntil: null,
      });
      setSavedPrefs((p) => ({
        ...p,
        currentCity: null,
        currentTimezone: null,
        currentCityUntil: null,
      }));
    } finally {
      setCurrentSaving(false);
    }
  };

  const hasCurrentLocation = !!(savedPrefs.currentCity && !isCurrentExpired);

  return (
    <section className="ui-settings-section">
      <p className="text-sm text-text-secondary -mt-1">
        Loki uses this for times and weather. Set where you live, and, when you travel, where you
        are for now.
      </p>

      {/* Home base */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-text-muted shrink-0" />
          <h3 className="text-sm font-medium text-text-primary">Home base</h3>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="ui-kicker">City</label>
            <input
              value={homeCity}
              onChange={(e) => setHomeCity(e.target.value)}
              className="ui-input"
              placeholder="e.g. Zurich, New York, Tokyo"
            />
          </div>
          <div className="space-y-1.5">
            <p className="ui-kicker">Time zone</p>
            <ChoiceMenu
              label="Time zone"
              bare
              align="start"
              value={homeTimezone}
              onChange={setHomeTimezone}
              options={[
                { value: "", label: "Choose a time zone" },
                ...zoneOptions(zones, homeTimezone).map((tz) => ({
                  value: tz,
                  label: tz.replace(/_/g, " "),
                  hint: tz === deviceTz ? "This device's" : undefined,
                })),
              ]}
            />
          </div>
        </div>
        {homeDirty && !savedPrefs.homeTimezone && homeTimezone === deviceTz && deviceTz && (
          <p className="text-xs text-text-tertiary">Filled in from this device. Save to keep it.</p>
        )}
        {homeError && <p className="ui-error-xs">{homeError}</p>}
        {homeSaved && <p className="text-sm text-status-positive">Saved.</p>}
        <button onClick={saveHome} disabled={homeSaving || !homeDirty} className="ui-btn-primary">
          {homeSaving && <Loader2 className="ui-spinner" />}
          Save home base
        </button>
      </div>

      {/* Current location override */}
      <div className="border-t border-border-subtle pt-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Navigation className="h-4 w-4 text-accent-text shrink-0" />
            <h3 className="text-sm font-medium text-text-primary">
              Currently in
              {hasCurrentLocation && (
                <span className="ml-2 text-xs font-normal text-accent-text">
                  {savedPrefs.currentCity}
                </span>
              )}
            </h3>
          </div>
          {(hasCurrentLocation || currentCity) && (
            <button
              onClick={clearCurrent}
              disabled={currentSaving}
              className="flex items-center gap-1 text-xs text-text-muted hover:text-text-secondary transition-colors"
              aria-label="Clear current location"
            >
              <X className="h-3 w-3" /> Clear
            </button>
          )}
        </div>

        {isCurrentExpired && (
          <p className="flex items-center gap-1.5 text-xs text-status-warning">
            <span className="h-1.5 w-1.5 rounded-full bg-status-warning shrink-0" />
            That stay is over: home base is used again
          </p>
        )}

        <p className="text-xs text-text-muted">
          Used instead of home while you travel. With an end date it goes back by itself.
        </p>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="ui-kicker">City</label>
            <input
              value={currentCity}
              onChange={(e) => setCurrentCity(e.target.value)}
              className="ui-input"
              placeholder="e.g. Bangkok, London, NYC"
            />
          </div>
          <div className="space-y-1.5">
            <p className="ui-kicker">Time zone</p>
            <ChoiceMenu
              label="Time zone"
              bare
              align="start"
              value={currentTimezone}
              onChange={setCurrentTimezone}
              options={[
                { value: "", label: "Same as home" },
                ...zoneOptions(zones, currentTimezone).map((tz) => ({
                  value: tz,
                  label: tz.replace(/_/g, " "),
                  hint: tz === deviceTz ? "This device's" : undefined,
                })),
              ]}
            />
          </div>
        </div>
        <div className="space-y-1.5 sm:max-w-xs">
          <label className="ui-kicker">Until (optional)</label>
          <DateInput
            type="date"
            value={currentCityUntil}
            onChange={(e) => setCurrentCityUntil(e.target.value)}
            min={new Date().toISOString().slice(0, 10)}
            className="ui-input"
          />
        </div>
        {currentError && <p className="ui-error-xs">{currentError}</p>}
        {currentSaved && <p className="text-sm text-status-positive">Saved.</p>}
        <button
          onClick={saveCurrent}
          disabled={currentSaving || !currentDirty}
          className="ui-btn-secondary"
        >
          {currentSaving && <Loader2 className="ui-spinner" />}
          Save while traveling
        </button>
      </div>
    </section>
  );
}
