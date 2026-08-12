import { z } from "zod";

import type { StudentProfile, StudentProfileExtraction } from "@/features/counselor-input/types";

/**
 * All fields optional/nullable on purpose: LLMs frequently return `null` for a
 * field that genuinely has no answer in the source text (e.g. financialAidNeed
 * when aid was never mentioned, studentName when no name was given). A strict
 * schema would reject the entire response over one such field and silently
 * discard an otherwise-correct extraction. Individual fields are normalized to
 * safe defaults in normalizeLlmProfile below.
 */
const llmResponseSchema = z.object({
  studentName: z.string().nullable().optional(),
  gpa: z.number().nullable().optional(),
  sat: z.number().nullable().optional(),
  targetStates: z.array(z.string()).nullable().optional(),
  preferredMajors: z.array(z.string()).nullable().optional(),
  financialAidNeed: z.boolean().nullable().optional(),
  preferenceTags: z.array(z.string()).nullable().optional(),
});

type LlmResponse = z.infer<typeof llmResponseSchema>;

const SYSTEM_PROMPT = `You are a structured data extraction engine for a college counseling workspace.
Read the counselor's free-form notes about a (synthetic/fictional) student and extract ONLY the facts
explicitly present or clearly implied in the text. Never invent GPA, SAT scores, or preferences that
are not stated; use null or an empty array when something isn't mentioned. Infer a canonical major
name from context when possible (e.g. "loves programming" -> "computer science", "into marine
biology" -> "marine biology"). Respond with strict JSON matching this schema and nothing else:

{
  "studentName": string | null,
  "gpa": number | null,
  "sat": number | null,
  "targetStates": string[],
  "preferredMajors": string[],
  "financialAidNeed": boolean | null,
  "preferenceTags": string[]
}`;

const STATE_NAMES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
  montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ",
  "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC",
  "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT",
  virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};

const STATE_ABBREVIATIONS = new Set(Object.values(STATE_NAMES));

interface KeywordDefinition {
  canonical: string;
  triggers: string[];
}

const MAJOR_DEFINITIONS: KeywordDefinition[] = [
  {
    canonical: "computer science",
    triggers: [
      "computer science", "programming", "coding", "comp sci", "software engineering",
      "software development", "app development", "web development", "app challenge",
    ],
  },
  { canonical: "marine biology", triggers: ["marine biology", "marine science"] },
  { canonical: "biomedical engineering", triggers: ["biomedical engineering"] },
  { canonical: "mechanical engineering", triggers: ["mechanical engineering"] },
  { canonical: "electrical engineering", triggers: ["electrical engineering"] },
  { canonical: "engineering", triggers: ["engineering"] },
  { canonical: "biology", triggers: ["biology", "bio major", "pre-med", "premed"] },
  { canonical: "chemistry", triggers: ["chemistry"] },
  { canonical: "physics", triggers: ["physics"] },
  { canonical: "mathematics", triggers: ["mathematics", "math major"] },
  { canonical: "economics", triggers: ["economics", "econ"] },
  { canonical: "business", triggers: ["business"] },
  { canonical: "finance", triggers: ["finance"] },
  { canonical: "psychology", triggers: ["psychology", "psych"] },
  { canonical: "political science", triggers: ["political science", "poli sci"] },
  { canonical: "nursing", triggers: ["nursing"] },
  { canonical: "english", triggers: ["english"] },
  { canonical: "history", triggers: ["history"] },
  { canonical: "art history", triggers: ["art history"] },
  { canonical: "communications", triggers: ["communications"] },
  { canonical: "journalism", triggers: ["journalism"] },
  { canonical: "environmental science", triggers: ["environmental science"] },
  { canonical: "sociology", triggers: ["sociology"] },
  { canonical: "neuroscience", triggers: ["neuroscience"] },
  { canonical: "architecture", triggers: ["architecture"] },
  { canonical: "film", triggers: ["film"] },
  { canonical: "music", triggers: ["music"] },
];

