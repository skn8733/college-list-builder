import { describe, expect, it } from "vitest";

import { hashRequest, isCacheFresh } from "@/lib/request-cache";

describe("hashRequest", () => {
  it("produces the same hash for identical notes", () => {
    const notes = "Jane Doe has a 3.9 GPA and a 1480 SAT score.";
    expect(hashRequest(notes)).toBe(hashRequest(notes));
  });

  it("treats whitespace-only and casing differences as the same request", () => {
    const a = "Jane Doe has a 3.9 GPA  and a 1480 SAT score.";
    const b = "  jane doe has a 3.9 gpa and a 1480 sat score.  ";
    expect(hashRequest(a)).toBe(hashRequest(b));
  });

  it("produces different hashes for meaningfully different notes", () => {
    expect(hashRequest("Jane Doe has a 3.9 GPA.")).not.toBe(hashRequest("John Smith has a 3.5 GPA."));
  });
});

describe("isCacheFresh", () => {
  it("is fresh when created well within the TTL window", () => {
    const createdAt = new Date(Date.now() - 1000);
    expect(isCacheFresh(createdAt, 60_000)).toBe(true);
  });

  it("is stale once the TTL window has elapsed", () => {
    const createdAt = new Date(Date.now() - 120_000);
    expect(isCacheFresh(createdAt, 60_000)).toBe(false);
  });
});
