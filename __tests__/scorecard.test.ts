import { afterEach, describe, expect, it, vi } from "vitest";

import { applyStrictFilters, buildScorecardUrl, fetchColleges } from "@/features/college-search/services/scorecard";
import type { College, ScorecardQueryParams } from "@/features/college-search/types";

function makeCollege(overrides: Partial<College> = {}): College {
  return {
    id: "test-college",
    name: "Test University",
    city: "Testville",
    state: "RI",
    ownership: "public",
    size: 10000,
    admissionRate: 0.5,
    satReading25: 600,
    satReading75: 700,
    satMath25: 600,
    satMath75: 700,
    satAverage: 1300,
    inStateTuition: 10000,
    outOfStateTuition: 25000,
    ...overrides,
  };
}

function mockFetchOnce(response: { ok: boolean; status?: number; results?: unknown[] }) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: response.ok,
      status: response.status ?? 200,
      json: async () => ({ results: response.results ?? [] }),
    })
  );
}

describe("buildScorecardUrl", () => {
  const apiKey = "test-key";

  it("sets a maxTuition range filter when provided", () => {
    const url = new URL(buildScorecardUrl({ states: ["RI"], perPage: 100, apiKey, maxTuition: 1000 }));
    expect(url.searchParams.get("latest.cost.tuition.in_state__range")).toBe("0..1000");
  });

  it("sets a minAverageSat open-ended range filter when provided", () => {
    const url = new URL(buildScorecardUrl({ states: ["RI"], perPage: 100, apiKey, minAverageSat: 1590 }));
    expect(url.searchParams.get("latest.admissions.sat_scores.average.overall__range")).toBe("1590..");
  });

  it("omits both range filters when neither bound is given", () => {
    const url = new URL(buildScorecardUrl({ states: ["RI"], perPage: 100, apiKey }));
    expect(url.searchParams.has("latest.cost.tuition.in_state__range")).toBe(false);
    expect(url.searchParams.has("latest.admissions.sat_scores.average.overall__range")).toBe(false);
  });

  it("only sorts by student size for multi-state queries, not a single state", () => {
    const single = new URL(buildScorecardUrl({ states: ["RI"], perPage: 100, apiKey }));
    expect(single.searchParams.has("sort")).toBe(false);

    const multi = new URL(buildScorecardUrl({ states: ["RI", "MA"], perPage: 100, apiKey }));
    expect(multi.searchParams.get("sort")).toBe("latest.student.size:desc");
  });
});

describe("applyStrictFilters", () => {
  it("excludes schools over the tuition ceiling", () => {
    const affordable = makeCollege({ id: "cheap", inStateTuition: 900 });
    const expensive = makeCollege({ id: "pricey", inStateTuition: 5000 });
    const params: ScorecardQueryParams = { maxTuition: 1000 };

    expect(applyStrictFilters([affordable, expensive], params)).toEqual([affordable]);
  });

  it("excludes schools with unknown tuition under a strict budget filter — can't confirm they qualify", () => {
    const unknownTuition = makeCollege({ id: "unknown", inStateTuition: null });
    expect(applyStrictFilters([unknownTuition], { maxTuition: 1000 })).toEqual([]);
  });

  it("excludes schools below the minimum average SAT", () => {
    const belowFloor = makeCollege({ id: "below", satAverage: 1200 });
    const aboveFloor = makeCollege({ id: "above", satAverage: 1600 });
    const params: ScorecardQueryParams = { minAverageSat: 1590 };

    expect(applyStrictFilters([belowFloor, aboveFloor], params)).toEqual([aboveFloor]);
  });

  it("excludes schools with an unknown average SAT under a strict SAT-floor filter", () => {
    const unknownSat = makeCollege({ id: "unknown", satAverage: null });
    expect(applyStrictFilters([unknownSat], { minAverageSat: 1590 })).toEqual([]);
  });

  it("combines both filters, requiring a school to satisfy each", () => {
    const both = makeCollege({ id: "both", inStateTuition: 800, satAverage: 1600 });
    const onlyCheap = makeCollege({ id: "cheap-only", inStateTuition: 800, satAverage: 1200 });
    const onlySelective = makeCollege({ id: "selective-only", inStateTuition: 5000, satAverage: 1600 });
    const params: ScorecardQueryParams = { maxTuition: 1000, minAverageSat: 1590 };

    expect(applyStrictFilters([both, onlyCheap, onlySelective], params)).toEqual([both]);
  });

  it("returns the input unchanged when no bounds are set", () => {
    const colleges = [makeCollege({ id: "a" }), makeCollege({ id: "b" })];
    expect(applyStrictFilters(colleges, {})).toEqual(colleges);
  });
});