const PREFERENCE_DEFINITIONS: KeywordDefinition[] = [
  { canonical: "small campus", triggers: ["small campus"] },
  { canonical: "large campus", triggers: ["large campus"] },
  { canonical: "urban", triggers: ["urban"] },
  { canonical: "suburban", triggers: ["suburban"] },
  { canonical: "rural", triggers: ["rural"] },
  { canonical: "liberal arts", triggers: ["liberal arts"] },
  { canonical: "research university", triggers: ["research university"] },
  { canonical: "greek life", triggers: ["greek life"] },
  { canonical: "d1 sports", triggers: ["d1 sports", "division i athletics"] },
  { canonical: "strong athletics", triggers: ["strong athletics"] },
  { canonical: "study abroad", triggers: ["study abroad"] },
  { canonical: "diverse", triggers: ["diverse"] },
  {
    canonical: "close to home",
    triggers: [
      "close to home", "near home", "nearby home",
      "not too far from home", "not far from home",
      "aren't too far from home", "isn't too far from home",
      "don't want to go too far", "doesn't want to go too far",
    ],
  },
  { canonical: "far from home", triggers: ["far from home", "away from home"] },
  { canonical: "small classes", triggers: ["small classes"] },
  { canonical: "religious affiliation", triggers: ["religious affiliation"] },
  { canonical: "internship opportunities", triggers: ["internship opportunities", "internships"] },
  { canonical: "co-op program", triggers: ["co-op program", "co-op"] },
  { canonical: "hands-on", triggers: ["hands-on", "hands on"] },
  { canonical: "practical", triggers: ["practical"] },
  {
    canonical: "warm climate",
    triggers: ["warm climate", "warm weather", "somewhere warm", "sunny", "warm location"],
  },
  { canonical: "cold climate", triggers: ["cold climate", "cold weather", "somewhere cold", "snowy"] },
];

/** Warm-climate states used to bias the Scorecard query when a student has no
 * explicit target state but expressed a preference for warm weather. */
export const WARM_CLIMATE_STATES = ["FL", "CA", "TX", "AZ", "HI", "GA", "SC", "NV", "NM", "LA", "MS", "AL", "NC"];

function matchKeywordDefinitions(text: string, definitions: KeywordDefinition[]): string[] {
  const lower = text.toLowerCase();
  const matched = new Set<string>();

  for (const def of definitions) {
    if (def.triggers.some((trigger) => lower.includes(trigger))) {
      matched.add(def.canonical);
    }
  }

  // Drop broader canonicals subsumed by a more specific match already found
  // (e.g. "biology" is dropped when "marine biology" also matched).
  return Array.from(matched).filter(
    (candidate) => !Array.from(matched).some((other) => other !== candidate && other.includes(candidate))
  );
}

function extractStudentName(text: string): string | null {
  const labeled = text.match(
    /\b(?:student|name)\b(?:\s+(?:is|named|called))?\s*[:\-]?\s*([A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]+){0,2})/
  );
  if (labeled) return labeled[1].trim();

  const namedPattern = text.match(/\bnamed\s+([A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]+){0,2})/);
  if (namedPattern) return namedPattern[1].trim();

  const leadingName = text.match(/^([A-Z][a-zA-Z'.-]+(?:\s+[A-Z][a-zA-Z'.-]+){1,2})\b/);
  if (leadingName) return leadingName[1].trim();

  const inlineName = text.match(
    /\b([A-Z][a-z]+\s+[A-Z][a-z]+)\b(?=[,\s]+(?:is|has|wants|hopes|would|loves|likes))/
  );
  if (inlineName) return inlineName[1].trim();

  return null;
}

function extractGpa(text: string): number | null {
  const match = text.match(/(\d(?:\.\d{1,2})?)\s*(?:\/\s*4(?:\.0)?)?\s*gpa/i) ||
    text.match(/gpa\s*(?:of|is|:)?\s*(\d(?:\.\d{1,2})?)/i);
  if (!match) return null;
  const value = parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 && value <= 4.33 ? value : null;
}

function extractSat(text: string): number | null {
  const match =
    text.match(/\bsat\b[^\d]{0,20}(\d{3,4})\b/i) || text.match(/\b(\d{3,4})\b[^\d]{0,10}sat\b/i);
  if (!match) return null;
  const value = parseInt(match[1], 10);
  return value >= 400 && value <= 1600 ? value : null;
}

