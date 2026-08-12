export interface StudentProfile {
  studentName: string;
  gpa: number | null;
  sat: number | null;
  targetStates: string[];
  preferredMajors: string[];
  financialAidNeed: boolean;
  preferenceTags: string[];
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
