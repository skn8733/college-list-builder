import { afterEach, describe, expect, it, vi } from "vitest";

import { extractStudentProfile, parseStudentProfileHeuristically } from "@/lib/llm";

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
});
