import type { StudentProfile } from "@/features/counselor-input/types";
import type { College, CollegeTier, RankedCollege } from "@/features/college-search/types";

const SAFETY_THRESHOLD = 0.3;
const REACH_THRESHOLD = -0.3;

interface Signal {
  score: number;
  weight: number;
}

function combinedSatRange(college: College): { low: number | null; high: number | null } {
  const hasReading = college.satReading25 !== null && college.satReading75 !== null;
  const hasMath = college.satMath25 !== null && college.satMath75 !== null;

  if (hasReading && hasMath) {
    return {
      low: (college.satReading25 as number) + (college.satMath25 as number),
      high: (college.satReading75 as number) + (college.satMath75 as number),
    };
  }
  if (hasReading) {
    return { low: college.satReading25, high: college.satReading75 };
  }
  if (hasMath) {
    return { low: college.satMath25, high: college.satMath75 };
  }
  return { low: null, high: null };
}

function satSignal(studentSat: number | null, low: number | null, high: number | null): Signal | null {
  if (studentSat === null || low === null || high === null) return null;
  if (studentSat >= high) return { score: 1, weight: 1 };
  if (studentSat <= low) return { score: -1, weight: 1 };
  const midpoint = (low + high) / 2;
  const position = (studentSat - midpoint) / ((high - low) / 2 || 1);
  return { score: Math.max(-1, Math.min(1, position)), weight: 1 };
}

function admissionRateSignal(admissionRate: number | null): Signal | null {
  if (admissionRate === null) return null;
  if (admissionRate >= 0.5) return { score: 1, weight: 1 };
  if (admissionRate <= 0.2) return { score: -1, weight: 1 };
  const position = (admissionRate - 0.35) / 0.15;
  return { score: Math.max(-1, Math.min(1, position)), weight: 1 };
}

function gpaSignal(gpa: number | null): Signal | null {
  if (gpa === null) return null;
  if (gpa >= 3.7) return { score: 1, weight: 0.5 };
  if (gpa < 3.0) return { score: -1, weight: 0.5 };
  const position = (gpa - 3.35) / 0.35;
  return { score: Math.max(-1, Math.min(1, position)), weight: 0.5 };
}

function classifyScore(score: number | null): CollegeTier {
  if (score === null) return "Target";
  if (score >= SAFETY_THRESHOLD) return "Safety";
  if (score <= REACH_THRESHOLD) return "Reach";
  return "Target";
}

function formatPercent(value: number | null): string {
  return value === null ? "an unreported admission rate" : `a ${Math.round(value * 100)}% admission rate`;
}

/** Below this share of degrees, a nonzero-but-tiny program presence isn't
 * worth calling out as a meaningful fit signal in the rationale. */
const MEANINGFUL_PROGRAM_SHARE = 0.03;

/**
 * Appends a data-backed clause connecting the school to something the
 * student actually asked for: major relevance (when the school reports a
 * meaningful share of degrees in the mapped program category — see
 * scorecard.ts's MAJOR_TO_PROGRAM_CATEGORY), a target state match, or
 * affordability when financial aid was flagged as a need. The major clause
 * is deliberately hedged ("fields related to X") rather than claiming the
 * school "has" the specific program — the underlying data is a broad 2-digit
 * CIP category, not confirmation of an exact major.
 */
function buildFitClause(profile: StudentProfile, college: College): string {
  if (
    college.relevantProgramPercentage !== null &&
    college.relevantProgramPercentage >= MEANINGFUL_PROGRAM_SHARE &&
    profile.preferredMajors.length > 0
  ) {
    const percent = Math.round(college.relevantProgramPercentage * 100);
    return ` It also awards roughly ${percent}% of degrees in fields related to ${profile.preferredMajors[0]}, consistent with the requested focus.`;
  }

  if (college.state && profile.targetStates.includes(college.state)) {
    return ` It's also in ${college.state}, one of the requested target states.`;
  }

  if (profile.financialAidNeed && college.inStateTuition !== null) {
    return college.inStateTuition <= 15000
      ? ` At $${college.inStateTuition.toLocaleString()} in-state tuition, it's relatively affordable given the stated financial aid need.`
      : ` At $${college.inStateTuition.toLocaleString()} in-state tuition, need-based aid would likely be important here.`;
  }

  return "";
}

