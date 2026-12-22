import { useMemo, useState, type ComponentProps } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { Button } from "@courseweb/ui";
import { getDefaultSemester } from "@courseweb/shared";
import { TimetableCustomItemDrawer } from "@/components/Timetable/TimetableItemDrawer";
import { WidgetShell } from "./WidgetShell";
import { useTalkSettings, fetchTalks, type Talk } from "@/lib/talks";
import { safeExternalUrl } from "@/lib/safe-external-url";
import useDictionary from "@/dictionaries/useDictionary";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import useSyncedStorage from "@/hooks/useSyncedStorage";
import useTime from "@/hooks/useTime";
import { getTaipeiDateKey, TAIPEI_TIME_ZONE } from "@/helpers/dates";
import { getBrightness } from "@/helpers/colors";
import { useDefaultSemesterId } from "@/hooks/useSemesters";

export default function TalksWidget(
  props: Omit<ComponentProps<typeof WidgetShell>, "title" | "children">,
) {
  const dict = useDictionary();
  const copy = dict.settings.calendar.widget_dashboard.widget_options.talks;
  const { selected, goal, feed } = useTalkSettings();

  const semester = useDefaultSemesterId();
  const [attendance, save] = useSyncedStorage<Record<string, string[]>>(
    "talk_attendance",
    {},
  );
  const attended = attendance[semester] ?? [];
  const [history, setHistory] = useState(false);
  const past = goal > 0 && history;
  const now = useTime(60000);
  const today = getTaipeiDateKey(now);
  const time = formatInTimeZone(now, TAIPEI_TIME_ZONE, "HH:mm");
  const from = past ? format(getDefaultSemester().begins, "yyyy-MM-dd") : today;
  const talks = useQuery({
    queryKey: ["talks", selected, from],
    queryFn: ({ signal }) => fetchTalks(selected, from, signal),
    enabled: selected.length > 0,
    staleTime: 900000,
  });
  const rows = (talks.data ?? []).filter(
    (t) =>
      past ===
      (t.date < today ||
        (t.date === today && (t.end ?? t.start ?? "24:00") <= time)),
  );
  if (past) rows.reverse();
  const toggle = (link: string) =>
    save((prev) => {
      const list = prev[semester] ?? [];
      return {
        ...prev,
        [semester]: list.includes(link)
          ? list.filter((l) => l !== link)
          : [...list, link],
      };
    });
  const message =
    feed.isLoading || talks.isLoading
      ? copy.loading
      : feed.error || talks.error
        ? dict.announcements.load_error
        : !rows.length
          ? past
            ? dict.announcements.no_results
            : copy.empty
          : null;
  return (
    <WidgetShell {...props} title={copy.title} widgetType="talks">
      {(openSettings) => (
        <div className="px-3 text-sm">
          {!selected.length && !feed.isLoading && !feed.error ? (
            <button
              className="text-primary hover:underline"
              onClick={openSettings}
            >
              {copy.choose}
            </button>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {selected.length === 1 && (
                  <span className="truncate">{selected[0]}</span>
                )}
                {goal > 0 && (
                  <button
                    className="shrink-0 hover:text-foreground"
                    onClick={() => setHistory(!history)}
                  >
                    {copy.progress} {attended.length} / {goal} ·{" "}
                    {past ? copy.upcoming : copy.past}
                  </button>
                )}
              </div>
              {message && (
                <p className="py-2 text-muted-foreground">{message}</p>
              )}
              <div className="max-h-80 divide-y divide-border overflow-y-auto">
                {rows.map((t) => {
                  const marked = attended.includes(t.link);
                  return (
                    <div key={t.link} className="flex items-center gap-2 py-2">
                      <a
                        className="min-w-0 flex-1 hover:text-primary"
                        href={safeExternalUrl(t.link) ?? undefined}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <div className="flex whitespace-nowrap text-xs font-medium tabular-nums text-primary">
                          {t.date.slice(5).replace("-", "/")} ·{" "}
                          {t.start ?? copy.tba}
                          {t.end && "–" + t.end}
                          {selected.length > 1 && (
                            <span
                              title={t.department}
                              className="ml-2 truncate font-normal text-muted-foreground"
                            >
                              {t.department}
                            </span>
                          )}
                        </div>
                        <div className="line-clamp-2 font-medium">
                          {t.title}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {[t.location, t.speaker].filter(Boolean).join(" · ")}
                        </div>
                      </a>
                      {past ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-pressed={marked}
                          onClick={() => toggle(t.link)}
                        >
                          {marked ? copy.attended : copy.mark}
                        </Button>
                      ) : (
                        <AddTalk talk={t} />
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </WidgetShell>
  );
}

function AddTalk({ talk }: { talk: Talk }) {
  const copy =
    useDictionary().settings.calendar.widget_dashboard.widget_options.talks;
  const calendarCopy = useDictionary().calendar.eco.addTalk;
  const { customItems, addCustomItem, currentColors } = useUserTimetable();
  const semester = getDefaultSemester(new Date(talk.date + "T12:00:00")).id;
  const color =
    currentColors.find((c) => getBrightness(c) < 135) ?? currentColors[0];
  const item = useMemo(
    () => ({
      id: "custom-talk-" + crypto.randomUUID(),
      date: talk.date,
      title: talk.title.slice(0, 80),
      note: talk.speaker?.slice(0, 200),
      venue: talk.location?.slice(0, 80),
      color,
      slots: [
        {
          day: (new Date(talk.date).getUTCDay() + 6) % 7,
          start: talk.start ?? "",
          end: talk.end ?? "",
        },
      ],
    }),
    [talk, color],
  );
  const added = customItems[semester]?.some(
    (i) =>
      i.date === item.date &&
      i.title === item.title &&
      (!talk.start || i.slots.some((slot) => slot.start === talk.start)),
  );
  const complete = !!talk.start && !!talk.end;
  const button = (
    <Button
      size="sm"
      variant="ghost"
      disabled={added}
      className="shrink-0 px-2 text-xs"
      onClick={complete ? () => addCustomItem(item, semester) : undefined}
    >
      {added ? copy.added : calendarCopy}
    </Button>
  );
  return complete || added ? (
    button
  ) : (
    <TimetableCustomItemDrawer
      item={item}
      onSave={(next) => addCustomItem(next, semester)}
    >
      {button}
    </TimetableCustomItemDrawer>
  );
}
