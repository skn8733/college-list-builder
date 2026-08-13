import { NextRequest, NextResponse } from "next/server";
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
  });
  const rankedColleges = rankColleges(profile, colleges);

  const savedToDb =
    isMongoConfigured() && shouldCacheResult(scorecardSource)
      ? await upsertCachedResult(requestHash, {
          profile,
          colleges: rankedColleges,
          counselorName: counselorName ?? null,
          extractionSource,
          scorecardSource,
        })
      : false;

  return NextResponse.json({
    profile,
    colleges: rankedColleges,
    extractionSource,
    scorecardSource,
    savedToDb,
    cached: false,
  });
}
