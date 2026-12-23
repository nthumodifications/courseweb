import { useCallback } from "react";
import { useQueries } from "@tanstack/react-query";
import type { UseQueryOptions, UseQueryResult } from "@tanstack/react-query";

/**
 * useQueries whose result array keeps its identity until a result changes, so
 * it is safe as a memo dependency, and always has one result per query.
 *
 * React Query caches what `combine` returned until its observers update, which
 * happens after the render that changed the queries. With a constant `combine`
 * that render gets the previous array, one entry short after an addition.
 * A new `combine` for each new `source` makes it recompute straight away.
 */
export default function useAlignedQueries<T>(
  queries: UseQueryOptions<T>[],
  source: unknown,
): UseQueryResult<T>[] {
  const combine = useCallback(
    (results: UseQueryResult<T>[]) => results,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source],
  );
  return useQueries({ queries, combine });
}
