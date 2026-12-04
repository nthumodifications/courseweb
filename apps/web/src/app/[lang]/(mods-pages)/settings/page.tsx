"use client";

import useDictionary from "@/dictionaries/useDictionary";
import { useSettings } from "@/hooks/contexts/settings";
import { useTheme } from "@/hooks/contexts/theme";
import {
  Switch,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@courseweb/ui";
import { Language } from "@/types/settings";
import Footer from "@/components/Footer";
import { useLocalStorage } from "usehooks-ts";
import { AIPreferencesPanel } from "./AIPreferences";
import { ThemeSection } from "./ThemeSection";
import { BottomNavSection } from "./BottomNavSection";
import { SidebarNavSection } from "./SidebarNavSection";
import { SettingsSidebar } from "./SettingsSidebar";
import { SettingsSection } from "./SettingsSection";
import { SettingItem } from "./SettingItem";
import { MobileQuickNav } from "./MobileQuickNav";
import { useScrollTracking } from "./useScrollTracking";
import { AccountSection } from "./AccountSection";
import { NotificationsSection } from "./NotificationsSection";
import { SETTINGS_SECTION_IDS, SETTINGS_SETTING_IDS } from "./sectionHash";
import {
  SettingsSearchBar,
  SettingsSearchEmptyState,
  SettingsSearchableBlock,
  SettingsSearchProvider,
} from "./settingsSearch";
import { Monitor, Sparkles, Palette, UserRound, Bell } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const SettingsPage = () => {
  const {
    darkMode,
    setDarkMode,
    language,
    setLanguage,
    homeCampus,
    setHomeCampus,
    showAcademicCalendar,
    setShowAcademicCalendar,
    analytics,
    setAnalytics,
  } = useSettings();
  const { compactHeader, toggleCompactHeader } = useTheme();
  const [customCSS, setCustomCSS] = useLocalStorage("custom_css", "");
  const [searchQuery, setSearchQuery] = useState("");
  const dict = useDictionary();
  const pendingSectionRef = useRef<string | null>(null);

  const sectionIds = useMemo(() => [...SETTINGS_SECTION_IDS], []);
  const settingIds = useMemo(() => [...SETTINGS_SETTING_IDS], []);
  const { activeSection, scrollToSection } = useScrollTracking(
    sectionIds,
    settingIds,
    searchQuery,
  );

  const handleSectionClick = useCallback(
    (id: string) => {
      if (searchQuery.trim()) {
        pendingSectionRef.current = id;
        setSearchQuery("");
        return;
      }

      scrollToSection(id);
    },
    [searchQuery, scrollToSection],
  );

  useEffect(() => {
    const pendingSection = pendingSectionRef.current;
    if (!searchQuery.trim() && pendingSection) {
      pendingSectionRef.current = null;
      scrollToSection(pendingSection);
    }
  }, [searchQuery, scrollToSection]);

  const sections = useMemo(
    () => [
      {
        id: "general",
        title: dict.settings.general.title,
        icon: <Monitor className="h-5 w-5" />,
      },
      {
        id: "appearance",
        title: dict.settings.appearance.title,
        icon: <Palette className="h-5 w-5" />,
      },
      {
        id: "account",
        title: dict.settings.account.title,
        icon: <UserRound className="h-5 w-5" />,
      },
      {
        id: "notifications",
        title: dict.settings.notifications.title,
        icon: <Bell className="h-5 w-5" />,
      },
      {
        id: "ai",
        title: dict.settings.ai.title,
        icon: <Sparkles className="h-5 w-5" />,
      },
    ],
    [dict],
  );

  const appearanceSearchKeywords = [
    dict.settings.appearance.preset.title,
    ...Object.values(dict.settings.appearance.preset.themes),
    dict.settings.appearance.font.title,
    dict.settings.appearance.font.chinese,
    dict.settings.appearance.font.latin,
    ...Object.values(dict.settings.appearance.font.options),
    dict.settings.appearance.radius.title,
    ...Object.values(dict.settings.appearance.radius.options),
    dict.settings.appearance.font_scale.title,
    dict.settings.appearance.font_scale.small,
    dict.settings.appearance.font_scale.large,
    dict.settings.appearance.density.title,
    dict.settings.appearance.density.compact,
    dict.settings.appearance.density.comfortable,
    dict.settings.appearance.density.spacious,
    dict.settings.appearance.transition_speed.title,
    dict.settings.appearance.transition_speed.instant,
    dict.settings.appearance.transition_speed.fast,
    dict.settings.appearance.transition_speed.default,
    dict.settings.appearance.transition_speed.slow,
    dict.settings.appearance.background.title,
    dict.settings.appearance.background.from,
    dict.settings.appearance.background.to,
    dict.settings.appearance.background.solid,
    dict.settings.appearance.background.gradient,
    dict.settings.appearance.background.dots,
    dict.settings.appearance.background.lines,
    dict.settings.appearance.background.noise,
    dict.settings.appearance.accent.title,
    dict.settings.appearance.accent.description,
    dict.settings.appearance.accent.pick,
    dict.settings.appearance.share_theme,
    dict.settings.appearance.reset,
  ];
  const navigationSearchKeywords = [
    dict.settings.display.title,
    dict.settings.display.bottom_nav.title,
    dict.settings.display.sidebar_nav.title,
    dict.navigation.today,
    dict.navigation.timetable,
    dict.navigation.bus,
    dict.navigation.apps,
    dict.navigation.settings,
  ];
  const aiSearchKeywords = [
    dict.settings.ai.profile.title,
    dict.settings.ai.profile.description,
    dict.settings.ai.profile.department.label,
    dict.settings.ai.profile.department.placeholder,
    dict.settings.ai.profile.entrance_year.label,
    dict.settings.ai.profile.entrance_year.placeholder,
    dict.settings.ai.api_key.title,
    dict.settings.ai.api_key.description,
    dict.settings.ai.api_key.label,
    dict.settings.ai.api_key.placeholder,
    dict.settings.ai.api_key.get_key,
    dict.settings.ai.api_key.free_tier,
    dict.settings.ai.api_key.test,
    dict.settings.ai.api_key.testing,
    dict.settings.ai.save,
  ];

  return (
    <SettingsSearchProvider query={searchQuery}>
      <div className="flex flex-col px-4 md:px-6">
        <div className="flex flex-col gap-4 lg:flex-row">
          {/* Sidebar - Desktop only */}
          <aside className="hidden lg:block w-[180px] shrink-0">
            <div className="sticky top-[--header-height] pt-4">
              <SettingsSidebar
                sections={sections}
                activeSection={activeSection}
                onSectionClick={handleSectionClick}
              />
            </div>
          </aside>

          {/* Mobile Quick Nav */}
          <div className="lg:hidden">
            <MobileQuickNav
              sections={sections}
              activeSection={activeSection}
              onSectionClick={handleSectionClick}
            />
          </div>

          {/* Main Content */}
          <div className="min-w-0 flex-1">
            <SettingsSearchBar
              query={searchQuery}
              onQueryChange={setSearchQuery}
            />
            <div className="settings-search-results flex min-w-0 flex-col gap-4">
              {/* General Settings */}
              <SettingsSection id="general" title={dict.settings.general.title}>
                <SettingItem
                  id="setting-language"
                  title={dict.settings.display.language.title}
                  searchKeywords={[
                    dict.settings.display.title,
                    ...Object.values(dict.settings.display.language_options),
                  ]}
                  control={
                    <Select
                      value={language}
                      onValueChange={(v) => setLanguage(v as Language)}
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue
                          placeholder={dict.settings.display.language.title}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="zh">
                          {dict.settings.display.language_options.zh}
                        </SelectItem>
                        <SelectItem value="en">
                          {dict.settings.display.language_options.en}
                        </SelectItem>
                        <SelectItem value="zh-cn">
                          {dict.settings.display.language_options.zh_cn}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  }
                />

                <SettingItem
                  id="setting-home-campus"
                  title={dict.settings.timetable.home_campus}
                  searchKeywords={[
                    dict.settings.timetable.home_campus,
                    ...Object.values(
                      dict.settings.timetable.home_campus_options,
                    ),
                  ]}
                  control={
                    <Select
                      value={homeCampus}
                      onValueChange={(value) =>
                        setHomeCampus(value as "none" | "main" | "nanda")
                      }
                    >
                      <SelectTrigger className="w-[180px]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">
                          {dict.settings.timetable.home_campus_options.none}
                        </SelectItem>
                        <SelectItem value="main">
                          {dict.settings.timetable.home_campus_options.main}
                        </SelectItem>
                        <SelectItem value="nanda">
                          {dict.settings.timetable.home_campus_options.nanda}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  }
                />

                <SettingItem
                  id="setting-academic-calendar"
                  title={dict.settings.calendar.academic_calendar.title}
                  searchKeywords={[dict.settings.calendar.title]}
                  control={
                    <Switch
                      checked={showAcademicCalendar}
                      onCheckedChange={setShowAcademicCalendar}
                    />
                  }
                />

                <SettingsSearchableBlock keywords={navigationSearchKeywords}>
                  <div className="py-4">
                    <h3 className="mb-2 text-sm font-bold">
                      {dict.settings.display.bottom_nav.title}
                    </h3>
                    <BottomNavSection />
                  </div>
                  <div className="py-4">
                    <h3 className="mb-2 text-sm font-bold">
                      {dict.settings.display.sidebar_nav.title}
                    </h3>
                    <SidebarNavSection />
                  </div>
                </SettingsSearchableBlock>
              </SettingsSection>

              {/* Appearance Settings */}
              <SettingsSection
                id="appearance"
                title={dict.settings.appearance.title}
              >
                <SettingItem
                  id="setting-dark-mode"
                  title={dict.settings.display.dark_mode.title}
                  searchKeywords={[
                    dict.settings.display.title,
                    dict.settings.appearance.title,
                    dict.settings.appearance.preset.title,
                  ]}
                  control={
                    <Switch checked={darkMode} onCheckedChange={setDarkMode} />
                  }
                />

                <SettingItem
                  id="setting-compact-header"
                  title={dict.settings.display.compact_header.title}
                  searchKeywords={[dict.settings.display.title]}
                  control={
                    <Switch
                      checked={compactHeader}
                      onCheckedChange={toggleCompactHeader}
                    />
                  }
                />

                <SettingsSearchableBlock keywords={appearanceSearchKeywords}>
                  <ThemeSection />
                </SettingsSearchableBlock>

                <SettingItem
                  id="setting-custom-css"
                  title={dict.settings.advanced.custom_css.title}
                  description={dict.settings.advanced.custom_css.description}
                  searchKeywords={[dict.settings.advanced.title]}
                  control={
                    <textarea
                      value={customCSS}
                      onChange={(e) => setCustomCSS(e.target.value)}
                      placeholder={
                        dict.settings.advanced.custom_css.placeholder
                      }
                      className="h-40 w-[min(60vw,480px)] resize-y rounded-md border border-border bg-muted p-4 font-mono text-xs outline-none placeholder:text-muted-foreground/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      spellCheck={false}
                    />
                  }
                />
              </SettingsSection>

              {/* Account & Data Settings */}
              <AccountSection>
                <SettingItem
                  id="setting-analytics"
                  title={dict.settings.privacy.analytics.title}
                  description={dict.settings.privacy.analytics.description}
                  searchKeywords={[dict.settings.privacy.title]}
                  control={
                    <Switch
                      checked={analytics}
                      onCheckedChange={setAnalytics}
                    />
                  }
                />
              </AccountSection>

              {/* Notification Settings */}
              <NotificationsSection />

              {/* AI Settings */}
              <SettingsSection id="ai" title={dict.settings.ai.title}>
                <SettingsSearchableBlock keywords={aiSearchKeywords}>
                  <AIPreferencesPanel />
                </SettingsSearchableBlock>
              </SettingsSection>

              <SettingsSearchEmptyState />
              <div className="h-6" />
              <Footer />
            </div>
          </div>
        </div>
      </div>
    </SettingsSearchProvider>
  );
};

export default SettingsPage;
