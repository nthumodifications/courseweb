import { useEffect, useMemo, useState } from "react";
import { cn } from "@courseweb/ui";
import useCustomRefinementList from "@/app/[lang]/(mods-pages)/courses/useCustomRefinementList";
import useCustomMenu from "@/app/[lang]/(mods-pages)/courses/useCustomMenu";
import { getFormattedClassCode } from "@/helpers/courses";
import useDictionary from "@/dictionaries/useDictionary";
import { activateOnKey } from "@/lib/activate-on-key";
import { useDefaultSemesterId } from "@/hooks/useSemesters";
import { useLocalizedZhQuery } from "@/hooks/useLocalizedZh";
import { FilterSearchBox, matchesFilterQuery } from "./FilterSearchBox";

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
    <FilterSearchBox
      open={isOpen}
      onOpenChange={handleOpenChange}
      query={searchValue}
      onQueryChange={setSearchValue}
      placeholder={placeholder ?? dict.planner.coursePicker.search}
      selected={selected.map((value) => ({
        value,
        label: getFormattedClassCode(value, selectedSemester, "zh"),
      }))}
      onRemove={refine}
      onClear={() => selected.forEach((value) => refine(value))}
      contentClassName="max-h-60"
    >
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
    </FilterSearchBox>
  );
};

export default ExpandableClassFilter;
