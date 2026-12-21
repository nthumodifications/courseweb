import { useEffect, useState } from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Input,
  Switch,
} from "@courseweb/ui";
import { Check, Trash2, ExternalLink } from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { normalizeLink } from "@/components/Calendar/externalCalendars";
import {
  loadFeed,
  useExternalCalendars,
} from "@/components/Calendar/useExternalCalendars";
import { SettingActionRow } from "./SettingItem";

const guides = {
  google: "https://support.google.com/calendar/answer/37648",
  icloud: "https://support.apple.com/guide/icloud/mm6b1a9479/icloud",
  outlook:
    "https://support.microsoft.com/en-us/outlook/share-your-calendar-in-outlook-on-the-web",
};

export function ExternalCalendarSettings() {
  const [open, setOpen] = useState(false);
  const dict = useDictionary();
  const t = dict.settings.calendar.external;
  const { calendars, save, results } = useExternalCalendars(new Date());
  const failed = results.some((r, i) => r.isError && !calendars[i].hidden);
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
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t.title}</DialogTitle>
            <DialogDescription>{t.privacy}</DialogDescription>
          </DialogHeader>
          {calendars.length > 0 && (
            <div className="rounded-xl bg-muted/70 p-2 space-y-1">
              {calendars.map((item, i) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-lg bg-background px-3 py-1"
                >
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="truncate">{item.name}</div>
                    {!item.hidden && results[i].isError && (
                      <p className="text-xs text-destructive">{t.error}</p>
                    )}
                  </div>
                  <Switch
                    aria-label={t.show + " " + item.name}
                    checked={!item.hidden}
                    onCheckedChange={(checked) =>
                      save(
                        calendars.map((c) =>
                          c === item ? { ...c, hidden: !checked } : c,
                        ),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t.remove + " " + item.name}
                    onClick={() => save(calendars.filter((c) => c !== item))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          <SubscriptionForm
            key={calendars.length}
            urls={calendars.map((c) => c.url)}
            onAdd={(url, name, color) =>
              save([
                ...calendars,
                { id: crypto.randomUUID(), url, name, color, hidden: false },
              ])
            }
          />
          <div className="space-y-2 rounded-xl bg-muted/70 p-4 text-xs text-muted-foreground">
            <h3 className="text-sm font-medium text-foreground">{t.help}</h3>
            {(["google", "icloud", "outlook"] as const).map((key, i) => (
              <p key={key} className="leading-5">
                <a
                  href={guides[key]}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-foreground hover:underline"
                >
                  {["Google Calendar", "iCloud", "Outlook"][i]}{" "}
                  <ExternalLink className="inline size-3" />
                </a>{" "}
                {t[key]}
              </p>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SubscriptionForm({
  urls,
  onAdd,
}: {
  urls: string[];
  onAdd: (url: string, name: string, color: string) => void;
}) {
  const dict = useDictionary();
  const t = dict.settings.calendar.external;
  const { currentColors } = useUserTimetable();
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState(
    currentColors[urls.length % currentColors.length],
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const url = normalizeLink(link);
  const error = !url
    ? link
      ? t.invalid
      : ""
    : urls.includes(url)
      ? t.duplicate
      : status === "error"
        ? t.error
        : "";
  const duplicate = urls.includes(url);
  useEffect(() => {
    if (!url || duplicate) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await loadFeed(url, controller.signal);
        if (controller.signal.aborted) return;
        setName((value) => value || data.name || new URL(url).hostname);
        setStatus("ready");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, duplicate]);
  const ready = url && !error && status === "ready" && name.trim() && color;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onAdd(url, name.trim(), color);
      }}
    >
      <label className="block text-sm font-medium">
        {t.link}
        <Input
          className="mt-1.5"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://…/calendar.ics"
          value={link}
          onChange={(e) => {
            setLink(e.target.value.trim());
            setName("");
            setStatus("loading");
          }}
        />
      </label>
      {link && status !== "ready" && (
        <p
          role="status"
          className={
            error ? "text-xs text-destructive" : "text-xs text-muted-foreground"
          }
        >
          {error || t.loading}
        </p>
      )}
      <label className="block text-sm font-medium">
        {t.name}
        <Input
          className="mt-1.5"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">
          {dict.calendar.form.color}
        </legend>
        <div className="flex flex-wrap gap-2">
          {currentColors.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={dict.calendar.form.color_option.replace("{color}", c)}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              className="grid size-7 place-items-center rounded-full aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2 ring-offset-background"
            >
              {c === color && <Check className="size-4 text-foreground" />}
            </button>
          ))}
        </div>
      </fieldset>
      <Button className="w-full" disabled={!ready}>
        {t.add}
      </Button>
    </form>
  );
}
