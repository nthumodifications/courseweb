export const SETTINGS_SECTION_IDS = [
  "general",
  "appearance",
  "account",
  "notifications",
  "ai",
] as const;

export const SETTINGS_SETTING_IDS = [
  "setting-language",
  "setting-home-campus",
  "setting-academic-calendar",
  "setting-dark-mode",
  "setting-compact-header",
  "setting-custom-css",
  "setting-account",
  "setting-sync-status",
  "setting-ccxp-import",
  "setting-restore-backup",
  "setting-analytics",
  "setting-notifications-device",
  "setting-notifications-course-changes",
  "setting-notifications-announcement-digest",
  "setting-notifications-test",
  "setting-ai-department",
  "setting-ai-entrance-year",
  "setting-ai-api-key",
  "setting-ai-api-key-value",
] as const;

const LEGACY_HASH_ALIASES: Record<string, string> = {
  display: "general",
  calendar: "setting-academic-calendar",
  privacy: "setting-analytics",
  advanced: "setting-custom-css",
};

export const getSectionIdFromHash = (
  hash: string,
  sectionIds: readonly string[],
  settingIds: readonly string[] = [],
): string | null => {
  const rawId = hash.startsWith("#") ? hash.slice(1) : hash;
  const knownIds = [...sectionIds, ...settingIds];
  if (knownIds.includes(rawId)) return rawId;
  const alias = LEGACY_HASH_ALIASES[rawId];
  return alias && knownIds.includes(alias) ? alias : null;
};
