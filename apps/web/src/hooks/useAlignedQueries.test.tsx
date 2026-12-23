import { afterEach, expect, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { installTestDom } from "@/testDom";
import useAlignedQueries from "./useAlignedQueries";

let active: ReturnType<typeof installTestDom> | undefined;
let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  active?.restore();
  root = active = undefined;
});

test("every render has one matching result per query, and an unchanged list keeps its identity", async () => {
  active = installTestDom("/zh/calendar");
  const client = new QueryClient();
  const seen: { ids: string[]; data: unknown[]; results: unknown }[] = [];
  function Probe({ ids }: { ids: string[] }) {
    const results = useAlignedQueries<string>(
      ids.map((id) => ({
        queryKey: [id],
        queryFn: () => id,
        staleTime: Infinity,
      })),
      ids,
    );
    seen.push({ ids, data: results.map((r) => r.data), results });
    return null;
  }
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const render = (ids: string[]) =>
    act(async () => {
      root!.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Probe, { ids }),
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 5));
    });

  await render([]);
  await render(["a"]);
  await render(["a", "b"]);
  await render(["b"]);
  const settled = ["b"];
  await render(settled);
  const before = seen.at(-1)!.results;
  await render(settled);

  for (const { ids, data } of seen) {
    expect(data).toHaveLength(ids.length);
    data.forEach((value, i) =>
      expect([undefined, ids[i]]).toContain(value as string),
    );
  }
  expect(seen.at(-1)!.data).toEqual(["b"]);
  expect(seen.at(-1)!.results).toBe(before);
});
