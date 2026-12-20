import { Suspense, useState } from "react";
import { useMediaQuery } from "usehooks-ts";
import {
  Button,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";
import { lazyWithRetry } from "@/lib/chunk-recovery";
import { ResponsiveDialog } from "@/app/[lang]/(mods-pages)/student/planner/components/responsive-dialog";
import { ThemeSection } from "./ThemeSection";
import { BottomNavSection } from "./BottomNavSection";
import { SidebarNavSection } from "./SidebarNavSection";
import type { SettingsSheetId } from "./sectionHash";

const TimetableCustomizationPanelDynamic = lazyWithRetry(
  () => import("@/components/Timetable/TimetableCustomizationPanel"),
);

interface SettingsSheetsProps {
  openSheet: SettingsSheetId | null;
  onClose: () => void;
  customCSS: string;
  onCustomCSSChange: (value: string) => void;
}

export const SettingsSheets = ({
  openSheet,
  onClose,
  customCSS,
  onCustomCSSChange,
}: SettingsSheetsProps) => {
  const dict = useDictionary();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const [navTab, setNavTab] = useState<"sidebar" | "bottom" | null>(null);
  const activeNavTab = navTab ?? (isDesktop ? "sidebar" : "bottom");

  return (
    <>
      <ResponsiveDialog
        open={openSheet === "theme"}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={dict.settings.appearance.studio.title}
        description={dict.settings.appearance.studio.description}
        contentClassName="sm:max-w-2xl max-h-[85vh] overflow-y-auto"
      >
        <ThemeSection />
      </ResponsiveDialog>

      {openSheet === "timetable" && (
        <Suspense fallback={null}>
          <TimetableCustomizationPanelDynamic
            open={true}
            onOpenChange={(open) => {
              if (!open) onClose();
            }}
          />
        </Suspense>
      )}

      <ResponsiveDialog
        open={openSheet === "navigation"}
        onOpenChange={(open) => {
          if (!open) {
            setNavTab(null);
            onClose();
          }
        }}
        title={dict.settings.general.navigation.title}
        description={dict.settings.general.navigation.description}
        drawerDismissible={false}
        contentClassName="sm:max-w-lg max-h-[85vh] overflow-y-auto"
      >
        <Tabs
          value={activeNavTab}
          onValueChange={(value) => setNavTab(value as "sidebar" | "bottom")}
        >
          <TabsList className="mb-4 w-full justify-evenly">
            <TabsTrigger className="flex-1" value="sidebar">
              {dict.settings.display.sidebar_nav.title}
            </TabsTrigger>
            <TabsTrigger className="flex-1" value="bottom">
              {dict.settings.display.bottom_nav.title}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="sidebar">
            <SidebarNavSection />
          </TabsContent>
          <TabsContent value="bottom">
            <BottomNavSection />
          </TabsContent>
        </Tabs>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={openSheet === "css"}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={dict.settings.advanced.custom_css.title}
        description={dict.settings.advanced.custom_css.description}
        contentClassName="sm:max-w-xl max-h-[85vh] overflow-y-auto"
        footer={
          customCSS.trim().length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onCustomCSSChange("")}
            >
              {dict.settings.status.clear}
            </Button>
          ) : undefined
        }
      >
        <textarea
          value={customCSS}
          onChange={(e) => onCustomCSSChange(e.target.value)}
          placeholder={dict.settings.advanced.custom_css.placeholder}
          className="h-56 w-full resize-y rounded-md border border-border bg-muted p-4 font-mono text-xs outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          spellCheck={false}
        />
      </ResponsiveDialog>
    </>
  );
};
