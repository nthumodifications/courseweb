import { describe, expect, test } from "bun:test";
import {
  getSectionIdFromHash,
  resolveSettingsHashTarget,
  SETTINGS_SECTION_IDS,
  SETTINGS_SETTING_IDS,
} from "./sectionHash";

describe("getSectionIdFromHash", () => {
  const sectionIds = ["general", "appearance", "account"];
  const settingIds = [
    "setting-language",
    "setting-dark-mode",
    "setting-restore-backup",
    "setting-academic-calendar",
    "setting-timetable-appearance",
    "setting-analytics",
    "setting-custom-css",
  ];

  test("returns the section id for a known hash", () => {
    expect(getSectionIdFromHash("#account", sectionIds)).toBe("account");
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
    expect(getSectionIdFromHash("#timetable", sectionIds, settingIds)).toBe(
      "setting-timetable-appearance",
    );
    expect(getSectionIdFromHash("#privacy", sectionIds, settingIds)).toBe(
      "setting-analytics",
    );
    expect(getSectionIdFromHash("#advanced", sectionIds, settingIds)).toBe(
      "setting-custom-css",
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

describe("resolveSettingsHashTarget", () => {
  test("resolves every exported section id", () => {
    for (const section of SETTINGS_SECTION_IDS) {
      expect(resolveSettingsHashTarget(`#${section}`)).toEqual({ section });
    }
  });

  test("resolves every exported setting id to a valid section", () => {
    for (const settingId of SETTINGS_SETTING_IDS) {
      const target = resolveSettingsHashTarget(`#${settingId}`);
      expect(target).not.toBeNull();
      expect(target?.settingId).toBe(settingId);
      expect(SETTINGS_SECTION_IDS).toContain(target!.section);
    }
  });

  test("marks sub-sheet settings to auto-open their dialog", () => {
    expect(resolveSettingsHashTarget("#setting-theme")).toEqual({
      section: "appearance",
      settingId: "setting-theme",
      sheet: "theme",
    });
    expect(resolveSettingsHashTarget("#timetable")).toEqual({
      section: "appearance",
      settingId: "setting-timetable-appearance",
      sheet: "timetable",
    });
    expect(resolveSettingsHashTarget("#advanced")).toEqual({
      section: "appearance",
      settingId: "setting-custom-css",
      sheet: "css",
    });
    expect(resolveSettingsHashTarget("#setting-navigation")).toEqual({
      section: "general",
      settingId: "setting-navigation",
      sheet: "navigation",
    });
  });

  test("returns null for retired or unknown hashes", () => {
    expect(resolveSettingsHashTarget("#setting-widget-dashboard")).toBeNull();
    expect(resolveSettingsHashTarget("#unknown")).toBeNull();
  });
});
