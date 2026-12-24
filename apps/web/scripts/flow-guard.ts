/**
 * Runs the built app in a browser and walks through flows that broke in
 * production before. Unit tests passed every time: each bug was in how the
 * pieces met in a real page.
 */
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser, staticServer } from "./guard/harness.ts";
import { COURSES, searchFallback } from "./guard/search-fixture.ts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ARTIFACT_DIR = resolve(SCRIPT_DIR, "..", "layout-guard-artifacts");
const API_HOST = "api.nthumods.com";
const NOW = new Date("2026-12-23T12:30:00+08:00");
const DEADLINE_MS = 180_000;
const FEED = "https://example.org/calendar.ics";

const production = JSON.parse(
  await readFile(
    join(SCRIPT_DIR, "layout-guard", "fixtures", "production.json"),
    "utf8",
  ),
) as { course: Record<string, unknown> };

// Mark the announced release as read, or its popup covers the page.
const changelog = await readFile(
  join(SCRIPT_DIR, "..", "src", "const", "changelog.ts"),
  "utf8",
);
const release = changelog
  .split(/(?=version: ")/)
  .find((block) => block.includes("highlight: true"))
  ?.match(/version: "([^"]+)"/)?.[1];

const semesters = [
  ["11420", "2026-02-23", "2026-06-14"],
  ["11510", "2026-09-07", "2026-12-27"],
  ["11520", "2027-02-15", "2027-06-06"],
].map(([id, begins, ends]) => ({
  id,
  year: Number(begins.slice(0, 4)) - (id.endsWith("20") ? 1 : 0),
  semester: Number(id[3]),
  begins,
  ends,
  hasCourses: true,
  estimated: false,
}));

const busyDay = Array.from({ length: 9 }, (_, hour) => ({
  uid: `busy-${hour}`,
  title: `活動${hour}`,
  start: new Date(Date.UTC(2026, 11, 16, hour)).toISOString(),
  end: new Date(Date.UTC(2026, 11, 16, hour, 50)).toISOString(),
  allDay: false,
}));

const apiResponse = (url: URL): unknown => {
  const path = decodeURIComponent(url.pathname);
  if (path === "/search/fallback") return searchFallback(url.searchParams);
  if (path === "/calendar/external") return { name: "Demo", events: busyDay };
  if (path === "/semesters") return semesters;
  if (path === "/course/changes") return [];
  const id = /^\/course\/([^/]+)\/syllabus$/.exec(path)?.[1];
  const course = COURSES.find((item) => item.raw_id === id);
  return course && { ...production.course, ...course };
};

const ensure = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};
const popovers = (page: Page) =>
  page.locator("[data-radix-popper-content-wrapper]");
const chip = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) }).first();
const courseTitle = (page: Page) =>
  page.getByRole("button", { name: /資料結構|資料结构|数据结构/ }).first();
const openSearch = async (page: Page, language = "zh") => {
  await page.goto(`/${language}/courses`);
  await courseTitle(page).waitFor();
};
const filterByChinese = async (page: Page) => {
  await chip(page, "授課語言").click();
  await popovers(page).locator("label").first().click();
  await page.waitForURL(/language/);
  await page.keyboard.press("Escape");
  await popovers(page).waitFor({ state: "detached" });
};
const expectFiltered = async (page: Page) => {
  await chip(page, "授課語言 · 1").waitFor();
  ensure(/language/.test(page.url()), `filter missing from ${page.url()}`);
};
const expectSemester = (page: Page, label: string) =>
  page
    .getByRole("combobox")
    .filter({ hasText: new RegExp(label) })
    .first()
    .waitFor();

type Flow = {
  name: string;
  options?: BrowserContextOptions;
  run: (page: Page) => Promise<void>;
};
const PHONE: BrowserContextOptions = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
};

