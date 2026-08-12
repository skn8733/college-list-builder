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
  inStateTuition: number | null;
  outOfStateTuition: number | null;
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
}

export type ScorecardSource = "api" | "mock";

export interface ScorecardResult {
  colleges: College[];
  source: ScorecardSource;
}
