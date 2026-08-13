import { describe, expect, it } from "vitest";

import { classifyCollege, rankColleges } from "@/features/college-search/services/ranker";
import { resolveQueryStates } from "@/features/college-search/services/scorecard";
import type { StudentProfile } from "@/features/counselor-input/types";
import type { College } from "@/features/college-search/types";

function makeProfile(overrides: Partial<StudentProfile> = {}): StudentProfile {
  return {
    studentName: "Jane Doe",
    gpa: 3.3,
    sat: 1300,
    targetStates: [],
    preferredMajors: [],
    financialAidNeed: false,
    preferenceTags: [],
    maxTuition: null,
    minAverageSat: null,
    ...overrides,
  };
}

function makeCollege(overrides: Partial<College> = {}): College {
  return {
    id: "test-college",
    name: "Test University",
    city: "Testville",
    state: "CA",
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
    netPrice: 8000,
    completionRate: 0.8,
    medianEarnings: 60000,
    relevantProgramPercentage: null,
    ...overrides,
  };
}

describe("classifyCollege", () => {
  it("classifies a Safety school when the student's SAT exceeds the school's range and admit rate is high", () => {
    const profile = makeProfile({ sat: 1550 });
    const college = makeCollege({ satReading25: 550, satReading75: 650, satMath25: 550, satMath75: 650, admissionRate: 0.75 });

    const result = classifyCollege(profile, college);

    expect(result.tier).toBe("Safety");
    expect(result.rationale).toContain(college.name);
    expect(result.rationale.length).toBeGreaterThan(0);
  });

  it("classifies a Reach school when the student's SAT is below the school's range and admit rate is very low", () => {
    const profile = makeProfile({ sat: 1150 });
    const college = makeCollege({ satReading25: 720, satReading75: 780, satMath25: 730, satMath75: 790, admissionRate: 0.06 });

    const result = classifyCollege(profile, college);

    expect(result.tier).toBe("Reach");
  });

  it("classifies a Target school when the student's stats sit within the school's range", () => {
    const profile = makeProfile({ sat: 1300, gpa: 3.3 });
    const college = makeCollege({ satReading25: 620, satReading75: 680, satMath25: 620, satMath75: 680, admissionRate: 0.4 });

    const result = classifyCollege(profile, college);

    expect(result.tier).toBe("Target");
  });

  it("does not throw and defaults to Target when no comparison signals are available", () => {
    const profile = makeProfile({ sat: null, gpa: null });
    const college = makeCollege({
      satReading25: null,
      satReading75: null,
      satMath25: null,
      satMath75: null,
      admissionRate: null,
    });

    expect(() => classifyCollege(profile, college)).not.toThrow();
    const result = classifyCollege(profile, college);
    expect(result.tier).toBe("Target");
    expect(result.satRangeLow).toBeNull();
    expect(result.satRangeHigh).toBeNull();
  });

  it("combines partial SAT section data (reading only) without throwing", () => {
    const profile = makeProfile({ sat: 700 });
    const college = makeCollege({
      satReading25: 600,
      satReading75: 700,
      satMath25: null,
      satMath75: null,
    });

    expect(() => classifyCollege(profile, college)).not.toThrow();
    const result = classifyCollege(profile, college);
    expect(result.satRangeLow).toBe(600);
    expect(result.satRangeHigh).toBe(700);
  });

  it("still classifies using admission rate alone when the student has no SAT score", () => {
    const profile = makeProfile({ sat: null, gpa: null });
    const college = makeCollege({ admissionRate: 0.85 });

    const result = classifyCollege(profile, college);
    expect(result.tier).toBe("Safety");
  });
});

