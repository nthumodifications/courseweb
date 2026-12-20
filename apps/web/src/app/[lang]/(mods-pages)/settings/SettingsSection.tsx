import { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  matchesSettingsSearch,
  SettingsSearchSectionProvider,
  useSettingsSearch,
} from "./settingsSearch";

interface SettingsSectionProps {
  id: string;
  title: string;
  children: ReactNode;
  className?: string;
  hideHeader?: boolean;
}

export const SettingsSection = ({
  id,
  title,
  children,
  className,
  hideHeader = false,
}: SettingsSectionProps) => {
  const { query, isActive } = useSettingsSearch();
  const titleMatches = isActive && matchesSettingsSearch(query, { title });

  return (
    <section
      id={id}
      className={cn(
        "scroll-mt-[--header-height]",
        isActive && "settings-search-section",
        className,
      )}
    >
      {(!hideHeader || isActive) && (
        <div className="border-b border-border py-2">
          <h2 className="text-base font-bold">{title}</h2>
        </div>
      )}
      <SettingsSearchSectionProvider titleMatches={titleMatches}>
        <div className="divide-y divide-border">{children}</div>
      </SettingsSearchSectionProvider>
    </section>
  );
};
