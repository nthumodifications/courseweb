import { useState } from "react";
import { Clock3, Zap, ArrowRight } from "lucide-react";
import {
  Button,
  Input,
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { formatTaipei } from "@/helpers/dates";
import { getLocale } from "@/helpers/dateLocale";
import { useSettings } from "@/hooks/contexts/settings";
import { AddEventButton } from "./AddEventButton";
import { useCalendar } from "./calendar_hook";
import { freeSlots, quickDraft } from "./planning";
import type { CalendarEvent, CalendarEventInternal } from "./calendar.types";

export function PlanningTools({
  days,
  events,
}: {
  days: Date[];
  events: CalendarEventInternal[];
}) {
  const { language } = useSettings();
  const dict = useDictionary().calendar,
    t = dict.eco;
  const { addEvent } = useCalendar();
  const [input, setInput] = useState("");
  const [draft, setDraft] = useState<Partial<CalendarEvent>>();
  const [panel, setPanel] = useState<"quick" | "free">();
  const preview = quickDraft(input, new Date());
  function open(value: Partial<CalendarEvent>) {
    setPanel(undefined);
    setDraft(value);
  }
  function label(value: Pick<CalendarEvent, "start" | "end" | "allDay">) {
    const day = formatTaipei(value.start, "M/d EEE", {
      locale: getLocale(language),
    });
    const overnight =
      formatTaipei(value.start, "yyyyMMdd") !==
      formatTaipei(value.end, "yyyyMMdd");
    return (
      day +
      " · " +
      (value.allDay
        ? dict.form.all_day
        : formatTaipei(value.start, "HH:mm") +
          "–" +
          formatTaipei(value.end, overnight ? "M/d HH:mm" : "HH:mm"))
    );
  }
  const slots = panel === "free" ? freeSlots(days, events, new Date()) : [];
  return (
    <>
      {(["quick", "free"] as const).map((key) =>
        key === "free" && days.length !== 7 ? null : (
          <Popover
            key={key}
            open={panel === key}
            onOpenChange={(v) => setPanel(v ? key : undefined)}
          >
            <PopoverTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="gap-1.5 px-2 text-muted-foreground"
                aria-label={t[key]}
                title={t[key]}
              >
                {key === "free" ? (
                  <Clock3 className="size-4" />
                ) : (
                  <Zap className="size-4" />
                )}
                <span className="hidden lg:inline">{t[key]}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              collisionPadding={12}
              className="w-80 max-w-[calc(100vw-24px)] space-y-2 p-3 text-sm"
            >
              <p className="font-medium">{t[key]}</p>
              {key === "quick" ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (input.trim()) open(preview);
                  }}
                >
                  <Input
                    autoFocus
                    aria-label={t.quick}
                    value={input}
                    placeholder={t.example}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  {input.trim() && (
                    <button
                      className="flex w-full items-center gap-2 rounded-md bg-muted/70 p-2 text-left"
                      type="submit"
                    >
                      <span
                        aria-live="polite"
                        className="min-w-0 flex-1 break-words"
                      >
                        {preview.title || dict.add_event}
                        <span className="block text-xs text-muted-foreground">
                          {label(preview)} {preview.location}
                        </span>
                      </span>
                      <ArrowRight className="size-4" />
                    </button>
                  )}
                </form>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{t.hours}</p>
                  <div className="max-h-[45dvh] overflow-y-auto">
                    {!slots.length && t.none}
                    {slots.map((slot) => (
                      <button
                        key={+slot.start}
                        onClick={() => open(slot)}
                        className="block w-full rounded p-2 text-left tabular-nums hover:bg-muted"
                      >
                        {label(slot)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </PopoverContent>
          </Popover>
        ),
      )}
      <AddEventButton
        openDialog={!!draft}
        defaultEvent={draft}
        onOpenChange={(v) => {
          if (!v) setDraft(undefined);
        }}
        onEventAdded={async (e) => {
          await addEvent(e);
          setInput("");
        }}
      />
    </>
  );
}