describe("rationale personalization (buildFitClause)", () => {
  it("mentions major relevance when the school has a meaningful share of degrees in the mapped category", () => {
    const profile = makeProfile({ preferredMajors: ["nursing"] });
    const college = makeCollege({ relevantProgramPercentage: 0.1085 });

    const result = classifyCollege(profile, college);

    expect(result.rationale).toContain("11%");
    expect(result.rationale).toContain("nursing");
  });

  it("does not mention major relevance for a tiny (<3%) or unknown program share", () => {
    const tiny = classifyCollege(
      makeProfile({ preferredMajors: ["nursing"] }),
      makeCollege({ relevantProgramPercentage: 0.01 })
    );
    expect(tiny.rationale).not.toContain("related to nursing");

    const unknown = classifyCollege(
      makeProfile({ preferredMajors: ["nursing"] }),
      makeCollege({ relevantProgramPercentage: null })
    );
    expect(unknown.rationale).not.toContain("related to nursing");
  });

  it("falls back to a target-state mention when major relevance isn't available", () => {
    const profile = makeProfile({ targetStates: ["CA"], preferredMajors: [] });
    const college = makeCollege({ state: "CA", relevantProgramPercentage: null });

    const result = classifyCollege(profile, college);

    expect(result.rationale).toContain("one of the requested target states");
  });

  it("mentions affordability when financial aid is needed and no state/major clause applies", () => {
    const profile = makeProfile({
      targetStates: [],
      preferredMajors: [],
      financialAidNeed: true,
    });
    const college = makeCollege({ state: "TX", inStateTuition: 9000, relevantProgramPercentage: null });

    const result = classifyCollege(profile, college);

    expect(result.rationale).toContain("financial aid need");
  });
});

describe("rankColleges", () => {
  it("classifies every college in a mixed list without throwing", () => {
    const profile = makeProfile({ sat: 1300 });
    const colleges: College[] = [
      makeCollege({ id: "a", admissionRate: 0.85, satReading25: 500, satReading75: 550, satMath25: 500, satMath75: 550 }),
      makeCollege({ id: "b", admissionRate: null, satReading25: null, satReading75: null, satMath25: null, satMath75: null }),
      makeCollege({ id: "c", admissionRate: 0.05, satReading25: 750, satReading75: 790, satMath25: 750, satMath75: 790 }),
    ];

    const ranked = rankColleges(profile, colleges);
    const tierById = Object.fromEntries(ranked.map((c) => [c.id, c.tier]));

    expect(ranked).toHaveLength(3);
    expect(tierById).toEqual({ a: "Safety", b: "Target", c: "Reach" });
  });

  it("sorts colleges within the ranked list by closeness to their tier's ideal match", () => {
    const profile = makeProfile({ sat: 1300, gpa: 3.3 });
    const strongSafety = makeCollege({
      id: "strong-safety",
      admissionRate: 0.9,
      satReading25: 500,
      satReading75: 550,
      satMath25: 500,
      satMath75: 550,
    });
    const borderlineSafety = makeCollege({
      id: "borderline-safety",
      admissionRate: 0.48,
      satReading25: 575,
      satReading75: 725,
      satMath25: 575,
      satMath75: 725,
    });

    const ranked = rankColleges(profile, [strongSafety, borderlineSafety]);

    expect(ranked.every((c) => c.tier === "Safety")).toBe(true);
    expect(ranked[0].id).toBe("borderline-safety");
    expect(ranked[1].id).toBe("strong-safety");
  });
});

describe("resolveQueryStates", () => {
  it("uses explicit target states when present", () => {
    const profile = makeProfile({ targetStates: ["CA", "TX"] });
    expect(resolveQueryStates(profile)).toEqual(["CA", "TX"]);
  });

  it("falls back to warm-climate states when no target state is given but a warm-climate preference is", () => {
    const profile = makeProfile({ targetStates: [], preferenceTags: ["warm climate"] });
    const states = resolveQueryStates(profile);
    expect(states.length).toBeGreaterThan(0);
    expect(states).toContain("FL");
  });

  it("returns no state filter when there's neither a target state nor a climate preference", () => {
    const profile = makeProfile({ targetStates: [], preferenceTags: ["small classes"] });
    expect(resolveQueryStates(profile)).toEqual([]);
  });
});
