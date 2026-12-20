import { describe, expect, test } from "bun:test";
import { buildSyllabusPdfUrl } from "./syllabusPdfUrl";

describe("buildSyllabusPdfUrl", () => {
  test("encodes a course ID with a space as one storage path segment", () => {
    expect(
      buildSyllabusPdfUrl("https://supabase.example.test", "11510AES 611100"),
    ).toBe(
      "https://supabase.example.test/storage/v1/object/public/syllabus/11510AES%20611100.pdf",
    );
  });
});
