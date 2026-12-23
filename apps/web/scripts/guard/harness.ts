import { chromium } from "playwright-core";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { createServer } from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const DIST_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "dist",
);

/** Serves the built app, falling back to index.html for client routes. */
export const staticServer = async () => {
  const indexPath = join(DIST_DIR, "index.html");
  try {
    await readFile(indexPath);
  } catch {
    throw new Error(
      `Missing built app at ${join(DIST_DIR, "index.html")}; run bun run build first.`,
    );
  }

  // Requests can only name files that were in the build.
  const files = new Map(
    (await readdir(DIST_DIR, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return ["/" + relative(DIST_DIR, path).split(sep).join("/"), path];
      }),
  );

  const contentTypeFor = (filePath: string) => {
    switch (extname(filePath).toLowerCase()) {
      case ".css":
        return "text/css";
      case ".html":
        return "text/html";
      case ".js":
        return "text/javascript";
      case ".json":
        return "application/json";
      case ".map":
        return "application/json";
      case ".svg":
        return "image/svg+xml";
      case ".png":
        return "image/png";
      case ".jpg":
      case ".jpeg":
        return "image/jpeg";
      case ".webp":
        return "image/webp";
      case ".woff":
        return "font/woff";
      case ".woff2":
        return "font/woff2";
      default:
        return "application/octet-stream";
    }
  };

  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://127.0.0.1");
    const candidatePath = files.get(decodeURIComponent(pathname)) ?? indexPath;
    try {
      response.writeHead(200, {
        "Content-Type": contentTypeFor(candidatePath),
      });
      response.end(await readFile(candidatePath));
    } catch {
      response.writeHead(404);
      response.end("Not found");
    }
  });
  await new Promise<void>((resolveServer) =>
    server.listen(0, "127.0.0.1", resolveServer),
  );
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Static server did not bind a port");
  return {
    url: new URL(`http://127.0.0.1:${address.port}`),
    stop: () => server.close(),
  };
};

/** Chrome on CI; set PLAYWRIGHT_CHROMIUM_PATH to use another build. */
export const launchBrowser = async () => {
  const launchOptions = process.env.PLAYWRIGHT_CHROMIUM_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH, headless: true }
    : { channel: "chrome" as const, headless: true };

  const browser = await chromium.launch(launchOptions);
  return {
    browser,
    close: async () => {
      await browser.close();
    },
  };
};
