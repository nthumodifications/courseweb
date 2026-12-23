import { EventTransfer } from "./EventTransfer";
import { getVenueCampus } from "@/helpers/campusBusSuggestion";
import { EventSource } from "./EventSource";
import { canEdit } from "./calendarLayout";
import { Copy, CopyPlus } from "lucide-react";
import { toast } from "@courseweb/ui";
import { formatTaipei, getTaipeiDateKey } from "@/helpers/dates";
import { getCampusMapHref } from "@/features/campusMap/navigation";
import {
  cloneElement,
  FC,
  isValidElement,
  PropsWithChildren,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type ReactElement,
} from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
  DialogDescription,
} from "@courseweb/ui";
import { CalendarEvent, DisplayCalendarEvent } from "./calendar.types";
import { Edit, MapPin, Text, Trash, X, CalendarPlus } from "lucide-react";
import { PopoverClose } from "@radix-ui/react-popover";
import { UpdateType, useCalendar } from "./calendar_hook";
import DateContributeForm from "@/components/CourseDetails/DateContributeForm";
import { AddEventButton } from "./AddEventButton";
import useDictionary from "@/dictionaries/useDictionary";
import { getLocale } from "@/helpers/dateLocale";
import { useSettings } from "@/hooks/contexts/settings";

const ConfirmDeleteEvent: FC<{
  event: DisplayCalendarEvent;
  onDeleted: () => void;
}> = ({ event, onDeleted }) => {
  const { removeEvent } = useCalendar();
  const dict = useDictionary();
  const deletedRef = useRef(false);

  const deleteEvent = () => {
    deletedRef.current = true;
    void removeEvent(event);
    onDeleted();
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          aria-label={dict.calendar.event.delete}
        >
          <Trash className="w-4 h-4" aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent
        onCloseAutoFocus={(focusEvent) => {
          if (deletedRef.current) {
            focusEvent.preventDefault();
            onDeleted();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{dict.calendar.event.confirm_delete_title}</DialogTitle>
          <DialogDescription>
            {dict.calendar.event.confirm_delete_description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-wrap gap-1">
          <DialogClose asChild>
            <Button variant="outline">{dict.calendar.event.cancel}</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive" onClick={deleteEvent}>
              {dict.calendar.event.delete}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const UpdateRepeatedEventDialog: FC<{
  open: boolean;
  onClose: (type?: UpdateType) => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}> = ({ open, onClose, returnFocusRef }) => {
  const dict = useDictionary();
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(focusEvent) => {
          focusEvent.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{dict.calendar.event.update_repeat_title}</DialogTitle>
          <DialogDescription>
            {dict.calendar.event.update_repeat_description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-wrap gap-1">
          <DialogClose asChild>
            <Button variant="outline">{dict.calendar.event.cancel}</Button>
          </DialogClose>
          <Button onClick={(_) => onClose(UpdateType.THIS)}>
            {dict.calendar.event.update_this}
          </Button>
          <Button onClick={(_) => onClose(UpdateType.ALL)}>
            {dict.calendar.event.all}
          </Button>
          <Button onClick={(_) => onClose(UpdateType.FOLLOWING)}>
            {dict.calendar.event.update_following}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const DeleteRepeatedEventDialog: FC<{
  open: boolean;
  onClose: (type?: UpdateType) => void;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
}> = ({ open, onClose, returnFocusRef }) => {
  const dict = useDictionary();
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(focusEvent) => {
          focusEvent.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{dict.calendar.event.delete_repeat_title}</DialogTitle>
          <DialogDescription>
            {dict.calendar.event.delete_repeat_description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-wrap gap-1">
          <DialogClose asChild>
            <Button variant="outline">{dict.calendar.event.cancel}</Button>
          </DialogClose>
          <Button onClick={(_) => onClose(UpdateType.THIS)}>
            {dict.calendar.event.delete_this}
          </Button>
          <Button onClick={(_) => onClose(UpdateType.ALL)}>
            {dict.calendar.event.all}
          </Button>
          <Button onClick={(_) => onClose(UpdateType.FOLLOWING)}>
            {dict.calendar.event.update_following}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const EventPopover: FC<
  PropsWithChildren<{ event: DisplayCalendarEvent }>
> = ({ children, event }) => {
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [waitingUpdateEvent, setWaitingUpdateEvent] =
    useState<CalendarEvent | null>(null);
  const eventTriggerRef = useRef<HTMLElement>(null);
  const updateTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const { language } = useSettings();
  const dict = useDictionary();
  const start = event.occurrenceStart ?? event.displayStart;
  const end = new Date(+start + (+event.end - +event.start));
  const sameDay = getTaipeiDateKey(start) === getTaipeiDateKey(end);
  const locationHref =
    event.location &&
    (getCampusMapHref(language, [event.location]) ??
      "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(event.location));
  const eventDate = formatTaipei(start, "PPP", {
    locale: getLocale(language),
  });
  const eventTriggerLabel = dict.calendar.event.open_event
    .replace("{title}", event.title)
    .replace("{date}", eventDate);
  const { updateEvent, removeEvent, addEvent, google } = useCalendar();
  const repeated = event.repeat || event.google?.recurringEventId;
  const duplicate = {
    title: event.title,
    start,
    end,
    location: event.location,
    details: event.details,
    color: event.color,
    tag: event.tag,
    allDay: event.allDay,
    repeat: event.repeat,
  };
  const g = dict.googleCalendar;

  const focusAfterDelete = () => {
    const calendarRoot = document.querySelector<HTMLElement>(
      "[data-calendar-root]",
    );
    const fallbackTarget =
      calendarRoot ?? eventTriggerRef.current?.parentElement;
    if (!fallbackTarget) return;

    if (!calendarRoot) {
      fallbackTarget.tabIndex = -1;
      fallbackTarget.setAttribute(
        "aria-label",
        dict.calendar.event.delete_focus_target,
      );
    }

    requestAnimationFrame(() => {
      fallbackTarget.focus({ preventScroll: true });
    });
  };

  const handleEventAdded = (newEvent: CalendarEvent) => {
    if (!repeated) return updateEvent(newEvent, event);
    else {
      setUpdateDialogOpen(true);
      setWaitingUpdateEvent(newEvent);
    }
  };

  const handleConfirmedRepeatedDelete = (type?: UpdateType) => {
    setDeleteDialogOpen(false);
    if (!type) return;
    void removeEvent({ ...event, displayStart: start }, type);
    focusAfterDelete();
  };

  const handleRepeatedEventUpdate = (type?: UpdateType) => {
    if (!type) {
      setWaitingUpdateEvent(null);
      setUpdateDialogOpen(false);
      return;
    }
    if (waitingUpdateEvent)
      void updateEvent(
        waitingUpdateEvent,
        { ...event, displayStart: start },
        type,
      );
    setWaitingUpdateEvent(null);
    setUpdateDialogOpen(false);
  };

  const trigger = isValidElement(children)
    ? (() => {
        const child = children as ReactElement<any>;
        const isNativeInteractive =
          typeof child.type === "string" &&
          (child.type === "button" || child.type === "a");

        return cloneElement(child, {
          ref: eventTriggerRef,
          className: [
            child.props.className,
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          ]
            .filter(Boolean)
            .join(" "),
          "aria-label": eventTriggerLabel,
          ...(isNativeInteractive
            ? {}
            : {
                role: "button",
                tabIndex: 0,
                onKeyDown: (keyboardEvent: ReactKeyboardEvent<HTMLElement>) => {
                  if (
                    keyboardEvent.key === "Enter" ||
                    keyboardEvent.key === " "
                  ) {
                    keyboardEvent.preventDefault();
                    keyboardEvent.currentTarget.click();
                  }
                },
              }),
        });
      })()
    : null;

  return (
    <Popover>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        sticky="always"
        collisionPadding={{ top: 12, bottom: 72, left: 8, right: 8 }}
        className="max-h-[min(75dvh,var(--radix-popover-content-available-height))] w-80 max-w-[95vw] overflow-auto p-2"
      >
        <UpdateRepeatedEventDialog
          open={updateDialogOpen}
          onClose={handleRepeatedEventUpdate}
          returnFocusRef={updateTriggerRef}
        />
        <DeleteRepeatedEventDialog
          open={deleteDialogOpen}
          onClose={handleConfirmedRepeatedDelete}
          returnFocusRef={deleteTriggerRef}
        />
        <div className="flex flex-col">
          <div className="flex flex-row justify-end">
            <Button
              variant="ghost"
              size="icon"
              aria-label={dict.calendar.copy}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    [
                      event.title,
                      formatTaipei(start, "yyyy/MM/dd HH:mm") +
                        " – " +
                        formatTaipei(end, "yyyy/MM/dd HH:mm"),
                      event.location,
                      event.details,
                    ]
                      .filter(Boolean)
                      .join("\n"),
                  );
                  toast({ title: dict.calendar.copied });
                } catch {
                  toast({ title: dict.common.error });
                }
              }}
            >
              <Copy className="size-4" />
            </Button>
            {canEdit(event) && (
              <AddEventButton
                defaultEvent={{
                  ...duplicate,
                  google: event.google && {
                    calendarId: event.google.calendarId,
                  },
                }}
                onEventAdded={addEvent}
              >
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={dict.calendar.duplicate}
                >
                  <CopyPlus className="size-4" />
                </Button>
              </AddEventButton>
            )}
            {event.courseId && (
              <DateContributeForm courseId={event.courseId}>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={dict.calendar.event.contribute_date}
                >
                  <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                </Button>
              </DateContributeForm>
            )}
            {canEdit(event) && (
              <AddEventButton
                defaultEvent={{
                  ...event,
                  start,
                  end,
                }}
                onEventAdded={handleEventAdded}
              >
                <Button
                  ref={updateTriggerRef}
                  size="icon"
                  variant="ghost"
                  aria-label={dict.calendar.event.edit}
                >
                  <Edit className="w-4 h-4" aria-hidden="true" />
                </Button>
              </AddEventButton>
            )}
            {canEdit(event) &&
              (repeated ? (
                <Button
                  ref={deleteTriggerRef}
                  size="icon"
                  variant="ghost"
                  aria-label={dict.calendar.event.delete}
                  onClick={(_) => setDeleteDialogOpen(true)}
                >
                  <Trash className="w-4 h-4" aria-hidden="true" />
                </Button>
              ) : (
                <ConfirmDeleteEvent
                  event={event}
                  onDeleted={focusAfterDelete}
                />
              ))}
            <PopoverClose asChild>
              <Button
                size="icon"
                variant="ghost"
                aria-label={dict.calendar.event.close}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </Button>
            </PopoverClose>
          </div>
          <div className="flex flex-row gap-1 px-2 pb-4">
            <div className="w-6 py-1">
              <div
                className="w-4 h-4 rounded-full"
                style={{ background: event.color }}
              ></div>
            </div>
            <div className="flex flex-col gap-1 flex-1 min-w-0 break-words">
              <EventSource event={event} />
              {event.google ? (
                <div className="flex flex-wrap gap-2 text-xs">
                  {event.google.htmlLink?.startsWith("https://") && (
                    <a
                      className="text-primary hover:underline"
                      target="_blank"
                      rel="noreferrer"
                      href={event.google.htmlLink}
                    >
                      {g.open}
                    </a>
                  )}
                  {event.google.hangoutLink?.startsWith("https://") && (
                    <a
                      className="text-primary hover:underline"
                      target="_blank"
                      rel="noreferrer"
                      href={event.google.hangoutLink}
                    >
                      {g.meeting}
                    </a>
                  )}
                  {!!event.google.guests && (
                    <span>
                      {g.guests} · {event.google.guests ?? 0}
                    </span>
                  )}
                </div>
              ) : (
                canEdit(event) &&
                !!google?.choices.length && (
                  <AddEventButton
                    defaultEvent={{
                      ...duplicate,
                      google: { calendarId: google.choices[0].id },
                    }}
                    onEventAdded={addEvent}
                  >
                    <Button size="sm" variant="secondary">
                      {g.copy}
                    </Button>
                  </AddEventButton>
                )
              )}
              {event.courseId && (
                <a
                  className="text-sm text-primary hover:underline"
                  href={`/${language}/courses/${encodeURIComponent(event.courseId)}`}
                >
                  {dict.calendar.course}
                </a>
              )}
              {event.id.startsWith("nthu-") && (
                <a
                  className="text-sm text-primary hover:underline"
                  target="_blank"
                  rel="noreferrer"
                  href="https://calendar.google.com/calendar/embed?src=nthu.acad%40gmail.com"
                >
                  {dict.settings.calendar.external.original}
                </a>
              )}
              <h1 className="text-lg font-medium">{event.title}</h1>
              {!event.allDay && getVenueCampus(event.location) && (
                <EventTransfer event={event} start={start} end={end} />
              )}
              <p className="text-sm text-muted-foreground">
                {formatTaipei(
                  start,
                  event.allDay ? "yyyy/M/d" : "yyyy/M/d HH:mm",
                )}
                {(!event.allDay || !sameDay) &&
                  " – " +
                    formatTaipei(
                      end,
                      event.allDay
                        ? "yyyy/M/d"
                        : sameDay
                          ? "HH:mm"
                          : "yyyy/M/d HH:mm",
                    )}
                {event.allDay && " · " + dict.today.upcoming.all_day}
              </p>
              {locationHref && (
                <a
                  className="text-sm text-primary hover:underline"
                  href={locationHref}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MapPin className="inline size-4 mr-1" />
                  {event.location}
                </a>
              )}
              {event.details && (
                <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                  <Text className="inline size-4 mr-1" />
                  {event.details
                    .split(/(https?:\/\/[^\s<>]+)/gi)
                    .map((part, i) =>
                      i % 2 ? (
                        <a
                          key={i}
                          href={part}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline"
                        >
                          {part}
                        </a>
                      ) : (
                        part
                      ),
                    )}
                </p>
              )}
              {event.external?.url &&
                /^https?:\/\//i.test(event.external.url) && (
                  <a
                    className="mt-2 text-sm font-medium text-primary hover:underline"
                    href={event.external.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {dict.settings.calendar.external.original}
                  </a>
                )}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
