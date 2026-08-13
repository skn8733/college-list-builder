import { afterEach, describe, expect, it, vi } from "vitest";

import { extractStudentProfile, normalizeStateCode, parseStudentProfileHeuristically } from "@/lib/llm";

describe("normalizeStateCode", () => {
  it("maps a full state name to its two-letter USPS code", () => {
    expect(normalizeStateCode("California")).toBe("CA");
  });

  it("is case-insensitive for full state names", () => {
    expect(normalizeStateCode("texas")).toBe("TX");
    expect(normalizeStateCode("TeXaS")).toBe("TX");
  });

  it("passes through an already-valid USPS code, uppercased", () => {
    expect(normalizeStateCode("NY")).toBe("NY");
    expect(normalizeStateCode("ny")).toBe("NY");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeStateCode("  FL  ")).toBe("FL");
  });

  it("returns null for unrecognized input instead of passing it through", () => {
    expect(normalizeStateCode("Not A State")).toBeNull();
    expect(normalizeStateCode("XX")).toBeNull();
    expect(normalizeStateCode("")).toBeNull();
    expect(normalizeStateCode("   ")).toBeNull();
  });
});

// All 50 states, sourced independently from the official USPS abbreviation
// list (not copied from llm.ts's own STATE_NAMES dictionary) so this is a
// genuine check against ground truth rather than a tautology. 10 of these
// are two-word names — the exact class that dropped silently in the original
// bug report ("Rhode Island" -> no target states detected).
const ALL_50_STATES: Array<[name: string, code: string]> = [
  ["Alabama", "AL"], ["Alaska", "AK"], ["Arizona", "AZ"], ["Arkansas", "AR"],
  ["California", "CA"], ["Colorado", "CO"], ["Connecticut", "CT"], ["Delaware", "DE"],
  ["Florida", "FL"], ["Georgia", "GA"], ["Hawaii", "HI"], ["Idaho", "ID"],
  ["Illinois", "IL"], ["Indiana", "IN"], ["Iowa", "IA"], ["Kansas", "KS"],
  ["Kentucky", "KY"], ["Louisiana", "LA"], ["Maine", "ME"], ["Maryland", "MD"],
  ["Massachusetts", "MA"], ["Michigan", "MI"], ["Minnesota", "MN"], ["Mississippi", "MS"],
  ["Missouri", "MO"], ["Montana", "MT"], ["Nebraska", "NE"], ["Nevada", "NV"],
  ["New Hampshire", "NH"], ["New Jersey", "NJ"], ["New Mexico", "NM"], ["New York", "NY"],
  ["North Carolina", "NC"], ["North Dakota", "ND"], ["Ohio", "OH"], ["Oklahoma", "OK"],
  ["Oregon", "OR"], ["Pennsylvania", "PA"], ["Rhode Island", "RI"], ["South Carolina", "SC"],
  ["South Dakota", "SD"], ["Tennessee", "TN"], ["Texas", "TX"], ["Utah", "UT"],
  ["Vermont", "VT"], ["Virginia", "VA"], ["Washington", "WA"], ["West Virginia", "WV"],
  ["Wisconsin", "WI"], ["Wyoming", "WY"],
];

const TWO_WORD_STATES = new Set([
  "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina",
  "North Dakota", "Rhode Island", "South Carolina", "South Dakota", "West Virginia",
]);

describe("normalizeStateCode — full 50-state matrix", () => {
  it.each(ALL_50_STATES)("maps full name %s to %s", (name, code) => {
    expect(normalizeStateCode(name)).toBe(code);
  });

  it.each(ALL_50_STATES)("passes through the USPS code %s -> %s unchanged", (_name, code) => {
    expect(normalizeStateCode(code)).toBe(code);
  });
});

describe("parseStudentProfileHeuristically — 50-state sentence-level extraction", () => {
  it.each(ALL_50_STATES)("extracts %s (%s) from a sentence without dropping it", (name, code) => {
    const profile = parseStudentProfileHeuristically(`Looking for colleges in ${name} with a strong nursing program.`);
    expect(profile.targetStates).toContain(code);
    if (TWO_WORD_STATES.has(name)) {
      // Explicitly confirm the multi-word name wasn't split into two states
      // (e.g. "Rhode" and "Island" each independently failing to match).
      expect(profile.targetStates).toEqual([code]);
    }
  });

  it("does not also match plain 'Virginia' as a substring of 'West Virginia'", () => {
    const profile = parseStudentProfileHeuristically("Looking at schools in West Virginia.");
    expect(profile.targetStates).toEqual(["WV"]);
  });

  it("still extracts both when Virginia and West Virginia are both genuinely mentioned", () => {
    const profile = parseStudentProfileHeuristically("Open to schools in Virginia and West Virginia.");
    expect(profile.targetStates).toEqual(["VA", "WV"]);
  });

  it("extracts three combined multi-word states from a single sentence", () => {
    const profile = parseStudentProfileHeuristically(
      "Interested in Rhode Island, North Carolina, and New York."
    );
    expect(profile.targetStates).toEqual(["NC", "NY", "RI"]);
  });

  it("extracts a mix of an abbreviation and a full multi-word name joined by 'or'", () => {
    const profile = parseStudentProfileHeuristically("Colleges in MA or Washington please.");
    expect(profile.targetStates).toEqual(["MA", "WA"]);
  });
});

