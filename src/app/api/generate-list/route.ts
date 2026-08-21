import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";

import { extractStudentProfile } from "@/lib/llm";
import { getEnv } from "@/lib/env";
import { checkRateLimit } from "@/lib/rate-limit";
import { isMongoConfigured, findFreshCachedResult, upsertCachedResult } from "@/lib/mongodb";
import { hashRequest, shouldCacheResult, CACHE_TTL_MS } from "@/lib/request-cache";
import { fetchColleges, resolveQueryStates } from "@/features/college-search/services/scorecard";
import { rankColleges } from "@/features/college-search/services/ranker";

export const runtime = "nodejs";
export const maxDuration = 10;

const RAW_NOTES_MAX_LENGTH = 12_000;
const CACHE_LOOKUP_TIMEOUT_MS = 1_200;
const STEP_TIMEOUT_FLOOR_MS = 750;

const requestSchema = z.object({
  rawNotes: z
    .string()
    .min(1, "Student notes are required")
    .max(RAW_NOTES_MAX_LENGTH, `Student notes must be ${RAW_NOTES_MAX_LENGTH} characters or fewer`),
  counselorName: z.string().optional(),
});

function resolveClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

function buildRateLimitHeaders(limit: number, remaining: number, resetAt: number): HeadersInit {
  return {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(remaining),
    "X-RateLimit-Reset": String(Math.floor(resetAt / 1000)),
  };
}

async function findCachedWithBudget(requestHash: string): Promise<Awaited<ReturnType<typeof findFreshCachedResult>>> {
  const lookup = findFreshCachedResult(requestHash, CACHE_TTL_MS).catch(() => null);
  const timeout = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), CACHE_LOOKUP_TIMEOUT_MS);
  });
  return Promise.race([lookup, timeout]);
}

export async function POST(request: NextRequest) {
  const env = getEnv();
  const startedAtMs = Date.now();
  const executionDeadlineMs = startedAtMs + maxDuration * 1000;
  const remainingBudgetMs = () => Math.max(executionDeadlineMs - Date.now(), STEP_TIMEOUT_FLOOR_MS);

  const ip = resolveClientIp(request);
  const rateLimit = checkRateLimit(
    ip,
    env.GENERATE_LIST_RATE_LIMIT_MAX_REQUESTS,
    env.GENERATE_LIST_RATE_LIMIT_WINDOW_MS
  );
  const rateLimitHeaders = buildRateLimitHeaders(rateLimit.limit, rateLimit.remaining, rateLimit.resetAt);

  if (!rateLimit.ok) {
    const retryAfterSeconds = Math.max(Math.ceil((rateLimit.resetAt - Date.now()) / 1000), 1);
    return NextResponse.json(
      { error: "Too many requests. Please retry shortly." },
      {
        status: 429,
        headers: {
          ...rateLimitHeaders,
          "Retry-After": String(retryAfterSeconds),
        },
      }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
        { status: 400, headers: rateLimitHeaders }
      );
    }

    const { rawNotes, counselorName } = parsed.data;
    const requestHash = hashRequest(rawNotes);

    const cached = isMongoConfigured() ? await findCachedWithBudget(requestHash) : null;
    if (cached) {
      return NextResponse.json(
        {
          profile: cached.profile,
          colleges: cached.colleges,
          extractionSource: cached.extractionSource,
          scorecardSource: cached.scorecardSource,
          savedToDb: true,
          cached: true,
        },
        { headers: rateLimitHeaders }
      );
    }

    const { profile, source: extractionSource } = await extractStudentProfile(rawNotes, {
      timeoutMs: remainingBudgetMs(),
    });
    const { colleges, source: scorecardSource } = await fetchColleges(
      {
        states: resolveQueryStates(profile),
        maxTuition: profile.maxTuition ?? undefined,
        minAverageSat: profile.minAverageSat ?? undefined,
        preferredMajors: profile.preferredMajors,
      },
      { timeoutMs: remainingBudgetMs() }
    );
    const rankedColleges = rankColleges(profile, colleges);

    const willCache = isMongoConfigured() && shouldCacheResult(scorecardSource);
    if (willCache) {
      // Scheduled via after() rather than awaited: the client already has
      // everything it needs once rankedColleges is computed, and shouldn't
      // wait on a Mongo write on top of it. after() (backed by Vercel's
      // waitUntil in production) still guarantees this runs to completion
      // after the response is sent, unlike a bare fire-and-forget call that
      // risks being cut off when the invocation suspends.
      after(() =>
        upsertCachedResult(requestHash, {
          profile,
          colleges: rankedColleges,
          counselorName: counselorName ?? null,
          extractionSource,
          scorecardSource,
        })
      );
    }

    return NextResponse.json(
      {
        profile,
        colleges: rankedColleges,
        extractionSource,
        scorecardSource,
        // True when a cache write was scheduled, not a confirmation it has
        // completed — the write happens after this response is already sent.
        savedToDb: willCache,
        cached: false,
      },
      { headers: rateLimitHeaders }
    );
  } catch (error) {
    console.error("Failed to generate college list:", error);
    return NextResponse.json(
      { error: "Internal error while generating the college list" },
      { status: 500, headers: rateLimitHeaders }
    );
  }
}
