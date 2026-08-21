import { WARM_CLIMATE_STATES } from "@/lib/llm";
import { getEnv } from "@/lib/env";
import type { StudentProfile } from "@/features/counselor-input/types";
import type { College, Ownership, ScorecardQueryParams, ScorecardResult } from "@/features/college-search/types";

const SCORECARD_BASE_URL = "https://api.data.gov/ed/collegescorecard/v1/schools";
const DEFAULT_SCORECARD_TIMEOUT_MS = 7000;

// Fields fetched for every query, regardless of what the student asked for.
const STATIC_FIELDS = [
  "id",
  "school.name",
  "school.city",
  "school.state",
  "latest.admissions.admission_rate.overall",
  "latest.admissions.sat_scores.25th_percentile.critical_reading",
  "latest.admissions.sat_scores.75th_percentile.critical_reading",
  "latest.admissions.sat_scores.25th_percentile.math",
  "latest.admissions.sat_scores.75th_percentile.math",
  "latest.admissions.sat_scores.average.overall",
  "latest.cost.tuition.in_state",
  "latest.cost.tuition.out_of_state",
  "latest.cost.avg_net_price.overall",
  "latest.completion.completion_rate_4yr_150nt",
  "latest.earnings.10_yrs_after_entry.median",
];

/**
 * Canonical major (matching src/lib/llm.ts's MAJOR_DEFINITIONS) -> broad
 * Scorecard program category (latest.academics.program_percentage.<key>).
 * These are 2-digit-CIP-level buckets, not major-specific — "health" covers
 * nursing alongside pre-med, public health, pharmacy, etc. — so this can only
 * ever be a broad relevance signal, never confirmation a school offers the
 * exact program requested. See applyStrictFilters and ranker.ts for how it's
 * used: to exclude schools reporting a confirmed 0% (not to hard-require a
 * specific threshold), and to add an honestly-worded rationale mention.
 */
const MAJOR_TO_PROGRAM_CATEGORY: Record<string, string> = {
  "computer science": "computer",
  "marine biology": "biological",
  biology: "biological",
  neuroscience: "biological",
  "biomedical engineering": "engineering",
  "mechanical engineering": "engineering",
  "electrical engineering": "engineering",
  engineering: "engineering",
  chemistry: "physical_science",
  physics: "physical_science",
  mathematics: "mathematics",
  economics: "social_science",
  business: "business_marketing",
  finance: "business_marketing",
  psychology: "psychology",
  "political science": "social_science",
  nursing: "health",
  english: "english",
  history: "history",
  "art history": "visual_performing",
  communications: "communication",
  journalism: "communication",
  "environmental science": "resources",
  sociology: "social_science",
  architecture: "architecture",
  film: "visual_performing",
  music: "visual_performing",
};

/** Resolves a student's preferred majors to the distinct Scorecard program
 * categories they map to, dropping majors with no known mapping. */
export function resolveProgramCategories(preferredMajors: string[]): string[] {
  const categories = preferredMajors
    .map((major) => MAJOR_TO_PROGRAM_CATEGORY[major])
    .filter((category): category is string => Boolean(category));
  return Array.from(new Set(categories));
}

function programPercentageField(category: string): string {
  return `latest.academics.program_percentage.${category}`;
}

interface RawScorecardSchool {
  id: number | string;
  "school.name": string;
  "school.city": string | null;
  "school.state": string | null;
  "latest.admissions.admission_rate.overall": number | null;
  "latest.admissions.sat_scores.25th_percentile.critical_reading": number | null;
  "latest.admissions.sat_scores.75th_percentile.critical_reading": number | null;
  "latest.admissions.sat_scores.25th_percentile.math": number | null;
  "latest.admissions.sat_scores.75th_percentile.math": number | null;
  "latest.admissions.sat_scores.average.overall": number | null;
  "latest.cost.tuition.in_state": number | null;
  "latest.cost.tuition.out_of_state": number | null;
  "latest.cost.avg_net_price.overall": number | null;
  "latest.completion.completion_rate_4yr_150nt": number | null;
  "latest.earnings.10_yrs_after_entry.median": number | null;
  // Dynamic per-request program_percentage.<category> fields land here.
  [key: string]: unknown;
}

