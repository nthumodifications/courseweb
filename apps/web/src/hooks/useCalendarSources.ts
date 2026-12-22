import { useCallback, useMemo } from "react";
import { useLocalStorage } from "usehooks-ts";
import { trackEvent } from "@/lib/analytics";
import useSyncedStorage from "./useSyncedStorage";

const defaults = {
  mine: true,
  timetable: true,
  dates: true,
  academic: true,
  selection: true,
  talks: true,
};
export type CalendarSourceId = keyof typeof defaults;
type Visibility = Record<CalendarSourceId, boolean>;

const none: Partial<Visibility> = {};

/**
 * Which built-in calendars are shown, synced per account and shared by the
 * calendar, Today and the settings page. Kept out of SettingsProvider, which
 * every page needs and which must not depend on sign-in or sync.
 */
export default function useCalendarSources() {
  // Choices made on this device before they were synced.
  const [legacyAcademic] = useLocalStorage("show_academic_calendar", true);
  const [legacyMine] = useLocalStorage("calendar_show_mine", true);
  const [stored, save] = useSyncedStorage<Partial<Visibility>>(
    "calendar_sources",
    none,
  );
  const visible = useMemo<Visibility>(
    () => ({
      ...defaults,
      mine: legacyMine,
      academic: legacyAcademic,
      selection: legacyAcademic,
      ...stored,
    }),
    [legacyMine, legacyAcademic, stored],
  );
  const setVisible = useCallback(
    (key: CalendarSourceId, value: boolean) => {
      save((previous) => ({ ...visible, ...previous, [key]: value }));
      if (key === "academic")
        trackEvent("calendar_action", {
          action: "academic_toggle",
          detail: value ? "on" : "off",
        });
    },
    [save, visible],
  );
  return { visible, setVisible };
}