function buildRationale(
  profile: StudentProfile,
  college: College,
  tier: CollegeTier,
  satLow: number | null,
  satHigh: number | null
): string {
  const name = profile.studentName || "This student";
  const admitPart = formatPercent(college.admissionRate);
  const hasSatComparison = profile.sat !== null && satLow !== null && satHigh !== null;
  const fitClause = buildFitClause(profile, college);

  let base: string;
  if (hasSatComparison) {
    const satPart = `a combined SAT range of ${satLow}–${satHigh}`;
    switch (tier) {
      case "Safety":
        base = `${name}'s ${profile.sat} SAT comfortably exceeds ${college.name}'s ${satPart} and ${admitPart}, making admission highly likely.`;
        break;
      case "Reach":
        base = `${name}'s ${profile.sat} SAT falls below ${college.name}'s ${satPart}, and with ${admitPart}, admission is competitive but not out of reach.`;
        break;
      case "Target":
      default:
        base = `${name}'s ${profile.sat} SAT aligns closely with ${college.name}'s ${satPart} and ${admitPart}, making this a well-matched target school.`;
    }
  } else {
    switch (tier) {
      case "Safety":
        base = `With ${admitPart}, ${college.name} is a likely Safety option for ${name} based on available admissions data.`;
        break;
      case "Reach":
        base = `${college.name} is highly selective (${admitPart}), making it a Reach for ${name} based on available admissions data.`;
        break;
      case "Target":
      default:
        base = `${college.name} looks like a reasonable Target for ${name}, though SAT range data wasn't available to compare directly.`;
    }
  }

  return base + fitClause;
}

/**
 * Classifies a college as Safety, Target, or Reach for a given student
 * profile using SAT percentile range and admission rate (with GPA as a
 * lighter secondary signal). Missing data points are skipped rather than
 * treated as zero so schools with incomplete reporting never throw and
 * default to a neutral "Target" classification when no signal is available.
 */
export function classifyCollege(profile: StudentProfile, college: College): RankedCollege {
  const { low, high } = combinedSatRange(college);

  const signals = [
    satSignal(profile.sat, low, high),
    admissionRateSignal(college.admissionRate),
    gpaSignal(profile.gpa),
  ].filter((s): s is Signal => s !== null);

  const totalWeight = signals.reduce((sum, s) => sum + s.weight, 0);
  const weightedScore = totalWeight > 0 ? signals.reduce((sum, s) => sum + s.score * s.weight, 0) / totalWeight : null;

  const tier = classifyScore(weightedScore);
  const rationale = buildRationale(profile, college, tier, low, high);

  return {
    ...college,
    tier,
    rationale,
    satRangeLow: low,
    satRangeHigh: high,
    matchScore: weightedScore,
  };
}

const TIER_IDEAL_SCORE: Record<CollegeTier, number> = {
  Safety: SAFETY_THRESHOLD,
  Target: 0,
  Reach: REACH_THRESHOLD,
};

/**
 * Ranks and sorts colleges so the closest-fit school within each tier comes
 * first (e.g. the most competitive Safety, the most attainable Reach, the
 * most centered Target) rather than leaving them in arbitrary API order.
 * Colleges with no usable signal (matchScore null) sort last within their tier.
 */
export function rankColleges(profile: StudentProfile, colleges: College[]): RankedCollege[] {
  return colleges
    .map((college) => classifyCollege(profile, college))
    .sort((a, b) => {
      const aDistance = a.matchScore === null ? Infinity : Math.abs(a.matchScore - TIER_IDEAL_SCORE[a.tier]);
      const bDistance = b.matchScore === null ? Infinity : Math.abs(b.matchScore - TIER_IDEAL_SCORE[b.tier]);
      return aDistance - bDistance;
    });
}