function resolveRelevantProgramPercentage(raw: RawScorecardSchool, programCategories: string[]): number | null {
  if (programCategories.length === 0) return null;
  const values = programCategories
    .map((category) => raw[programPercentageField(category)])
    .filter((value): value is number => typeof value === "number");
  if (values.length === 0) return null;
  return Math.max(...values);
}

function mapRawSchool(raw: RawScorecardSchool, programCategories: string[]): College {
  return {
    id: String(raw.id),
    name: raw["school.name"],
    city: raw["school.city"] ?? null,
    state: raw["school.state"] ?? null,
    ownership: "unknown" as Ownership,
    size: null,
    admissionRate: raw["latest.admissions.admission_rate.overall"] ?? null,
    satReading25: raw["latest.admissions.sat_scores.25th_percentile.critical_reading"] ?? null,
    satReading75: raw["latest.admissions.sat_scores.75th_percentile.critical_reading"] ?? null,
    satMath25: raw["latest.admissions.sat_scores.25th_percentile.math"] ?? null,
    satMath75: raw["latest.admissions.sat_scores.75th_percentile.math"] ?? null,
    satAverage: raw["latest.admissions.sat_scores.average.overall"] ?? null,
    inStateTuition: raw["latest.cost.tuition.in_state"] ?? null,
    outOfStateTuition: raw["latest.cost.tuition.out_of_state"] ?? null,
    netPrice: raw["latest.cost.avg_net_price.overall"] ?? null,
    completionRate: raw["latest.completion.completion_rate_4yr_150nt"] ?? null,
    medianEarnings: raw["latest.earnings.10_yrs_after_entry.median"] ?? null,
    relevantProgramPercentage: resolveRelevantProgramPercentage(raw, programCategories),
  };
}

