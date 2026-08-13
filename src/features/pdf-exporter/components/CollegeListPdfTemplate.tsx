import { Document, Page, View, Text, StyleSheet } from "@react-pdf/renderer";

import type { StudentProfile } from "@/features/counselor-input/types";
import type { CollegeTier, RankedCollege } from "@/features/college-search/types";

const TIER_ORDER: CollegeTier[] = ["Safety", "Target", "Reach"];

const TIER_COLORS: Record<CollegeTier, string> = {
  Safety: "#16A34A",
  Target: "#4F46E5",
  Reach: "#EA580C",
};

/** Caps schools shown per tier in the printable report so it stays scannable;
 * rankColleges already sorts each tier by closeness of fit, so this keeps the
 * strongest matches. The full list remains browsable in the web workspace. */
const MAX_SCHOOLS_PER_TIER = 10;

const styles = StyleSheet.create({
  page: {
    padding: 32,
    fontSize: 10,
    fontFamily: "Helvetica",
    color: "#0F172A",
  },
  headerBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "#4F46E5",
    paddingBottom: 10,
    marginBottom: 16,
  },
  brand: {
    fontSize: 16,
    fontWeight: 700,
    color: "#4F46E5",
  },
  brandSub: {
    fontSize: 9,
    color: "#64748B",
    marginTop: 2,
  },
  dateText: {
    fontSize: 9,
    color: "#64748B",
  },
  profileBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 12,
    marginBottom: 18,
  },
  profileTitle: {
    fontSize: 12,
    fontWeight: 700,
    marginBottom: 6,
  },
  profileRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  profileItem: {
    fontSize: 9,
    marginRight: 14,
    marginBottom: 4,
  },
  profileLabel: {
    color: "#64748B",
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: 700,
    marginBottom: 8,
    marginTop: 14,
  },
  schoolCard: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderLeftWidth: 3,
    borderRadius: 4,
    padding: 10,
    marginBottom: 8,
  },
  schoolHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 6,
  },
  schoolName: {
    fontSize: 11,
    fontWeight: 700,
  },
  schoolLocation: {
    fontSize: 9,
    color: "#64748B",
    marginTop: 1,
  },
  tierBadge: {
    fontSize: 7,
    fontWeight: 700,
    color: "#FFFFFF",
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: 3,
    textTransform: "uppercase",
  },
  statsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    paddingBottom: 6,
    marginBottom: 6,
  },
  statItem: {
    fontSize: 8,
    color: "#334155",
    marginRight: 14,
  },
  statLabel: {
    fontSize: 7,
    color: "#94A3B8",
    textTransform: "uppercase",
  },
  rationale: {
    fontSize: 9,
    color: "#334155",
    lineHeight: 1.4,
  },
  truncatedNote: {
    fontSize: 8,
    color: "#94A3B8",
    marginTop: 2,
    marginBottom: 10,
  },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 32,
    right: 32,
    fontSize: 8,
    color: "#94A3B8",
    textAlign: "center",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
    paddingTop: 6,
  },
});

function formatCurrency(value: number | null): string {
  return value === null ? "N/A" : `$${value.toLocaleString()}`;
}