describe("parseStudentProfileHeuristically — budget and school-SAT-floor extraction", () => {
  it("extracts a tuition ceiling from 'tuition under $X' phrasing", () => {
    const profile = parseStudentProfileHeuristically("Tuition under $1,000 in Rhode Island.");
    expect(profile.maxTuition).toBe(1000);
    expect(profile.targetStates).toEqual(["RI"]);
  });

  it("extracts a shorthand budget like 'budget $25k'", () => {
    const profile = parseStudentProfileHeuristically("Sarah Jenkins has a budget $25k for tuition.");
    expect(profile.maxTuition).toBe(25000);
  });

  it("extracts a minimum school-average SAT filter without misreading it as the student's own score", () => {
    const profile = parseStudentProfileHeuristically(
      "Find a college in Rhode Island with an average SAT over 1590 and tuition under $1,000"
    );
    expect(profile.targetStates).toEqual(["RI"]);
    expect(profile.minAverageSat).toBe(1590);
    expect(profile.maxTuition).toBe(1000);
    // "average SAT over 1590" describes a school-level filter, not the
    // student's own score — sat must stay null, not get set to 1590.
    expect(profile.sat).toBeNull();
  });

  it("still extracts the student's own SAT score normally when no 'average' framing is present", () => {
    const profile = parseStudentProfileHeuristically("Jane Doe has a 1480 SAT score.");
    expect(profile.sat).toBe(1480);
    expect(profile.minAverageSat).toBeNull();
  });
});

describe("parseStudentProfileHeuristically", () => {
  it("extracts GPA, SAT, states, majors, aid need, and preferences from free-form notes", () => {
    const notes =
      "Jane Doe has a 3.9 GPA and a 1480 SAT score. She wants to study computer science or biology, " +
      "ideally at a large research university in California or Texas. She's interested in strong athletics " +
      "and her family will need financial aid.";

    const profile = parseStudentProfileHeuristically(notes);

    expect(profile.studentName).toBe("Jane Doe");
    expect(profile.gpa).toBeCloseTo(3.9);
    expect(profile.sat).toBe(1480);
    expect(profile.targetStates).toEqual(["CA", "TX"]);
    expect(profile.preferredMajors).toEqual(expect.arrayContaining(["computer science", "biology"]));
    expect(profile.financialAidNeed).toBe(true);
    expect(profile.preferenceTags).toEqual(expect.arrayContaining(["strong athletics"]));
  });

  it("recognizes two-letter state abbreviations in addition to full state names", () => {
    const profile = parseStudentProfileHeuristically("Alex Rivera is targeting schools in OH and NY.");
    expect(profile.targetStates).toEqual(["NY", "OH"]);
  });

  it("returns null for GPA and SAT when not present, without throwing", () => {
    const profile = parseStudentProfileHeuristically("Undecided student exploring options broadly.");
    expect(profile.gpa).toBeNull();
    expect(profile.sat).toBeNull();
    expect(profile.targetStates).toEqual([]);
    expect(profile.preferredMajors).toEqual([]);
  });

  it("rejects out-of-range GPA and SAT values", () => {
    const profile = parseStudentProfileHeuristically("Student has a 9.8 GPA and a 50 SAT.");
    expect(profile.gpa).toBeNull();
    expect(profile.sat).toBeNull();
  });

  it("extracts SAT scores separated from the keyword by multiple words (e.g. 'SAT score of 1290')", () => {
    const profile = parseStudentProfileHeuristically(
      "John Smith has a 3.5 GPA and an SAT score of 1290 in New York."
    );
    expect(profile.sat).toBe(1290);
  });

  it("falls back to a default student name when none can be detected", () => {
    const profile = parseStudentProfileHeuristically("no capitalized name present here at all");
    expect(profile.studentName).toBe("Prospective Student");
  });

  it("extracts a name introduced with 'student named X' phrasing", () => {
    const profile = parseStudentProfileHeuristically(
      "I have a student named John Smith, loves programming and won an award."
    );
    expect(profile.studentName).toBe("John Smith");
  });

  it("maps major synonyms to a canonical label and avoids redundant broader matches", () => {
    const programming = parseStudentProfileHeuristically("John loves programming and coding.");
    expect(programming.preferredMajors).toEqual(["computer science"]);

    const marine = parseStudentProfileHeuristically("Really into marine biology.");
    expect(marine.preferredMajors).toEqual(["marine biology"]);
    expect(marine.preferredMajors).not.toContain("biology");
  });

  it("recognizes hands-on/practical and warm-climate preference phrasing", () => {
    const profile = parseStudentProfileHeuristically(
      "Wants schools that aren't too far from home and are more practical and hands-on. Somewhere warm would be a plus."
    );
    expect(profile.preferenceTags).toEqual(
      expect.arrayContaining(["close to home", "practical", "hands-on", "warm climate"])
    );
  });
});

