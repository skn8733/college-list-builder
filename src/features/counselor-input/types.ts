export interface StudentProfile {
  studentName: string;
  gpa: number | null;
  sat: number | null;
  targetStates: string[];
  preferredMajors: string[];
  financialAidNeed: boolean;
  preferenceTags: string[];
  /** Hard tuition ceiling extracted from notes (e.g. "budget $25k", "tuition under $1,000"). */
  maxTuition: number | null;
  /** Minimum school-average SAT requested as a search filter (e.g. "average SAT over 1590") —
   * distinct from `sat`, which is the student's own score used for Safety/Target/Reach ranking. */
  minAverageSat: number | null;
}

export type ExtractionSource = "llm" | "fallback";

export interface StudentProfileExtraction {
  profile: StudentProfile;
  source: ExtractionSource;
}

export interface PromptTemplate {
  id: string;
  label: string;
  description: string;
  prompt: string;
}
