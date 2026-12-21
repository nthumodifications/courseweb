import { useLocalStorage } from "usehooks-ts";
import useSyncedStorage from "@/hooks/useSyncedStorage";
import { talkDepartments } from "./talk-departments";
import { ANNOUNCEMENT_FOLLOWS_KEY, useAnnouncements } from "./announcements";
export type Talk = {
  title: string;
  link: string;
  posted: string;
  department: string;
  date: string;
  start?: string;
  end?: string;
  speaker?: string;
  location?: string;
};
export function useTalkSettings() {
  const feed = useAnnouncements();
  const sources = feed.data?.sources ?? [];
  const [stored] = useLocalStorage<unknown>(ANNOUNCEMENT_FOLLOWS_KEY, null);
  const [saved, select] = useSyncedStorage<string[] | null>(
    "talk_departments",
    null,
  );
  const [profile] = useLocalStorage<{ department?: string }>(
    "ai_user_preferences",
    {},
  );
  const [goal, setGoal] = useLocalStorage("talk_goal", 0);
  return {
    ...talkDepartments(sources, saved, stored, profile?.department),
    select,
    goal,
    setGoal,
    feed,
  };
}
export async function fetchTalks(
  departments: string[],
  from: string,
  signal: AbortSignal,
): Promise<Talk[]> {
  const params = new URLSearchParams({
    departments: departments.join(","),
    from,
  });
  const response = await fetch(
    import.meta.env.VITE_COURSEWEB_API_URL + "/announcements/talks?" + params,
    { signal },
  );
  if (!response.ok) throw new Error("Talks unavailable");
  return response.json();
}
