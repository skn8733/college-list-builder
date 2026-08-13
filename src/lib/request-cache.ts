import { createHash } from "crypto";

import type { ScorecardSource } from "@/features/college-search/types";

/** How long a cached generate-list result stays eligible to be served instead
 * of re-running LLM extraction and a Scorecard fetch. */
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Bump this whenever a change would make an already-cached result wrong or
 * outdated in a way the TTL alone won't catch — e.g. a ranking/tier
 * classification change, a new or changed extraction field, a Scorecard
 * query or filter change, or a rationale-wording change you want reflected
 * immediately. Every cached document stores the version it was written
 * under; on the next lookup, a mismatch is treated exactly like a stale
 * (TTL-expired) entry — it's ignored and gets naturally overwritten by the
 * next fresh generation for that prompt. No manual cache-clearing needed
 * before shipping a logic change.
 *
 * Not needed for changes that don't affect what's stored or how it's
 * computed (UI-only tweaks, styling, docs).
 */
export const CACHE_SCHEMA_VERSION = 1;

export function isCacheVersionCurrent(cacheSchemaVersion: number | undefined): boolean {
  return cacheSchemaVersion === CACHE_SCHEMA_VERSION;
}

/**
 * Decides whether a generate-list result is safe to persist/cache. A "mock"
 * result reflects a transient failure (missing key, network error, timeout —
 * see fetchColleges in scorecard.ts) that may already be resolved by the next
 * request; caching it would keep serving synthetic schools for this prompt's
 * full TTL even after the real API starts working again. "api" (real data)
 * and "empty" (a genuine, successful zero-match response) are both safe to
 * cache — neither can go stale in a way that matters before the TTL expires.
 */
export function shouldCacheResult(scorecardSource: ScorecardSource): boolean {
  return scorecardSource !== "mock";
}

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
