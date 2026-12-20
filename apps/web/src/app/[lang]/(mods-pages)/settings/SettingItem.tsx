import { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getReactNodeText,
  shouldShowSettingsSearchItem,
  useSettingsSearch,
  useSettingsSearchSectionTitleMatch,
} from "./settingsSearch";

interface SettingItemProps {
  title: string | ReactNode;
  description?: ReactNode;
  control: ReactNode;
  className?: string;
  id?: string;
  searchText?: string;
  searchKeywords?: readonly string[];
}

export const SettingItem = ({
  title,
  description,
  control,
  className,
  id,
  searchText,
  searchKeywords,
}: SettingItemProps) => {
  const { query, isActive } = useSettingsSearch();
  const sectionTitleMatches = useSettingsSearchSectionTitleMatch();
  const isMatch = shouldShowSettingsSearchItem(query, sectionTitleMatches, {
    title: getReactNodeText(title),
    description: getReactNodeText(description),
    searchText,
    keywords: searchKeywords,
  });

  if (isActive && !isMatch) return null;

  return (
    <div
      id={id}
      data-settings-search-match={isActive ? "true" : undefined}
      className={cn(
        "flex flex-row items-center gap-4 py-4",
        id && "scroll-mt-[--header-height]",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {typeof title === "string" ? (
          <h3 className="text-sm font-bold">{title}</h3>
        ) : (
          <div className="text-sm font-bold" role="heading" aria-level={3}>
            {title}
          </div>
        )}
        {description && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      <div className="flex items-center shrink-0">{control}</div>
    </div>
  );
};

interface SettingActionRowProps {
  id?: string;
  title: string;
  description?: ReactNode;
  value?: ReactNode;
  icon?: ReactNode;
  onClick: () => void;
  searchText?: string;
  searchKeywords?: readonly string[];
  className?: string;
}

export const SettingActionRow = ({
  id,
  title,
  description,
  value,
  icon,
  onClick,
  searchText,
  searchKeywords,
  className,
}: SettingActionRowProps) => {
  const { query, isActive } = useSettingsSearch();
  const sectionTitleMatches = useSettingsSearchSectionTitleMatch();
  const isMatch = shouldShowSettingsSearchItem(query, sectionTitleMatches, {
    title,
    description: getReactNodeText(description),
    searchText,
    keywords: searchKeywords,
  });

  if (isActive && !isMatch) return null;

  return (
    <div
      id={id}
      data-settings-search-match={isActive ? "true" : undefined}
      className={cn(id && "scroll-mt-[--header-height]", className)}
    >
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-12 w-full flex-row items-center gap-4 py-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {icon && <span className="shrink-0 text-muted-foreground">{icon}</span>}
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-sm font-bold text-foreground">{title}</span>
          {description && (
            <span className="text-sm leading-relaxed text-muted-foreground">
              {description}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground whitespace-nowrap">
          {value && (
            <span className="font-medium text-foreground">{value}</span>
          )}
          <ChevronRight
            className="h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
      </button>
    </div>
  );
};
