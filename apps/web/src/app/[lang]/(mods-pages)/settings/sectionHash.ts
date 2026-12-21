export const SETTINGS_SECTION_IDS = [
  "general",
  "appearance",
  "account",
  "notifications",
  "ai",
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTION_IDS)[number];

export const SETTINGS_SETTING_IDS = [
  "setting-language",
  "setting-home-campus",
  "setting-academic-calendar",
  "setting-navigation",
  "setting-dark-mode",
  "setting-compact-header",
  "setting-theme",
  "setting-timetable-appearance",
  "setting-custom-css",
  "setting-account",
  "setting-sync-status",
  "setting-ccxp-import",
  "setting-restore-backup",
  "setting-analytics",
  "setting-app-badge",
  "setting-notifications-device",
  "setting-notifications-course-changes",
  "setting-notifications-announcement-digest",
  "setting-notifications-test",
  "setting-ai-department",
  "setting-ai-entrance-year",
  "setting-ai-api-key",
  "setting-ai-api-key-value",
] as const;

export type SettingsSettingId = (typeof SETTINGS_SETTING_IDS)[number];

export type SettingsSheetId = "theme" | "timetable" | "navigation" | "css";

export interface ResolvedSettingsHash {
  section: SettingsSectionId;
  settingId?: SettingsSettingId;
  sheet?: SettingsSheetId;
}

const SETTING_TO_TARGET: Record<SettingsSettingId, ResolvedSettingsHash> = {
  "setting-language": { section: "general", settingId: "setting-language" },
  "setting-home-campus": {
    section: "general",
    settingId: "setting-home-campus",
  },
  "setting-academic-calendar": {
    section: "general",
    settingId: "setting-academic-calendar",
  },
  "setting-navigation": {
    section: "general",
    settingId: "setting-navigation",
    sheet: "navigation",
  },
  "setting-dark-mode": {
    section: "appearance",
    settingId: "setting-dark-mode",
  },
  "setting-compact-header": {
    section: "appearance",
    settingId: "setting-compact-header",
  },
  "setting-theme": {
    section: "appearance",
    settingId: "setting-theme",
    sheet: "theme",
  },
  "setting-timetable-appearance": {
    section: "appearance",
    settingId: "setting-timetable-appearance",
    sheet: "timetable",
  },
  "setting-custom-css": {
    section: "appearance",
    settingId: "setting-custom-css",
    sheet: "css",
  },
  "setting-account": { section: "account", settingId: "setting-account" },
  "setting-sync-status": {
    section: "account",
    settingId: "setting-sync-status",
  },
  "setting-ccxp-import": {
    section: "account",
    settingId: "setting-ccxp-import",
  },
  "setting-restore-backup": {
    section: "account",
    settingId: "setting-restore-backup",
  },
  "setting-analytics": { section: "account", settingId: "setting-analytics" },
  "setting-app-badge": {
    section: "notifications",
    settingId: "setting-app-badge",
  },
  "setting-notifications-device": {
    section: "notifications",
    settingId: "setting-notifications-device",
  },
  "setting-notifications-course-changes": {
    section: "notifications",
    settingId: "setting-notifications-course-changes",
  },
  "setting-notifications-announcement-digest": {
    section: "notifications",
    settingId: "setting-notifications-announcement-digest",
  },
  "setting-notifications-test": {
    section: "notifications",
    settingId: "setting-notifications-test",
  },
  "setting-ai-department": {
    section: "ai",
    settingId: "setting-ai-department",
  },
  "setting-ai-entrance-year": {
    section: "ai",
    settingId: "setting-ai-entrance-year",
  },
  "setting-ai-api-key": { section: "ai", settingId: "setting-ai-api-key" },
  "setting-ai-api-key-value": {
    section: "ai",
    settingId: "setting-ai-api-key-value",
  },
};

const LEGACY_HASH_ALIASES: Record<string, string> = {
  display: "general",
  calendar: "setting-academic-calendar",
  timetable: "setting-timetable-appearance",
  privacy: "setting-analytics",
  advanced: "setting-custom-css",
};

const isSectionId = (value: string): value is SettingsSectionId =>
  (SETTINGS_SECTION_IDS as readonly string[]).includes(value);

const isSettingId = (value: string): value is SettingsSettingId =>
  (SETTINGS_SETTING_IDS as readonly string[]).includes(value);

export const getSectionIdFromHash = (
  hash: string,
  sectionIds: readonly string[],
  settingIds: readonly string[] = [],
): string | null => {
  const rawId = hash.startsWith("#") ? hash.slice(1) : hash;
  const known = [...sectionIds, ...settingIds];
  if (known.includes(rawId)) return rawId;
  const aliased = LEGACY_HASH_ALIASES[rawId];
  return aliased && known.includes(aliased) ? aliased : null;
};

export const resolveSettingsHashTarget = (
  hash: string,
): ResolvedSettingsHash | null => {
  const resolved = getSectionIdFromHash(
    hash,
    SETTINGS_SECTION_IDS,
    SETTINGS_SETTING_IDS,
  );
  if (!resolved) return null;
  if (isSectionId(resolved)) return { section: resolved };
  if (isSettingId(resolved)) return SETTING_TO_TARGET[resolved];
  return null;
};