/** Aborts the request after `timeoutMs` so a hung network call fails fast */
async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export const MOCK_COLLEGES: College[] = [
  { id: "mock-1", name: "Riverbend State University", city: "Sacramento", state: "CA", ownership: "public", size: 28000, admissionRate: 0.72, satReading25: 520, satReading75: 630, satMath25: 520, satMath75: 640, satAverage: 1155, inStateTuition: 8500, outOfStateTuition: 26500, netPrice: 5525, completionRate: 0.78, medianEarnings: 56800, relevantProgramPercentage: null },
  { id: "mock-2", name: "Pacific Crest Institute of Technology", city: "San Jose", state: "CA", ownership: "private_nonprofit", size: 6500, admissionRate: 0.08, satReading25: 730, satReading75: 780, satMath25: 770, satMath75: 800, satAverage: 1540, inStateTuition: 58000, outOfStateTuition: 58000, netPrice: 37700, completionRate: 0.98, medianEarnings: 95200, relevantProgramPercentage: null },
  { id: "mock-3", name: "Golden Valley College", city: "Fresno", state: "CA", ownership: "public", size: 14000, admissionRate: 0.85, satReading25: 470, satReading75: 570, satMath25: 460, satMath75: 560, satAverage: 1030, inStateTuition: 7200, outOfStateTuition: 19800, netPrice: 4680, completionRate: 0.75, medianEarnings: 49000, relevantProgramPercentage: null },
  { id: "mock-4", name: "Lone Star Polytechnic University", city: "Austin", state: "TX", ownership: "public", size: 41000, admissionRate: 0.45, satReading25: 590, satReading75: 690, satMath25: 610, satMath75: 720, satAverage: 1305, inStateTuition: 10800, outOfStateTuition: 38000, netPrice: 7020, completionRate: 0.87, medianEarnings: 73000, relevantProgramPercentage: null },
  { id: "mock-5", name: "Bluebonnet Liberal Arts College", city: "Waco", state: "TX", ownership: "private_nonprofit", size: 4200, admissionRate: 0.58, satReading25: 560, satReading75: 660, satMath25: 550, satMath75: 650, satAverage: 1210, inStateTuition: 42000, outOfStateTuition: 42000, netPrice: 27300, completionRate: 0.83, medianEarnings: 65200, relevantProgramPercentage: null },
  { id: "mock-6", name: "Gulf Coast State College", city: "Houston", state: "TX", ownership: "public", size: 22000, admissionRate: 0.9, satReading25: 460, satReading75: 550, satMath25: 450, satMath75: 540, satAverage: 1000, inStateTuition: 6800, outOfStateTuition: 17500, netPrice: 4420, completionRate: 0.73, medianEarnings: 46000, relevantProgramPercentage: null },
  { id: "mock-7", name: "Empire State Metropolitan University", city: "New York", state: "NY", ownership: "public", size: 33000, admissionRate: 0.4, satReading25: 600, satReading75: 700, satMath25: 610, satMath75: 710, satAverage: 1310, inStateTuition: 9500, outOfStateTuition: 28000, netPrice: 6175, completionRate: 0.88, medianEarnings: 76000, relevantProgramPercentage: null },
  { id: "mock-8", name: "Hudson Valley Ivy Consortium College", city: "Ithaca", state: "NY", ownership: "private_nonprofit", size: 15000, admissionRate: 0.11, satReading25: 700, satReading75: 770, satMath25: 720, satMath75: 790, satAverage: 1490, inStateTuition: 61000, outOfStateTuition: 61000, netPrice: 39650, completionRate: 0.97, medianEarnings: 93400, relevantProgramPercentage: null },
  { id: "mock-9", name: "Adirondack Community University", city: "Plattsburgh", state: "NY", ownership: "public", size: 9000, admissionRate: 0.78, satReading25: 490, satReading75: 590, satMath25: 480, satMath75: 580, satAverage: 1070, inStateTuition: 8200, outOfStateTuition: 21000, netPrice: 5330, completionRate: 0.77, medianEarnings: 53200, relevantProgramPercentage: null },
  { id: "mock-10", name: "Bay State College of Arts & Sciences", city: "Boston", state: "MA", ownership: "private_nonprofit", size: 8800, admissionRate: 0.25, satReading25: 660, satReading75: 740, satMath25: 660, satMath75: 750, satAverage: 1405, inStateTuition: 55000, outOfStateTuition: 55000, netPrice: 35750, completionRate: 0.93, medianEarnings: 85000, relevantProgramPercentage: null },
  { id: "mock-11", name: "Berkshire Hills Liberal Arts College", city: "Williamstown", state: "MA", ownership: "private_nonprofit", size: 2100, admissionRate: 0.15, satReading25: 690, satReading75: 760, satMath25: 690, satMath75: 770, satAverage: 1455, inStateTuition: 60000, outOfStateTuition: 60000, netPrice: 39000, completionRate: 0.96, medianEarnings: 91000, relevantProgramPercentage: null },
  { id: "mock-12", name: "Keystone State University", city: "Harrisburg", state: "PA", ownership: "public", size: 19000, admissionRate: 0.68, satReading25: 540, satReading75: 640, satMath25: 530, satMath75: 630, satAverage: 1170, inStateTuition: 13500, outOfStateTuition: 29500, netPrice: 8775, completionRate: 0.8, medianEarnings: 59200, relevantProgramPercentage: null },
  { id: "mock-13", name: "Liberty Bell Technical College", city: "Philadelphia", state: "PA", ownership: "private_nonprofit", size: 11500, admissionRate: 0.5, satReading25: 590, satReading75: 680, satMath25: 610, satMath75: 700, satAverage: 1290, inStateTuition: 44000, outOfStateTuition: 44000, netPrice: 28600, completionRate: 0.85, medianEarnings: 70000, relevantProgramPercentage: null },
  { id: "mock-14", name: "Buckeye Regional University", city: "Columbus", state: "OH", ownership: "public", size: 47000, admissionRate: 0.75, satReading25: 540, satReading75: 650, satMath25: 540, satMath75: 660, satAverage: 1195, inStateTuition: 11500, outOfStateTuition: 32000, netPrice: 7475, completionRate: 0.78, medianEarnings: 55000, relevantProgramPercentage: null },
  { id: "mock-15", name: "Great Lakes Institute of Engineering", city: "Ann Arbor", state: "MI", ownership: "public", size: 31000, admissionRate: 0.2, satReading25: 660, satReading75: 740, satMath25: 680, satMath75: 770, satAverage: 1425, inStateTuition: 16000, outOfStateTuition: 52000, netPrice: 10400, completionRate: 0.94, medianEarnings: 88000, relevantProgramPercentage: null },
  { id: "mock-16", name: "Prairie Winds University", city: "Chicago", state: "IL", ownership: "private_nonprofit", size: 17000, admissionRate: 0.09, satReading25: 720, satReading75: 780, satMath25: 730, satMath75: 790, satAverage: 1510, inStateTuition: 62000, outOfStateTuition: 62000, netPrice: 40300, completionRate: 0.97, medianEarnings: 94600, relevantProgramPercentage: null },
  { id: "mock-17", name: "Midwest Commonwealth College", city: "Peoria", state: "IL", ownership: "public", size: 10500, admissionRate: 0.82, satReading25: 480, satReading75: 580, satMath25: 470, satMath75: 570, satAverage: 1050, inStateTuition: 9800, outOfStateTuition: 22500, netPrice: 6370, completionRate: 0.75, medianEarnings: 50800, relevantProgramPercentage: null },
  { id: "mock-18", name: "Cascadia Northwest University", city: "Seattle", state: "WA", ownership: "public", size: 25000, admissionRate: 0.55, satReading25: 580, satReading75: 680, satMath25: 590, satMath75: 700, satAverage: 1275, inStateTuition: 12000, outOfStateTuition: 35000, netPrice: 7800, completionRate: 0.84, medianEarnings: 67000, relevantProgramPercentage: null },
];