function SchoolCard({ college }: { college: RankedCollege }) {
  return (
    <View style={[styles.schoolCard, { borderLeftColor: TIER_COLORS[college.tier] }]} wrap={false}>
      <View style={styles.schoolHeaderRow}>
        <View>
          <Text style={styles.schoolName}>{college.name}</Text>
          <Text style={styles.schoolLocation}>
            {[college.city, college.state].filter(Boolean).join(", ") || "Location unreported"}
          </Text>
        </View>
        <Text style={[styles.tierBadge, { backgroundColor: TIER_COLORS[college.tier] }]}>{college.tier}</Text>
      </View>

      <View style={styles.statsRow}>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>Admit Rate: </Text>
          {college.admissionRate !== null ? `${Math.round(college.admissionRate * 100)}%` : "N/A"}
        </Text>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>SAT Range: </Text>
          {college.satRangeLow !== null && college.satRangeHigh !== null
            ? `${college.satRangeLow}-${college.satRangeHigh}`
            : "N/A"}
        </Text>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>In-State Tuition: </Text>
          {formatCurrency(college.inStateTuition)}
        </Text>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>Out-of-State Tuition: </Text>
          {formatCurrency(college.outOfStateTuition)}
        </Text>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>Net Price: </Text>
          {formatCurrency(college.netPrice)}
        </Text>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>Completion Rate: </Text>
          {college.completionRate !== null ? `${Math.round(college.completionRate * 100)}%` : "N/A"}
        </Text>
        <Text style={styles.statItem}>
          <Text style={styles.statLabel}>Median Earnings (10yr): </Text>
          {formatCurrency(college.medianEarnings)}
        </Text>
      </View>

      <Text style={styles.rationale}>{college.rationale}</Text>
    </View>
  );
}

function TierSection({ tier, colleges }: { tier: CollegeTier; colleges: RankedCollege[] }) {
  if (colleges.length === 0) return null;
  const shown = colleges.slice(0, MAX_SCHOOLS_PER_TIER);
  const remaining = colleges.length - shown.length;

  return (
    <View>
      <Text style={[styles.sectionTitle, { color: TIER_COLORS[tier] }]}>
        {tier} Schools ({colleges.length})
      </Text>
      {shown.map((college) => (
        <SchoolCard key={college.id} college={college} />
      ))}
      {remaining > 0 && (
        <Text style={styles.truncatedNote}>
          +{remaining} more {tier.toLowerCase()} school{remaining === 1 ? "" : "s"} available in the
          workspace, not shown in this report.
        </Text>
      )}
    </View>
  );
}

export function CollegeListPdfTemplate({
  profile,
  colleges,
  counselorName,
}: {
  profile: StudentProfile;
  colleges: RankedCollege[];
  counselorName?: string;
}) {
  const generatedOn = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return (
    <Document title={`College List - ${profile.studentName}`}>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.headerBar}>
          <View>
            <Text style={styles.brand}>College List Builder</Text>
            <Text style={styles.brandSub}>
              {counselorName ? `Prepared by ${counselorName}` : "Counselor Recommendation Report"}
            </Text>
          </View>
          <Text style={styles.dateText}>Generated {generatedOn}</Text>
        </View>

        <View style={styles.profileBox}>
          <Text style={styles.profileTitle}>{profile.studentName}</Text>
          <View style={styles.profileRow}>
            <Text style={styles.profileItem}>
              <Text style={styles.profileLabel}>GPA: </Text>
              {profile.gpa !== null ? profile.gpa.toFixed(2) : "N/A"}
            </Text>
            <Text style={styles.profileItem}>
              <Text style={styles.profileLabel}>SAT: </Text>
              {profile.sat !== null ? profile.sat : "N/A"}
            </Text>
            <Text style={styles.profileItem}>
              <Text style={styles.profileLabel}>Target States: </Text>
              {profile.targetStates.length > 0 ? profile.targetStates.join(", ") : "Any"}
            </Text>
            <Text style={styles.profileItem}>
              <Text style={styles.profileLabel}>Preferred Majors: </Text>
              {profile.preferredMajors.length > 0 ? profile.preferredMajors.join(", ") : "Undecided"}
            </Text>
            <Text style={styles.profileItem}>
              <Text style={styles.profileLabel}>Financial Aid Need: </Text>
              {profile.financialAidNeed ? "Yes" : "No"}
            </Text>
          </View>
        </View>

        {TIER_ORDER.map((tier) => (
          <TierSection key={tier} tier={tier} colleges={colleges.filter((c) => c.tier === tier)} />
        ))}

        <Text style={styles.footer} fixed>
          Synthetic student profile for demonstration purposes. College data sourced from the U.S.
          College Scorecard where available.
        </Text>
      </Page>
    </Document>
  );
}
