import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, mock, test } from "bun:test";
import { installTestDom } from "@/testDom";
import type { CourseDefinition } from "@/config/supabase";
import zh from "@/dictionaries/zh.json";

const addCourse = mock(() => undefined);
const deleteCourse = mock(() => undefined);
const setFavourites = mock(() => undefined);
const setHoverCourse = mock(() => undefined);
let selected = false;

mock.module("@/dictionaries/useDictionary", () => ({
  default: () => zh,
}));

mock.module("@/hooks/contexts/useUserTimetable", () => ({
  default: () => ({
    isCourseSelected: () => selected,
    addCourse,
    deleteCourse,
    favourites: [],
    setFavourites,
    setHoverCourse,
  }),
}));

const { default: SelectCourseButton } = await import("./SelectCourseButton");

const sampleCourse = {
  raw_id: "11510CS  135500",
  semester: "11510",
  department: "CS",
  course: "1355",
  class: "00",
  name_zh: "程式設計一",
  name_en: "Introduction to Programming (I)",
  teacher_zh: ["王老師"],
  teacher_en: ["Wang"],
  credits: 3,
  venues: ["台達館105"],
  times: ["M3M4"],
} as unknown as CourseDefinition;

let root: Root | undefined;
let restoreDom: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  restoreDom?.();
  restoreDom = undefined;
  selected = false;
  addCourse.mockClear();
  deleteCourse.mockClear();
  setFavourites.mockClear();
  setHoverCourse.mockClear();
});

const renderButton = (course?: CourseDefinition | null) => {
  const installed = installTestDom("/zh/courses");
  restoreDom = installed.restore;
  const container = installed.dom.window.document.createElement("div");
  installed.dom.window.document.body.appendChild(container);
  root = createRoot(container);

  act(() => {
    root!.render(
      createElement(SelectCourseButton, {
        courseId: sampleCourse.raw_id,
        course,
      }),
    );
  });

  return { container, window: installed.dom.window };
};

describe("SelectCourseButton", () => {
  test("previews course on timetable when hovering the add button and clears on leave", () => {
    const { container, window } = renderButton(sampleCourse);
    const addButton = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${zh.course.item.add_to_semester}"]`,
    );
    expect(addButton).not.toBeNull();

    act(() => {
      addButton!.dispatchEvent(
        new window.MouseEvent("mouseover", { bubbles: true }),
      );
    });
    expect(setHoverCourse).toHaveBeenCalledWith(sampleCourse);

    act(() => {
      addButton!.dispatchEvent(
        new window.MouseEvent("mouseout", { bubbles: true }),
      );
    });
    expect(setHoverCourse).toHaveBeenLastCalledWith(null);
  });

  test("clears hover preview when clicking add", () => {
    const { container, window } = renderButton(sampleCourse);
    const addButton = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${zh.course.item.add_to_semester}"]`,
    );

    act(() => {
      addButton!.dispatchEvent(
        new window.MouseEvent("mouseover", { bubbles: true }),
      );
    });
    expect(setHoverCourse).toHaveBeenLastCalledWith(sampleCourse);

    act(() => {
      addButton!.click();
    });
    expect(setHoverCourse).toHaveBeenLastCalledWith(null);
    expect(addCourse).toHaveBeenCalledWith(sampleCourse.raw_id);
  });

  test("does not touch hover state when no course prop is passed", () => {
    const { container, window } = renderButton(undefined);
    const addButton = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${zh.course.item.add_to_semester}"]`,
    );

    act(() => {
      addButton!.dispatchEvent(
        new window.MouseEvent("mouseover", { bubbles: true }),
      );
      addButton!.dispatchEvent(
        new window.MouseEvent("mouseout", { bubbles: true }),
      );
    });
    expect(setHoverCourse).not.toHaveBeenCalled();
  });
});