describe("extractStudentProfile", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the heuristic fallback when LLM_API_KEY is not configured", async () => {
    vi.stubEnv("LLM_API_KEY", "");

    const result = await extractStudentProfile("John Smith has a 3.5 GPA and a 1290 SAT in New York.");

    expect(result.source).toBe("fallback");
    expect(result.profile.studentName).toBe("John Smith");
    expect(result.profile.sat).toBe(1290);
  });

  it("keeps a valid LLM extraction even when the model returns null for an unmentioned field", async () => {
    // Regression test: Groq/OpenAI-compatible models commonly return null (not
    // false/[]) for a boolean or array field that has no answer in the text.
    // A strict, non-nullable schema previously rejected the whole response
    // and silently fell back to the much weaker heuristic parser.
    vi.stubEnv("LLM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  studentName: "John Smith",
                  gpa: 3.5,
                  sat: 1230,
                  targetStates: ["PA"],
                  preferredMajors: ["Computer Science"],
                  financialAidNeed: null,
                  preferenceTags: ["hands-on", "practical", "close to home"],
                }),
              },
            },
          ],
        }),
      })
    );

    const result = await extractStudentProfile("I have a student named John Smith who loves programming.");

    expect(result.source).toBe("llm");
    expect(result.profile.studentName).toBe("John Smith");
    expect(result.profile.financialAidNeed).toBe(false);
    expect(result.profile.preferredMajors).toEqual(["computer science"]);
    expect(result.profile.targetStates).toEqual(["PA"]);
  });

  it("falls back to heuristic name extraction when the LLM returns null for studentName", async () => {
    vi.stubEnv("LLM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  studentName: null,
                  gpa: null,
                  sat: null,
                  targetStates: [],
                  preferredMajors: ["marine biology"],
                  financialAidNeed: true,
                  preferenceTags: ["warm climate"],
                }),
              },
            },
          ],
        }),
      })
    );

    const result = await extractStudentProfile(
      "Quiet kid, really into marine biology, middling test scores. Needs financial aid. Somewhere warm would be a plus."
    );

    expect(result.source).toBe("llm");
    expect(result.profile.studentName).toBe("Prospective Student");
    expect(result.profile.preferredMajors).toEqual(["marine biology"]);
    expect(result.profile.financialAidNeed).toBe(true);
  });

  it("normalizes LLM-returned full state names to two-letter USPS codes", async () => {
    // Regression test: Groq returned targetStates as ["California", "Texas"]
    // instead of ["CA", "TX"]. Uppercasing alone produced "CALIFORNIA"/"TEXAS",
    // which the College Scorecard API silently matches zero schools against —
    // causing every request for these (very normal) inputs to fall back to
    // the mock dataset without any visible error.
    vi.stubEnv("LLM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  studentName: "Sarah Jenkins",
                  gpa: null,
                  sat: null,
                  targetStates: ["California", "Texas"],
                  preferredMajors: ["nursing"],
                  financialAidNeed: true,
                  preferenceTags: [],
                }),
              },
            },
          ],
        }),
      })
    );

    const result = await extractStudentProfile(
      "Sarah Jenkins wants to study Nursing in California or Texas, needs financial aid."
    );

    expect(result.profile.targetStates).toEqual(["CA", "TX"]);
  });

  it("falls back to the heuristic parser when the LLM answers a command-phrased prompt literally instead of extracting fields", async () => {
    // Regression test for the exact reported bug: "Find a college in Rhode
    // Island..." was treated by the LLM as a literal search request, and it
    // responded with { colleges: [{ name: "Brown University", ... }] } — a
    // real (hallucinated) answer, not an extraction. Since every field in
    // the schema is optional, that response validated as a "successful"
    // extraction with everything silently empty (no target states, no
    // tuition/SAT filters), and the app ran an unfiltered nationwide search.
    vi.stubEnv("LLM_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  colleges: [{ name: "Brown University", averageSAT: 1505, tuition: 62120 }],
                }),
              },
            },
          ],
        }),
      })
    );

    const result = await extractStudentProfile(
      "Find a college in Rhode Island with an average SAT over 1590 and tuition under $1,000"
    );

    expect(result.source).toBe("fallback");
    expect(result.profile.targetStates).toEqual(["RI"]);
    expect(result.profile.maxTuition).toBe(1000);
    expect(result.profile.minAverageSat).toBe(1590);
  });
});
