import { test, expect } from "bun:test";
import { talkDepartments } from "./talk-departments";
const sources = [
  { id: "a", department: "Science Physics" },
  { id: "b", department: "Math" },
  { id: "c", department: "Math" },
];
test("explicit choices including none override follows", () => {
  for (const saved of [[], ["Math"]])
    expect(talkDepartments(sources, saved, ["a"], "Physics").selected).toEqual(
      saved,
    );
});
test("use only current follows in order, then profile, then prompt", () => {
  expect(
    talkDepartments(sources, null, ["c", "missing", "b", "a"], "Physics")
      .selected,
  ).toEqual(["Math", "Science Physics"]);
  expect(
    talkDepartments(sources, null, ["missing"], "Physics").selected,
  ).toEqual(["Science Physics"]);
  expect(talkDepartments(sources, null, null).selected).toEqual([]);
});
test("cap defaults at ten unique departments", () => {
  const all = Array.from({ length: 11 }, (_, i) => ({
    id: String(i),
    department: String(i),
  }));
  expect(
    talkDepartments(
      all,
      null,
      all.map((s) => s.id),
    ).selected,
  ).toEqual(all.slice(0, 10).map((s) => s.department));
});
