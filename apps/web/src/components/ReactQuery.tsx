import {
  QueryClient,
  defaultShouldDehydrateQuery,
  type Query,
  useQueryClient,
} from "@tanstack/react-query";
import {
  PersistQueryClientProvider,
  persistQueryClientSave,
  type Persister,
} from "@tanstack/react-query-persist-client";
import { useEffect, type PropsWithChildren } from "react";
import { createIDBPersister } from "@/lib/idb_persister";
import { subscribeSemesters } from "@courseweb/shared";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: "offlineFirst",
      gcTime: 1000 * 60 * 60 * 24, // 24 hours
    },
  },
});

const SemesterDataRevalidator = () => {
  const client = useQueryClient();
  useEffect(
    () =>
      subscribeSemesters(() => {
        void client.invalidateQueries({ queryKey: ["courses"] });
        void client.invalidateQueries({
          queryKey: ["course-selection-periods"],
        });
      }),
    [client],
  );
  return null;
};

// Failed background refreshes retain the last successful feed. Never include
// pending queries, whose promises cannot be cloned into IndexedDB.
export const shouldPersistQuery = (query: Query) =>
  (defaultShouldDehydrateQuery(query) ||
    (query.queryKey[0] === "external-calendar" &&
      query.state.status === "error" &&
      query.state.data !== undefined)) &&
  // Google events stay in memory only: they must not outlive a sign-out on a
  // shared computer.
  query.queryKey[0] !== "google-calendar" &&
  query.queryKey[0] !== "issues" &&
  query.queryKey[0] !== "issue-report";

type ReactQueryProps = PropsWithChildren<{ persister?: Persister }>;

const ReactQuery = ({
  children,
  persister = createIDBPersister("nthumods_queries"),
}: ReactQueryProps) => {
  const persistOptions = {
    maxAge: 7 * 86400000,
    persister: {
      ...persister,
      restoreClient: async () => {
        const snapshot = await persister.restoreClient();
        // Preserve the default 24-hour snapshot cutoff for other queries.
        if (!snapshot || Date.now() - snapshot.timestamp <= 86400000)
          return snapshot;
        return {
          ...snapshot,
          clientState: {
            mutations: [],
            queries: snapshot.clientState.queries.filter(
              (query) => query.queryKey[0] === "external-calendar",
            ),
          },
        };
      },
    },
    dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery },
  };
  const handleRestore = async () => {
    queryClient.removeQueries({ queryKey: ["issues"] });
    queryClient.removeQueries({ queryKey: ["issue-report"] });
    await persistQueryClientSave({ queryClient, ...persistOptions });
  };

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={persistOptions}
      onSuccess={handleRestore}
    >
      <SemesterDataRevalidator />
      {children}
    </PersistQueryClientProvider>
  );
};

export default ReactQuery;
