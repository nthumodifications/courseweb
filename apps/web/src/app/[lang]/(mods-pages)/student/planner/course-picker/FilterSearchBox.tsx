import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { PopoverAnchor } from "@radix-ui/react-popover";
import { X } from "lucide-react";
import { Badge, Popover, PopoverContent, cn } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { popoverScrollInDialogProps } from "./popoverScrollInDialog";

/** Every typed word must appear somewhere in the option's text. */
export const matchesFilterQuery = (text: string, query: string) => {
  const target = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => target.includes(word));
};

/** Do not raise a phone's keyboard before the field is tapped. */
export const skipAutoFocusOnTouch = (event: Event) => {
  if (window.matchMedia("(pointer: coarse)").matches) event.preventDefault();
};

const OPTIONS = "[role=button],[role=option],[role=checkbox]";

/**
 * One field that shows the selected values, takes the search text and drops
 * the matching options below it. The field anchors the popover instead of being
 * its trigger: a trigger is a button, and a text field inside a button does not
 * reliably take focus or typing.
 */
export const FilterSearchBox = ({
  open,
  onOpenChange,
  query,
  onQueryChange,
  placeholder,
  selected,
  onRemove,
  onClear,
  contentClassName,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  placeholder: string;
  selected: { value: string; label: string }[];
  onRemove: (value: string) => void;
  onClear?: () => void;
  contentClassName?: string;
  children: ReactNode;
}) => {
  const dict = useDictionary().planner.coursePicker;
  const box = useRef<HTMLLabelElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const firstOption = () => list.current?.querySelector<HTMLElement>(OPTIONS);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (open) firstOption()?.focus();
      else onOpenChange(true);
    }
    if (event.key === "Enter" && open && query.trim()) {
      event.preventDefault();
      firstOption()?.click();
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>
        <label
          ref={box}
          className={cn(
            "flex min-h-11 w-full cursor-text items-center rounded-md border px-3 py-2",
            open ? "ring-2 ring-primary" : "hover:border-primary/50",
          )}
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {selected.map(({ value, label }) => (
              <Badge
                key={value}
                variant="outline"
                className="inline-flex max-w-full items-center gap-1 px-2 py-1"
              >
                <span className="whitespace-normal">{label}</span>
                <button
                  type="button"
                  aria-label={`${dict.removeFilter} ${label}`}
                  title={dict.removeFilter}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm"
                  onClick={() => onRemove(value)}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            <input
              role="combobox"
              aria-expanded={open}
              aria-label={placeholder}
              autoComplete="off"
              spellCheck={false}
              value={query}
              placeholder={selected.length ? undefined : placeholder}
              className="min-w-16 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
              onClick={() => onOpenChange(true)}
              onChange={(event) => {
                onQueryChange(event.target.value);
                if (!open) onOpenChange(true);
              }}
              onKeyDown={handleKeyDown}
            />
          </span>
          {onClear && selected.length > 0 && (
            <button
              type="button"
              aria-label={dict.clearAll}
              title={dict.clearAll}
              className="ml-2 inline-flex h-8 w-8 shrink-0 items-center justify-center"
              onClick={onClear}
            >
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          )}
        </label>
      </PopoverAnchor>
      <PopoverContent
        ref={list}
        {...popoverScrollInDialogProps}
        // Focus stays in the field, which is outside the list.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (box.current?.contains(event.target as Node))
            event.preventDefault();
        }}
        className={cn(
          "w-[var(--radix-popover-trigger-width)] overflow-y-auto p-1",
          contentClassName,
        )}
        align="start"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
};
