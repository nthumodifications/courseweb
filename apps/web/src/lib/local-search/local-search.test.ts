import { describe, expect, jest, test } from "bun:test";
import {
  createResilientSearchClient,
  type SearchBackend,
} from "../search-client";
import {
  createLocalSearchClient,
  LocalSearchEngine,
  MemorySearchChunkCache,
  prepareSearchRecord,
  searchChunkCacheKey,
  tokenizeCjk,
  matchesLocalQuery,
  matchesRefinements,
  maskFromTimes,
  maskFromSeparateTimes,
  conflict,
  freeOnDay,
  slotIndex,
  usesAny,
  usesOnly,
  zeroConflicts,
  type SearchWorker,
  type UnknownRecord,
  SEARCHABLE_FIELDS,
  searchableText,
} from "./client";
import { LOCAL_SEARCH_CASES } from "./local-search-cases";
import { fetchJsonWithIdleTimeout } from "./deadline";
import type { WorkerRequest } from "./worker-protocol";
import { normalizeSyllabusKeywords } from "../syllabus-text";
import { rankLocalIds } from "./ranking";
import {
  buildFlexSearchIndex,
  searchFlexSearchIndex,
} from "./flexsearch-index";

const fixturePath = `${import.meta.dir}/__fixtures__/courses-11510.json`;
const fixture = JSON.parse(
  await Bun.file(fixturePath).text(),
) as UnknownRecord[];
const fullFixturePath = `${import.meta.dir}/__fixtures__/courses-11510-full.json`;
const fullFixture = JSON.parse(
  await Bun.file(fullFixturePath).text(),
) as UnknownRecord[];

const makeManifest = (hash: string, rowCount = fixture.length) => [
  {
    id: "11510",
    rowCount,
    maxUpdatedAt: "2026-09-08T14:36:28.326+00:00",
    contentHash: hash,
    formatVersion: "1",
  },
];

test("does not stringify object keyword values", () => {
  expect(normalizeSyllabusKeywords({ keyword: "object" })).toBeNull();
  expect(
    normalizeSyllabusKeywords(["environment", { keyword: "object" }, 3]),
  ).toEqual(["environment", "3"]);
});

test("local course search matches public short-name aliases by stable module key", async () => {
  const engine = new LocalSearchEngine({
    baseUrl: "https://api.example.test",
    cache: new MemorySearchChunkCache(),
    fetch: makeFetch({
      hash: "short-name-alias",
      conditional304: false,
      calls: [],
      records: fixture,
    }),
    defaultSemester: "11510",
    workerFactory: () => new FakeWorker(),
    loadShortNames: async () => [
      {
        identityType: "module",
        identityKey: "AES:5101",
        language: "en",
        shortName: "I2P2",
      },
    ],
  });

  const result = await engine.search(
    "11510",
    request({ query: "I2P2", hitsPerPage: 10 }).params,
  );
  expect(result.hits.map((hit) => hit.objectID)).toEqual(["11510AES 510100"]);
});

type FetchState = {
  hash: string;
  conditional304: boolean;
  calls: Array<{ url: string; init?: RequestInit }>;
  records: UnknownRecord[];
  manifestFailure?: boolean;
  manifestMissing?: boolean;
  chunkFailure?: boolean;
  hangChunk?: boolean;
  hangText?: boolean;
};

const makeFetch =
  (state: FetchState) =>
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    state.calls.push({ url, init });
    if (url.endsWith("/search/chunk/manifest")) {
      if (state.manifestFailure) return new Response("broken", { status: 503 });
      return new Response(
        JSON.stringify(
          state.manifestMissing
            ? []
            : makeManifest(state.hash, state.records.length),
        ),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }
    if (url.endsWith("/search/chunk/11510/text")) {
      if (state.hangText) return new Promise<Response>(() => {});
      if (state.conditional304 && init?.headers) {
        return new Response(null, { status: 304 });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            schemaVersion: 1,
            semester: "11510",
            texts: {
              [String(state.records[0]?.raw_id ?? "course")]: {
                brief: null,
                keywords: null,
              },
            },
          },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }
    if (url.includes("/search/chunk/")) {
      if (state.hangChunk) return new Promise<Response>(() => {});
      if (state.chunkFailure) return new Response("broken", { status: 503 });
      if (state.conditional304 && init?.headers) {
        return new Response(null, { status: 304 });
      }
      return new Response(JSON.stringify(state.records), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`unexpected test fetch ${url}`);
  };

class FakeWorker implements SearchWorker {
  onmessage: SearchWorker["onmessage"] = null;
  onerror: SearchWorker["onerror"] = null;
  private documents: Array<{ id: string; text: string }> = [];

  postMessage(message: WorkerRequest) {
    queueMicrotask(() => {
      if (message.type === "build") {
        this.documents = message.documents;
        this.onmessage?.({
          data: { type: "built", count: this.documents.length },
        } as MessageEvent);
        return;
      }
      // The real worker's FlexSearch result is checked again against the
      // prepared records by the engine. Returning all IDs here tests the
      // worker lifecycle and leaves correctness to that shared path.
      this.onmessage?.({
        data: {
          type: "results",
          requestId: message.requestId,
          ids: this.documents.map((document) => document.id),
        },
      } as MessageEvent);
    });
  }

  terminate() {}
}

class CountingWorker extends FakeWorker {
  searchCalls = 0;

  override postMessage(message: WorkerRequest) {
    if (message.type === "search") this.searchCalls += 1;
    super.postMessage(message);
  }
}

class FailingWorker extends FakeWorker {
  override postMessage(message: WorkerRequest) {
    queueMicrotask(() => {
      this.onerror?.({
        message: "synthetic worker build failure",
      } as ErrorEvent);
    });
    void message;
  }
}

class TrackedFailingWorker extends FailingWorker {
  terminated = false;

  override terminate() {
    this.terminated = true;
  }
}

class FatalSearchWorker extends FakeWorker {
  terminateCount = 0;

  override postMessage(message: WorkerRequest) {
    if (message.type === "build") {
      super.postMessage(message);
      return;
    }
    queueMicrotask(() => {
      this.onmessage?.({
        data: {
          type: "error",
          requestId: message.requestId,
          message: "synthetic worker query failure",
        },
      } as MessageEvent);
    });
  }

  override terminate() {
    this.terminateCount += 1;
  }
}

const createEngine = (
  stateOverrides: Partial<FetchState> = {},
  cache = new MemorySearchChunkCache(),
) => {
  const state: FetchState = {
    hash: "hash-a",
    conditional304: false,
    calls: [],
    records: fixture,
    ...stateOverrides,
  };
  const engine = new LocalSearchEngine({
    baseUrl: "https://api.example.test",
    cache,
    fetch: makeFetch(state),
    defaultSemester: "11510",
    workerFactory: () => new FakeWorker(),
  });
  return { engine, cache, state };
};

type HangingRequest = "manifest" | "chunk" | "text";

const makeHangingEngine = (request: HangingRequest) => {
  let signal: AbortSignal | undefined;
  let resolveStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    resolveStarted = resolve;
  });
  const hangingSuffix = {
    manifest: "/search/chunk/manifest",
    chunk: "/search/chunk/11510",
    text: "/search/chunk/11510/text",
  }[request];
  const engine = new LocalSearchEngine({
    baseUrl: "https://api.example.test",
    cache: new MemorySearchChunkCache(),
    defaultSemester: "11510",
    workerFactory: () => new FakeWorker(),
    fetch: async (input, init) => {
      const url = String(input);
      if (url.endsWith(hangingSuffix)) {
        signal = init?.signal;
        resolveStarted();
        return new Promise<Response>(() => {});
      }
      if (url.endsWith("/search/chunk/manifest")) {
        return new Response(JSON.stringify(makeManifest("hash-a")), {
          status: 200,
        });
      }
      return new Response(JSON.stringify(fixture), { status: 200 });
    },
  });
  return { engine, started, getSignal: () => signal };
};

