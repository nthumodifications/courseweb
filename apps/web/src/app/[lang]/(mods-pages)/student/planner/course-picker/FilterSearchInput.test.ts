import { expect, test } from "bun:test";
import { getFormattedClassCode } from "@/helpers/courses";
import { matchesFilterQuery } from "./FilterSearchInput";

test("classes are found by the text on screen or by their code", () => {
  const code = "資工系115BA";
  const text = getFormattedClassCode(code, "11520", "zh") + " " + code;
  for (const query of ["", "資工", "1年級", "資工 1年級", "清班", "115ba"])
    expect(matchesFilterQuery(text, query)).toBe(true);
  for (const query of ["電機", "資工 2年級"])
    expect(matchesFilterQuery(text, query)).toBe(false);
});
