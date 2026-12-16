import { describe, expect, it } from "bun:test";
import { createLocalSearchClient, type LocalSearchEngine } from "./client";

// The semester menu adds a query without the semester filter (to count the
// menu's values). It must follow the filtered query's semester; otherwise any
// semester other than the default never reached the local index.
const fakeEngine = () => {
  const prefetched: string[] = [];
  const engine = {
    getDefaultSemester: () => "11510",
    isReady: (semester: string) => semester === "11520",
    prefetch: async (semester: string) => {
      prefetched.push(semester);
    },
    search: async (semester: string) => ({ semester }),
    clear: async () => {},
  } as unknown as LocalSearchEngine;
  return { engine, prefetched };
};

const resultsQuery = (semester: string) => ({
  params: { query: "", facetFilters: [[`semester:${semester}`]] },
});
const menuQuery = {
  params: { query: "", hitsPerPage: 1, facets: ["semester"] },
};

describe("local search client semester", () => {
  it("uses the filtered semester for the semester menu's unfiltered query", async () => {
    const { engine, prefetched } = fakeEngine();
    const client = createLocalSearchClient({
      engine,
      defaultSemester: "11510",
    });
    const requests = [resultsQuery("11520"), menuQuery];

    expect(client.getSemesterFor(requests)).toBe("11520");
    expect(client.isReadyFor(requests)).toBe(true);
    await client.warmUpFor(requests);
    expect(prefetched).toEqual(["11520"]);
    const attempt = await client.trySearch(requests);
    expect(attempt).toEqual({
      handled: true,
      result: { results: [{ semester: "11520" }, { semester: "11520" }] },
    } as never);
  });

  it("falls back to the default semester only when no query names one", () => {
    const { engine } = fakeEngine();
    const client = createLocalSearchClient({
      engine,
      defaultSemester: "11510",
    });
    expect(client.getSemesterFor([menuQuery])).toBe("11510");
  });

  it("refuses queries that name different semesters", () => {
    const { engine } = fakeEngine();
    const client = createLocalSearchClient({
      engine,
      defaultSemester: "11510",
    });
    expect(
      client.getSemesterFor([resultsQuery("11510"), resultsQuery("11520")]),
    ).toBeUndefined();
  });
});