class FailingReplacementCache extends MemorySearchChunkCache {
  failChunkWrites = false;

  override async set(
    key: string,
    value: Parameters<MemorySearchChunkCache["set"]>[1],
  ) {
    if (this.failChunkWrites) return false;
    return super.set(key, value);
  }
}

const request = (params: Record<string, unknown>) => ({
  indexName: "nthu_courses",
  params: {
    facets: [
      "courseLevel",
      "cross_discipline",
      "department",
      "first_specialization",
      "for_class",
      "ge_target",
      "ge_type",
      "language",
      "second_specialization",
      "semester",
      "separate_times",
      "tags",
      "audience",
      "venues",
    ],
    facetFilters: [["semester:11510"]],
    ...params,
  },
});

type StreamingPart = string | { text: string; delay: number };

const flushMicrotasks = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

const makeStreamingResponse = (
  parts: readonly StreamingPart[],
  hangAfter = Number.POSITIVE_INFINITY,
) => {
  const encoder = new TextEncoder();
  let index = 0;
  return {
    status: 200,
    body: {
      getReader: () => ({
        read: () => {
          if (index >= hangAfter) return new Promise<never>(() => {});
          const part = parts[index++];
          if (part === undefined) return Promise.resolve({ done: true });
          const text = typeof part === "string" ? part : part.text;
          const delay = typeof part === "string" ? 0 : part.delay;
          return delay
            ? new Promise<{ done: false; value: Uint8Array }>((resolve) =>
                setTimeout(
                  () => resolve({ done: false, value: encoder.encode(text) }),
                  delay,
                ),
              )
            : Promise.resolve({ done: false, value: encoder.encode(text) });
        },
        cancel: async () => {},
      }),
    },
  } as unknown as Response;
};

describe("CJK tokenizer and 98-bit timetable masks", () => {
  test("emits lowercase words, CJK unigrams, and adjacent bigrams", () => {
    expect(tokenizeCjk("微積分 Calculus 11510")).toEqual(
      expect.arrayContaining([
        "微",
        "積",
        "分",
        "微積",
        "積分",
        "calculus",
        "11510",
      ]),
    );
  });

  test("represents every day/period slot including U and high periods", () => {
    expect(slotIndex("M", "1")).toBe(0);
    expect(slotIndex("U", "d")).toBe(97);
    const mask = maskFromTimes([
      "M1M2M3M4MnM5M6M7M8M9MaMbMcMd",
      "U1U2U3U4UnU5U6U7U8U9UaUbUcUd",
    ]);
    expect(mask).toHaveLength(4);
    expect(mask.some((word) => word !== 0)).toBe(true);
    expect(mask[3] & (1 << 1)).toBeGreaterThan(0);
  });

  test("implements conflict, zeroConflicts, usesAny, usesOnly, and freeOnDay", () => {
    const savedTimetable = fixture.find((row) =>
      (row.times as string[]).includes("M3M4Mn"),
    );
    expect(savedTimetable).toBeDefined();
    const occupied = maskFromTimes(savedTimetable?.times as string[]);
    const overlapping = maskFromTimes(["M3M4Mn"]);
    const freeRecord = fixture.find(
      (row) =>
        (row.times as string[]).length > 0 &&
        !conflict(maskFromTimes(row.times as string[]), occupied),
    );
    expect(freeRecord).toBeDefined();
    const free = maskFromTimes(freeRecord?.times as string[]);
    const allowed = maskFromSeparateTimes(["M3", "M4", "Mn"]);
    expect(conflict(overlapping, occupied)).toBe(true);
    expect(conflict(free, occupied)).toBe(false);
    expect(zeroConflicts(overlapping, occupied)).toBe(false);
    expect(zeroConflicts([overlapping, free], occupied)).toEqual([free]);
    expect(usesAny(overlapping, maskFromSeparateTimes(["M4"]))).toBe(true);
    expect(usesOnly(overlapping, allowed)).toBe(true);
    expect(freeOnDay(overlapping, "T")).toBe(true);
    expect(freeOnDay(overlapping, "M")).toBe(false);
    expect(freeOnDay(maskFromTimes(["U1"]), "U")).toBe(false);
  });

  test("treats empty times as unknown, not trivially conflict-free", () => {
    const empty = maskFromTimes([]);
    const occupied = maskFromSeparateTimes(["M3"]);
    expect(conflict(empty, occupied)).toBe(true);
    expect(conflict(empty, maskFromTimes([]))).toBe(false);
    expect(usesOnly(empty, occupied)).toBe(false);
    expect(freeOnDay(empty, "M")).toBe(false);
  });
});

