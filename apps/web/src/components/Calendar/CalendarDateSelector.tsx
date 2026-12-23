import useDictionary from "@/dictionaries/useDictionary";
import { useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Calendar as ShadcnCalendar,
} from "@courseweb/ui";
import { ChevronDown } from "lucide-react";
import { getLocale } from "@/helpers/dateLocale";
import {
  formatTaipei,
  fromTaipeiCalendarDate,
  toTaipeiWallClock,
} from "@/helpers/dates";
import { useSettings } from "@/hooks/contexts/settings";

export const CalendarDateSelector = ({
  date,
  dates,
  mode,
  setDate,
}: {
  date: Date;
  dates: Date[];
  mode: string;
  setDate: (d: Date) => void;
}) => {
  const [open, setOpen] = useState(false);
  const { language } = useSettings();

  const d = useDictionary();
  const fmt = (day: Date, pattern: string) =>
    formatTaipei(day, pattern, { locale: getLocale(language) });
  const title =
    mode === "upcoming"
      ? d.calendar.tabs.upcoming
      : mode === "week"
        ? fmt(dates[0], "M/d") + "–" + fmt(dates.at(-1)!, "M/d")
        : fmt(date, mode === "day" ? "M/d EEE" : d.calendar.period);
  const handleDateSelect = (d: Date | undefined) => {
    if (!d) return;
    setOpen(false);
    setDate(fromTaipeiCalendarDate(d));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="text-sm md:text-lg font-medium md:min-w-32 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {title} <ChevronDown className="inline size-3" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <ShadcnCalendar
          defaultMonth={toTaipeiWallClock(date)}
          mode="single"
          selected={toTaipeiWallClock(date)}
          onSelect={handleDateSelect}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
};