/**
 * Builds a single URL leveraging comma-separated state filtering (e.g.
 * school.state=CA,TX). per_page is capped at 100 by the API regardless of
 * what's requested (confirmed empirically — asking for 200 silently returns
 * 100), so for a multi-state query that cap is a shared window across every
 * requested state. Left unsorted, the API's default order clusters heavily
 * by state (e.g. CA,TX returned 100 California schools and 0 Texas schools
 * for a combined pool of 511), so every school in the shared page came from
 * whichever state happened to sort first. Sorting by latest.student.size:desc
 * breaks that clustering — empirically ~67/33 CA/TX in a 100-row window
 * instead of 100/0 — without introducing a selectivity bias the way sorting
 * by admission rate would (that gave the best balance, ~48/52, but only by
 * returning the least-selective schools in each state, which would starve
 * Target/Reach classification of any competitive options).
 */
interface BuildUrlOptions {
  states: string[] | null;
  perPage: number;
  apiKey: string;
  maxTuition?: number;
  minAverageSat?: number;
  programCategories?: string[];
}

export function buildScorecardUrl(options: BuildUrlOptions): string {
  const { states, perPage, apiKey, maxTuition, minAverageSat, programCategories = [] } = options;
  const url = new URL(SCORECARD_BASE_URL);
  url.searchParams.set("api_key", apiKey);
  const fields = [...STATIC_FIELDS, ...programCategories.map(programPercentageField)];
  url.searchParams.set("fields", fields.join(","));
  url.searchParams.set("per_page", String(perPage));
  if (states && states.length > 0) {
    url.searchParams.set("school.state", states.join(","));
    if (states.length > 1) {
      url.searchParams.set("sort", "latest.student.size:desc");
    }
  }
  // Native range filters so the API itself excludes out-of-budget/under-SAT
  // schools rather than relying solely on the client-side safety net below.
  if (maxTuition !== undefined) {
    url.searchParams.set("latest.cost.tuition.in_state__range", `0..${maxTuition}`);
  }
  if (minAverageSat !== undefined) {
    url.searchParams.set("latest.admissions.sat_scores.average.overall__range", `${minAverageSat}..`);
  }
  url.searchParams.set("school.operating", "1");
  url.searchParams.set("school.degrees_awarded.predominant", "2,3,4");
  return url.toString();
}

async function fetchScorecardResults(
  options: BuildUrlOptions,
  timeoutMs: number
): Promise<RawScorecardSchool[]> {
  const url = buildScorecardUrl(options);
  const response = await fetchWithTimeout(url, timeoutMs);
  if (!response.ok) {
    throw new Error(`College Scorecard request failed with status ${response.status}`);
  }
  const payload = (await response.json()) as { results?: RawScorecardSchool[] };
  return payload.results ?? [];
}

