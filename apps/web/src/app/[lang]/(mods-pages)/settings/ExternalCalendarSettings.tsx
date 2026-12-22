import { useState } from "react";
import useDictionary from "@/dictionaries/useDictionary";
import { useExternalCalendars } from "@/components/Calendar/useExternalCalendars";
import { SubscriptionDialog } from "@/components/Calendar/SubscriptionDialog";
import { SettingActionRow } from "./SettingItem";
export function ExternalCalendarSettings() {
  const [open, setOpen] = useState(false);
  const dict = useDictionary();
  const t = dict.settings.calendar.external;
  const feeds = useExternalCalendars();
  const { calendars, results } = feeds;
  const failed = results.some(
    (r, i) => r.error != null && !calendars[i].hidden,
  );
  return (
    <>
      <SettingActionRow
        id="setting-external-calendars"
        title={t.title}
        searchKeywords={[
          dict.settings.calendar.title,
          "iCal",
          "Google",
          "Outlook",
          "iCloud",
        ]}
        value={calendars.length || undefined}
        description={failed ? t.error : undefined}
        onClick={() => setOpen(true)}
      />
      <SubscriptionDialog open={open} onOpenChange={setOpen} feeds={feeds} />
    </>
  );
}
