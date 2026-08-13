export type Ownership = "public" | "private_nonprofit" | "private_forprofit" | "unknown";

export interface College {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
  ownership: Ownership;
  size: number | null;
  admissionRate: number | null;
  satReading25: number | null;
  satReading75: number | null;
  satMath25: number | null;
  satMath75: number | null;
  /** Combined average SAT score for enrolled students, when reported. Supplementary to the
   * 25th/75th percentile range fields the ranker uses for Safety/Target/Reach classification. */
  satAverage: number | null;
  inStateTuition: number | null;
  outOfStateTuition: number | null;
  /** Average price students actually pay after grants/scholarships — a more honest affordability
   * signal than sticker tuition, especially when financial aid is a factor. */
  netPrice: number | null;
  /** 4-year completion rate (150% of normal time) for full-time, first-time students. */
  completionRate: number | null;
  /** Median earnings of graduates 10 years after entry. */
  medianEarnings: number | null;
  /** Share of this school's degrees awarded in the broad program category matching the student's
   * preferred major(s) (e.g. "health" for nursing), 0-1. Null when no preferred major was given or
   * the school doesn't report program-level data — never treated as "irrelevant" the way an explicit
   * 0 is, since we can't confirm irrelevance from missing data. */
  relevantProgramPercentage: number | null;
}

export type CollegeTier = "Safety" | "Target" | "Reach";

export interface RankedCollege extends College {
  tier: CollegeTier;
  rationale: string;
  satRangeLow: number | null;
  satRangeHigh: number | null;
  /** Weighted -1..1 fit score used to sort each tier by closeness of match; null when no signal was available. */
  matchScore: number | null;
}

export interface ScorecardQueryParams {
  states?: string[];
  perPage?: number;
  /** Hard tuition ceiling (in-state), e.g. "tuition under $1,000" -> 1000. */
  maxTuition?: number;
  /** Minimum school-average SAT filter, e.g. "average SAT over 1590" -> 1590. */
  minAverageSat?: number;
  /** Canonical preferred majors (e.g. ["nursing"]) used to fetch and soft-filter by program relevance. */
  preferredMajors?: string[];
}

/**
 * "api" — live Scorecard results. "mock" — API key missing or the request
 * failed/errored, synthetic dataset substituted (resilience fallback).
 * "empty" — the live API call succeeded but legitimately matched zero
 * schools for this query; no substitution happens for this case since the
 * mock schools would misleadingly appear to satisfy criteria they don't.
 */
export type ScorecardSource = "api" | "mock" | "empty";

export interface ScorecardResult {
  colleges: College[];
  source: ScorecardSource;
}
