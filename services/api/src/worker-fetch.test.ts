import { expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";

// Cloudflare Workers throw on fetch redirect: "error"; Bun accepts it, so the
// other tests cannot notice. It broke every external calendar once.
test("no fetch uses a redirect mode Workers reject", async () => {
  const offenders: string[] = [];
  for await (const file of new Glob("**/*.{ts,tsx}").scan(import.meta.dir)) {
    if (file.startsWith("generated/") || /\.test\.tsx?$/.test(file)) continue;
    const source = await Bun.file(join(import.meta.dir, file)).text();
    if (/redirect:\s*["']error["']/.test(source.replace(/\/\/.*$/gm, "")))
      offenders.push(file);
  }
  expect(offenders).toEqual([]);
});
