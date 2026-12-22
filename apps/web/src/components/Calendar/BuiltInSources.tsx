import { Button, Switch, toast } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import useCalendarSources, {
  type CalendarSourceId,
} from "@/hooks/useCalendarSources";
import { useCalendar } from "./calendar_hook";

import { sourceColors } from "./sourceColors";
export function BuiltInSources() {
  const { visible, setVisible } = useCalendarSources();
  const dict = useDictionary(),
    t = dict.calendar.eco;
  const { persistedEvents, removeEvents } = useCalendar();
  const copies = persistedEvents.filter((e) => e.courseId).map((e) => e.id);
  const remove = t.remove.replace("{count}", String(copies.length));
  return (
    <>
      {(Object.keys(sourceColors) as CalendarSourceId[]).map((key) => (
        <label key={key} className="flex items-center gap-2">
          <span
            className="size-2.5 rounded-full"
            style={{ backgroundColor: sourceColors[key] }}
          />
          <span className="flex-1">{t[key]}</span>
          <Switch
            aria-label={t[key]}
            checked={visible[key]}
            onCheckedChange={(value) => setVisible(key, value)}
          />
        </label>
      ))}
      {!!copies.length && (
        <Button
          size="sm"
          variant="ghost"
          className="w-full text-destructive"
          onClick={async () => {
            if (!window.confirm(remove + "\n" + t.confirm)) return;
            try {
              await removeEvents(copies);
            } catch {
              toast({ title: dict.common.error, variant: "destructive" });
            }
          }}
        >
          {remove}
        </Button>
      )}
    </>
  );
}
