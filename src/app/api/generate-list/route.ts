import { NextRequest, NextResponse, after } from "next/server";
import { z } from "zod";

import { extractStudentProfile } from "@/lib/llm";
import { isMongoConfigured, findFreshCachedResult, upsertCachedResult } from "@/lib/mongodb";
import { hashRequest, shouldCacheResult, CACHE_TTL_MS } from "@/lib/request-cache";
import { fetchColleges, resolveQueryStates } from "@/features/college-search/services/scorecard";
import { rankColleges } from "@/features/college-search/services/ranker";

const requestSchema = z.object({
  rawNotes: z.string().min(1, "Student notes are required"),
  counselorName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
      { status: 400 }
    );
  }

  const { rawNotes, counselorName } = parsed.data;
  const requestHash = hashRequest(rawNotes);

  const cached = isMongoConfigured() ? await findFreshCachedResult(requestHash, CACHE_TTL_MS) : null;
  if (cached) {
    return NextResponse.json({
      profile: cached.profile,
      colleges: cached.colleges,
      extractionSource: cached.extractionSource,
      scorecardSource: cached.scorecardSource,
      savedToDb: true,
      cached: true,
    });
  }

  const { profile, source: extractionSource } = await extractStudentProfile(rawNotes);
  const { colleges, source: scorecardSource } = await fetchColleges({
    states: resolveQueryStates(profile),
    maxTuition: profile.maxTuition ?? undefined,
    minAverageSat: profile.minAverageSat ?? undefined,
    preferredMajors: profile.preferredMajors,
  });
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

  return NextResponse.json({
    profile,
    colleges: rankedColleges,
    extractionSource,
    scorecardSource,
    // True when a cache write was scheduled, not a confirmation it has
    // completed — the write happens after this response is already sent.
    savedToDb: willCache,
    cached: false,
  });
}
