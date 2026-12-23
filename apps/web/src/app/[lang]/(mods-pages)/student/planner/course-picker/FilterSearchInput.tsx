import { Input } from "@courseweb/ui";

/** Every typed word must appear somewhere in the option's text. */
export const matchesFilterQuery = (text: string, query: string) => {
  const target = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => target.includes(word));
};

/** Do not cover a phone's option list with the keyboard as soon as it opens. */
export const skipAutoFocusOnTouch = (event: Event) => {
  if (window.matchMedia("(pointer: coarse)").matches) event.preventDefault();
};

/**
 * Stays at the top of a filter's option list. It must not go inside the button
 * that opens the list: browsers do not reliably focus or type into a field
 * nested in a button.
 */
export const FilterSearchInput = ({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) => (
  <div className="sticky top-0 z-10 bg-popover p-1">
    <Input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      placeholder={label}
      autoComplete="off"
      spellCheck={false}
      className="h-9"
    />
  </div>
);