describe("local course search", () => {
  test("keeps venue-only fields out of searchable text", () => {
    expect(SEARCHABLE_FIELDS).toEqual([
      "raw_id",
      "department",
      "course",
      "name_zh",
      "teacher_zh",
      "name_en",
      "teacher_en",
      "short_names",
      "restrictions",
    ]);
  });

  test("finds courses by their restrictions, after title matches", () => {
    const records = [
      prepareSearchRecord({
        ...fixture[0],
        objectID: "11510MATH101001",
        raw_id: "11510MATH101001",
        department: "MATH",
        course: "1010",
        name_zh: "微積分一",
        name_en: "Calculus I",
        restrictions: "",
      }),
      prepareSearchRecord({
        ...fixture[0],
        objectID: "11510PHYS101000",
        raw_id: "11510PHYS101000",
        department: "PHYS",
        course: "1010",
        name_zh: "普通物理",
        name_en: "General Physics",
        short_names: [],
        teacher_zh: ["王"],
        teacher_en: ["Wang"],
        restrictions: "需修過微積分一",
      }),
    ];
    expect(matchesLocalQuery(records[1]!, "微積分")).toBe(true);
    expect(matchesLocalQuery(records[1]!, "需修過")).toBe(true);
    expect(rankLocalIds(records, [1, 0], "微積分")).toEqual([0, 1]);
  });

  test("uses exact two-character tokens and finds Latin text inside CJK", () => {
    const makeRecord = (overrides: UnknownRecord) =>
      prepareSearchRecord({ ...fixture[0], ...overrides });

    expect(
      matchesLocalQuery(
        makeRecord({ raw_id: "11510CS  100100", department: "CS" }),
        "CS",
      ),
    ).toBe(true);
    expect(
      matchesLocalQuery(
        makeRecord({ raw_id: "11510CSR 100100", department: "CSR" }),
        "CS",
      ),
    ).toBe(false);
    expect(
      matchesLocalQuery(
        makeRecord({ name_zh: "生成式AI應用系統與工程" }),
        "AI",
      ),
    ).toBe(true);
    expect(
      matchesLocalQuery(makeRecord({ name_en: "Air Pollution" }), "AI"),
    ).toBe(false);
  });

  test("builds and queries a full semester within generous bounds", () => {
    const records = fullFixture.map(prepareSearchRecord);
    const documents = records.map((record, id) => ({
      id: String(id),
      text: searchableText(record),
    }));
    const buildStarted = performance.now();
    const index = buildFlexSearchIndex(documents);
    const buildMs = performance.now() - buildStarted;
    const queryStarted = performance.now();
    const ids = searchFlexSearchIndex(index, "environmental", records.length);
    const queryMs = performance.now() - queryStarted;

    console.log(
      `[local-search perf] ${records.length} records: build=${buildMs.toFixed(1)}ms query=${queryMs.toFixed(1)}ms`,
    );
    expect(records.length).toBeGreaterThan(3000);
    expect(ids.length).toBeGreaterThan(0);
    expect(buildMs).toBeLessThan(10_000);
    expect(queryMs).toBeLessThan(2_000);
  });

  test("supports browse-all, zero hits per page, pagination, no results, and attributes", async () => {
    const { engine } = createEngine();
    const all = await engine.search(
      "11510",
      request({ query: "", hitsPerPage: 0 }),
    );
    expect(all.nbHits).toBe(fixture.length);
    expect(all.hits).toEqual([]);
    expect(all.nbPages).toBe(0);
    expect(Object.keys(all.facets)).toHaveLength(14);

    const beyond = await engine.search(
      "11510",
      request({ query: "", page: 999, hitsPerPage: 20 }),
    );
    expect(beyond.nbHits).toBe(fixture.length);
    expect(beyond.hits).toEqual([]);
    const none = await engine.search(
      "11510",
      request({ query: "not-a-real-course" }),
    );
    expect(none.nbHits).toBe(0);
    expect(none.hits).toEqual([]);
    const selected = await engine.search(
      "11510",
      request({
        query: "11510TSED702300",
        hitsPerPage: 1,
        attributesToRetrieve: ["name_zh"],
      }),
    );
    expect(selected.nbHits).toBe(1);
    expect(selected.hits[0]).toEqual(
      expect.objectContaining({
        objectID: "11510TSED702300",
        name_zh: "數量方法二",
      }),
    );
    expect(selected.hits[0]).not.toHaveProperty("teacher_zh");
  });

  test("handles CJK, teacher names, English prefixes, codes, and departments", async () => {
    const { engine } = createEngine();
    const queries = [
      "微積分",
      "微積",
      "CS",
      "c",
      "ca",
      "cal",
      "11510TSED702300",
    ];
    const results = await Promise.all(
      queries.map((query) =>
        engine.search("11510", request({ query, hitsPerPage: 1000 })),
      ),
    );
    expect(results[0].nbHits).toBeGreaterThan(0);
    expect(results[1].nbHits).toBeGreaterThan(0);
    expect(results[2].nbHits).toBeGreaterThan(0);
    expect(results[3].nbHits).toBeGreaterThanOrEqual(results[4].nbHits);
    expect(results[4].nbHits).toBeGreaterThanOrEqual(results[5].nbHits);
    expect(results[6].nbHits).toBe(1);

    const teacher = String(
      (
        fixture.find(
          (row) =>
            Array.isArray(row.teacher_zh) &&
            row.teacher_zh.some((value) => value),
        )?.teacher_zh as string[] | undefined
      )?.[0] ?? "",
    );
    const teacherResult = await engine.search(
      "11510",
      request({ query: teacher }),
    );
    expect(teacherResult.nbHits).toBeGreaterThan(0);
    const environment = fixture.find((row) =>
      String(row.name_zh).includes("環境"),
    );
    expect(environment).toBeDefined();
    expect(matchesLocalQuery(prepareSearchRecord(environment!), "環境")).toBe(
      true,
    );
  });

  test("applies facet AND/OR, numeric, filter expressions, null arrays, and time semantics", async () => {
    const synthetic = {
      ...fixture[0],
      raw_id: "11510SYNTH000000",
      department: "SYNTH",
      course: "9999",
      teacher_en: null,
      compulsory_for: null,
      elective_for: null,
      for_class: null,
      times: ["M3M4Mn"],
      credits: 3,
    };
    const { engine } = createEngine({ records: [...fixture, synthetic] });
    const byDepartment = await engine.search(
      "11510",
      request({ facetFilters: [["semester:11510"], ["department:SYNTH"]] }),
    );
    expect(byDepartment.nbHits).toBe(1);
    const byOr = await engine.search(
      "11510",
      request({ facetFilters: [["department:SYNTH", "department:AES"]] }),
    );
    expect(byOr.nbHits).toBeGreaterThan(1);
    const byNumeric = await engine.search(
      "11510",
      request({
        numericFilters: ["credits>=3"],
        filters: "language:中 AND credits >= 3",
      }),
    );
    expect(byNumeric.nbHits).toBeGreaterThan(0);
    const byTime = await engine.search(
      "11510",
      request({
        facetFilters: [["separate_times:M3"], ["separate_times:M4"]],
        hitsPerPage: 1000,
      }),
    );
    expect(byTime.hits.some((hit) => hit.objectID === "11510SYNTH000000")).toBe(
      true,
    );
    const trueExact = await engine.search(
      "11510",
      request({ filters: "times:M3M4" }),
    );
    expect(
      trueExact.hits.some((hit) => hit.objectID === "11510SYNTH000000"),
    ).toBe(false);
    expect(
      matchesRefinements(prepareSearchRecord(synthetic), {
        facetFilters: [["department:SYNTH"]],
      }),
    ).toBe(true);
    expect(prepareSearchRecord(synthetic).teacher_en).toEqual([]);
    expect(prepareSearchRecord(synthetic).for_class).toEqual([]);
  });

  test("hasSeats requires positive capacity and ignores separately reported reserves", async () => {
    const records = [10, 9, 8, 0, null].map((capacity, i) => ({
      ...fixture[0],
      raw_id: `11510SEATS${i}`,
      capacity,
      enrolled: i < 3 ? 9 : 0,
      reserve: 2,
    }));
    const { engine } = createEngine({ records });
    const result = await engine.search(
      "11510",
      request({
        facets: ["hasSeats"],
        facetFilters: [["semester:11510"], ["hasSeats:true"]],
      }),
    );
    expect(result.hits.map((hit) => hit.objectID)).toEqual(["11510SEATS0"]);
    expect(result.facets.hasSeats).toEqual({ true: 1 });
  });

  test("derives, counts, and filters audience tags", async () => {
    const audienceRecord = {
      ...fixture[0],
      raw_id: "11510AUDIENCE000000",
      note: "本課程不開放大學部修習",
      restrictions: "",
    };
    const prepared = prepareSearchRecord(audienceRecord);
    expect(prepared.audience).toEqual(["exclusion:undergraduate"]);

    const { engine } = createEngine({ records: [audienceRecord] });
    const result = await engine.search(
      "11510",
      request({
        query: "",
        facetFilters: [["audience:exclusion:undergraduate"]],
      }),
    );

    expect(result.nbHits).toBe(1);
    expect(result.hits[0]?.objectID).toBe("11510AUDIENCE000000");
    expect(result.facets.audience).toEqual({ "exclusion:undergraduate": 1 });
  });

  test("computes all requested facet counts and truncates maxValuesPerFacet", async () => {
    const { engine } = createEngine();
    const result = await engine.search(
      "11510",
      request({ query: "", maxValuesPerFacet: 1 }),
    );
    expect(Object.keys(result.facets)).toHaveLength(14);
    for (const values of Object.values(result.facets)) {
      expect(Object.keys(values).length).toBeLessThanOrEqual(1);
    }
    expect(result.facets.department).toBeDefined();
  });

  test("searches facet values using every other active refinement", async () => {
    const { engine } = createEngine();
    const result = await engine.searchForFacetValues("11510", {
      params: {
        facetName: "department",
        facetQuery: "e",
        maxFacetHits: 5,
        facetFilters: [["semester:11510"], ["language:英"]],
      },
    });
    expect(result.exhaustiveFacetsCount).toBe(true);
    expect(result.facetHits.length).toBeLessThanOrEqual(5);
    expect(
      result.facetHits.every((hit) =>
        hit.value.toLocaleLowerCase().includes("e"),
      ),
    ).toBe(true);
    expect(result.facetHits.every((hit) => hit.highlighted === hit.value)).toBe(
      true,
    );
  });
});