function extractTargetStates(text: string): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  for (const [name, abbr] of Object.entries(STATE_NAMES)) {
    if (new RegExp(`\\b${name}\\b`, "i").test(lower)) {
      found.add(abbr);
    }
  }

  const abbrMatches = text.match(/\b[A-Z]{2}\b/g) ?? [];
  for (const abbr of abbrMatches) {
    if (STATE_ABBREVIATIONS.has(abbr)) {
      found.add(abbr);
    }
  }

  return Array.from(found).sort();
}

function extractPreferredMajors(text: string): string[] {
  return matchKeywordDefinitions(text, MAJOR_DEFINITIONS);
}

function extractFinancialAidNeed(text: string): boolean {
  return /financial aid|need[\s-]based aid|scholarship|cost[\s-]conscious|tuition assistance|can't afford|limited budget/i.test(
    text
  );
}

function extractPreferenceTags(text: string): string[] {
  const matched = matchKeywordDefinitions(text, PREFERENCE_DEFINITIONS);

  // "aren't/isn't too far from home" legitimately matches both "close to
  // home" (via its negated trigger) and "far from home" (via the bare
  // substring "far from home" inside it). The negated match is more
  // specific, so it wins and the contradictory tag is dropped.
  if (matched.includes("close to home") && matched.includes("far from home")) {
    return matched.filter((tag) => tag !== "far from home");
  }

  return matched;
}

export function parseStudentProfileHeuristically(rawNotes: string): StudentProfile {
  return {
    studentName: extractStudentName(rawNotes) ?? "Prospective Student",
    gpa: extractGpa(rawNotes),
    sat: extractSat(rawNotes),
    targetStates: extractTargetStates(rawNotes),
    preferredMajors: extractPreferredMajors(rawNotes),
    financialAidNeed: extractFinancialAidNeed(rawNotes),
    preferenceTags: extractPreferenceTags(rawNotes),
  };
}

function dedupeNormalized(values: string[] | null | undefined, casing: "upper" | "lower"): string[] {
  const normalized = (values ?? [])
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => (casing === "upper" ? v.toUpperCase() : v.toLowerCase()));
  return Array.from(new Set(normalized)).sort();
}

/**
 * Fills in any field the LLM left null/empty with a heuristic re-extraction
 * from the same notes, rather than discarding a mostly-correct LLM response.
 */
function normalizeLlmProfile(parsed: LlmResponse, rawNotes: string): StudentProfile {
  const name = parsed.studentName?.trim();

  return {
    studentName: name && name.length > 0 ? name : extractStudentName(rawNotes) ?? "Prospective Student",
    gpa: parsed.gpa ?? extractGpa(rawNotes),
    sat: parsed.sat ?? extractSat(rawNotes),
    targetStates: dedupeNormalized(parsed.targetStates, "upper"),
    preferredMajors: dedupeNormalized(parsed.preferredMajors, "lower"),
    financialAidNeed: parsed.financialAidNeed ?? extractFinancialAidNeed(rawNotes),
    preferenceTags: dedupeNormalized(parsed.preferenceTags, "lower"),
  };
}

async function callLlmApi(rawNotes: string): Promise<StudentProfile> {
  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = process.env.LLM_API_BASE_URL ?? "https://api.groq.com/openai/v1/chat/completions";
  const model = process.env.LLM_MODEL ?? "llama-3.3-70b-versatile";

  const response = await fetch(baseUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: rawNotes },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`LLM request failed with status ${response.status}`);
  }

  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new Error("LLM response did not include message content");
  }

  const result = llmResponseSchema.safeParse(JSON.parse(content));
  if (!result.success) {
    throw new Error(`LLM response did not match expected schema: ${result.error.message}`);
  }

  return normalizeLlmProfile(result.data, rawNotes);
}

/**
 * Converts a counselor's free-form student notes into a strict StudentProfile.
 * Uses the configured LLM as a JSON parser only; falls back to a deterministic
 * heuristic extractor when no API key is configured or the LLM call fails.
 */
export async function extractStudentProfile(rawNotes: string): Promise<StudentProfileExtraction> {
  if (!process.env.LLM_API_KEY) {
    return { profile: parseStudentProfileHeuristically(rawNotes), source: "fallback" };
  }

  try {
    const profile = await callLlmApi(rawNotes);
    return { profile, source: "llm" };
  } catch (error) {
    console.error("LLM extraction failed, falling back to heuristic parser:", error);
    return { profile: parseStudentProfileHeuristically(rawNotes), source: "fallback" };
  }
}
