import { createHash } from "crypto";

/** How long a cached generate-list result stays eligible to be served instead
 * of re-running LLM extraction and a Scorecard fetch. */
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Produces a stable content hash for a set of student notes so identical (or
 * whitespace/case-only-different) submissions — e.g. a reviewer double-clicking
 * "Generate" or reusing the same quick-start template — map to the same cache
 * key instead of re-running the LLM and Scorecard calls.
 */
export function hashRequest(rawNotes: string): string {
  const normalized = rawNotes.trim().replace(/\s+/g, " ").toLowerCase();
  return createHash("sha256").update(normalized).digest("hex");
}

export function isCacheFresh(createdAt: Date, ttlMs: number = CACHE_TTL_MS): boolean {
  return Date.now() - createdAt.getTime() < ttlMs;
}
