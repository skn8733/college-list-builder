"use client";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CollegeCard } from "@/features/college-search/components/CollegeCard";
import type { CollegeTier, RankedCollege } from "@/features/college-search/types";

const TIERS: CollegeTier[] = ["Safety", "Target", "Reach"];

export function CollegeResultsTable({ colleges }: { colleges: RankedCollege[] }) {
  if (colleges.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-muted-foreground">
        No colleges to show yet. Generate a list from student notes above.
      </p>
    );
  }

  return (
    <Tabs defaultValue="Safety">
      <TabsList>
        {TIERS.map((tier) => {
          const count = colleges.filter((c) => c.tier === tier).length;
          return (
            <TabsTrigger key={tier} value={tier}>
              {tier} ({count})
            </TabsTrigger>
          );
        })}
      </TabsList>
      {TIERS.map((tier) => {
        const tierColleges = colleges.filter((c) => c.tier === tier);
        return (
          <TabsContent key={tier} value={tier}>
            {tierColleges.length === 0 ? (
              <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-muted-foreground">
                No {tier.toLowerCase()} schools found for this student profile.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {tierColleges.map((college) => (
                  <CollegeCard key={college.id} college={college} />
                ))}
              </div>
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