/** Centre of a piece of the first result's title; "›" is its arrow. */
const titlePoint = (page: Page, part: string) =>
  courseTitle(page).evaluate((title, text) => {
    const line = title.parentElement!;
    let box = line.querySelector("svg")?.getBoundingClientRect();
    if (text !== "›") {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const at = node.data.indexOf(text);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + text.length);
        box = range.getBoundingClientRect();
        break;
      }
    }
    if (!box) throw new Error(`title has no ${text}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }, part);

const openCourseAndReturn = async (page: Page) => {
  await openSearch(page);
  await filterByChinese(page);
  // Click where each part of the line is drawn, whichever element that hits.
  for (const part of ["資料結構", "王小明", "›"]) {
    const { x, y } = await titlePoint(page, part);
    await page.mouse.click(x, y);
    await page.waitForURL(/\/zh\/courses\/11510CS/);
    const dialog = page.getByRole("dialog");
    await dialog.getByText("資料結構").first().waitFor();
    if (part === "›") await page.keyboard.press("Escape");
    else await page.goBack();
    await dialog.waitFor({ state: "detached" });
    await expectFiltered(page);
  }
};

const FLOWS: Flow[] = [
  { name: "course-open-and-return", run: openCourseAndReturn },
  {
    name: "course-open-and-return-phone",
    options: PHONE,
    run: openCourseAndReturn,
  },
  {
    name: "course-open-every-language",
    run: async (page) => {
      for (const language of ["zh", "zh-cn", "en"]) {
        await page.goto(`/${language}/courses`);
        const title = page.locator("button.font-bold.text-left").first();
        await title.click();
        await page.getByRole("dialog").waitFor();
        ensure(
          page.url().includes(`/${language}/courses/`),
          `${language} opened ${page.url()}`,
        );
      }
    },
  },
  {
    name: "back-button-keeps-filters",
    run: async (page) => {
      await openSearch(page);
      await filterByChinese(page);
      // A full page, as after opening a link: nothing to go back to in-app.
      for (const path of [
        `/zh/courses/${encodeURIComponent(COURSES[5].raw_id)}`,
        `/zh/courses/instructor/${encodeURIComponent("王小明")}`,
      ]) {
        await page.goto(path);
        await page.getByRole("link", { name: "返回" }).first().click();
        await expectFiltered(page);
      }
    },
  },
  {
    name: "professor-link-keeps-search-open",
    run: async (page) => {
      await openSearch(page);
      await filterByChinese(page);
      await page.getByLabel("卡片", { exact: true }).click();
      await page.getByRole("link", { name: "王小明" }).first().click();
      await page.getByRole("dialog").waitFor();
      await page.keyboard.press("Escape");
      await expectFiltered(page);
    },
  },
  {
    name: "new-semester-banner",
    run: async (page) => {
      const view = page.getByRole("link", { name: "查看", exact: true });
      await openSearch(page);
      await filterByChinese(page);
      await view.click();
      await expectSemester(page, "115-2");
      await expectFiltered(page);
      // The list itself, not only the selector: ids carry the semester.
      await courseTitle(page).click();
      await page.waitForURL(/\/zh\/courses\/11520CS/);
      await page.goBack();
      await expectSemester(page, "115-2");
      await page.goBack();
      await expectSemester(page, "115-1");

      await page.goto("/zh/timetable");
      await view.click();
      await page.getByText("115-2 學期", { exact: true }).waitFor();
    },
  },
  {
    name: "upcoming-semester-is-remembered",
    run: async (page) => {
      const onTimetable = (label: string) =>
        page.getByText(`${label} 學期`, { exact: true }).waitFor();
      const pick = async (label: string) => {
        await page
          .getByRole("combobox")
          .filter({ hasText: /11\d-\d/ })
          .first()
          .click();
        await page.getByRole("option", { name: new RegExp(label) }).click();
        await expectSemester(page, label);
      };
      await openSearch(page);
      await pick("115-2");
      // Within the app, then after a fresh load of either page.
      await page.getByText("時間表", { exact: true }).first().click();
      await page.waitForURL(/\/zh\/timetable/);
      await onTimetable("115-2");
      await page.goto("/zh/timetable");
      await onTimetable("115-2");
      await page.goto("/zh/courses");
      await expectSemester(page, "115-2");
      ensure(
        !(await page.getByText("115-2 課程已公布").count()),
        "banner still announces the semester in use",
      );
      // Looking up a past semester moves nothing.
      await pick("114-2");
      await page.goto("/zh/timetable");
      await onTimetable("115-2");
      // Going back to the current one is remembered too.
      await page.getByRole("button", { name: "上一個期間" }).click();
      await onTimetable("115-1");
      await page.goto("/zh/courses");
      await expectSemester(page, "115-1");
    },
  },
  {
    name: "add-dialog-follows-timetable-semester",
    run: async (page) => {
      await page.goto("/zh/timetable");
      const add = page.getByRole("button", { name: "加入", exact: true });
      const step = async (direction: "上" | "下", times: number) => {
        for (let i = 0; i < times; i++)
          await page
            .getByRole("button", { name: `${direction}一個期間` })
            .click();
      };
      for (const [direction, times, label] of [
        ["下", 1, "115-2"],
        ["上", 2, "114-2"],
      ] as const) {
        await step(direction, times);
        await add.first().click();
        await expectSemester(page, label);
        await page.waitForURL(/semester/);
        await page.keyboard.press("Escape");
        const dialog = page.getByRole("dialog");
        await dialog.waitFor({ state: "detached" });
      }
    },
  },
  {
    name: "filter-search-and-clear",
    run: async (page) => {
      await openSearch(page);
      await chip(page, "必選修課").click();
      const box = popovers(page).locator("input");
      await box.click();
      await page.keyboard.type("資工 1年級");
      ensure((await box.inputValue()) === "資工 1年級", "typing was lost");
      ensure((await box.count()) === 1, "more than one search box");
      const options = popovers(page).last().getByRole("button");
      const texts = await options.allInnerTexts();
      ensure(
        texts.length > 0 && texts.every((text) => /資工系1年級/.test(text)),
        `options: ${texts.join(" | ")}`,
      );
      await page.keyboard.press("Enter");
      await chip(page, "必選修課 · 1").waitFor();
      await page.goto("/zh/courses");
      await courseTitle(page).waitFor();
      await chip(page, "授課語言").click();
      const label = popovers(page).locator("label").first();
      // Layout position: unlike the box, it ignores the opening animation.
      const top = () =>
        label.evaluate((node: HTMLElement) => {
          const popover = node.closest(
            "[data-radix-popper-content-wrapper] > *",
          ) as HTMLElement;
          let y = 0;
          for (
            let at: HTMLElement | null = node;
            at && at !== popover;
            at = at.offsetParent as HTMLElement | null
          )
            y += at.offsetTop;
          return y;
        });
      const before = await top();
      await label.click();
      await popovers(page).getByRole("button", { name: "清除" }).waitFor();
      const after = await top();
      ensure(
        Math.abs(after - before) <= 1,
        `clear button moved the options ${after - before}px`,
      );
    },
  },
  {
    name: "course-changes-newest-semester",
    run: async (page) => {
      await page.goto("/zh/courses/changes");
      await page.getByText("115-2", { exact: true }).waitFor();
    },
  },
  {
    name: "calendar-subscription",
    run: async (page) => {
      page.on("dialog", (dialog) => void dialog.accept());
      await page.goto("/zh/calendar");
      await page.getByRole("button", { name: "行事曆", exact: true }).click();
      await popovers(page).getByRole("button", { name: /訂閱/ }).click();
      const dialog = page.getByRole("dialog");
      const submit = dialog.locator("form button:not([type=button])");
      for (const count of [1, 2]) {
        await dialog
          .getByPlaceholder("https://…/calendar.ics")
          .fill(`${FEED}?${count}`);
        await submit.click();
        await dialog
          .getByRole("switch")
          .nth(count - 1)
          .waitFor();
      }
      await dialog
        .getByRole("button", { name: /^取消訂閱/ })
        .first()
        .click();
      await dialog.getByRole("switch").nth(1).waitFor({ state: "detached" });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });

      await page.locator("body").press("m");
      const shown = async (height: number) => {
        await page.setViewportSize({ width: 1440, height });
        await page.waitForTimeout(400);
        return page.getByText(/^活動\d$/).count();
      };
      const [short, tall] = [await shown(800), await shown(1500)];
      ensure(tall > short, `month shows ${short} events short, ${tall} tall`);
    },
  },
];

const runFlow = async (browser: Browser, origin: string, flow: Flow) => {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 1000 },
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    serviceWorkers: "block",
    ...flow.options,
  });
  context.setDefaultTimeout(12_000);
  const page = await context.newPage();
  const crashes: string[] = [];
  page.on("pageerror", (error) => crashes.push(error.message));
  await page.clock.setFixedTime(NOW);
  await page.addInitScript((version) => {
    localStorage.setItem("hasVisitedBefore", "true");
    localStorage.setItem("pwaHintSeen", "true");
    localStorage.setItem(
      "last_seen_changelog_version",
      JSON.stringify(version),
    );
  }, release);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    const body = url.hostname === API_HOST ? apiResponse(url) : undefined;
    if (body === undefined) return route.abort();
    return route.fulfill({
      json: body,
      headers: { "access-control-allow-origin": "*" },
    });
  });
  try {
    await flow.run(page);
    ensure(!crashes.length, `page crashed: ${crashes.join("; ")}`);
    return true;
  } catch (error) {
    const screenshot = join(ARTIFACT_DIR, `flow-${flow.name}.png`);
    await page.screenshot({ path: screenshot }).catch(() => undefined);
    console.error(
      `FAIL ${flow.name}: ${error instanceof Error ? error.message : error}` +
        (crashes.length ? `\npage errors: ${crashes.join("; ")}` : "") +
        `\nurl=${page.url()} screenshot=${screenshot}`,
    );
    return false;
  } finally {
    await context.close();
  }
};

const timer = setTimeout(() => {
  console.error(`Flow guard timed out after ${DEADLINE_MS / 1000}s.`);
  process.exit(2);
}, DEADLINE_MS);
await mkdir(ARTIFACT_DIR, { recursive: true });
const server = await staticServer();
const { browser, close } = await launchBrowser();
const only = process.argv[2];
let failed = 0;
try {
  for (const flow of FLOWS.filter((item) => !only || item.name === only)) {
    const started = performance.now();
    const passed = await runFlow(browser, server.url.origin, flow);
    if (!passed) failed += 1;
    else
      console.log(
        `ok   ${flow.name} (${((performance.now() - started) / 1000).toFixed(1)}s)`,
      );
  }
} finally {
  await close();
  server.stop();
  clearTimeout(timer);
}
if (failed) {
  console.error(`Flow guard failed: ${failed} flow(s).`);
  process.exitCode = 1;
}
