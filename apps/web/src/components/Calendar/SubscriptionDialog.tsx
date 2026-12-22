import { useEffect, useState } from "react";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Input,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@courseweb/ui";
import {
  Check,
  Pencil,
  RefreshCw,
  CalendarDays,
  Trash2,
  ExternalLink,
} from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import {
  importedEvents,
  errorKey,
  freshness,
  normalizeLink,
  normalizeSubscriptions,
  type Subscription,
} from "@/components/Calendar/externalCalendars";
import {
  loadFeed,
  useMyEvents,
  useExternalCalendars,
} from "@/components/Calendar/useExternalCalendars";
import { useCalendar } from "./calendar_hook";
import { getDisplayEndDate } from "./calendar_utils";
import { getTaipeiDateKey } from "@/helpers/dates";
import useTime from "@/hooks/useTime";
import { useSettings } from "@/hooks/contexts/settings";

const guides = {
  google: "https://support.google.com/calendar/answer/37648",
  icloud: "https://support.apple.com/guide/icloud/mm6b1a9479/icloud",
  outlook:
    "https://support.microsoft.com/en-us/outlook/share-your-calendar-in-outlook-on-the-web",
};

type Feeds = ReturnType<typeof useExternalCalendars>;
function SourceList({
  feeds,
  edit,
}: {
  feeds: Feeds;
  edit?: (item: Subscription) => void;
}) {
  const { calendars, results, refresh, update } = feeds;
  const empty = useDictionary().calendar.no_events;
  const t = useDictionary().settings.calendar.external;
  const { language } = useSettings();
  const now = useTime(30000);
  const relative = new Intl.RelativeTimeFormat(
    language === "zh" ? "zh-TW" : language,
    { numeric: "always" },
  );
  return (
    <div className="rounded-xl bg-muted/70 p-1.5 space-y-1">
      {calendars.map((item, i) => {
        const result = results[i];
        const age = freshness(
          result.dataUpdatedAt,
          result.error != null || !navigator.onLine,
          +now,
        );
        const minutes = age?.minutes ?? 0;
        const time =
          minutes === 0
            ? t.justNow
            : minutes < 60
              ? relative.format(-minutes, "minute")
              : minutes < 1440
                ? relative.format(-Math.floor(minutes / 60), "hour")
                : relative.format(-Math.floor(minutes / 1440), "day");
        return (
          <div
            key={item.id}
            className="rounded-lg bg-background px-3 py-2 text-sm"
          >
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{item.name}</div>
                {result.isLoading && (
                  <div
                    aria-busy
                    className="h-4 animate-pulse rounded bg-muted"
                  />
                )}
                {result.data?.events.length === 0 && (
                  <p className="text-xs text-muted-foreground">{empty}</p>
                )}
                {age && (
                  <p className="text-xs text-muted-foreground">
                    {(age.stale ? t.stale : t.updated).replace("{time}", time)}
                  </p>
                )}
              </div>
              <Button
                size="icon"
                className="size-8"
                variant="ghost"
                title={t.refresh}
                aria-label={t.refresh + " " + item.name}
                disabled={result.isFetching}
                onClick={() => refresh(i)}
              >
                <RefreshCw
                  className={
                    result.isFetching ? "size-4 animate-spin" : "size-4"
                  }
                />
              </Button>
              {edit && (
                <>
                  <Button
                    size="icon"
                    className="size-8"
                    variant="ghost"
                    title={t.edit}
                    aria-label={t.edit + " " + item.name}
                    onClick={() => edit(item)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    className="size-8"
                    variant="ghost"
                    title={t.remove}
                    aria-label={t.remove + " " + item.name}
                    onClick={() => {
                      if (
                        window.confirm(t.confirm.replace("{name}", item.name))
                      )
                        update(item);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </>
              )}
              <Switch
                aria-label={t.show + " " + item.name}
                checked={!item.hidden}
                onCheckedChange={(value) => update(item, { hidden: !value })}
              />
            </div>
            {result.error != null && (
              <p className="mt-1 text-xs rounded-md bg-destructive/10 p-2 text-foreground">
                {t[errorKey(result.error)]}
              </p>
            )}
            {edit && (
              <label className="mt-1 flex items-center gap-2 pl-4 text-xs text-muted-foreground">
                <Checkbox
                  checked={item.today}
                  onCheckedChange={(checked) =>
                    update(item, { today: checked === true })
                  }
                />
                {t.today}
              </label>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CalendarSources({ dates }: { dates: Date[] }) {
  const feeds = useExternalCalendars(dates[0], dates.at(-1));
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [mine, setMine] = useMyEvents();
  const { showAcademicCalendar, setShowAcademicCalendar } = useSettings();
  const calendar = useDictionary().settings.calendar;
  const t = calendar.external;
  return (
    <>
      <Popover open={menu} onOpenChange={setMenu}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" aria-label={t.menu}>
            <CalendarDays className="size-4" />
            <span className="hidden sm:inline">{t.menu}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="max-h-[80dvh] overflow-auto space-y-3 p-3 text-sm"
        >
          <div className="flex justify-between">
            {t.mine}
            <Switch
              aria-label={t.mine}
              checked={mine}
              onCheckedChange={setMine}
            />
          </div>
          <div className="flex justify-between">
            {calendar.academic_calendar.title}
            <Switch
              aria-label={calendar.academic_calendar.title}
              checked={showAcademicCalendar}
              onCheckedChange={setShowAcademicCalendar}
            />
          </div>
          <GoogleSources feeds={feeds} />
          {!!feeds.calendars.length && <SourceList feeds={feeds} />}
          <Button
            className="w-full"
            size="sm"
            onClick={() => {
              setMenu(false);
              setOpen(true);
            }}
          >
            {t.subscribe}
          </Button>
        </PopoverContent>
      </Popover>
      <SubscriptionDialog feeds={feeds} open={open} onOpenChange={setOpen} />
    </>
  );
}

export function SubscriptionDialog({
  open,
  onOpenChange,
  feeds,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  feeds: Feeds;
}) {
  const { calendars, save, update } = feeds;
  const dict = useDictionary();
  const t = dict.settings.calendar.external;
  const [editing, setEditing] = useState<string>();
  const item = calendars.find((c) => c.id === editing);
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setEditing(undefined);
        onOpenChange(v);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? t.edit : t.title}</DialogTitle>
        </DialogHeader>
        {!item && <GoogleSources feeds={feeds} />}
        {!item && !!calendars.length && (
          <SourceList feeds={feeds} edit={(c) => setEditing(c.id)} />
        )}
        <Tabs defaultValue="link" key={editing ?? calendars.length}>
          {!item && (
            <TabsList className="w-full">
              <TabsTrigger className="flex-1" value="link">
                {t.subscribe}
              </TabsTrigger>
              <TabsTrigger className="flex-1" value="file">
                {t.file}
              </TabsTrigger>
            </TabsList>
          )}
          <TabsContent value="link" className="space-y-3">
            <DialogDescription>{t.privacy}</DialogDescription>
            <SubscriptionForm
              item={item}
              urls={calendars.filter((c) => c !== item).map((c) => c.url)}
              onAdd={(url, name, color) => {
                const fields = { url, name, color };
                if (item) {
                  update(item, fields);
                  setEditing(undefined);
                } else {
                  const subscription = {
                    ...fields,
                    id: crypto.randomUUID(),
                    hidden: false,
                    today: true,
                  };
                  save((prev) =>
                    normalizeSubscriptions([
                      ...normalizeSubscriptions(prev),
                      subscription,
                    ]),
                  );
                }
              }}
            />
            {item && (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => setEditing(undefined)}
              >
                {dict.calendar.event.cancel}
              </Button>
            )}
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
          </TabsContent>
          <TabsContent value="file">
            <ImportFile done={() => onOpenChange(false)} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function ImportFile({ done }: { done: () => void }) {
  const t = useDictionary().settings.calendar.external;
  const { addEvent, eventSyncReady } = useCalendar();
  const { currentColors } = useUserTimetable();
  const [events, setEvents] = useState<ReturnType<typeof importedEvents>>([]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  async function preview(file?: File) {
    setEvents([]);
    setError("");
    setExpanded(false);
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setError(t.too_large);
    setBusy(true);
    try {
      const feed = await loadFeed(file);
      setExpanded(!!feed.expanded);
      setEvents(importedEvents(feed, file.name, currentColors[0]));
      if (!feed.events.length) setError(t.empty);
    } catch (e) {
      setError(t[errorKey(e)]);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    setBusy(true);
    try {
      for (let i = 0; i < events.length; i += 25)
        await Promise.all(events.slice(i, i + 25).map(addEvent));
      done();
    } catch {
      setError(t.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <DialogDescription>{t.fileInfo}</DialogDescription>
      <label className="flex items-center gap-3">
        <input
          type="file"
          accept=".ics,text/calendar"
          aria-label={t.file}
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            setFileName(file?.name ?? "");
            void preview(file);
          }}
        />
        <Button asChild variant="outline" disabled={busy}>
          <span className="cursor-pointer">{t.chooseFile}</span>
        </Button>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          {fileName || t.noFile}
        </span>
      </label>
      {busy && <p role="status">{t.loading}</p>}
      {expanded && (
        <p className="text-xs text-muted-foreground">{t.expanded}</p>
      )}
      {error && (
        <p
          role="alert"
          className="text-sm rounded-md bg-destructive/10 p-2 text-foreground"
        >
          {error}
        </p>
      )}
      {!!events.length && (
        <div className="rounded-lg bg-muted/70 p-3 text-sm">
          {t.preview.replace("{count}", String(events.length))}
          <br />
          {getTaipeiDateKey(
            new Date(Math.min(...events.map((e) => +e.start))),
          )}{" "}
          –{" "}
          {getTaipeiDateKey(
            new Date(
              Math.max(...events.map((e) => +(getDisplayEndDate(e) ?? e.end))),
            ),
          )}
        </div>
      )}
      <Button
        className="w-full"
        disabled={busy || !events.length || !eventSyncReady}
        onClick={submit}
      >
        {t.importNow}
      </Button>
    </div>
  );
}
function SubscriptionForm({
  item,
  urls,
  onAdd,
}: {
  item?: Subscription;
  urls: string[];
  onAdd: (url: string, name: string, color: string) => void;
}) {
  const dict = useDictionary();
  const t = dict.settings.calendar.external;
  const { currentColors } = useUserTimetable();
  const [link, setLink] = useState(item?.url ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [color, setColor] = useState(
    item?.color ?? currentColors[urls.length % currentColors.length],
  );
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    item ? "ready" : "loading",
  );
  const [failure, setFailure] = useState<unknown>();
  const url = normalizeLink(link);
  const error = !url
    ? link
      ? t.invalid
      : ""
    : urls.includes(url)
      ? t.duplicate
      : status === "error"
        ? t[errorKey(failure)]
        : "";
  const duplicate = urls.includes(url);
  useEffect(() => {
    if (!url || duplicate || url === item?.url) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await loadFeed(url, controller.signal, undefined, true);
        if (controller.signal.aborted) return;
        setName((value) => value || data.name || new URL(url).hostname);
        setStatus("ready");
      } catch (e) {
        if (!controller.signal.aborted) {
          setFailure(e);
          setStatus("error");
        }
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [url, duplicate, item?.url]);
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
            if (!item && normalizeLink(e.target.value) !== url) setName("");
            if (normalizeLink(e.target.value) !== url)
              setStatus(
                normalizeLink(e.target.value) === item?.url
                  ? "ready"
                  : "loading",
              );
          }}
        />
      </label>
      {link && status !== "ready" && (
        <p
          role="status"
          className={
            error
              ? "text-xs rounded-md bg-destructive/10 p-2 text-foreground"
              : "text-xs text-muted-foreground"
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
          {(item && !currentColors.includes(item.color)
            ? [item.color, ...currentColors]
            : currentColors
          ).map((c) => (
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
        {item ? t.save : t.add}
      </Button>
    </form>
  );
}

function GoogleSources({ feeds }: { feeds: Feeds }) {
  const { google } = useCalendar();
  if (!google?.info?.available) return null;
  const { info, connection, t, sources, update } = google;
  const connected = info.status === "connected";
  return (
    <section className="space-y-2 rounded-lg bg-muted/70 p-2 text-sm">
      <div className="flex items-center justify-between gap-1">
        <div className="min-w-0">
          <h3 className="font-medium">{t.name}</h3>
          {info.email && (
            <p
              className="truncate text-xs text-muted-foreground"
              title={info.email}
            >
              {info.email}
            </p>
          )}
        </div>
        {info.email && (
          <Button size="sm" variant="ghost" onClick={() => connection(true)}>
            {t.disconnect}
          </Button>
        )}
      </div>
      {!connected && (
        <>
          <p className="text-xs text-muted-foreground">{t.notice}</p>
          <Button
            className="w-full"
            variant="secondary"
            size="sm"
            onClick={() => connection(false)}
          >
            {info.email ? t.reconnect : t.connect}
          </Button>
        </>
      )}
      {google.listFailed && <p role="alert">{t.failed}</p>}
      {sources.map((c) => {
        const duplicate = feeds.calendars.some((feed) => {
          try {
            return decodeURIComponent(feed.url).includes("/ical/" + c.id + "/");
          } catch {
            return false;
          }
        });
        return (
          <div key={c.id} className="space-y-1 rounded-md bg-background p-2">
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: c.color }}
              />
              <span className="min-w-0 flex-1 truncate" title={c.summary}>
                {c.summary}
              </span>
              {!google.choices.includes(c) && (
                <span className="text-xs text-muted-foreground">
                  {t.readonly}
                </span>
              )}
              <Switch
                aria-label={c.summary}
                checked={!c.hidden}
                onCheckedChange={(v) => update(c.id, { hidden: !v })}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={!!c.today}
                disabled={c.hidden}
                onCheckedChange={(v) => update(c.id, { today: v === true })}
              />
              {t.today}
            </label>
            {duplicate && (
              <p className="text-xs text-destructive">{t.duplicate}</p>
            )}
          </div>
        );
      })}
    </section>
  );
}
