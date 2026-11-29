import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SyllabusPdfLoadError from "./SyllabusPdfLoadError";

describe("SyllabusPdfLoadError", () => {
  test("uses the course page error state without exposing the PDF error", () => {
    const markup = renderToStaticMarkup(
      createElement(SyllabusPdfLoadError, {
        title: "Failed to load PDF",
        retryLabel: "Try again",
        onRetry: () => {},
      }),
    );

    expect(markup).toContain("Failed to load PDF");
    expect(markup).toContain("Try again");
    expect(markup).not.toContain("NoSuchKey");
  });
});
