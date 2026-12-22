import { CAMPUS_BUILDING_IDENTITIES } from "@courseweb/shared";
import { nextHalfHour } from "./calendarLayout";
import { getTaipeiDay, getTaipeiWeek } from "@/helpers/dates";

import {
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Calendar as ShadcnCalendar,
  Input,
  Switch,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Button,
  Textarea,
  TimePickerInput,
  RadioGroup,
  RadioGroupItem,
  Label,
} from "@courseweb/ui";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { z } from "zod";
import { useForm, useWatch } from "react-hook-form";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "../ui/form";
import { CalendarEvent } from "./calendar.types";
import { eventFormSchema } from "./eventFormSchema";
import { EventLabelPicker } from "./EventLabelPicker";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { PopoverPortal } from "@radix-ui/react-popover";
import { useCalendar } from "./calendar_hook";
import { CalendarIcon, ChevronDown } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { zodResolver } from "@hookform/resolvers/zod";
import { getLocale } from "@/helpers/dateLocale";
import {
  addTaipeiDays,
  differenceInTaipeiCalendarDays,
  endOfTaipeiDay,
  formatTaipei,
  fromTaipeiCalendarDate,
  getTaipeiDateKey,
  setTaipeiWallClock,
  startOfTaipeiDay,
  toTaipeiWallClock,
} from "@/helpers/dates";
import { useSettings } from "@/hooks/contexts/settings";
import useDictionary from "@/dictionaries/useDictionary";

const AccessibleColorPicker = ({
  color,
  colors,
  colorLabel,
  onChange,
}: {
  color: string;
  colors: string[];
  colorLabel: (color: string) => string;
  onChange: (color: string) => void;
}) => {
  const swatchRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedIndex = Math.max(colors.indexOf(color), 0);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);

  useEffect(() => {
    setActiveIndex(selectedIndex);
  }, [selectedIndex]);

  useEffect(() => {
    swatchRefs.current[activeIndex]?.focus();
  }, []);

  const handleKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const columnCount = 5;
    let nextIndex = index;

    if (event.key === "ArrowRight") nextIndex = (index + 1) % colors.length;
    if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + colors.length) % colors.length;
    if (event.key === "ArrowDown")
      nextIndex = Math.min(index + columnCount, colors.length - 1);
    if (event.key === "ArrowUp") nextIndex = Math.max(index - columnCount, 0);
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = colors.length - 1;

    if (nextIndex !== index) {
      event.preventDefault();
      setActiveIndex(nextIndex);
      onChange(colors[nextIndex]);
      swatchRefs.current[nextIndex]?.focus();
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onChange(colors[index]);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={colorLabel(color)}
      className="flex max-w-[220px] flex-wrap gap-2"
    >
      {colors.map((swatchColor, index) => (
        <button
          key={swatchColor}
          ref={(element) => {
            swatchRefs.current[index] = element;
          }}
          type="button"
          role="radio"
          aria-checked={swatchColor === color}
          aria-label={colorLabel(swatchColor)}
          tabIndex={index === activeIndex ? 0 : -1}
          className="h-7 w-7 rounded-full border-2 border-background aria-checked:ring-2 aria-checked:ring-ring outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          style={{ backgroundColor: swatchColor }}
          onClick={() => {
            setActiveIndex(index);
            onChange(swatchColor);
          }}
          onKeyDown={(event) => handleKeyDown(event, index)}
        />
      ))}
    </div>
  );
};

