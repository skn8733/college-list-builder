"use client";

import { useMemo, useState } from "react";

import { Input } from "@/components/ui/input";
import { PromptForm } from "@/features/counselor-input/components/PromptForm";
import { InferredBadges } from "@/features/counselor-input/components/InferredBadges";
import { CollegeResultsTable } from "@/features/college-search/components/CollegeResultsTable";
import { PdfDownloadButton } from "@/features/pdf-exporter/components/PdfDownloadButton";
import { rankColleges } from "@/features/college-search/services/ranker";
import type { StudentProfile } from "@/features/counselor-input/types";
import type { RankedCollege } from "@/features/college-search/types";

interface GenerateListResponse {
  profile: StudentProfile;
  colleges: RankedCollege[];
  extractionSource: "llm" | "fallback";
  scorecardSource: "api" | "mock" | "empty";
  cached: boolean;
  error?: string;
}

export default function Home() {
  const [rawNotes, setRawNotes] = useState("");
  const [counselorName, setCounselorName] = useState("");
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [colleges, setColleges] = useState<RankedCollege[]>([]);
  const [scorecardSource, setScorecardSource] = useState<"api" | "mock" | "empty" | null>(null);
  const [dataSourceNote, setDataSourceNote] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rankedColleges = useMemo(
    () => (profile ? rankColleges(profile, colleges) : []),
    [profile, colleges]
  );

  async function handleSubmit() {
    setIsLoading(true);
    setError(null);
    const startedAt = performance.now();
    try {
      const response = await fetch("/api/generate-list", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawNotes, counselorName: counselorName || undefined }),
      });
      const data = (await response.json()) as GenerateListResponse;
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to generate college list");
      }
      const elapsedMs = Math.round(performance.now() - startedAt);
      setProfile(data.profile);
      setColleges(data.colleges);
      setScorecardSource(data.scorecardSource);
      setDataSourceNote(
        data.cached
          ? `⚡ Served from cache in ${elapsedMs}ms — skipped the LLM and College Scorecard calls for this repeat prompt.`
          : `Profile extracted via ${data.extractionSource === "llm" ? "LLM parser" : "heuristic fallback"} · ` +
              `College data from ${
                data.scorecardSource === "api"
                  ? "U.S. College Scorecard API"
                  : data.scorecardSource === "empty"
                    ? "U.S. College Scorecard API (no matches)"
                    : "synthetic mock dataset"
              } (${elapsedMs}ms).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-foreground">Counselor Workspace</h1>
        <p className="text-sm text-muted-foreground">
          Turn free-form student notes into a ground-truth Safety / Target / Reach college list.
        </p>
      </div>

      <div className="max-w-xs">
        <label className="mb-1 block text-xs font-medium text-muted-foreground">
          Counselor Name (for PDF branding)
        </label>
        <Input
          value={counselorName}
          onChange={(e) => setCounselorName(e.target.value)}
          placeholder="e.g. Ms. Rivera"
        />
      </div>

      <PromptForm value={rawNotes} onChange={setRawNotes} onSubmit={handleSubmit} isLoading={isLoading} />

      {error && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {profile && (
        <>
          <InferredBadges profile={profile} onChange={setProfile} />

          {dataSourceNote && <p className="text-xs text-muted-foreground">{dataSourceNote}</p>}

          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">Recommended Colleges</h2>
            <PdfDownloadButton profile={profile} colleges={rankedColleges} counselorName={counselorName} />
          </div>

          {scorecardSource === "empty" ? (
            <p className="rounded-md border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-muted-foreground">
              No schools matching your exact criteria were found. Try broadening your location or budget
              filters.
            </p>
          ) : (
            <CollegeResultsTable colleges={rankedColleges} />
          )}
        </>
      )}
    </div>
  );
}
