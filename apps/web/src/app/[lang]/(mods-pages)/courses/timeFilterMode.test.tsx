import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, mock, test } from "bun:test";
import { InstantSearch } from "react-instantsearch";
import { installTestDom } from "@/testDom";
import zh from "@/dictionaries/zh.json";

mock.module("@/dictionaries/useDictionary", () => ({
  default: () => zh,
}));

const { useCourseFilterCounts } = await import("./Filters");
const { default: TimeSelectionFilter } = await import("./TimeSelectionFilter");
const { TimeFilterModeProvider, useTimeFilterMode } = await import(
  "./timeFilterMode"
);
type TimeFilterMode = "includes" | "exact";

type SearchRequest = { params?: { facetFilters?: unknown } };

let root: Root | undefined;
let restoreDom: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  restoreDom?.();
  restoreDom = undefined;
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 50));

/**
 * Mirrors FilterBar: the chip counter is always mounted, while the time
 * filter only exists while its popover is open.
 */
const renderFilterBar = async (initialMode: TimeFilterMode) => {
  const installed = installTestDom("/en/courses");
  restoreDom = installed.restore;
  // One batch per search; its first request is the main hits query.
  const batches: SearchRequest[][] = [];
  const searchClient = {
    search: async (batch: SearchRequest[]) => {
      batches.push(batch);
      return {
        results: batch.map(() => ({
          hits: [],
          nbHits: 0,
          page: 0,
          nbPages: 0,
          hitsPerPage: 20,
          facets: {},
          processingTimeMS: 1,
          query: "",
          params: "",
          exhaustiveNbHits: true,
        })),
      };
    },
  };

  let setPopoverOpen: (open: boolean) => void = () => undefined;
  let modeInPopover: TimeFilterMode | undefined;

  const ModeProbe = () => {
    modeInPopover = useTimeFilterMode().mode;
    return null;
  };

  const Bar = () => {
    const [mode, setMode] = useState<TimeFilterMode>(initialMode);
    const [popoverOpen, setOpen] = useState(true);
    setPopoverOpen = setOpen;
    useCourseFilterCounts(mode);
    return createElement(TimeFilterModeProvider, {
      mode,
      setMode,
      children: popoverOpen
        ? createElement(
            "div",
            null,
            createElement(TimeSelectionFilter, {
              attribute: "separate_times",
            }),
            createElement(ModeProbe),
          )
        : null,
    });
  };

  const container = installed.dom.window.document.createElement("div");
  installed.dom.window.document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      createElement(
        InstantSearch,
        {
          searchClient: searchClient as never,
          indexName: "nthu_courses",
          initialUiState: {
            nthu_courses: {
              refinementList: { separate_times: ["M1", "M2"] },
            },
          },
          future: { preserveSharedStateOnUnmount: true },
        },
        createElement(Bar),
      ),
    );
    await flush();
  });

  return {
    lastTimeFilters: () =>
      (batches.at(-1)?.[0]?.params?.facetFilters ?? []) as unknown[],
    togglePopover: async (open: boolean) => {
      await act(async () => {
        setPopoverOpen(open);
        await flush();
      });
    },
    modeInPopover: () => modeInPopover,
  };
};

describe("time filter mode", () => {
  test("exact mode requires every slot even with the chip counter mounted", async () => {
    const bar = await renderFilterBar("exact");

    // AND: one entry per slot. OR would nest them in a single array.
    expect(bar.lastTimeFilters()).toEqual([
      "separate_times:M1",
      "separate_times:M2",
    ]);
  });

  test("includes mode matches any slot", async () => {
    const bar = await renderFilterBar("includes");

    expect(bar.lastTimeFilters()).toEqual([
      ["separate_times:M1", "separate_times:M2"],
    ]);
  });

  test("closing and reopening the popover keeps exact mode", async () => {
    const bar = await renderFilterBar("exact");

    await bar.togglePopover(false);
    expect(bar.lastTimeFilters()).toEqual([
      "separate_times:M1",
      "separate_times:M2",
    ]);

    await bar.togglePopover(true);
    expect(bar.modeInPopover()).toBe("exact");
  });
});
