import { describe, expect, test } from "bun:test";
import { app } from "./index";

describe("API CORS", () => {
  test("exposes ETag so the search text tier can version its cache", async () => {
    const response = await app.request("/", {
      headers: { Origin: "https://nthumods.com" },
    });

    expect(
      response.headers.get("access-control-expose-headers")?.toLowerCase(),
    ).toContain("etag");
  });

  test("lets course search revalidate its saved data", async () => {
    const response = await app.request("/search/chunk/11510", {
      method: "OPTIONS",
      headers: {
        Origin: "https://nthumods.com",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "if-none-match",
      },
    });
    expect(
      response.headers.get("access-control-allow-headers")?.toLowerCase(),
    ).toContain("if-none-match");
  });
});
