import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import {
  Badge,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
} from "@courseweb/ui";
import useCustomRefinementList from "@/app/[lang]/(mods-pages)/courses/useCustomRefinementList";
import useCustomMenu from "@/app/[lang]/(mods-pages)/courses/useCustomMenu";
import { getFormattedClassCode } from "@/helpers/courses";
import useDictionary from "@/dictionaries/useDictionary";
import { activateOnKey } from "@/lib/activate-on-key";
import { useDefaultSemesterId } from "@/hooks/useSemesters";
import { useLocalizedZhQuery } from "@/hooks/useLocalizedZh";
import {
  FilterSearchInput,
  matchesFilterQuery,
  skipAutoFocusOnTouch,
} from "./FilterSearchInput";
import { popoverScrollInDialogProps } from "./popoverScrollInDialog";

type ExpandableClassFilterProps = {
  limit?: number;
  placeholder?: string;
};

const ExpandableClassFilter = ({
  limit = 500,
  placeholder,
}: ExpandableClassFilterProps) => {
  const dict = useDictionary();
  const defaultSemester = useDefaultSemesterId();
  const [isOpen, setIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const localizeQuery = useLocalizedZhQuery();

  // Get classes and semester information
  const { items, refine } = useCustomRefinementList({
    attribute: "for_class",
    limit: limit,
  });

  const { items: semesterItems } = useCustomMenu({
    attribute: "semester",
  });

  const selectedSemester = useMemo(
    () =>
      semesterItems.find((item) => item.isRefined)?.value ?? defaultSemester,
    [defaultSemester, semesterItems],
  );

  // Track selected items
  const [selected, setSelected] = useState<string[]>([]);

  // Update selected items when items change
  useEffect(() => {
    const refinedItems = items.filter((item) => item.isRefined);
    setSelected(refinedItems.map((item) => item.value));
  }, [items]);

  const handleOpenChange = (open: boolean) => {
    setIsOpen(open);
    if (!open) setSearchValue("");
  };

  const handleItemSelect = (value: string) => {
    refine(value);
    // Don't close the dropdown to allow multiple selections
  };

  const handleClearAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    selected.forEach((value) => {
      refine(value);
    });
  };

  // Match what the list shows (資工系1年級清班) as well as the stored class
  // code (資工系115BA).
  const filteredItems = useMemo(() => {
    const query = localizeQuery(searchValue.trim());
    return items
      .map((item) => ({
        ...item,
        name: getFormattedClassCode(item.label, selectedSemester, "zh"),
      }))
      .filter((item) => matchesFilterQuery(item.name + " " + item.label, query))
      .sort((a, b) => Number(b.isRefined) - Number(a.isRefined));
  }, [items, localizeQuery, searchValue, selectedSemester]);

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-expanded={isOpen}
          className={cn(
            "flex items-center border rounded-md px-3 py-2 min-h-11 cursor-pointer w-full text-left",
            isOpen ? "ring-2 ring-primary" : "hover:border-primary/50",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {selected.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {selected.map((value) => (
                  <Badge
                    key={value}
                    variant="outline"
                    className="inline-flex items-center gap-1 whitespace-nowrap px-2 py-1"
                  >
                    {getFormattedClassCode(value, selectedSemester, "zh")}
                    <button
                      type="button"
                      aria-label={dict.planner.coursePicker.removeFilter}
                      title={dict.planner.coursePicker.removeFilter}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        refine(value);
                      }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : (
              <span className="text-muted-foreground text-sm">
                {dict.planner.coursePicker.all}
              </span>
            )}
          </div>
          {selected.length > 0 && (
            <button
              type="button"
              aria-label={dict.planner.coursePicker.clearAll}
              title={dict.planner.coursePicker.clearAll}
              className="ml-2 inline-flex h-8 w-8 shrink-0 items-center justify-center"
              onClick={handleClearAll}
            >
              <X className="h-4 w-4 text-muted-foreground" />
            </button>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent
        {...popoverScrollInDialogProps}
        onOpenAutoFocus={skipAutoFocusOnTouch}
        className="w-[var(--radix-popover-trigger-width)] p-1 max-h-60 overflow-y-auto"
        align="start"
      >
        <FilterSearchInput
          value={searchValue}
          onChange={setSearchValue}
          label={placeholder ?? dict.planner.coursePicker.search}
        />
        {filteredItems.length > 0 ? (
          <div>
            {filteredItems.map((item) => (
              <div
                key={item.value}
                className={cn(
                  "flex items-center px-2 py-1.5 text-sm rounded-sm cursor-pointer",
                  item.isRefined
                    ? "bg-primary/10 text-primary"
                    : "hover:bg-muted",
                )}
                onClick={() => handleItemSelect(item.value)}
                onKeyDown={activateOnKey(() => handleItemSelect(item.value))}
                role="button"
                tabIndex={0}
              >
                <div className="flex-1">
                  {item.name}{" "}
                  <span className="text-muted-foreground">({item.count})</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-2 text-sm text-center text-muted-foreground">
            {dict.planner.coursePicker.noResultsFound}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};

export default ExpandableClassFilter;
