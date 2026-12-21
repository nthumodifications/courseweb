import { expect, test } from "bun:test";
import { normalizeSubscriptions } from "./externalCalendars";
import { timetableColors } from "@courseweb/shared";

test("normalizes webcal, ignores unsafe or duplicate subscriptions and preserves visibility", () => {
  const item = {
    id: "one",
    name: " Lab ",
    url: "webcal://example.org/a",
    color: timetableColors.ashes[0],
    hidden: true,
  };
  expect(
    normalizeSubscriptions([
      null,
      {},
      item,
      { ...item, id: "two", url: "https://example.org/a" },
      { ...item, id: "bad", url: "https://127.1/a" },
      { ...item, id: "css", url: "https://example.org/b", color: "url(x)" },
    ]),
  ).toEqual([{ ...item, name: "Lab", url: "https://example.org/a" }]);
  expect(normalizeSubscriptions({})).toEqual([]);
});