describe("fetchColleges", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("falls back to mock data when COLLEGE_SCORECARD_API_KEY is not configured", async () => {
    vi.stubEnv("COLLEGE_SCORECARD_API_KEY", "");

    const result = await fetchColleges({ states: ["RI"] });

    expect(result.source).toBe("mock");
  });

  it("falls back to mock data when the API request errors", async () => {
    vi.stubEnv("COLLEGE_SCORECARD_API_KEY", "test-key");
    mockFetchOnce({ ok: false, status: 500 });

    const result = await fetchColleges({ states: ["RI"] });

    expect(result.source).toBe("mock");
  });

  it("falls back to mock data when the request throws (e.g. a timeout abort)", async () => {
    vi.stubEnv("COLLEGE_SCORECARD_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("The operation was aborted.", "AbortError"))
    );

    const result = await fetchColleges({ states: ["RI"] });

    expect(result.source).toBe("mock");
  });

  it("reports source: 'empty' — not mock — when a successful call genuinely matches zero schools", async () => {
    vi.stubEnv("COLLEGE_SCORECARD_API_KEY", "test-key");
    mockFetchOnce({ ok: true, results: [] });

    const result = await fetchColleges({ states: ["RI"], maxTuition: 1000 });

    expect(result.source).toBe("empty");
    expect(result.colleges).toEqual([]);
  });

  it("reports source: 'empty' when results exist but none satisfy strict budget/SAT filters — never falls back to unfiltered results", async () => {
    // Regression test for the reported bug: "Find a college in Rhode Island
    // with an average SAT over 1590 and tuition under $1,000" must not
    // return an out-of-budget school like Caltech just because the raw API
    // response wasn't empty.
    vi.stubEnv("COLLEGE_SCORECARD_API_KEY", "test-key");
    mockFetchOnce({
      ok: true,
      results: [
        {
          id: 1,
          "school.name": "Ivy League University",
          "school.city": "Providence",
          "school.state": "RI",
          "latest.admissions.admission_rate.overall": 0.05,
          "latest.admissions.sat_scores.25th_percentile.critical_reading": 750,
          "latest.admissions.sat_scores.75th_percentile.critical_reading": 800,
          "latest.admissions.sat_scores.25th_percentile.math": 760,
          "latest.admissions.sat_scores.75th_percentile.math": 800,
          "latest.admissions.sat_scores.average.overall": 1550,
          "latest.cost.tuition.in_state": 62000,
          "latest.cost.tuition.out_of_state": 62000,
        },
      ],
    });

    const result = await fetchColleges({ states: ["RI"], maxTuition: 1000, minAverageSat: 1590 });

    expect(result.source).toBe("empty");
    expect(result.colleges).toEqual([]);
  });

  it("returns live results tagged source: 'api' when schools satisfy every filter", async () => {
    vi.stubEnv("COLLEGE_SCORECARD_API_KEY", "test-key");
    mockFetchOnce({
      ok: true,
      results: [
        {
          id: 42,
          "school.name": "Affordable Elite College",
          "school.city": "Providence",
          "school.state": "RI",
          "latest.admissions.admission_rate.overall": 0.1,
          "latest.admissions.sat_scores.25th_percentile.critical_reading": 750,
          "latest.admissions.sat_scores.75th_percentile.critical_reading": 800,
          "latest.admissions.sat_scores.25th_percentile.math": 760,
          "latest.admissions.sat_scores.75th_percentile.math": 800,
          "latest.admissions.sat_scores.average.overall": 1600,
          "latest.cost.tuition.in_state": 500,
          "latest.cost.tuition.out_of_state": 500,
        },
      ],
    });

    const result = await fetchColleges({ states: ["RI"], maxTuition: 1000, minAverageSat: 1590 });

    expect(result.source).toBe("api");
    expect(result.colleges).toHaveLength(1);
    expect(result.colleges[0].name).toBe("Affordable Elite College");
  });
});
