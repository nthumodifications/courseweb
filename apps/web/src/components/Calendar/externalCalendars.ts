export type Subscription = {
  id: string;
  name: string;
  url: string;
  color: string;
  hidden: boolean;
};

export function normalizeLink(input: string) {
  try {
    const link = new URL(input.trim().replace(/^webcal:\/\//i, "https://"));
    if (
      link.protocol !== "https:" ||
      link.port ||
      link.username ||
      link.password ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]*$/.test(link.hostname) ||
      /\.(localhost|local|internal|lan|home|onion)$/.test(link.hostname)
    )
      return "";
    link.hash = "";
    return link.href;
  } catch {
    return "";
  }
}

export function normalizeSubscriptions(value: unknown): Subscription[] {
  const result: Subscription[] = [];
  if (Array.isArray(value))
    for (const entry of value) {
      if (
        !entry ||
        typeof entry.id !== "string" ||
        !entry.id ||
        typeof entry.name !== "string" ||
        !entry.name.trim() ||
        typeof entry.color !== "string" ||
        !/^#[\da-f]{6}$/i.test(entry.color) ||
        typeof entry.url !== "string"
      )
        continue;
      const url = normalizeLink(entry.url);
      if (
        url &&
        !result.some((item) => item.id === entry.id || item.url === url)
      )
        result.push({
          id: entry.id,
          name: entry.name.trim(),
          url,
          color: entry.color,
          hidden: entry.hidden === true,
        });
    }
  return result;
}
