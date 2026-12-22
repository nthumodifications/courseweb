import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import zh from "@/dictionaries/zh.json";

process.env.VITE_COURSEWEB_API_URL ??= "https://api.example.test";
process.env.VITE_NTHUMODS_AUTH_URL ??= "https://auth.example.test";

// Snapshot exports before mocking: Bun module mocks affect later test files too.
const actualTimetable = {
  ...(await import("@/hooks/contexts/useUserTimetable")),
};
const actualDictionary = { ...(await import("@/dictionaries/useDictionary")) };
const actualCourseList = {
  ...(await import("@/components/Timetable/TimetableCourseList")),
};

afterAll(() => {
  mock.module("@/hooks/contexts/useUserTimetable", () => actualTimetable);
  mock.module("@/dictionaries/useDictionary", () => actualDictionary);
  mock.module(
    "@/components/Timetable/TimetableCourseList",
    () => actualCourseList,
  );
});

type DownloadProps = { icsfileLink: string; semester?: string };
type ShareProps = { shareLink: string; webcalLink: string };
let downloadProps: DownloadProps | null = null;
let shareProps: ShareProps | null = null;

mock.module("@/dictionaries/useDictionary", () => ({
  default: () => zh,
}));

// The timetable context still points at the default semester (115-1) while
// the course search shows 115-2.
mock.module("@/hooks/contexts/useUserTimetable", () => ({
  ...actualTimetable,
  default: () => ({
    semester: "11510",
    courses: {
      "11510": ["11510CS  100100"],
      "11520": ["11520CS  200200"],
    },
    colorMap: {},
    preferences: { hiddenCourses: [], taSlots: {} },
    setColorMap: () => undefined,
    getSemesterCourses: () => [],
    currentColors: [],
  }),
}));

mock.module("@/components/Timetable/TimetableCourseList", () => ({
  ...actualCourseList,
  DownloadTimetableDialogDynamic: (
    props: DownloadProps & { children?: ReactNode },
  ) => {
    downloadProps = props;
    return <>{props.children}</>;
  },
  ShareSyncTimetableDialogDynamic: (
    props: ShareProps & { children?: ReactNode },
  ) => {
    shareProps = props;
    return <>{props.children}</>;
  },
}));

const { default: TimetableBottomBar } = await import("./TimetableBottomBar");

beforeEach(() => {
  downloadProps = null;
  shareProps = null;
});

test("downloads the semester the course search shows, not the timetable default", () => {
  renderToStaticMarkup(<TimetableBottomBar semester="11520" />);

  expect(downloadProps?.semester).toBe("11520");
  const ics = new URL(downloadProps!.icsfileLink);
  expect(ics.searchParams.get("semester")).toBe("11520");
  expect(ics.searchParams.get("semester_11520")).toBe("11520CS  200200");
  expect(ics.searchParams.has("semester_11510")).toBe(false);
});

test("subscribes to the calendar of the semester the course search shows", () => {
  renderToStaticMarkup(<TimetableBottomBar semester="11520" />);

  const webcal = new URL(shareProps!.webcalLink.replace(/^webcals/, "https"));
  expect(webcal.searchParams.get("semester")).toBe("11520");
});