const EventDatePicker = ({
  value,
  onSelect,
  dateFormat,
  locale,
  placeholder,
  className,
  disabled,
  ariaLabel,
  id,
}: {
  value?: Date;
  onSelect: (date: Date) => void;
  dateFormat: string;
  locale: NonNullable<Parameters<typeof formatTaipei>[2]>["locale"];
  placeholder: string;
  className: string;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
}) => (
  <Popover modal={true}>
    <PopoverTrigger asChild>
      <FormControl>
        <Button
          type="button"
          id={id}
          variant="outline"
          className={cn(className, !value && "text-muted-foreground")}
          disabled={disabled}
          aria-label={ariaLabel}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {value ? (
            formatTaipei(value, dateFormat, { locale })
          ) : (
            <span>{placeholder}</span>
          )}
        </Button>
      </FormControl>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent className="w-auto p-1">
        <ShadcnCalendar
          mode="single"
          selected={value ? toTaipeiWallClock(value) : undefined}
          onSelect={(date) => {
            if (date) onSelect(date);
          }}
          initialFocus
          defaultMonth={value ? toTaipeiWallClock(value) : undefined}
        />
      </PopoverContent>
    </PopoverPortal>
  </Popover>
);

export const EventForm = ({
  defaultEvent,
  onSubmit,
  open,
}: {
  defaultEvent?: Partial<CalendarEvent>;
  onSubmit: (data: CalendarEvent) => void;
  open: boolean;
}) => {
  const { currentColors } = useUserTimetable();
  const { labels, google } = useCalendar();
  const [selected, setSelected] = useState(
    defaultEvent?.google?.calendarId ?? google?.last ?? "",
  );
  const destination = google?.choices.some((c) => c.id === selected)
    ? selected
    : "";
  const { language } = useSettings();
  const dict = useDictionary();
  // Event generation logic moved from AddEventButton
  const generateEmptyEvent = useCallback(
    () => ({
      id: uuidv4(),
      title: "",
      location: "",
      details: "",
      allDay: true,
      start: startOfTaipeiDay(new Date()),
      end: endOfTaipeiDay(new Date()),
      repeat: null,
      color: currentColors[0],
      tag: labels[0],
    }),
    [currentColors, labels],
  );

  // Merge default event with generated empty event when id is missing
  const mergedDefaultEvent = useMemo(() => {
    if (!defaultEvent) return undefined;

    // If default event has an ID, use it as is
    if (defaultEvent.id) return defaultEvent;

    // Otherwise, merge with an empty event
    return {
      ...generateEmptyEvent(),
      ...defaultEvent,
    };
  }, [defaultEvent, generateEmptyEvent]);

  const defaults = useMemo(() => {
    const event = mergedDefaultEvent ?? generateEmptyEvent();
    return { ...event, repeat: event.repeat ?? { type: null } };
  }, [mergedDefaultEvent, generateEmptyEvent]);
  const form = useForm<z.infer<typeof eventFormSchema>>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: defaults,
    mode: "onChange",
  });
  // Calendar queries may refresh while the user is editing.
  const initialized = useRef<string>();
  useEffect(() => {
    if (!open) {
      initialized.current = undefined;
      return;
    }
    const key = defaultEvent?.id ?? "new";
    if (initialized.current !== key) {
      initialized.current = key;
      form.reset(defaults);
    }
  }, [open, form, defaults, defaultEvent?.id]);

  // Form submission handler
  const handleSubmit = (data: z.infer<typeof eventFormSchema>) => {
    const eventDef: CalendarEvent = {
      ...data,
      location: data.location ?? "",
      details: data.details ?? "",
      repeat: data.repeat.type == null ? null : data.repeat,
    };
    if (!defaultEvent?.id) {
      if (google?.choices.length) google.remember(destination);
      if (destination) eventDef.google = { calendarId: destination };
    }
    return onSubmit(eventDef);
  };

  // Watch key form values
  const allDay = useWatch({ control: form.control, name: "allDay" });
  const repeatType = useWatch({ control: form.control, name: "repeat.type" });
  const repeatMode = useWatch({ control: form.control, name: "repeat.mode" });

  const startDate = useWatch({ control: form.control, name: "start" });
  const savedRange = useRef<{ start: Date; end: Date } | null>(null);
  function toggleDay(checked: boolean) {
    const { start, end } = form.getValues();
    if (checked) {
      savedRange.current = { start, end };
      form.setValue("start", startOfTaipeiDay(start));
      form.setValue("end", endOfTaipeiDay(end));
    } else {
      const prior = savedRange.current;
      const rounded = nextHalfHour(new Date());
      const base = prior?.start ?? rounded;
      const clock = toTaipeiWallClock(base);
      const first =
        !prior && getTaipeiDateKey(start) === getTaipeiDateKey(new Date())
          ? rounded
          : setTaipeiWallClock(start, {
              hours: clock.getHours(),
              minutes: clock.getMinutes(),
            });
      form.setValue("start", first);
      form.setValue(
        "end",
        new Date(+first + (prior ? +prior.end - +prior.start : 3600000)),
      );
    }
    form.setValue("allDay", checked);
    void form.trigger(["start", "end"]);
  }
  // Handle repeat type changes
  useEffect(() => {
    if (repeatType) {
      // Switching back from "No repeat" clears these fields. Restore every
      // missing part whenever a repeat type is selected, including edits of
      // events that originally had a different repeat configuration.
      if (form.getValues("repeat.interval") == null) {
        form.setValue("repeat.interval", 1);
      }
      if (form.getValues("repeat.mode") == null) {
        form.setValue("repeat.mode", "count");
      }
      if (form.getValues("repeat.value") == null) {
        form.setValue("repeat.value", 1);
      }
    } else {
      // Clear repeat values if repeat is turned off
      form.setValue("repeat.interval", undefined!);
      form.setValue("repeat.value", undefined!);
      form.setValue("repeat.mode", undefined!);
    }
    void form.trigger("repeat");
  }, [repeatType]); // Only dependency is repeatType

  // Handle repeat mode changes
  useEffect(() => {
    if (!repeatMode) return;

    if (repeatMode === "count") {
      // Set appropriate count value
      const countValue =
        defaultEvent?.repeat?.mode === "count" ? defaultEvent.repeat.value : 1;
      form.setValue("repeat.value", countValue, { shouldValidate: true });
    } else if (repeatMode === "date") {
      // Set appropriate date value
      const dateValue =
        defaultEvent?.repeat?.mode === "date"
          ? defaultEvent.repeat.value
          : addTaipeiDays(form.getValues("start"), 7).getTime(); // Default to one week in the future
      form.setValue("repeat.value", dateValue, { shouldValidate: true });
    }
  }, [repeatMode]); // Only dependency is repeatMode

  const renderTimeDatePicker = () => (
    <div className="space-y-2">
      {(["start", "end"] as const).map((name) => (
        <FormField
          key={name}
          control={form.control}
          name={name}
          render={({ field }) => {
            const change = (value: Date) => {
              const duration = +form.getValues("end") - +field.value;
              field.onChange(value);
              if (name === "start")
                form.setValue(
                  "end",
                  new Date(+value + Math.max(900000, duration)),
                );
              void form.trigger("end");
            };
            const clock = toTaipeiWallClock(field.value);
            return (
              <FormItem>
                <div className="flex items-center gap-1.5">
                  <FormLabel className="shrink-0">
                    {dict.calendar.form[name]}
                  </FormLabel>
                  <EventDatePicker
                    value={field.value}
                    dateFormat="yyyy-MM-dd"
                    locale={getLocale(language)}
                    placeholder={dict.calendar.form.pick_date}
                    className="min-w-0 flex-1 px-1 font-normal"
                    onSelect={(date) =>
                      change(
                        setTaipeiWallClock(fromTaipeiCalendarDate(date), {
                          hours: clock.getHours(),
                          minutes: clock.getMinutes(),
                        }),
                      )
                    }
                  />
                  {(["hours", "minutes"] as const).map((part) => (
                    <span key={part} className="flex items-center gap-1">
                      {part === "minutes" && ":"}
                      <TimePickerInput
                        className="w-11 px-1"
                        aria-label={
                          dict.calendar.form[name] + " " + dict.calendar[part]
                        }
                        picker={part}
                        date={clock}
                        setDate={(date) =>
                          date &&
                          change(
                            setTaipeiWallClock(field.value, {
                              hours: date.getHours(),
                              minutes: date.getMinutes(),
                            }),
                          )
                        }
                      />
                    </span>
                  ))}
                </div>
                {name === "end" && form.formState.errors.end && (
                  <p role="alert" className="text-sm text-destructive">
                    {dict.calendar.end_error}
                  </p>
                )}
              </FormItem>
            );
          }}
        />
      ))}
    </div>
  );

  const renderAllDayDatePicker = () => (
    <div className="grid grid-cols-2 gap-2">
      <FormField
        control={form.control}
        name="start"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{dict.calendar.form.start_date}</FormLabel>
            <EventDatePicker
              value={field.value}
              dateFormat="yyyy-MM-dd"
              locale={getLocale(language)}
              placeholder={dict.calendar.form.pick_date}
              className="w-full justify-start px-2 text-left font-normal"
              onSelect={(date) => {
                // Calculate current event duration in days
                const diffInDays = differenceInTaipeiCalendarDays(
                  form.getValues("end"),
                  form.getValues("start"),
                );

                // Update start and end dates while maintaining duration
                const startDate = fromTaipeiCalendarDate(date);
                const endDate = endOfTaipeiDay(
                  addTaipeiDays(startDate, diffInDays),
                );

                field.onChange(startDate);
                form.setValue("end", endDate);
                void form.trigger("end");
              }}
            />
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="end"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{dict.calendar.form.end_date}</FormLabel>
            <EventDatePicker
              value={field.value}
              dateFormat="yyyy-MM-dd"
              locale={getLocale(language)}
              placeholder={dict.calendar.form.pick_date}
              className="w-full justify-start px-2 text-left font-normal"
              onSelect={(date) => {
                // Ensure end date is not before start date
                const startDate = form.getValues("start");
                const endDate = fromTaipeiCalendarDate(date);
                if (getTaipeiDateKey(endDate) < getTaipeiDateKey(startDate)) {
                  form.setError("end", {
                    type: "manual",
                    message: dict.calendar.form.end_before_start,
                  });
                  return;
                }

                field.onChange(endOfTaipeiDay(endDate));
              }}
            />
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );

  // Repeat settings UI
  const renderRepeatSection = () => {
    if (!repeatType) return null;

    return (
      <>
        {repeatType === "weekly" && (
          <FormField
            control={form.control}
            name="repeat.weekdays"
            render={({ field }) => (
              <fieldset>
                <legend className="text-sm font-medium">
                  {dict.calendar.weekdays}
                </legend>
                <div className="mt-2 grid grid-cols-7 gap-1">
                  {getTaipeiWeek(startDate).map((date, i) => {
                    const selected = field.value ?? [];
                    const anchor = i === getTaipeiDay(startDate);
                    const active = anchor || selected.includes(i);
                    return (
                      <Button
                        key={i}
                        type="button"
                        disabled={anchor}
                        aria-pressed={active}
                        variant={active ? "default" : "secondary"}
                        className="px-1 text-xs"
                        onClick={() =>
                          field.onChange(
                            active
                              ? selected.filter((day) => day !== i)
                              : [...selected, i],
                          )
                        }
                      >
                        {formatTaipei(date, "EEE", {
                          locale: getLocale(language),
                        })}
                      </Button>
                    );
                  })}
                </div>
              </fieldset>
            )}
          />
        )}

        <FormField
          control={form.control}
          name="repeat.interval"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{dict.calendar.form.interval}</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min="1"
                  placeholder={dict.calendar.form.interval}
                  {...field}
                  onChange={(e) => {
                    const value = Number.parseInt(e.target.value);
                    field.onChange(
                      Number.isNaN(value) || value < 1 ? 1 : value,
                    );
                  }}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* End of repeat options */}
        <FormField
          control={form.control}
          name="repeat.mode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{dict.calendar.form.end_repeat}</FormLabel>
              <div className="space-y-2">
                <FormControl>
                  <RadioGroup
                    value={field.value || "count"}
                    onValueChange={field.onChange}
                    aria-label={dict.calendar.form.end_repeat}
                    className="flex flex-col space-y-3"
                  >
                    <div className="flex items-center space-x-2">
                      <RadioGroupItem
                        value="count"
                        id="repeat-count"
                        aria-label={dict.calendar.form.after}
                      />
                      <div className="flex-1">
                        <Label
                          htmlFor="repeat-count-value"
                          className="block mb-1"
                        >
                          {dict.calendar.form.after}
                        </Label>
                        <FormField
                          control={form.control}
                          name="repeat.value"
                          render={({ field: valueField }) => (
                            <>
                              <FormControl>
                                <Input
                                  id="repeat-count-value"
                                  type="number"
                                  min="1"
                                  aria-label={
                                    dict.calendar.form.number_occurrences
                                  }
                                  placeholder={
                                    dict.calendar.form.number_occurrences
                                  }
                                  disabled={repeatMode !== "count"}
                                  {...valueField}
                                  onChange={(e) => {
                                    const value = Number.parseInt(
                                      e.target.value,
                                    );
                                    valueField.onChange(
                                      Number.isNaN(value) || value < 1
                                        ? 1
                                        : value,
                                    );
                                  }}
                                />
                              </FormControl>
                              {repeatMode === "count" && <FormMessage />}
                            </>
                          )}
                        />
                      </div>
                    </div>

                    <div className="flex items-center space-x-2">
                      <RadioGroupItem
                        value="date"
                        id="repeat-date"
                        aria-label={dict.calendar.form.on_date}
                      />
                      <div className="flex-1">
                        <Label htmlFor="repeat-date" className="block mb-1">
                          {dict.calendar.form.on_date}
                        </Label>
                        <FormField
                          control={form.control}
                          name="repeat.value"
                          render={({ field: valueField }) => (
                            <>
                              <EventDatePicker
                                value={
                                  repeatMode === "date" &&
                                  typeof valueField.value === "number"
                                    ? new Date(valueField.value)
                                    : undefined
                                }
                                dateFormat="PPP"
                                locale={getLocale(language)}
                                placeholder={dict.calendar.form.pick_end_date}
                                className="w-full justify-start text-left"
                                ariaLabel={dict.calendar.form.on_date}
                                id="repeat-date-value"
                                disabled={repeatMode !== "date"}
                                onSelect={(date) =>
                                  valueField.onChange(
                                    fromTaipeiCalendarDate(date).getTime(),
                                  )
                                }
                              />
                              {repeatMode === "date" &&
                                form.formState.errors.repeat && (
                                  <span className="text-sm text-destructive">
                                    {dict.calendar.until_error}
                                  </span>
                                )}
                            </>
                          )}
                        />
                      </div>
                    </div>
                  </RadioGroup>
                </FormControl>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
      </>
    );
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit)}
        className="flex min-h-0 flex-col gap-3"
      >
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          <div className="space-y-3 p-1">
            {!defaultEvent?.id && !!google?.choices.length && (
              <label className="flex flex-col gap-1 text-sm font-medium">
                {dict.settings.calendar.external.menu}
                <Select
                  value={destination || "mine"}
                  onValueChange={(value) =>
                    setSelected(value === "mine" ? "" : value)
                  }
                >
                  <SelectTrigger
                    aria-label={dict.settings.calendar.external.menu}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="mine">
                      {dict.settings.calendar.external.mine}
                    </SelectItem>
                    {google.choices.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.summary}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            )}
            {/* Title */}
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{dict.calendar.form.title}</FormLabel>
                  <FormControl>
                    <Input
                      required
                      placeholder={dict.calendar.form.event_title}
                      {...field}
                    />
                  </FormControl>
                  {form.formState.errors.title && (
                    <p role="alert" className="text-destructive text-sm">
                      {dict.calendar.title_required}
                    </p>
                  )}
                </FormItem>
              )}
            />

            {/* Location */}
            <FormField
              control={form.control}
              name="location"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{dict.calendar.form.location}</FormLabel>
                  <FormControl>
                    <Input
                      list="calendar-buildings"
                      placeholder={dict.calendar.form.location}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <datalist id="calendar-buildings">
              {CAMPUS_BUILDING_IDENTITIES.map((b) => (
                <option
                  key={b.id}
                  value={b.names[language === "en" ? "en" : "zh"]}
                >
                  {b.venue.code}
                </option>
              ))}
            </datalist>
            <FormField
              control={form.control}
              name="allDay"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center space-y-0 gap-2">
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={toggleDay} />
                  </FormControl>
                  <FormLabel className="cursor-pointer">
                    {dict.calendar.form.all_day}
                  </FormLabel>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Date/Time Selection - different UI based on all day setting */}
            {allDay ? renderAllDayDatePicker() : renderTimeDatePicker()}

            {!defaultEvent?.google?.recurringEventId && (
              <>
                <FormField
                  control={form.control}
                  name="repeat.type"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{dict.calendar.form.repeat}</FormLabel>
                      <Select
                        value={String(field.value || "null")}
                        onValueChange={(v) =>
                          field.onChange(v === "null" ? null : v)
                        }
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue
                              placeholder={dict.calendar.form.select_repeat}
                            />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="null">
                            {dict.calendar.form.no_repeat}
                          </SelectItem>
                          <SelectItem value="daily">
                            {dict.calendar.form.daily}
                          </SelectItem>
                          <SelectItem value="weekly">
                            {dict.calendar.form.weekly}
                          </SelectItem>
                          <SelectItem value="monthly">
                            {dict.calendar.form.monthly}
                          </SelectItem>
                          <SelectItem value="yearly">
                            {dict.calendar.form.yearly}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Conditional rendering of repeat settings */}
                {renderRepeatSection()}
              </>
            )}

            {!(defaultEvent?.id ? defaultEvent.google : destination) && (
              <div className="grid grid-cols-3 gap-4">
                <FormField
                  control={form.control}
                  name="color"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{dict.calendar.form.color}</FormLabel>
                      <Popover modal={true}>
                        <PopoverTrigger asChild>
                          <FormControl>
                            <Button
                              type="button"
                              variant="outline"
                              className="w-full"
                              aria-label={dict.calendar.form.choose_color}
                              aria-haspopup="dialog"
                            >
                              <div
                                className="w-6 h-6 rounded-full mr-2"
                                style={{ background: field.value }}
                              />
                              <ChevronDown className="h-4 w-4" />
                            </Button>
                          </FormControl>
                        </PopoverTrigger>
                        <PopoverContent>
                          <AccessibleColorPicker
                            color={field.value}
                            colors={currentColors}
                            colorLabel={(color) =>
                              dict.calendar.form.color_option.replace(
                                "{color}",
                                color,
                              )
                            }
                            onChange={field.onChange}
                          />
                        </PopoverContent>
                      </Popover>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="tag"
                  render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel>{dict.calendar.form.label}</FormLabel>
                      <FormControl>
                        <EventLabelPicker
                          value={field.value}
                          setValue={field.onChange}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}
            {/* Details */}
            <FormField
              control={form.control}
              name="details"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{dict.calendar.form.details}</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={dict.calendar.form.add_details}
                      {...field}
                      className="min-h-16"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </div>

        <Button
          className="shrink-0"
          type="submit"
          disabled={!form.formState.isValid || form.formState.isSubmitting}
        >
          {dict.calendar.form.save_event}
        </Button>
      </form>
    </Form>
  );
};
