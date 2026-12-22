import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useLocalStorage } from "usehooks-ts";
import { toast } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { startOfTaipeiDay, addTaipeiDays } from "@/helpers/dates";
import {
  type Source,
  type Batch,
  convert,
  paletteColor,
  ruleFor,
  writable,
} from "./googleCalendar";
import type { CalendarEvent, CalendarEventInternal } from "./calendar.types";
type Status = {
  available: boolean;
  status?: string;
  email?: string;
  version?: string;
};
type Pref = { hidden?: boolean; today?: boolean };
export function useGoogleCalendar(
  subject: string | undefined,
  token: string | undefined,
  colors: string[],
) {
  const t = useDictionary().googleCalendar;
  const client = useQueryClient();
  const root = ["google-calendar", subject];
  const statusKey = [...root, "status"];
  const [changes, setChanges] = useState<
    Record<string, CalendarEventInternal | null>
  >({});
  async function call<T>(
    path: string,
    method = "GET",
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const res = await fetch(
      import.meta.env.VITE_NTHUMODS_AUTH_URL + "/api/calendar/google/" + path,
      {
        method,
        credentials: "include",
        signal,
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const result = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      if (result.error === "reconnect")
        void client.invalidateQueries({ queryKey: statusKey });
      throw Error(res.status === 409 ? "conflict" : result.error);
    }
    return result;
  }
  const enabled = !!(subject && token);
  const status = useQuery({
    queryKey: statusKey,
    enabled,
    queryFn: ({ signal }) => call<Status>("status", "GET", undefined, signal),
    retry: false,
  });
  const info = enabled ? status.data : undefined;
  const connected = info?.status === "connected";
  const key = [...root, "data", info?.version];
  const list = useQuery({
    queryKey: [...key, "list"],
    enabled: connected,
    queryFn: ({ signal }) =>
      call<Source[]>("calendars", "GET", undefined, signal),
    retry: false,
  });
  const storage = "gcal:" + subject + ":" + info?.version;
  const [prefs, save] = useLocalStorage<Record<string, Pref>>(storage, {});
  const [last, remember] = useLocalStorage(storage + ":last", "");
  const sources = (connected ? (list.data ?? []) : []).map((c) => ({
    ...c,
    // Start from what the user shows in Google Calendar itself.
    hidden: !c.selected,
    today: true,
    ...prefs[c.id],
    color: paletteColor(c.backgroundColor, colors),
  }));
  const choices = sources.filter(writable);
  const fail = (title = t.failed) => toast({ title, variant: "destructive" });
  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    const result = url.searchParams.get("google");
    if (!result) return;
    url.searchParams.delete("google");
    history.replaceState(history.state, "", url);
    const messages: Record<string, string> = {
      success: t.success,
      denied: t.denied,
      partial: t.partial,
      offline: t.offline,
    };
    toast({
      title: Object.hasOwn(messages, result) ? messages[result] : t.failed,
    });
    void status.refetch();
  }, [enabled]);
  async function connection(disconnect: boolean) {
    try {
      if (!disconnect) {
        const { url } = await call<{ url: string }>(
          "connect?lang=" + (window.location.pathname.split("/")[1] ?? ""),
          "POST",
        );
        window.location.assign(url);
        return;
      }
      const { revoked } = await call<{ revoked: boolean }>(
        "connection",
        "DELETE",
      );
      client.setQueryData(statusKey, {
        available: true,
        status: "disconnected",
      });
      client.removeQueries({ queryKey: [...root, "data"] });
      if (!revoked) fail(t.revocation);
    } catch {
      fail();
    }
  }
  async function write(
    original: CalendarEvent,
    next?: CalendarEvent,
    scope = "THIS",
  ) {
    const { id, etag, calendarId, guests } = original.google!;
    const notify = !!guests;
    if (notify && !window.confirm(t.notify)) return;
    const optimistic = next
      ? {
          ...next,
          google: original.google,
          actualEnd: next.end,
          external: {
            name: sources.find((s) => s.id === calendarId)?.summary ?? t.name,
          },
        }
      : null;
    setChanges((old) => ({ ...old, [original.id]: optimistic }));
    try {
      const event = next && {
        summary: next.title,
        location: next.location ?? "",
        description:
          id && next.details === original.details
            ? undefined
            : (next.details ?? ""),
        allDay: next.allDay,
        start: next.start,
        end: next.end,
        rule: ruleFor(next),
      };
      await call("events", !next ? "DELETE" : id ? "PATCH" : "POST", {
        calendarId,
        id,
        etag,
        scope: scope.toLowerCase(),
        notify,
        event,
      });
      await client.invalidateQueries({ queryKey: [...key, "events"] });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason === "conflict") {
        if (window.confirm(t.conflict))
          await client.invalidateQueries({ queryKey: key });
      } else
        fail(
          reason === "restoreFailed"
            ? t.restoreFailed
            : reason === "unsupported"
              ? t.unsupported
              : t.failed,
        );
    } finally {
      setChanges((old) => {
        const copy = { ...old };
        delete copy[original.id];
        return copy;
      });
    }
  }
  return {
    info,
    connection,
    sources,
    choices,
    last,
    remember,
    write,
    changes,
    call,
    key,
    t,
    listFailed: list.isError,
    update: (id: string, p: Pref) =>
      save((old) => ({ ...old, [id]: { ...old[id], ...p } })),
  };
}
export type Google = ReturnType<typeof useGoogleCalendar>;
export function useGoogleWindow(
  g: Google | undefined,
  first: Date,
  last: Date,
  today = false,
) {
  const calendars =
    g?.sources.filter((c) => !c.hidden && (!today || c.today)) ?? [];
  const ids = calendars.map((c) => c.id);
  const from = startOfTaipeiDay(first).toISOString(),
    to = addTaipeiDays(startOfTaipeiDay(last), 1).toISOString();
  const result = useQuery({
    queryKey: [...(g?.key ?? []), "events", ids, from, to],
    enabled: !!ids.length,
    queryFn: ({ signal }) =>
      g!.call<Batch[]>("window", "POST", { ids, from, to }, signal),
    retry: false,
    staleTime: 60000,
    refetchInterval: 300000,
  });
  const data = result.data;
  const changes = g?.changes;
  const untitled = g?.t.untitled ?? "";
  // `calendars` is rebuilt on every render; its content is what matters.
  const shown = JSON.stringify(calendars);
  const events = useMemo(() => {
    const pending = changes ?? {};
    const visible = JSON.parse(shown) as typeof calendars;
    const fetched = visible.flatMap((c) =>
      (data?.find((batch) => batch.id === c.id)?.events ?? []).map((item) =>
        convert(item, c, c.color, untitled),
      ),
    );
    return [
      ...fetched.filter((e) => !Object.hasOwn(pending, e.id)),
      ...Object.values(pending).filter(
        (e): e is CalendarEventInternal =>
          !!e && visible.some((c) => c.id === e.google?.calendarId),
      ),
    ];
  }, [shown, data, changes, untitled]);
  const sources = calendars.map((c) => ({
    name: c.summary,
    result: {
      isError:
        !!data?.find((batch) => batch.id === c.id)?.error || result.isError,
      isLoading: result.isLoading,
    },
  }));
  return { events, sources };
}
