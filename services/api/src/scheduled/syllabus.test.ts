import { describe, expect, test } from "bun:test";
import {
  decodeSchoolText,
  fetchOcrResult,
  parseSyllabusMarkup,
} from "./syllabus";

test("sends a browser-like User-Agent to the OCR service", async () => {
  const originalFetch = globalThis.fetch;
  let requestInit: RequestInit | undefined;
  globalThis.fetch = (async (_input, init) => {
    requestInit = init;
    return new Response("123", { status: 200 });
  }) as unknown as typeof fetch;

  try {
    await expect(fetchOcrResult("test-store")).resolves.toBe("123");
  } finally {
    globalThis.fetch = originalFetch;
  }

  expect(new Headers(requestInit?.headers).get("User-Agent")).toStartWith(
    "Mozilla/5.0",
  );
});

describe("school syllabus text decoding", () => {
  test.each(["JH84201.html", "JH84202_114_30.html", "JH84202_115_10.html"])(
    "keeps the saved CCXP fixture decoding identical to HEAD: %s",
    async (fixture) => {
      const bytes = await Bun.file(
        new URL(`../fixtures/ccxp/${fixture}`, import.meta.url),
      ).arrayBuffer();
      const headDecoded = new TextDecoder("big5").decode(new Uint8Array(bytes));
      expect(decodeSchoolText(bytes)).toBe(headDecoded);
    },
  );

  test("keeps Big5 decoding for school text", () => {
    const big5 = new Uint8Array([
      0xa4, 0xa4, 0xa4, 0xe5, 0x20, 0x43, 0x6f, 0x75, 0x72, 0x73, 0x65,
    ]).buffer;
    expect(decodeSchoolText(big5)).toBe("中文 Course");
  });

  test("reads the syllabus sections of a real CCXP page by heading", async () => {
    // Saved 2026-12-16: the brief is table 2 and the syllabus table 3;
    // reading fixed tables 4 and 5 emptied whole semesters (#1117).
    const html = await Bun.file(
      new URL("../fixtures/ccxp/syllabus_11520CS135500.html", import.meta.url),
    ).text();
    const parsed = parseSyllabusMarkup(html);
    expect(parsed?.brief?.trim()).toStartWith(
      "This course introduces the fundamental principles of programming",
    );
    expect(parsed?.keywords).toBe(
      "Course keywords: Python programming, problem solving, basic data structures, preliminary algorithms",
    );
    expect(parsed?.content).toContain("Elements of Programming");
    expect(parsed?.pdfHref).toBeNull();
  });

  test("rejects changed markup and PDF markers without a link", () => {
    expect(parseSyllabusMarkup("")).toBeNull();
    expect(parseSyllabusMarkup("<html>error</html>")).toBeNull();
    const section = (heading: string, cell: string) =>
      `<table><tr class="class1"><td>${heading}</td></tr><tr><td class="class2">${cell}</td></tr></table>`;
    expect(
      parseSyllabusMarkup(
        section("課程簡述", "Brief") +
          section("課程大綱", "觀看上傳之檔案(.pdf)"),
      ),
    ).toBeNull();
  });
});
