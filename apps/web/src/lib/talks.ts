import { useLocalStorage } from "usehooks-ts";
import { useSettings } from "@/hooks/contexts/settings";
import {
  ANNOUNCEMENT_FOLLOWS_KEY,
  getEffectiveFollowIds,
  isValidFollowIds,
  useAnnouncements,
} from "./announcements";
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
  const { language } = useSettings();
  const feed = useAnnouncements();
  const sources = feed.data?.sources ?? [];
  const [stored] = useLocalStorage<unknown>(ANNOUNCEMENT_FOLLOWS_KEY, null);
  const [selected, select] = useLocalStorage("talk_department", "");
  const [goal, setGoal] = useLocalStorage("talk_goal", 0);
  const followed = isValidFollowIds(stored)
    ? getEffectiveFollowIds(stored, sources, language)
    : [];
  const byId = new Map(sources.map((s) => [s.id, s.department]));
  const departments = [...new Set(byId.values())];
  const department =
    selected || followed.map((id) => byId.get(id)).find(Boolean) || "";
  return { department, departments, selected, select, goal, setGoal, feed };
}
export async function fetchTalks(
  department: string,
  from: string,
  signal: AbortSignal,
): Promise<Talk[]> {
  const params = new URLSearchParams({ department, from });
  const response = await fetch(
    import.meta.env.VITE_COURSEWEB_API_URL + "/announcements/talks?" + params,
    { signal },
  );
  if (!response.ok) throw new Error("Talks unavailable");
  return response.json();
}
