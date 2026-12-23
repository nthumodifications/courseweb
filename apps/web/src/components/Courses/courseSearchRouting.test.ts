import { afterEach, describe, expect, jest, test } from "bun:test";
import { installTestDom } from "@/testDom";
import { createCourseSearchRouter } from "./courseSearchRouting";

describe("course search history routing", () => {
  let active: ReturnType<typeof installTestDom> | undefined;
  let router: ReturnType<typeof createCourseSearchRouter> | undefined;

  afterEach(() => {
    jest.useRealTimers();
    router?.dispose();
    router = undefined;
    active?.restore();
    active = undefined;
  });

  test("round-trips the available-seats toggle and clears it while keeping the semester", () => {
    active = installTestDom("/zh/courses");
    router = createCourseSearchRouter(active.dom.window);
    const menu = { semester: "11520" };
    const url = router.createURL({
      nthu_courses: { menu, toggle: { hasSeats: true } },
    });
    window.history.replaceState(null, "", url);
    expect(router.read()).toEqual({
      nthu_courses: { menu, toggle: { hasSeats: "true" } },
    });
    window.history.replaceState(
      null,
      "",
      router.createURL({ nthu_courses: { menu } }),
    );
    expect(router.read()).toEqual({ nthu_courses: { menu } });
  });

  test("a host semester replaces the one left in the URL, on the first read only", () => {
    active = installTestDom("/zh/timetable");
    const { window: browser } = active.dom;
    const left = {
      menu: { semester: "11510", department: "CS" },
      page: 3,
    };
    router = createCourseSearchRouter(browser);
    window.history.replaceState(
      null,
      "",
      router.createURL({ nthu_courses: left }),
    );
    router.dispose();

    router = createCourseSearchRouter(browser, "11520");
    expect(router.read()).toEqual({
      nthu_courses: { menu: { semester: "11520", department: "CS" } },
    });
    expect(router.read()).toMatchObject({
      nthu_courses: { menu: { semester: "11510" } },
    });
  });

  test.each(["en", "zh"])(
    "reads the background and suppresses delayed writes for an open %s dialog",
    (language) => {
      active = installTestDom(`/${language}/courses/11420PE%20%20206097`);
      window.history.replaceState(
        {
          usr: {
            dialog: {
              background: {
                pathname: `/${language}/courses`,
                search: "?nthu_courses%5Bmenu%5D%5Bsemester%5D=11420",
                hash: "",
              },
            },
          },
        },
        "",
        `/${language}/courses/11420PE%20%20206097`,
      );
      jest.useFakeTimers();

      router = createCourseSearchRouter(active.dom.window);
      const historyLength = window.history.length;
      router.write({
        nthu_courses: { menu: { semester: "11420" } },
      });

      expect(router.read()).toMatchObject({
        nthu_courses: {
          menu: { semester: "11420" },
        },
      });
      expect(new URL(router.createURL({ query: "background" })).pathname).toBe(
        `/${language}/courses`,
      );

      jest.runAllTimers();
      expect(window.location.pathname).toBe(
        `/${language}/courses/11420PE%20%20206097`,
      );
      expect(window.history).toHaveLength(historyLength);

      window.history.replaceState(
        null,
        "",
        `/${language}/courses?nthu_courses%5Bmenu%5D%5Bsemester%5D=11420`,
      );
      router.write({ query: "discrete" });
      jest.runAllTimers();
      expect(window.location.pathname).toBe(`/${language}/courses`);
      expect(window.location.search).toContain("discrete");
      expect(window.history).toHaveLength(historyLength + 1);
    },
  );
});