/**
 * Applies two kinds of filtering:
 *  - Strict, behind the native __range query filters above: a school with
 *    unknown (null) tuition/SAT-average can't be confirmed to satisfy a
 *    "strictly under budget" or "at least this selective" request, so it's
 *    excluded rather than assumed to pass.
 *  - Soft, for major relevance: only excludes a school when its
 *    relevantProgramPercentage is a confirmed 0 (e.g. Caltech reporting 0%
 *    of degrees in "health" for a nursing search) — never for null/missing
 *    data, since that just means the category isn't confirmed either way,
 *    and the category itself is broad enough (2-digit CIP) that a low but
 *    nonzero share may still be a real, if small, program.
 */
export function applyStrictFilters(colleges: College[], params: ScorecardQueryParams): College[] {
  return colleges.filter((college) => {
    if (params.maxTuition !== undefined) {
      if (college.inStateTuition === null || college.inStateTuition > params.maxTuition) return false;
    }
    if (params.minAverageSat !== undefined) {
      if (college.satAverage === null || college.satAverage < params.minAverageSat) return false;
    }
    if (
      params.preferredMajors !== undefined &&
      resolveProgramCategories(params.preferredMajors).length > 0 &&
      college.relevantProgramPercentage === 0
    ) {
      return false;
    }
    return true;
  });
}

function dedupeById(schools: RawScorecardSchool[]): RawScorecardSchool[] {
  const seen = new Map<string, RawScorecardSchool>();
  for (const school of schools) {
    seen.set(String(school.id), school);
  }
  return Array.from(seen.values());
}

export function resolveQueryStates(profile: StudentProfile): string[] {
  if (profile.targetStates.length > 0) return profile.targetStates;
  const wantsWarmClimate = profile.preferenceTags.some((tag) => tag.includes("warm"));
  return wantsWarmClimate ? WARM_CLIMATE_STATES : [];
}

// Strictly filters mock colleges by state and budget/SAT-floor constraints —
// never returns the full unfiltered list just because nothing matched.
function filterMockColleges(params: ScorecardQueryParams): College[] {
  let colleges = MOCK_COLLEGES;
  if (params.states && params.states.length > 0) {
    const stateSet = new Set(params.states.map((s) => s.toUpperCase()));
    colleges = colleges.filter((college) => college.state && stateSet.has(college.state));
  }
  return applyStrictFilters(colleges, params);
}

export interface FetchCollegesOptions {
  timeoutMs?: number;
}

export async function fetchColleges(
  params: ScorecardQueryParams = {},
  options: FetchCollegesOptions = {}
): Promise<ScorecardResult> {
  const env = getEnv();
  const apiKey = env.COLLEGE_SCORECARD_API_KEY;

  if (!apiKey) {
    console.warn("COLLEGE_SCORECARD_API_KEY is not set; using the mock college dataset.");
    return { colleges: filterMockColleges(params), source: "mock" };
  }

  const states = params.states && params.states.length > 0 ? params.states : null;
  const perPage = params.perPage ?? 100;
  const programCategories = resolveProgramCategories(params.preferredMajors ?? []);
  const timeoutMs = options.timeoutMs ?? DEFAULT_SCORECARD_TIMEOUT_MS;

  try {
    const rawResults = await fetchScorecardResults({
      states,
      perPage,
      apiKey,
      maxTuition: params.maxTuition,
      minAverageSat: params.minAverageSat,
      programCategories,
    }, timeoutMs);
    const merged = dedupeById(rawResults);

    if (merged.length === 0) {
      console.warn("College Scorecard API returned zero matching schools for this query.");
      return { colleges: [], source: "empty" };
    }

    // Safety net behind the native __range filters already applied above —
    // see applyStrictFilters. A non-empty API response that fully filters
    // out here (e.g. a data-quality edge case) is still a genuine zero-match
    // result, never a reason to fall back to unfiltered/mock schools.
    const filtered = applyStrictFilters(
      merged.map((school) => mapRawSchool(school, programCategories)),
      params
    );
    if (filtered.length === 0) {
      console.warn("College Scorecard API matched schools, but none satisfied the strict budget/SAT filters.");
      return { colleges: [], source: "empty" };
    }

    return { colleges: filtered, source: "api" };
  } catch (error) {
    console.error("College Scorecard API request failed or timed out, using mock dataset:", error);
    return { colleges: filterMockColleges(params), source: "mock" };
  }
}