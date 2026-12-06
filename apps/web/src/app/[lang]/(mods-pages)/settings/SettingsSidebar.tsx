import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import useDictionary from "@/dictionaries/useDictionary";

export interface SettingsCategoryItem {
  id: string;
  title: string;
  icon: ReactNode;
  summary?: string;
}

interface SettingsSidebarProps {
  sections: SettingsCategoryItem[];
  activeSection: string;
  onSectionClick?: (id: string) => void;
  className?: string;
}

export const SettingsSidebar = ({
  sections,
  activeSection,
  onSectionClick,
  className,
}: SettingsSidebarProps) => {
  const dict = useDictionary();

  return (
    <nav
      className={cn("flex flex-col gap-1", className)}
      role="navigation"
      aria-label={dict.settings.navigation_aria}
    >
      {sections.map((section) => {
        const active = activeSection === section.id;
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => onSectionClick?.(section.id)}
            className={cn(
              "flex min-h-10 w-full flex-row items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors",
              active
                ? "bg-primary/10 font-bold text-primary"
                : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
            aria-current={active ? "page" : undefined}
          >
            <span className="shrink-0">{section.icon}</span>
            <span className="min-w-0 truncate">{section.title}</span>
            {section.summary && (
              <span
                className={cn(
                  "ml-auto shrink-0 text-xs font-normal whitespace-nowrap",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                {section.summary}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
};