describe("chunk cache, conditional requests, and worker lifecycle", () => {
  test("fetches a semester course payload once while it remains loaded", async () => {
    const { engine, state } = createEngine();
    await engine.search("11510", request({ query: "CS" }));
    const firstRequestCount = state.calls.length;

    await engine.search("11510", request({ query: "微積分" }));

    expect(state.calls).toHaveLength(firstRequestCount);
    expect(
      state.calls.filter((call) => call.url.endsWith("/search/chunk/11510")),
    ).toHaveLength(1);
  });

  test("loads a cache miss, reuses a hash-matched 304 entry, and invalidates a stale hash", async () => {
    const { engine, cache, state } = createEngine();
    await engine.search("11510", request({ query: "CS" }));
    expect(
      state.calls.filter((call) => call.url.includes("/search/chunk/11510")),
    ).toHaveLength(1);
    expect(cache.entries()).toHaveLength(1);

    await engine.clear("11510");
    state.conditional304 = true;
    await engine.search("11510", request({ query: "CS" }));
    const conditional = state.calls.at(-1);
    expect(conditional?.init?.headers).toEqual({
      "If-None-Match": JSON.stringify("hash-a"),
    });

    await engine.clear("11510");
    state.hash = "hash-b";
    state.conditional304 = false;
    await engine.search("11510", request({ query: "CS" }));
    expect(cache.entries()).toHaveLength(1);
    expect(cache.entries()[0][0]).toBe(
      searchChunkCacheKey("11510", "hash-b", "1"),
    );
  });

  test("keeps the old cache when a replacement chunk fails", async () => {
    const { engine, cache, state } = createEngine();
    await engine.search("11510", request({ query: "CS" }));
    await engine.clear("11510");
    state.hash = "hash-b";
    state.chunkFailure = true;

    const result = await engine.search("11510", request({ query: "CS" }));

    expect(result.nbHits).toBeGreaterThan(0);
    expect(
      await cache.get(searchChunkCacheKey("11510", "hash-a", "1")),
    ).toBeDefined();
    expect(cache.entries().map(([key]) => key)).toEqual([
      searchChunkCacheKey("11510", "hash-a", "1"),
    ]);
    await engine.clear("11510");
  });

  test("serves the fresh chunk when its replacement is not persisted", async () => {
    const cache = new FailingReplacementCache();
    const { engine, state } = createEngine({}, cache);
    await engine.search("11510", request({ query: "CS" }));
    await engine.clear("11510");
    state.hash = "hash-b";
    state.records = state.records.map((record, index) =>
      index === 0 ? { ...record, name_en: "Fresh course" } : record,
    );
    cache.failChunkWrites = true;

    const result = await engine.search(
      "11510",
      request({ query: "Fresh course" }),
    );

    expect(result.hits[0]?.name_en).toBe("Fresh course");
    expect(
      await cache.get(searchChunkCacheKey("11510", "hash-a", "1")),
    ).toBeDefined();
    await expect(cache.getLatest("11510")).resolves.toMatchObject({
      contentHash: "hash-a",
    });
    await engine.clear("11510");
  });

  test("uses the cached chunk when the manifest is unavailable", async () => {
    const { engine, cache, state } = createEngine();
    await engine.search("11510", request({ query: "CS" }));
    await engine.clear("11510");
    state.manifestFailure = true;

    const result = await engine.search("11510", request({ query: "CS" }));

    expect(result.nbHits).toBeGreaterThan(0);
    expect(
      await cache.get(searchChunkCacheKey("11510", "hash-a", "1")),
    ).toBeDefined();
    await engine.clear("11510");
  });

  test("does not handle a semester omitted by a successful manifest", async () => {
    const { engine, state } = createEngine();
    const client = createLocalSearchClient({ engine });
    await engine.search("11510", request({ query: "CS" }));
    await engine.clear("11510");
    state.manifestMissing = true;
    state.calls.length = 0;

    const result = await client.trySearch([request({ query: "CS" })]);

    expect(result).toEqual({ handled: false });
    expect(
      state.calls.some((call) => call.url.endsWith("/search/chunk/11510")),
    ).toBe(false);
    await engine.clear("11510");
  });

  test("reports loading and ready states while the worker builds", async () => {
    const { engine } = createEngine();
    const states: string[] = [];
    engine.subscribe(() => states.push(engine.getStatus()));
    const pending = engine.search("11510", request({ query: "" }));
    expect(engine.getStatus()).toBe("loading");
    await pending;
    expect(engine.getStatus()).toBe("ready");
    expect(states).toEqual(expect.arrayContaining(["loading", "ready"]));
  });

  test.each([
    ["manifest request", "manifest", 10_000],
    ["course chunk request", "chunk", 15_000],
  ] as const)(
    "times out a hanging %s",
    async (_label, hangingRequest, timeoutMs) => {
      jest.useFakeTimers();
      try {
        const { engine, started, getSignal } =
          makeHangingEngine(hangingRequest);
        const pending = engine.search("11510", request({ query: "CS" }));

        await started;
        jest.advanceTimersByTime(timeoutMs);
        await expect(pending).rejects.toThrow("timed out");
        expect(getSignal()?.aborted).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    },
  );

  test("times out a hanging text chunk request", async () => {
    jest.useFakeTimers();
    try {
      const { engine, started, getSignal } = makeHangingEngine("text");
      await engine.search("11510", request({ query: "CS" }));
      const textPending = engine.waitForTextChunk("11510");

      jest.advanceTimersByTime(1);
      await started;
      jest.advanceTimersByTime(15_000);
      await textPending;
      expect(getSignal()?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test("allows a slow progressing streamed body to complete", async () => {
    jest.useFakeTimers();
    try {
      const response = makeStreamingResponse([
        { delay: 10, text: '{"ok":' },
        { delay: 19, text: "true}" },
      ]);

      const pending = fetchJsonWithIdleTimeout<{ ok: boolean }>(
        "https://api.example.test/stream",
        { firstByteMs: 15, idleMs: 20, absoluteMs: 180 },
        undefined,
        async () => response,
        "Streaming body",
      );
      await flushMicrotasks();
      jest.advanceTimersByTime(10);
      await flushMicrotasks();
      jest.advanceTimersByTime(19);
      await flushMicrotasks();

      await expect(pending).resolves.toMatchObject({ data: { ok: true } });
    } finally {
      jest.useRealTimers();
    }
  });

  test("aborts a streamed body after the idle limit", async () => {
    jest.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const response = makeStreamingResponse(['{"ok":'], 1);
      const pending = fetchJsonWithIdleTimeout(
        "https://api.example.test/stream",
        { firstByteMs: 15, idleMs: 20, absoluteMs: 180 },
        undefined,
        async (_input, init) => {
          signal = init?.signal;
          return response;
        },
        "Streaming body",
      );
      await flushMicrotasks();
      jest.advanceTimersByTime(20);
      await flushMicrotasks();

      await expect(pending).rejects.toThrow("Streaming body timed out");
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  test("propagates a caller abort through streamed body loading", async () => {
    const caller = new AbortController();
    let signal: AbortSignal | undefined;
    const response = makeStreamingResponse([], 0);
    const pending = fetchJsonWithIdleTimeout(
      "https://api.example.test/stream",
      { firstByteMs: 15_000, idleMs: 20_000, absoluteMs: 180_000 },
      { signal: caller.signal },
      async (_input, init) => {
        signal = init?.signal;
        return response;
      },
      "Streaming body",
    );
    await flushMicrotasks();
    const reason = new Error("caller stopped");
    caller.abort(reason);

    await expect(pending).rejects.toBe(reason);
    expect(signal?.aborted).toBe(true);
  });

  test("covers every period code present in the real fixture", () => {
    const periods = [
      "1",
      "2",
      "3",
      "4",
      "n",
      "5",
      "6",
      "7",
      "8",
      "9",
      "a",
      "b",
      "c",
      "d",
    ];
    for (const period of periods) {
      expect(
        fixture.some((row) =>
          (row.times as string[]).some((time) =>
            new RegExp(`[MTWRFSU]${period}`).test(time),
          ),
        ),
      ).toBe(true);
    }
    expect(
      fixture.some((row) => (row.times as string[]).includes("M3M4Mn")),
    ).toBe(true);
    expect(
      fixture.some((row) =>
        (row.times as string[]).some((time) => time.includes("U")),
      ),
    ).toBe(true);
    expect(fixture.some((row) => (row.times as string[]).length === 0)).toBe(
      true,
    );
    expect(
      fixture.some((row) =>
        (row.teacher_en as string[]).some((teacher) => !teacher),
      ),
    ).toBe(true);
  });
});

test("keeps local behavior fixtures strict in set and order", async () => {
  const { engine } = createEngine({ records: fullFixture });
  for (const localCase of LOCAL_SEARCH_CASES) {
    const result = await engine.search(
      "11510",
      request({
        ...localCase.params,
        query: localCase.query,
        hitsPerPage: localCase.ids.length,
      }),
    );
    expect(
      result.hits.map((hit) => hit.objectID),
      `${localCase.name}: local fixture order changed`,
    ).toEqual(localCase.ids);
  }
}, 30_000);

describe("local-first resilient client", () => {
  const fallbackResponse = {
    results: [
      {
        hits: [{ objectID: "fallback" }],
        nbHits: 1,
        page: 0,
        nbPages: 1,
        hitsPerPage: 20,
        processingTimeMS: 1,
        exhaustiveNbHits: true,
        query: "fallback",
        params: "",
        facets: {},
      },
    ],
  };

  const fallbackFetch = async (
    _input?: RequestInfo | URL,
    _init?: RequestInit,
  ) =>
    new Response(
      JSON.stringify({ success: true, data: fallbackResponse.results[0] }),
      { status: 200 },
    );

  test("slots local ahead of the API fallback and waits during a local build", async () => {
    const { state, cache } = createEngine();
    const client = createLocalSearchClient({
      cache,
      fetch: makeFetch(state),
      baseUrl: "https://api.example.test",
      defaultSemester: "11510",
      workerFactory: () => new FakeWorker(),
    });
    const result = await client.trySearch([request({ query: "CS" })]);
    expect(result.handled).toBe(true);
    expect(client.getStatus()).toBe("ready");
  });

  test("answers from the API fallback while a cold local build continues", async () => {
    let releaseManifest!: () => void;
    const manifestStarted = new Promise<void>((resolve) => {
      releaseManifest = resolve;
    });
    let fallbackCalls = 0;
    const { state, cache } = createEngine();
    const client = createResilientSearchClient({
      fallbackFetch: async (input, init) => {
        fallbackCalls += 1;
        return fallbackFetch(input, init);
      },
      localSearch: {
        cache,
        fetch: async (input, init) => {
          if (String(input).endsWith("/search/chunk/manifest")) {
            const response = makeFetch(state)(input, init);
            await manifestStarted;
            return response;
          }
          return makeFetch(state)(input, init);
        },
        baseUrl: "https://api.example.test",
        defaultSemester: "11510",
        workerFactory: () => new FakeWorker(),
      },
    });

    const result = await Promise.race([
      client.search([request({ query: "CS" })] as never),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("API fallback waited on local")),
          100,
        ),
      ),
    ]);
    expect(fallbackCalls).toBe(1);
    expect(
      (result as { results: Array<{ hits: Array<{ objectID: string }> }> })
        .results[0].hits[0]?.objectID,
    ).toBe("fallback");

    releaseManifest();
    for (
      let attempt = 0;
      attempt < 20 && client.getStatus() !== "local";
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(client.getStatus()).toBe("local");
  });

  test("warms one cold semester once without background local searches", async () => {
    let releaseManifest!: () => void;
    const manifestReady = new Promise<void>((resolve) => {
      releaseManifest = resolve;
    });
    let releaseFallback!: () => void;
    const fallbackReady = new Promise<void>((resolve) => {
      releaseFallback = resolve;
    });
    let manifestCalls = 0;
    let chunkCalls = 0;
    let fallbackCalls = 0;
    let worker: CountingWorker | undefined;
    const { state, cache } = createEngine();
    const client = createResilientSearchClient({
      fallbackFetch: async (input, init) => {
        fallbackCalls += 1;
        await fallbackReady;
        return fallbackFetch(input, init);
      },
      localSearch: {
        cache,
        fetch: async (input, init) => {
          const url = String(input);
          if (url.endsWith("/search/chunk/manifest")) {
            manifestCalls += 1;
            await manifestReady;
          } else if (url.endsWith("/search/chunk/11510")) {
            chunkCalls += 1;
          }
          return makeFetch(state)(input, init);
        },
        baseUrl: "https://api.example.test",
        defaultSemester: "11510",
        workerFactory: () => {
          worker = new CountingWorker();
          return worker;
        },
      },
    });
    const statuses: SearchBackend[] = [];
    const readySemesters: string[] = [];
    client.subscribe(() => statuses.push(client.getStatus()));
    client.subscribeLocalReady((semester) => readySemesters.push(semester));

    const searches = Array.from({ length: 5 }, (_, index) =>
      client.search([request({ query: `CS ${index}` })] as never),
    );
    await Promise.resolve();
    expect(manifestCalls).toBe(1);
    expect(fallbackCalls).toBe(5);
    expect(worker?.searchCalls ?? 0).toBe(0);

    releaseManifest();
    for (let attempt = 0; attempt < 20 && chunkCalls === 0; attempt += 1)
      await new Promise((resolve) => setTimeout(resolve, 0));
    expect(chunkCalls).toBe(1);
    expect(worker?.searchCalls ?? 0).toBe(0);

    releaseFallback();
    await Promise.all(searches);
    expect(readySemesters).toEqual(["11510"]);
    expect(statuses.filter((status) => status === "local")).toHaveLength(1);
    expect(worker?.searchCalls ?? 0).toBe(0);
  });

  test("uses ready local results without touching the API fallback", async () => {
    const { engine } = createEngine();
    await engine.search("11510", request({ query: "CS" }));
    let fallbackCalls = 0;
    const client = createResilientSearchClient({
      fallbackFetch: async () => {
        fallbackCalls += 1;
        throw new Error("API fallback unavailable");
      },
      localSearch: { engine, defaultSemester: "11510" },
    });

    const result = await client.search([request({ query: "CS" })] as never);
    expect(fallbackCalls).toBe(0);
    expect(
      (result as { results: Array<{ hits: unknown[] }> }).results[0]?.hits
        .length,
    ).toBeGreaterThan(0);
  });

  test("returns handled:false for multi-semester requests", async () => {
    const { state, cache } = createEngine();
    const client = createLocalSearchClient({
      cache,
      fetch: makeFetch(state),
      baseUrl: "https://api.example.test",
      defaultSemester: "11510",
      workerFactory: () => new FakeWorker(),
    });
    const result = await client.trySearch([
      request({ facetFilters: [["semester:11510"]] }),
      request({ facetFilters: [["semester:11420"]] }),
    ]);
    expect(result.handled).toBe(false);
  });

  test.each(["11420CS1355", "11420 CS 1355", "11420CS  135500"])(
    "handles a raw ID from another semester locally: %s",
    async (query) => {
      const { state, cache } = createEngine();
      const local = createLocalSearchClient({
        cache,
        fetch: makeFetch(state),
        baseUrl: "https://api.example.test",
        defaultSemester: "11510",
        workerFactory: () => new FakeWorker(),
      });
      const result = await local.trySearch([request({ query })]);
      expect(result.handled).toBe(true);
      if (!result.handled) return;
      expect(result.result.results[0]?.hits).toEqual([]);
    },
  );

  test("retries a failed chunk load later in the same session", async () => {
    let fetchCalls = 0;
    let shouldFail = true;
    const { state } = createEngine();
    const local = createLocalSearchClient({
      baseUrl: "https://api.example.test",
      cache: new MemorySearchChunkCache(),
      fetch: async (input, init) => {
        fetchCalls += 1;
        if (shouldFail) return new Response("broken", { status: 503 });
        return makeFetch(state)(input, init);
      },
      workerFactory: () => new FakeWorker(),
      defaultSemester: "11510",
    });

    await expect(local.trySearch([request({ query: "CS" })])).rejects.toThrow();
    expect(local.getStatus()).toBe("error");
    shouldFail = false;

    const result = await local.trySearch([request({ query: "CS" })]);
    expect(result.handled).toBe(true);
    expect(fetchCalls).toBeGreaterThan(1);
    expect(local.getStatus()).toBe("ready");
  });

  test("deduplicates concurrent chunk loads", async () => {
    const { state } = createEngine();
    let releaseManifest!: () => void;
    const manifestReady = new Promise<void>((resolve) => {
      releaseManifest = resolve;
    });
    let manifestCalls = 0;
    const engine = new LocalSearchEngine({
      baseUrl: "https://api.example.test",
      cache: new MemorySearchChunkCache(),
      defaultSemester: "11510",
      workerFactory: () => new FakeWorker(),
      fetch: async (input, init) => {
        if (String(input).endsWith("/search/chunk/manifest")) {
          manifestCalls += 1;
          await manifestReady;
        }
        return makeFetch(state)(input, init);
      },
    });

    const first = engine.search("11510", request({ query: "CS" }));
    const second = engine.search("11510", request({ query: "CS 1" }));
    await Promise.resolve();
    expect(manifestCalls).toBe(1);
    releaseManifest();
    await Promise.all([first, second]);
  });

  test("retries locally after disposing a failed worker", async () => {
    let fallbackCalls = 0;
    const { state, cache } = createEngine();
    let workerAttempts = 0;
    let failedWorker: TrackedFailingWorker | undefined;
    const client = createResilientSearchClient({
      fallbackFetch: async (input, init) => {
        fallbackCalls += 1;
        return fallbackFetch(input, init);
      },
      localSearch: {
        cache,
        fetch: makeFetch(state),
        baseUrl: "https://api.example.test",
        workerFactory: () => {
          workerAttempts += 1;
          if (workerAttempts === 1) {
            failedWorker = new TrackedFailingWorker();
            return failedWorker;
          }
          return new FakeWorker();
        },
        defaultSemester: "11510",
      },
    });
    const result = (await client.search([
      request({ query: "CS" }),
    ] as never)) as {
      results: Array<{ hits: Array<{ objectID: string }> }>;
    };
    expect(fallbackCalls).toBe(1);
    expect(result.results[0].hits[0].objectID).toBe("fallback");
    for (
      let attempt = 0;
      attempt < 20 && !failedWorker?.terminated;
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(failedWorker?.terminated).toBe(true);

    await client.retry();
    const recovered = await client.search([request({ query: "CS" })] as never);
    expect(
      (recovered as { results: Array<{ hits: unknown[] }> }).results[0]?.hits
        .length,
    ).toBeGreaterThan(0);
    expect(fallbackCalls).toBe(2);
    for (
      let attempt = 0;
      attempt < 20 && client.getStatus() !== "local";
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await client.search([request({ query: "CS" })] as never);
    expect(fallbackCalls).toBe(2);
  });

  test("evicts and terminates a worker after a fatal query error", async () => {
    const { state } = createEngine();
    let workerAttempts = 0;
    let firstWorker: FatalSearchWorker | undefined;
    const engine = new LocalSearchEngine({
      baseUrl: "https://api.example.test",
      cache: new MemorySearchChunkCache(),
      defaultSemester: "11510",
      fetch: makeFetch(state),
      workerFactory: () => {
        workerAttempts += 1;
        if (workerAttempts === 1) {
          firstWorker = new FatalSearchWorker();
          return firstWorker;
        }
        return new FakeWorker();
      },
    });

    await expect(
      engine.search("11510", request({ query: "CS" })),
    ).rejects.toThrow("synthetic worker query failure");
    expect(firstWorker?.terminateCount).toBe(1);

    const recovered = await engine.search("11510", request({ query: "CS" }));
    expect(recovered.nbHits).toBeGreaterThan(0);
    expect(workerAttempts).toBe(2);
    expect(firstWorker?.terminateCount).toBe(1);
  });

  test("ignores a text response from before clear", async () => {
    const { state } = createEngine();
    const textResponses: Array<(response: Response) => void> = [];
    const rawId = String(fixture[0]?.raw_id);
    const textResponse = (brief: string) =>
      new Response(
        JSON.stringify({
          data: {
            schemaVersion: 1,
            semester: "11510",
            texts: { [rawId]: { brief, keywords: [brief] } },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    const engine = new LocalSearchEngine({
      baseUrl: "https://api.example.test",
      cache: new MemorySearchChunkCache(),
      defaultSemester: "11510",
      fetch: async (input, init) => {
        if (String(input).endsWith("/search/chunk/11510/text")) {
          return new Promise<Response>((resolve) =>
            textResponses.push(resolve),
          );
        }
        return makeFetch(state)(input, init);
      },
      workerFactory: () => new FakeWorker(),
    });

    await engine.search("11510", request({ query: "CS" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(textResponses).toHaveLength(1);

    await engine.clear("11510");
    await engine.search("11510", request({ query: "CS" }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(textResponses).toHaveLength(2);

    textResponses[1]!(textResponse("new"));
    await engine.waitForTextChunk("11510");
    expect(engine.getText(rawId)?.brief).toBe("new");

    textResponses[0]!(textResponse("old"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(engine.getText(rawId)?.brief).toBe("new");
  });

  test("falls through to the API fallback after a local timeout", async () => {
    jest.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      let resolveStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        resolveStarted = resolve;
      });
      let fallbackCalls = 0;
      const client = createResilientSearchClient({
        fallbackFetch: async (input, init) => {
          fallbackCalls += 1;
          return fallbackFetch(input, init);
        },
        localSearch: {
          baseUrl: "https://api.example.test",
          defaultSemester: "11510",
          workerFactory: () => new FakeWorker(),
          fetch: async (_input, init) => {
            signal = init?.signal;
            resolveStarted();
            return new Promise<Response>(() => {});
          },
        },
      });
      const pending = client.search([request({ query: "CS" })] as never);

      await started;
      jest.advanceTimersByTime(10_000);
      const result = (await pending) as {
        results: Array<{ hits: Array<{ objectID: string }> }>;
      };

      expect(signal?.aborted).toBe(true);
      expect(fallbackCalls).toBe(1);
      expect(result.results[0].hits[0].objectID).toBe("fallback");
    } finally {
      jest.useRealTimers();
    }
  });

  test("keeps a local hpp=0 response local with counts and no hits", async () => {
    const { state, cache } = createEngine();
    const client = createLocalSearchClient({
      cache,
      fetch: makeFetch(state),
      baseUrl: "https://api.example.test",
      defaultSemester: "11510",
      workerFactory: () => new FakeWorker(),
    });
    const result = await client.trySearch([
      request({ query: "", hitsPerPage: 0 }),
    ]);
    if (!result.handled) throw new Error("local result was not handled");
    expect(result.result.results[0].hitsPerPage).toBe(0);
    expect(result.result.results[0].hits).toEqual([]);
    expect(result.result.results[0].nbHits).toBe(fixture.length);
  });

  test("uses the API fallback only when local search is disabled", async () => {
    let fallbackCalls = 0;
    const client = createResilientSearchClient({
      localSearch: false,
      fallbackFetch: async (input, init) => {
        fallbackCalls += 1;
        expect(String(input)).toContain("/search/fallback");
        return fallbackFetch(input, init);
      },
    });

    const result = await client.search([request({ query: "CS" })] as never);
    expect(fallbackCalls).toBe(1);
    expect(
      (result as { results: Array<{ hits: Array<{ objectID: string }> }> })
        .results[0]?.hits[0]?.objectID,
    ).toBe("fallback");
    expect(client.getStatus()).toBe("fallback");
    expect(client.hasError()).toBe(false);
  });

  test("surfaces API fallback failures as an error", async () => {
    const client = createResilientSearchClient({
      localSearch: false,
      fallbackFetch: async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: { message: "fallback unavailable" },
          }),
          { status: 503 },
        ),
    });
    let notifications = 0;
    client.subscribe(() => {
      notifications += 1;
    });

    await expect(
      client.search([request({ query: "CS" })] as never),
    ).rejects.toThrow("fallback unavailable");
    expect(client.getStatus()).toBe("fallback");
    expect(client.hasError()).toBe(true);
    expect(notifications).toBeGreaterThan(0);
  });
});

describe("course text entity cleanup and ghost-department ranking", () => {
  test("decodes &#160; and HTML entities in prepareSearchRecord and indexes clean tokens", () => {
    const record = prepareSearchRecord({
      raw_id: "11510SOC 101000",
      semester: "11510",
      department: "SOC",
      course: "1010",
      class: "00",
      name_zh: "社會學&#160;導論",
      name_en: "Introduction&#160;to&#160;Sociology &amp; Society",
      teacher_zh: ["林&#160;老師"],
      teacher_en: ["Lin,&nbsp;Teacher"],
      venues: ["人社院&#160;C310"],
      times: ["M3M4"],
      credits: 3,
      language: "中",
      restrictions: "限大學部&#160;2年級",
      note: "R&amp;D&#160;note",
    });

    expect(record.name_zh).toBe("社會學 導論");
    expect(record.name_en).toBe("Introduction to Sociology & Society");
    expect(record.teacher_zh).toEqual(["林 老師"]);
    expect(record.teacher_en).toEqual(["Lin, Teacher"]);
    expect(record.venues).toEqual(["人社院 C310"]);
    expect(record.restrictions).toBe("限大學部 2年級");
    expect(record.note).toBe("R&D note");
    expect(matchesLocalQuery(record, "Introduction to Sociology")).toBe(true);
  });

  test("demotes ghost departments (XA, XZ, X, YZ) below regular courses unless explicitly queried", () => {
    const course = (department: string, name_zh: string, name_en: string) =>
      prepareSearchRecord({
        raw_id: `11510${department.padEnd(4)}101000`,
        semester: "11510",
        department,
        course: "1010",
        class: "00",
        name_zh,
        name_en,
      });
    const records = [
      course("XA", "微積分", "Calculus"),
      course("XZ", "微積分", "Calculus"),
      course("MATH", "微積分一", "Calculus I"),
      course("ZY", "微積分服務學習", "Calculus Service Learning"),
    ];
    const ids = [0, 1, 2, 3];

    expect(
      rankLocalIds(records, ids, "微積分").map((id) => records[id]!.department),
    ).toEqual(["MATH", "ZY", "XA", "XZ"]);
    expect(
      rankLocalIds(records, ids, "").map((id) => records[id]!.department),
    ).toEqual(["MATH", "ZY", "XA", "XZ"]);
    expect(
      rankLocalIds(records, ids, "XA 1010").map(
        (id) => records[id]!.department,
      ),
    ).toEqual(["XA", "MATH", "XZ", "ZY"]);
  });
});
