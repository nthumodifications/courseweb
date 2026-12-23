import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { installTestDom } from "@/testDom";
import { captureGlobalState } from "@/test-utils/global-state";
import { convert, plainText, ruleFor } from "./googleCalendar";

const source = {
  id: "me@example.test",
  summary: "Me",
  accessRole: "owner",
  backgroundColor: "#000000",
};

describe("Google events", () => {
  let restore: () => void;
  beforeAll(() => {
    const restoreGlobals = captureGlobalState(["DOMParser"]);
    const dom = installTestDom("/zh/calendar");
    Object.assign(globalThis, { DOMParser: dom.dom.window.DOMParser });
    restore = () => {
      restoreGlobals();
      dom.restore();
    };
  });
  afterAll(() => restore());

  test("HTML descriptions become plain text and plain text is untouched", () => {
    expect(plainText("a<br>b <b>c</b> &amp; d")).toBe("a\nb c & d");
    expect(plainText("3 < 5\nok")).toBe("3 < 5\nok");
    expect(plainText(undefined)).toBeUndefined();
  });

  test("an exclusive all-day end becomes the last day shown", () => {
    const event = convert(
      { id: "x", start: { date: "2026-12-24" }, end: { date: "2026-12-26" } },
      source,
      "#123456",
      "Untitled",
    );
    expect(event.title).toBe("Untitled");
    expect(event.start.toISOString()).toBe("2026-12-23T16:00:00.000Z");
    expect(event.end.toISOString()).toBe("2026-12-25T15:59:59.999Z");
  });

  test("weekly rules carry the start day in Taipei", () => {
    expect(
      ruleFor({
        start: new Date("2026-12-22T17:00:00Z"),
        allDay: false,
        repeat: { type: "weekly", interval: 1, mode: "count", value: 3 },
      } as never),
    ).toBe("RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=WE;COUNT=3");
  });
});
