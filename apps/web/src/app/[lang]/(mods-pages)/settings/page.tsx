import useCalendarSources from "@/hooks/useCalendarSources";
("use client");
import { ExternalCalendarSettings } from "./ExternalCalendarSettings";

import {
  useInstallVariant,
  requestInstallHint,
} from "@/components/PWA/installStore";
import useDictionary from "@/dictionaries/useDictionary";
import { useSettings } from "@/hooks/contexts/settings";
import { useTheme } from "@/hooks/contexts/theme";
import { THEME_PRESETS } from "@/config/themePresets";
import {
  Button,
  Switch,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@courseweb/ui";
import { Language } from "@/types/settings";
import Footer from "@/components/Footer";
import useUserTimetable from "@/hooks/contexts/useUserTimetable";
import { useAccountActions } from "@/hooks/useAccountActions";
import { usePushNotifications } from "@/lib/push/usePushNotifications";
import { useLocalStorage, useMediaQuery } from "usehooks-ts";
import { useLocation } from "react-router-dom";
import { AIPreferencesPanel } from "./AIPreferences";
import { DEFAULT_NAV_ITEMS, type NavItemConfig } from "./BottomNavSection";
import {
  DEFAULT_SIDEBAR_NAV_ITEMS,
  type SidebarNavItemConfig,
} from "./SidebarNavSection";
import { SettingsSidebar, type SettingsCategoryItem } from "./SettingsSidebar";
import { SettingsSection } from "./SettingsSection";
import { SettingActionRow, SettingItem } from "./SettingItem";
import { AccountSection, getTimetableSyncStatus } from "./AccountSection";
import { NotificationsSection } from "./NotificationsSection";
import { SettingsSheets } from "./SettingsSheets";
import {
  resolveSettingsHashTarget,
  type SettingsSectionId,
  type SettingsSheetId,
} from "./sectionHash";
import {
  SettingsSearchBar,
  SettingsSearchEmptyState,
  SettingsSearchableBlock,
  SettingsSearchProvider,
} from "./settingsSearch";
import {
  SlidersHorizontal,
  Sparkles,
  Palette,
  UserRound,
  Bell,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

const SettingsPage = () => {
  const {
    darkMode,
    setDarkMode,
    language,
    setLanguage,
    homeCampus,
    setHomeCampus,
    analytics,
    setAnalytics,
  } = useSettings();
  const { visible, setVisible } = useCalendarSources();
  const {
    config: themeConfig,
    compactHeader,
    toggleCompactHeader,
  } = useTheme();
  const {
    timetableTheme,
    timetableDataReady,
    timetableSyncError,
    timetableSyncStatus,
  } = useUserTimetable();
  const { isAuthenticated, user } = useAccountActions();
  const notifications = usePushNotifications();
  const [customCSS, setCustomCSS] = useLocalStorage("custom_css", "");
  const [bottomNavItems] = useLocalStorage<NavItemConfig[]>(
    "bottom_nav_items",
    DEFAULT_NAV_ITEMS,
  );
  const [sidebarNavItems] = useLocalStorage<SidebarNavItemConfig[]>(
    "sidebar_nav_items",
    DEFAULT_SIDEBAR_NAV_ITEMS,
  );
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const location = useLocation();
  const dict = useDictionary();
  const installVariant = useInstallVariant();

  const [activeCategory, setActiveCategory] =
    useState<SettingsSectionId>("general");
  const [mobileCategory, setMobileCategory] =
    useState<SettingsSectionId | null>(null);
  const [openSheet, setOpenSheet] = useState<SettingsSheetId | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const isSearching = Boolean(searchQuery.trim());

  const applyHash = useCallback((hash: string) => {
    const target = resolveSettingsHashTarget(hash);
    if (!target) return;
    setActiveCategory(target.section);
    setMobileCategory(target.section);
    if (target.sheet) {
      setOpenSheet(target.sheet);
    }
    if (target.settingId) {
      window.requestAnimationFrame(() => {
        document
          .getElementById(target.settingId!)
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("theme")) {
      setActiveCategory("appearance");
      setMobileCategory("appearance");
      setOpenSheet("theme");
    }
  }, [location.search]);

  useEffect(() => {
    if (location.hash) {
      applyHash(location.hash);
    }
  }, [location.hash, applyHash]);

  useEffect(() => {
    const onHashChange = () => applyHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [applyHash]);

  const handleSelectCategory = useCallback((id: string) => {
    const next = id as SettingsSectionId;
    setActiveCategory(next);
    setMobileCategory(next);
    setSearchQuery("");
  }, []);

  const currentPreset = useMemo(
    () =>
      THEME_PRESETS.find((preset) => preset.id === themeConfig.preset) ??
      THEME_PRESETS[0],
    [themeConfig.preset],
  );
  const currentPresetName =
    dict.settings.appearance.preset.themes[
      currentPreset.id as keyof typeof dict.settings.appearance.preset.themes
    ] ?? currentPreset.id;
  const currentFontKey = (themeConfig.font ??
    "inter") as keyof typeof dict.settings.appearance.font.options;
  const currentFontName =
    dict.settings.appearance.font.options[currentFontKey] ?? currentFontKey;
  const currentTimetableThemeName =
    dict.settings.timetable.theme.options[
      timetableTheme as keyof typeof dict.settings.timetable.theme.options
    ] ?? timetableTheme;

  const currentLanguageLabel =
    language === "en"
      ? dict.settings.display.language_options.en
      : language === "zh-cn"
        ? dict.settings.display.language_options.zh_cn
        : dict.settings.display.language_options.zh;
  const currentCampusLabel =
    dict.settings.timetable.home_campus_options[homeCampus];

  const enabledNavCount = (isDesktop ? sidebarNavItems : bottomNavItems).filter(
    (item) => item.enabled,
  ).length;
  const navCountLabel = dict.settings.general.navigation.count.replace(
    "{count}",
    String(enabledNavCount),
  );
  const navRowTitle = isDesktop
    ? dict.settings.display.sidebar_nav.title
    : dict.settings.display.bottom_nav.title;

  const signedIn = Boolean(isAuthenticated && user);
  const syncStatus = getTimetableSyncStatus({
    signedIn,
    timetableDataReady,
    timetableSyncError,
    timetableSyncStatus,
  });
  const syncSummary =
    syncStatus === "signed-out"
      ? dict.settings.account.signin
      : syncStatus === "error"
        ? dict.settings.account.syncStatus.error
        : syncStatus === "syncing"
          ? dict.settings.account.syncStatus.syncing
          : dict.settings.account.syncStatus.syncedNoTime;

  const notificationsSummary = notifications.subscribed
    ? dict.settings.status.on
    : dict.settings.status.off;

  const sections = useMemo<SettingsCategoryItem[]>(
    () => [
      {
        id: "general",
        title: dict.settings.general.title,
        icon: <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />,
        summary:
          homeCampus === "none"
            ? currentLanguageLabel
            : `${currentLanguageLabel}・${currentCampusLabel}`,
      },
      {
        id: "appearance",
        title: dict.settings.appearance.title,
        icon: <Palette className="h-4 w-4" aria-hidden="true" />,
        summary: `${darkMode ? dict.settings.status.dark : dict.settings.status.light}・${currentPresetName}`,
      },
      {
        id: "account",
        title: dict.settings.account_data_title,
        icon: <UserRound className="h-4 w-4" aria-hidden="true" />,
        summary: syncSummary,
      },
      {
        id: "notifications",
        title: dict.settings.notifications.title,
        icon: <Bell className="h-4 w-4" aria-hidden="true" />,
        summary: notificationsSummary,
      },
      {
        id: "ai",
        title: dict.settings.ai.title,
        icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
      },
    ],
    [
      dict,
      homeCampus,
      currentLanguageLabel,
      currentCampusLabel,
      darkMode,
      currentPresetName,
      syncSummary,
      notificationsSummary,
    ],
  );

  const appearanceStudioKeywords = [
    dict.settings.appearance.preset.title,
    ...Object.values(dict.settings.appearance.preset.themes),
    dict.settings.appearance.font.title,
    dict.settings.appearance.font.chinese,
    dict.settings.appearance.font.latin,
    ...Object.values(dict.settings.appearance.font.options),
    dict.settings.appearance.radius.title,
    ...Object.values(dict.settings.appearance.radius.options),
    dict.settings.appearance.font_scale.title,
    dict.settings.appearance.density.title,
    dict.settings.appearance.density.compact,
    dict.settings.appearance.density.comfortable,
    dict.settings.appearance.density.spacious,
    dict.settings.appearance.transition_speed.title,
    dict.settings.appearance.background.title,
    dict.settings.appearance.accent.title,
    dict.settings.appearance.share_theme,
    dict.settings.appearance.reset,
  ];
  const timetableAppearanceKeywords = [
    dict.settings.timetable.title,
    dict.timetable.actions.customize_appearance,
    dict.settings.timetable.theme.title,
    ...Object.values(dict.settings.timetable.theme.options),
    dict.settings.timetable.language,
    dict.settings.timetable.font_size,
    dict.settings.timetable.font_family,
    dict.settings.timetable.alignment,
    dict.settings.timetable.fields_order,
    dict.settings.timetable.slot_title,
    dict.settings.timetable.slot_code,
    dict.settings.timetable.slot_time,
    dict.settings.timetable.slot_venue,
    dict.settings.timetable.slot_teacher,
    dict.settings.timetable.slot_credits,
  ];
  const navigationSearchKeywords = [
    dict.settings.general.navigation.title,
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
    dict.settings.ai.profile.entrance_year.label,
    dict.settings.ai.api_key.title,
    dict.settings.ai.api_key.description,
    dict.settings.ai.api_key.label,
    dict.settings.ai.api_key.test,
  ];

  const activeCategoryMeta =
    sections.find((s) => s.id === activeCategory) ?? sections[0];
  const activeMobileMeta = mobileCategory
    ? (sections.find((s) => s.id === mobileCategory) ?? sections[0])
    : null;

  const renderSectionContent = (
    sectionId: SettingsSectionId,
    hideHeader: boolean,
  ) => {
    switch (sectionId) {
      case "general":
        return (
          <SettingsSection
            id="general"
            title={dict.settings.general.title}
            hideHeader={hideHeader}
          >
            <SettingItem
              id="setting-language"
              title={dict.settings.display.language.title}
              searchKeywords={Object.values(
                dict.settings.display.language_options,
              )}
              control={
                <Select
                  value={language}
                  onValueChange={(v) => setLanguage(v as Language)}
                >
                  <SelectTrigger className="w-[160px]">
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
              description={dict.settings.general.home_campus_description}
              searchKeywords={Object.values(
                dict.settings.timetable.home_campus_options,
              )}
              control={
                <Select
                  value={homeCampus}
                  onValueChange={(value) =>
                    setHomeCampus(value as "none" | "main" | "nanda")
                  }
                >
                  <SelectTrigger className="w-[160px]">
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
                  checked={visible.academic}
                  onCheckedChange={(value) => setVisible("academic", value)}
                />
              }
            />

            <ExternalCalendarSettings />

            {installVariant && (
              <SettingActionRow
                id="setting-install"
                title={dict.pwa.settings}
                onClick={requestInstallHint}
              />
            )}
            <SettingActionRow
              id="setting-navigation"
              title={navRowTitle}
              description={dict.settings.general.navigation.description}
              value={navCountLabel}
              searchKeywords={navigationSearchKeywords}
              onClick={() => setOpenSheet("navigation")}
            />
          </SettingsSection>
        );

      case "appearance":
        return (
          <SettingsSection
            id="appearance"
            title={dict.settings.appearance.title}
            hideHeader={hideHeader}
          >
            <SettingItem
              id="setting-dark-mode"
              title={dict.settings.display.dark_mode.title}
              searchKeywords={[
                dict.settings.appearance.title,
                dict.settings.status.dark,
                dict.settings.status.light,
              ]}
              control={
                <Switch checked={darkMode} onCheckedChange={setDarkMode} />
              }
            />

            <SettingItem
              id="setting-compact-header"
              title={dict.settings.display.compact_header.title}
              control={
                <Switch
                  checked={compactHeader}
                  onCheckedChange={toggleCompactHeader}
                />
              }
            />

            <SettingActionRow
              id="setting-theme"
              title={dict.settings.appearance.studio.title}
              description={dict.settings.appearance.studio.description}
              searchKeywords={appearanceStudioKeywords}
              onClick={() => setOpenSheet("theme")}
              value={
                <span className="inline-flex items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1"
                    aria-hidden="true"
                  >
                    <span
                      className="h-3 w-3 rounded-full border border-border"
                      style={{ backgroundColor: currentPreset.preview.accent }}
                    />
                    <span
                      className="h-3 w-3 rounded-full border border-border"
                      style={{ backgroundColor: currentPreset.preview.bg }}
                    />
                  </span>
                  <span>
                    {currentPresetName}・{currentFontName}
                  </span>
                </span>
              }
            />

            <SettingActionRow
              id="setting-timetable-appearance"
              title={dict.settings.appearance.timetable.title}
              description={dict.settings.appearance.timetable.description}
              value={currentTimetableThemeName}
              searchKeywords={timetableAppearanceKeywords}
              onClick={() => setOpenSheet("timetable")}
            />

            <SettingActionRow
              id="setting-custom-css"
              title={dict.settings.advanced.custom_css.title}
              description={dict.settings.advanced.custom_css.description}
              value={
                customCSS.trim()
                  ? dict.settings.status.configured
                  : dict.settings.status.not_configured
              }
              searchKeywords={[
                dict.settings.advanced.title,
                dict.settings.advanced.custom_css.title,
                "css",
              ]}
              onClick={() => setOpenSheet("css")}
            />
          </SettingsSection>
        );

      case "account":
        return (
          <AccountSection
            hideHeader={hideHeader}
            sectionTitle={dict.settings.account_data_title}
          >
            <SettingItem
              id="setting-analytics"
              title={dict.settings.privacy.analytics.title}
              description={dict.settings.privacy.analytics.description}
              searchKeywords={[dict.settings.privacy.title]}
              control={
                <Switch checked={analytics} onCheckedChange={setAnalytics} />
              }
            />
          </AccountSection>
        );

      case "notifications":
        return <NotificationsSection hideHeader={hideHeader} />;

      case "ai":
        return (
          <SettingsSection
            id="ai"
            title={dict.settings.ai.title}
            hideHeader={hideHeader}
          >
            <SettingsSearchableBlock keywords={aiSearchKeywords}>
              <AIPreferencesPanel />
            </SettingsSearchableBlock>
          </SettingsSection>
        );
    }
  };

  const renderAllSearchResults = () => (
    <div className="settings-search-results flex min-w-0 flex-col gap-4">
      {renderSectionContent("general", false)}
      {renderSectionContent("appearance", false)}
      {renderSectionContent("account", false)}
      {renderSectionContent("notifications", false)}
      {renderSectionContent("ai", false)}
      <SettingsSearchEmptyState />
    </div>
  );

  const accountInitial =
    signedIn && user?.profile.name
      ? Array.from(user.profile.name)[0]
      : undefined;

  return (
    <SettingsSearchProvider query={searchQuery}>
      <div className="flex flex-col px-4 md:px-6">
        {isDesktop ? (
          /* Desktop: Option A left category rail + active right pane */
          <div className="grid grid-cols-[240px_minmax(0,1fr)] items-start gap-4 pt-4">
            <aside className="sticky top-[--header-height] flex flex-col gap-3 pr-4">
              <SettingsSearchBar
                query={searchQuery}
                onQueryChange={setSearchQuery}
              />
              <SettingsSidebar
                sections={sections}
                activeSection={isSearching ? "" : activeCategory}
                onSectionClick={handleSelectCategory}
              />
            </aside>

            <div className="min-w-0 flex-1 pl-2">
              {isSearching ? (
                renderAllSearchResults()
              ) : (
                <div>
                  <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2">
                    <h1 className="text-lg font-bold">
                      {activeCategoryMeta.title}
                    </h1>
                    <span className="text-xs text-muted-foreground">
                      {dict.settings.auto_saved_hint}
                    </span>
                  </div>
                  {renderSectionContent(activeCategory, true)}
                </div>
              )}
              <div className="h-6" />
              <Footer />
            </div>
          </div>
        ) : (
          /* Mobile: Option A drill-down root list (zero floating FAB) */
          <div className="flex min-w-0 flex-col gap-3 pt-2">
            {!activeMobileMeta || isSearching ? (
              <>
                <SettingsSearchBar
                  query={searchQuery}
                  onQueryChange={setSearchQuery}
                />
                {isSearching ? (
                  renderAllSearchResults()
                ) : (
                  <>
                    {/* Compact Account & Sync header row */}
                    <div className="border-y border-border">
                      <button
                        type="button"
                        onClick={() => handleSelectCategory("account")}
                        className="flex min-h-14 w-full items-center gap-3 py-3 text-left transition-colors hover:bg-muted/40"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                          {accountInitial ?? (
                            <UserRound className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-bold text-foreground">
                            {signedIn && user
                              ? user.profile.name
                              : dict.settings.account.signin}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {signedIn && user
                              ? `${user.profile.sub}・${syncSummary}`
                              : dict.settings.account.syncDescription}
                          </span>
                        </span>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </button>
                    </div>

                    {/* Category drill-down list */}
                    <div className="divide-y divide-border">
                      {sections.map((section) => (
                        <SettingActionRow
                          key={section.id}
                          title={section.title}
                          icon={section.icon}
                          value={section.summary}
                          onClick={() => handleSelectCategory(section.id)}
                        />
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <div>
                <div className="flex items-center gap-2 border-b border-border pb-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ml-2 min-h-10"
                    onClick={() => setMobileCategory(null)}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                    {dict.settings.back_to_settings}
                  </Button>
                  <h1 className="text-base font-bold">
                    {activeMobileMeta.title}
                  </h1>
                </div>
                {renderSectionContent(
                  activeMobileMeta.id as SettingsSectionId,
                  true,
                )}
              </div>
            )}
            <div className="h-6" />
            <Footer />
          </div>
        )}
      </div>

      <SettingsSheets
        openSheet={openSheet}
        onClose={() => setOpenSheet(null)}
        customCSS={customCSS}
        onCustomCSSChange={setCustomCSS}
      />
    </SettingsSearchProvider>
  );
};

export default SettingsPage;
