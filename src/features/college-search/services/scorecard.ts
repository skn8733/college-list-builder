import { WARM_CLIMATE_STATES } from "@/lib/llm";
import type { StudentProfile } from "@/features/counselor-input/types";
import type { College, Ownership, ScorecardQueryParams, ScorecardResult } from "@/features/college-search/types";

const SCORECARD_BASE_URL = "https://api.data.gov/ed/collegescorecard/v1/schools";

const FIELDS = [
  "id",
  "school.name",
  "school.city",
  "school.state",
  "school.ownership",
  "latest.student.size",
  "latest.admissions.admission_rate.overall",
  "latest.admissions.sat_scores.25th_percentile.critical_reading",
  "latest.admissions.sat_scores.75th_percentile.critical_reading",
  "latest.admissions.sat_scores.25th_percentile.math",
  "latest.admissions.sat_scores.75th_percentile.math",
  "latest.cost.tuition.in_state",
  "latest.cost.tuition.out_of_state",
].join(",");

interface RawScorecardSchool {
  id: number | string;
  "school.name": string;
  "school.city": string | null;
  "school.state": string | null;
  "school.ownership": number | null;
  "latest.student.size": number | null;
  "latest.admissions.admission_rate.overall": number | null;
  "latest.admissions.sat_scores.25th_percentile.critical_reading": number | null;
  "latest.admissions.sat_scores.75th_percentile.critical_reading": number | null;
  "latest.admissions.sat_scores.25th_percentile.math": number | null;
  "latest.admissions.sat_scores.75th_percentile.math": number | null;
  "latest.cost.tuition.in_state": number | null;
  "latest.cost.tuition.out_of_state": number | null;
}

function mapOwnership(code: number | null): Ownership {
  switch (code) {
    case 1:
      return "public";
    case 2:
      return "private_nonprofit";
    case 3:
      return "private_forprofit";
    default:
      return "unknown";
  }
}

function mapRawSchool(raw: RawScorecardSchool): College {
  return {
    id: String(raw.id),
    name: raw["school.name"],
    city: raw["school.city"] ?? null,
    state: raw["school.state"] ?? null,
    ownership: mapOwnership(raw["school.ownership"] ?? null),
    size: raw["latest.student.size"] ?? null,
    admissionRate: raw["latest.admissions.admission_rate.overall"] ?? null,
    satReading25: raw["latest.admissions.sat_scores.25th_percentile.critical_reading"] ?? null,
    satReading75: raw["latest.admissions.sat_scores.75th_percentile.critical_reading"] ?? null,
    satMath25: raw["latest.admissions.sat_scores.25th_percentile.math"] ?? null,
    satMath75: raw["latest.admissions.sat_scores.75th_percentile.math"] ?? null,
    inStateTuition: raw["latest.cost.tuition.in_state"] ?? null,
    outOfStateTuition: raw["latest.cost.tuition.out_of_state"] ?? null,
  };
}

/**
 * Synthetic fallback dataset used when COLLEGE_SCORECARD_API_KEY is missing
 * or the live API call fails. Values are illustrative, not real institutional data.
 */
