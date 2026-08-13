import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { RankedCollege } from "@/features/college-search/types";

const TIER_BADGE_VARIANT = {
  Safety: "safety",
  Target: "target",
  Reach: "reach",
} as const;

function formatCurrency(value: number | null): string {
  if (value === null) return "N/A";
  return `$${value.toLocaleString()}`;
}

export function CollegeCard({ college }: { college: RankedCollege }) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="text-base">{college.name}</CardTitle>
          <CardDescription>
            {[college.city, college.state].filter(Boolean).join(", ") || "Location unreported"}
          </CardDescription>
        </div>
        <Badge variant={TIER_BADGE_VARIANT[college.tier]}>{college.tier}</Badge>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 text-sm">
        <div className="grid grid-cols-2 gap-2 text-muted-foreground">
          <div>
            <p className="text-xs uppercase tracking-wide">Admission Rate</p>
            <p className="font-medium text-foreground">
              {college.admissionRate !== null ? `${Math.round(college.admissionRate * 100)}%` : "N/A"}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide">SAT Range</p>
            <p className="font-medium text-foreground">
              {college.satRangeLow !== null && college.satRangeHigh !== null
                ? `${college.satRangeLow}–${college.satRangeHigh}`
                : "N/A"}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide">In-State Tuition</p>
            <p className="font-medium text-foreground">{formatCurrency(college.inStateTuition)}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide">Out-of-State Tuition</p>
            <p className="font-medium text-foreground">{formatCurrency(college.outOfStateTuition)}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide">Net Price (After Aid)</p>
            <p className="font-medium text-foreground">{formatCurrency(college.netPrice)}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide">Completion Rate</p>
            <p className="font-medium text-foreground">
              {college.completionRate !== null ? `${Math.round(college.completionRate * 100)}%` : "N/A"}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wide">Median Earnings (10yr)</p>
            <p className="font-medium text-foreground">{formatCurrency(college.medianEarnings)}</p>
          </div>
        </div>
        <p className="mt-auto rounded-md bg-slate-50 p-2.5 text-xs text-slate-600">{college.rationale}</p>
      </CardContent>
    </Card>
  );
}
