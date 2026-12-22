import {
  isValidFollowIds,
  type AnnouncementSource,
} from "./announcements-core";

export const MAX_TALK_DEPARTMENTS = 10;

export function talkDepartments(
  sources: Pick<AnnouncementSource, "id" | "department">[],
  saved: unknown,
  follows: unknown,
  profile?: string,
) {
  const byId = new Map(sources.map((s) => [s.id, s.department]));
  const available = new Set(byId.values());
  const followed = isValidFollowIds(follows)
    ? follows.flatMap((id) => {
        const name = byId.get(id);
        return name ? [name] : [];
      })
    : [];
  const own =
    profile &&
    [...available].find((name) => name === profile || name.endsWith(profile));
  const names = isValidFollowIds(saved)
    ? saved
    : followed.length
      ? followed
      : own
        ? [own]
        : [];
  return {
    departments: [...available],
    selected: [...new Set(names.filter((name) => available.has(name)))].slice(
      0,
      MAX_TALK_DEPARTMENTS,
    ),
  };
}