export const MOCK_COLLEGES: College[] = [
  { id: "mock-1", name: "Riverbend State University", city: "Sacramento", state: "CA", ownership: "public", size: 28000, admissionRate: 0.72, satReading25: 520, satReading75: 630, satMath25: 520, satMath75: 640, inStateTuition: 8500, outOfStateTuition: 26500 },
  { id: "mock-2", name: "Pacific Crest Institute of Technology", city: "San Jose", state: "CA", ownership: "private_nonprofit", size: 6500, admissionRate: 0.08, satReading25: 730, satReading75: 780, satMath25: 770, satMath75: 800, inStateTuition: 58000, outOfStateTuition: 58000 },
  { id: "mock-3", name: "Golden Valley College", city: "Fresno", state: "CA", ownership: "public", size: 14000, admissionRate: 0.85, satReading25: 470, satReading75: 570, satMath25: 460, satMath75: 560, inStateTuition: 7200, outOfStateTuition: 19800 },
  { id: "mock-4", name: "Lone Star Polytechnic University", city: "Austin", state: "TX", ownership: "public", size: 41000, admissionRate: 0.45, satReading25: 590, satReading75: 690, satMath25: 610, satMath75: 720, inStateTuition: 10800, outOfStateTuition: 38000 },
  { id: "mock-5", name: "Bluebonnet Liberal Arts College", city: "Waco", state: "TX", ownership: "private_nonprofit", size: 4200, admissionRate: 0.58, satReading25: 560, satReading75: 660, satMath25: 550, satMath75: 650, inStateTuition: 42000, outOfStateTuition: 42000 },
  { id: "mock-6", name: "Gulf Coast State College", city: "Houston", state: "TX", ownership: "public", size: 22000, admissionRate: 0.9, satReading25: 460, satReading75: 550, satMath25: 450, satMath75: 540, inStateTuition: 6800, outOfStateTuition: 17500 },
  { id: "mock-7", name: "Empire State Metropolitan University", city: "New York", state: "NY", ownership: "public", size: 33000, admissionRate: 0.4, satReading25: 600, satReading75: 700, satMath25: 610, satMath75: 710, inStateTuition: 9500, outOfStateTuition: 28000 },
  { id: "mock-8", name: "Hudson Valley Ivy Consortium College", city: "Ithaca", state: "NY", ownership: "private_nonprofit", size: 15000, admissionRate: 0.11, satReading25: 700, satReading75: 770, satMath25: 720, satMath75: 790, inStateTuition: 61000, outOfStateTuition: 61000 },
  { id: "mock-9", name: "Adirondack Community University", city: "Plattsburgh", state: "NY", ownership: "public", size: 9000, admissionRate: 0.78, satReading25: 490, satReading75: 590, satMath25: 480, satMath75: 580, inStateTuition: 8200, outOfStateTuition: 21000 },
  { id: "mock-10", name: "Bay State College of Arts & Sciences", city: "Boston", state: "MA", ownership: "private_nonprofit", size: 8800, admissionRate: 0.25, satReading25: 660, satReading75: 740, satMath25: 660, satMath75: 750, inStateTuition: 55000, outOfStateTuition: 55000 },
  { id: "mock-11", name: "Berkshire Hills Liberal Arts College", city: "Williamstown", state: "MA", ownership: "private_nonprofit", size: 2100, admissionRate: 0.15, satReading25: 690, satReading75: 760, satMath25: 690, satMath75: 770, inStateTuition: 60000, outOfStateTuition: 60000 },
  { id: "mock-12", name: "Keystone State University", city: "Harrisburg", state: "PA", ownership: "public", size: 19000, admissionRate: 0.68, satReading25: 540, satReading75: 640, satMath25: 530, satMath75: 630, inStateTuition: 13500, outOfStateTuition: 29500 },
  { id: "mock-13", name: "Liberty Bell Technical College", city: "Philadelphia", state: "PA", ownership: "private_nonprofit", size: 11500, admissionRate: 0.5, satReading25: 590, satReading75: 680, satMath25: 610, satMath75: 700, inStateTuition: 44000, outOfStateTuition: 44000 },
  { id: "mock-14", name: "Buckeye Regional University", city: "Columbus", state: "OH", ownership: "public", size: 47000, admissionRate: 0.75, satReading25: 540, satReading75: 650, satMath25: 540, satMath75: 660, inStateTuition: 11500, outOfStateTuition: 32000 },
  { id: "mock-15", name: "Great Lakes Institute of Engineering", city: "Ann Arbor", state: "MI", ownership: "public", size: 31000, admissionRate: 0.2, satReading25: 660, satReading75: 740, satMath25: 680, satMath75: 770, inStateTuition: 16000, outOfStateTuition: 52000 },
  { id: "mock-16", name: "Prairie Winds University", city: "Chicago", state: "IL", ownership: "private_nonprofit", size: 17000, admissionRate: 0.09, satReading25: 720, satReading75: 780, satMath25: 730, satMath75: 790, inStateTuition: 62000, outOfStateTuition: 62000 },
  { id: "mock-17", name: "Midwest Commonwealth College", city: "Peoria", state: "IL", ownership: "public", size: 10500, admissionRate: 0.82, satReading25: 480, satReading75: 580, satMath25: 470, satMath75: 570, inStateTuition: 9800, outOfStateTuition: 22500 },
  { id: "mock-18", name: "Cascadia Northwest University", city: "Seattle", state: "WA", ownership: "public", size: 25000, admissionRate: 0.55, satReading25: 580, satReading75: 680, satMath25: 590, satMath75: 700, inStateTuition: 12000, outOfStateTuition: 35000 },
];

function buildScorecardUrl(params: ScorecardQueryParams, apiKey: string): string {
  const url = new URL(SCORECARD_BASE_URL);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("fields", FIELDS);
  url.searchParams.set("per_page", String(params.perPage ?? 100));
  if (params.states && params.states.length > 0) {
    url.searchParams.set("school.state", params.states.join(","));
  }
  // Currently operating, degree-granting institutions only (excludes closed
  // schools and certificate-only trade/vocational programs) so a "college
  // list" isn't dominated by cosmetology and technical-certificate schools.
  url.searchParams.set("school.operating", "1");
  url.searchParams.set("school.degrees_awarded.predominant", "2,3,4");
  return url.toString();
}

/**
 * Resolves which states to query for. Falls back to a warm-climate state list
 * when the student has no explicit target state but expressed a preference
 * for warm weather, so "somewhere warm" isn't ignored entirely.
 */
export function resolveQueryStates(profile: StudentProfile): string[] {
  if (profile.targetStates.length > 0) return profile.targetStates;
  const wantsWarmClimate = profile.preferenceTags.some((tag) => tag.includes("warm"));
  return wantsWarmClimate ? WARM_CLIMATE_STATES : [];
}

function filterMockColleges(params: ScorecardQueryParams): College[] {
  if (!params.states || params.states.length === 0) {
    return MOCK_COLLEGES;
  }
  const stateSet = new Set(params.states.map((s) => s.toUpperCase()));
  const filtered = MOCK_COLLEGES.filter((college) => college.state && stateSet.has(college.state));
  return filtered.length > 0 ? filtered : MOCK_COLLEGES;
}

/**
 * Fetches colleges from the U.S. College Scorecard API. Falls back to a
 * synthetic mock dataset when COLLEGE_SCORECARD_API_KEY is missing, the
 * request fails, or the API returns no results.
 */
export async function fetchColleges(params: ScorecardQueryParams = {}): Promise<ScorecardResult> {
  const apiKey = process.env.COLLEGE_SCORECARD_API_KEY;

  if (!apiKey) {
    return { colleges: filterMockColleges(params), source: "mock" };
  }

  try {
    const response = await fetch(buildScorecardUrl(params, apiKey));
    if (!response.ok) {
      throw new Error(`College Scorecard request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as { results?: RawScorecardSchool[] };
    const results = payload.results ?? [];
    if (results.length === 0) {
      return { colleges: filterMockColleges(params), source: "mock" };
    }

    return { colleges: results.map(mapRawSchool), source: "api" };
  } catch (error) {
    console.error("College Scorecard API request failed, using mock dataset:", error);
    return { colleges: filterMockColleges(params), source: "mock" };
  }
}
