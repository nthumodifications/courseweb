import fixture from "./talks.fixture.json";
import { describe, test, expect } from "bun:test";
import { isTalk, parseTalk, departmentTalks } from "./talks";
import { createAnnouncementsApp } from "./announcements";
const posted = "2026-12-10";
for (const { title, expected } of fixture.cases)
  test(title, () => {
    expect(isTalk(title)).toBe(true);
    expect(parseTalk(title, posted)).toEqual(expected);
  });
test("rejects unrelated posts", () => {
  for (const title of fixture.reject) expect(isTalk(title)).toBeFalse();
});
test("only source hosts are fetched, at most three concurrently, with title precedence and cache reuse", async () => {
  let calls = 0,
    active = 0,
    peak = 0;
  const fetcher = (async (_url: unknown, init: RequestInit) => {
    calls++;
    peak = Math.max(++active, peak);
    await new Promise((resolve) => setTimeout(resolve, 3));
    active--;
    expect(init.redirect).toBe("manual");
    return new Response(fixture.body);
  }) as unknown as typeof fetch;
  const map = new Map<string, Response>();
  const cache = {
    match: async (k: Request) => map.get(k.url)?.clone(),
    put: async (k: Request, v: Response) => map.set(k.url, v),
  } as unknown as Cache;
  const data = {
    sources: [
      {
        id: "a",
        department: "CS",
        title: "News",
        language: "en" as const,
        link: "https://cs.example/",
      },
    ],
    articles: Array.from({ length: 6 }, (_, i) => ({
      title: "Seminar 12/24",
      date: posted,
      link: i ? "https://cs.example/" + i : "https://else.example/",
      sourceIds: ["a"],
    })),
  };
  for (let i = 0; i < 2; i++) {
    const result = await departmentTalks(
      data,
      ["CS"],
      "2026-12-24",
      "2026-12-24",
      fetcher,
      cache,
    );
    expect(result).toHaveLength(6);
    expect(result.find((t) => t.speaker)).toMatchObject({
      date: "2026-12-24",
      start: "14:00",
      location: "Room 101",
      speaker: fixture.speaker,
    });
  }
  expect(peak).toBe(3);
  expect(calls).toBe(5);
});
test("bad filters are rejected before fetching", async () => {
  const app = createAnnouncementsApp();
  for (const query of [
    "",
    "departments=EE,,CS",
    "departments=" + Array(11).fill("EE").join(","),
    "department=EE&departments=CS",
    "department=EE&to=2026-02-30",
    "department=EE&from=2026-02-02&to=2026-01-01",
  ])
    expect((await app.request("/talks?" + query)).status).toBe(400);
});

test("English speaker, venue and shared PM suffix", () => {
  expect(
    parseTalk("Seminar: Prof. Jane Chen | Room 204 | 2:30-4:00 PM", posted),
  ).toEqual({
    speaker: "Prof. Jane Chen",
    location: "Room 204",
    start: "14:30",
    end: "16:00",
  });
});
test("talk route uses cached feed and applies inclusive bounds and rate limit", async () => {
  const source = {
    id: "physics",
    title: "News",
    language: "en",
    department: "Physics",
    link: "https://physics.example/",
  };
  const article = {
    title: "Seminar 12/24 14:00-15:00",
    link: "https://other.example/post",
    date: posted,
    sourceIds: [source.id],
  };
  const second = { ...source, id: "math", department: "Math" };
  const earlier = {
    ...article,
    sourceIds: [second.id],
    link: article.link + "2",
    title: "Seminar 12/24 10:00-11:00",
  };
  const cache = {
    match: async () =>
      Response.json({
        sources: [source, second],
        articles: [article, earlier, { ...article, sourceIds: [second.id] }],
      }),
  } as unknown as Cache;
  const app = createAnnouncementsApp(fetch, cache);
  expect((await app.request("/talks?departments=Physics,Unknown")).status).toBe(
    400,
  );
  const merged = await app.request("/talks?departments=Physics,%20Math,Math");
  expect(await merged.json()).toMatchObject([
    { department: "Math", start: "10:00", link: earlier.link },
    { department: "Physics", start: "14:00", link: article.link },
  ]);
  const path = "/talks?department=Physics&from=2026-12-24&to=2026-12-24";
  const result = await app.request(path);
  expect(await result.json()).toEqual([
    {
      title: article.title,
      link: article.link,
      posted,
      department: "Physics",
      date: "2026-12-24",
      start: "14:00",
      end: "15:00",
    },
  ]);
  expect(
    (
      await app.request(
        path,
        {},
        { SEARCH_RATE_LIMITER: { limit: async () => ({ success: false }) } },
      )
    ).status,
  ).toBe(429);
});

describe("talk dates without a posting date", () => {
  test("an undated month/day far ahead is treated as last year, a near one as upcoming", () => {
    const realNow = Date.now;
    Date.now = () => Date.parse("2026-12-21T04:00:00Z");
    try {
      expect(
        parseTalk("【演講公告】 05月28日 蔡行健 教授 於本系演講公告", "").date,
      ).toBe("2026-05-28");
      expect(parseTalk("【演講公告】 01月08日 李華倫 教授 演講", "").date).toBe(
        "2027-01-08",
      );
      expect(parseTalk("【演講公告】 12月24日 演講", "").date).toBe(
        "2026-12-24",
      );
      expect(parseTalk("【演講公告】 2025年03月02日 演講", "").date).toBe(
        "2025-03-02",
      );
    } finally {
      Date.now = realNow;
    }
  });
});
