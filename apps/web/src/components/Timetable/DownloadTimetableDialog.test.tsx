import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, expect, mock, test } from "bun:test";
import { installTestDom } from "@/testDom";
import zh from "@/dictionaries/zh.json";

process.env.VITE_COURSEWEB_API_URL ??= "https://api.example.test";
process.env.VITE_NTHUMODS_AUTH_URL ??= "https://auth.example.test";

// Snapshot exports before mocking: Bun module mocks affect later test files too.
const actualTimetable = {
  ...(await import("@/hooks/contexts/useUserTimetable")),
};
const actualDictionary = { ...(await import("@/dictionaries/useDictionary")) };
const actualUi = { ...(await import("@courseweb/ui")) };
const actualRadixDialog = { ...(await import("@radix-ui/react-dialog")) };
const actualTimetableView = { ...(await import("./Timetable")) };

afterAll(() => {
  mock.module("@/hooks/contexts/useUserTimetable", () => actualTimetable);
  mock.module("@/dictionaries/useDictionary", () => actualDictionary);
  mock.module("@courseweb/ui", () => actualUi);
  mock.module("@radix-ui/react-dialog", () => actualRadixDialog);
  mock.module("./Timetable", () => actualTimetableView);
});

const Passthrough = ({ children }: { children?: ReactNode }) => <>{children}</>;

mock.module("@/dictionaries/useDictionary", () => ({ default: () => zh }));

// Render the dialog open, so the test can press its .ics button.
mock.module("@courseweb/ui", () => ({
  ...actualUi,
  Dialog: Passthrough,
  DialogContent: Passthrough,
  DialogHeader: Passthrough,
  DialogTitle: Passthrough,
  DialogDescription: Passthrough,
}));
mock.module("@radix-ui/react-dialog", () => ({
  ...actualRadixDialog,
  DialogTrigger: Passthrough,
}));
mock.module("./Timetable", () => ({ default: () => null }));

const customItem = (title: string) => ({
  id: title,
  title,
  color: "#555555",
  date: "2027-03-01",
  slots: [{ start: "10:00", end: "11:00" }],
});

// The timetable context still points at the default semester (115-1) while
// the course search shows 115-2.
mock.module("@/hooks/contexts/useUserTimetable", () => ({
  ...actualTimetable,
  default: () => ({
    semester: "11510",
    semesterCustomItems: [customItem("Item 115-1")],
    getSemesterCustomItems: (semester: string) =>
      semester === "11520"
        ? [customItem("Item 115-2")]
        : [customItem("Item 115-1")],
    getSemesterCourses: () => [],
    colorMap: {},
    preferences: {
      hiddenCourses: [],
      taSlots: {},
      display: { code: false },
    },
    setPreferences: () => undefined,
  }),
}));

const { default: DownloadTimetableDialog } = await import(
  "./DownloadTimetableDialog"
);

let root: Root | undefined;
let restoreDom: (() => void) | undefined;
const originalFetch = globalThis.fetch;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  restoreDom?.();
  restoreDom = undefined;
  globalThis.fetch = originalFetch;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
});

test("exports the given semester's courses and items to .ics, not the timetable default", async () => {
  const installed = installTestDom("/zh/courses");
  restoreDom = installed.restore;
  const { document } = installed.dom.window;
  // The download link would navigate, which jsdom does not implement.
  installed.dom.window.HTMLAnchorElement.prototype.click = () => undefined;

  const fetched: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetched.push(String(input));
    return new Response(
      "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\nEND:VCALENDAR",
    );
  }) as typeof fetch;
  let saved: Blob | undefined;
  URL.createObjectURL = (blob: Blob) => {
    saved = blob;
    return "blob:test";
  };
  URL.revokeObjectURL = () => undefined;

  const icsfileLink =
    "https://api.example.test/timetable/calendar.ics?semester=11520&semester_11520=11520CS%20%20200200";
  const container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <DownloadTimetableDialog icsfileLink={icsfileLink} semester="11520" />,
    );
  });

  const icsButton = [...document.querySelectorAll("button")].find((button) =>
    button.textContent?.includes(
      zh.dialogs.DownloadTimetableDialog.buttons.ICS,
    ),
  );
  expect(icsButton).toBeDefined();
  await act(async () => {
    icsButton!.click();
  });

  expect(fetched).toEqual([icsfileLink]);
  const calendar = await saved!.text();
  expect(calendar).toContain("Item 115-2");
  expect(calendar).not.toContain("Item 115-1");
});
