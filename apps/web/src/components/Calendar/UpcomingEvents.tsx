import { useQuery } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { getLocale } from "@/helpers/dateLocale";
import { useSettings } from "@/hooks/contexts/settings";
import useTime from "@/hooks/useTime";
import WeatherIcon from "@/components/Today/WeatherIcon";
import client from "@/config/api";
import { Badge } from "@courseweb/ui";
import { Cloud } from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";
import UpcomingEventList from "@/components/Calendar/UpcomingEventList";
import useUpcomingEvents, {
  addTaipeiDays,
  getTaipeiDateKey,
  UPCOMING_TIME_ZONE,
} from "@/hooks/useUpcomingEvents";

const UpcomingEvents = () => {
  const { language, showAcademicCalendar } = useSettings();
  const today = useTime(60000);
  const dict = useDictionary();
  const { events, windowStart, isLoading, error, feedsFailed } =
    useUpcomingEvents({
      calendarPage: true,
      windowDays: 5,
    });
  const days = [0, 1, 2, 3, 4].map((index) =>
    addTaipeiDays(windowStart, index),
  );

  const { data: weatherData, isLoading: weatherLoading } = useQuery({
    queryKey: ["weather"],
    queryFn: async () => {
      const res = await client.weather.$get();
      const data = await res.json();
      return data;
    },
  });

  const renderWeather = (day: Date) => {
    const weatherItem = weatherData?.find(
      (w) => w.date === getTaipeiDateKey(day),
    );
    if (!weatherItem) return <></>;

    // Check if weatherData.weatherData is empty or doesn't contain necessary data
    if (
      !weatherItem.weatherData ||
      Object.keys(weatherItem.weatherData).length === 0 ||
      !weatherItem.weatherData.Wx
    ) {
      return (
        <div className="flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs">
          <Cloud className="h-5 w-5 text-muted-foreground" />
          <span className="text-muted-foreground text-xs">
            {dict.calendar.updating}
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs">
        <WeatherIcon wxCode={weatherItem.weatherData.Wx} />
        <span className="font-medium">{weatherItem.weatherData.MaxT}°</span>
        <span className="text-muted-foreground text-xs">
          {weatherItem.weatherData.MinT}°
        </span>
        <Badge variant="outline" className="ml-1 text-xs">
          {weatherItem.weatherData.PoP12h}%
        </Badge>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col rounded-xl bg-muted/70 p-2">
      <div className="flex-1 overflow-y-auto overscroll-contain rounded-lg bg-background px-2 pb-4">
        {isLoading && (
          <div
            aria-busy
            className="my-2 h-16 animate-pulse rounded-lg bg-muted"
          />
        )}
        {error && (
          <p role="status" className="p-2 text-sm text-destructive">
            {dict.calendar.failed}
          </p>
        )}
        {!events.length && !isLoading && !error && !feedsFailed && (
          <p className="p-4 text-sm text-muted-foreground">
            {dict.calendar.free}
          </p>
        )}
        {days.map((day) => {
          const dayEvents = events.filter(
            (event) =>
              (event.source !== "academic" || showAcademicCalendar) &&
              event.start < addTaipeiDays(day, 1) &&
              event.end > day,
          );
          if (dayEvents.length === 0) return null;

          return (
            <div
              className="flex w-full flex-col pb-2"
              key={getTaipeiDateKey(day)}
            >
              <div className="sticky top-0 z-10 flex min-h-10 items-center justify-between bg-background py-1">
                <div className="flex flex-row flex-1 items-baseline gap-2">
                  <div className="whitespace-nowrap text-sm font-medium">
                    {getTaipeiDateKey(day) === getTaipeiDateKey(today)
                      ? dict.today.upcoming.today
                      : getTaipeiDateKey(day) ===
                          getTaipeiDateKey(addTaipeiDays(today, 1))
                        ? dict.today.upcoming.tomorrow
                        : formatInTimeZone(day, UPCOMING_TIME_ZONE, "EEEE", {
                            locale: getLocale(language),
                          })}
                  </div>
                  <div className="text-xs text-muted-foreground whitespace-nowrap">
                    {formatInTimeZone(day, UPCOMING_TIME_ZONE, "M/d", {
                      locale: getLocale(language),
                    })}
                  </div>
                </div>
                {!weatherLoading && weatherData && renderWeather(day)}
              </div>
              <UpcomingEventList
                includeClasses
                events={dayEvents}
                showDayGroups={false}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default UpcomingEvents;
