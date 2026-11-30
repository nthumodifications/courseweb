import { describe, expect, test } from "bun:test";
import {
  getSectionIdFromHash,
  SETTINGS_SECTION_IDS,
  SETTINGS_SETTING_IDS,
} from "./sectionHash";

describe("getSectionIdFromHash", () => {
  const sectionIds = ["general", "appearance", "account"];
  const settingIds = [
    "setting-language",
    "setting-dark-mode",
    "setting-academic-calendar",
    "setting-analytics",
    "setting-custom-css",
    "setting-restore-backup",
  ];

  test("returns the section id for a known hash", () => {
    expect(getSectionIdFromHash("#account", sectionIds)).toBe("account");
    expect(getSectionIdFromHash("#general", sectionIds)).toBe("general");
  });

  test("returns the setting id for a known setting hash", () => {
    expect(
      getSectionIdFromHash("#setting-language", sectionIds, settingIds),
    ).toBe("setting-language");
    expect(
      getSectionIdFromHash("#setting-restore-backup", sectionIds, settingIds),
    ).toBe("setting-restore-backup");
  });

  test("resolves legacy section hashes to their new targets", () => {
    expect(getSectionIdFromHash("#display", sectionIds, settingIds)).toBe(
      "general",
    );
    expect(getSectionIdFromHash("#calendar", sectionIds, settingIds)).toBe(
      "setting-academic-calendar",
    );
    expect(getSectionIdFromHash("#privacy", sectionIds, settingIds)).toBe(
      "setting-analytics",
    );
    expect(getSectionIdFromHash("#advanced", sectionIds, settingIds)).toBe(
      "setting-custom-css",
    );
  });

  test("excludes removed sections and retired flags from exported ids", () => {
    expect(SETTINGS_SECTION_IDS).toEqual([
      "general",
      "appearance",
      "account",
      "notifications",
      "ai",
    ]);
    expect(SETTINGS_SETTING_IDS as readonly string[]).not.toContain(
      "setting-widget-dashboard",
    );
    expect(SETTINGS_SETTING_IDS as readonly string[]).not.toContain(
      "setting-experimental-calendar",
    );
    expect(SETTINGS_SETTING_IDS as readonly string[]).not.toContain(
      "setting-default-view",
    );
    expect(SETTINGS_SETTING_IDS as readonly string[]).toContain(
      "setting-home-campus",
    );
  });

  test("does not resolve unknown or empty hashes", () => {
    expect(getSectionIdFromHash("#unknown", sectionIds)).toBeNull();
    expect(
      getSectionIdFromHash("#setting-unknown", sectionIds, settingIds),
    ).toBeNull();
    expect(getSectionIdFromHash("", sectionIds)).toBeNull();
  });
});
