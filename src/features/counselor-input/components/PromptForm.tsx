"use client";

import { Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import type { PromptTemplate } from "@/features/counselor-input/types";

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: "stem-instate",
    label: "STEM, in-state focus",
    description: "High-achieving student targeting in-state public research universities.",
    prompt:
      "Jane Doe has a 3.9 GPA and a 1480 SAT score. She wants to study computer science or biomedical engineering, ideally at a large research university in California or Texas. She's interested in strong athletics and internship opportunities and her family will need financial aid.",
  },
  {
    id: "liberal-arts",
    label: "Liberal arts, small campus",
    description: "Well-rounded student who prefers a small, close-knit community.",
    prompt:
      "John Smith has a 3.5 GPA and an SAT score of 1290. He's interested in English, history, and political science at a small liberal arts college with small classes, ideally in New York, Massachusetts, or Pennsylvania. He wants a close to home option and diverse student body.",
  },
  {
    id: "undecided-budget",
    label: "Undecided, budget-conscious",
    description: "Exploratory student prioritizing affordability over prestige.",
    prompt:
      "Alex Rivera has a 3.2 GPA and a 1120 SAT. Still undecided on a major but leaning toward business or psychology. Family is cost-conscious and needs significant financial aid. Prefers a suburban campus, open to Ohio, Michigan, or Illinois.",
  },
];

interface PromptFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  isLoading: boolean;
}

export function PromptForm({ value, onChange, onSubmit, isLoading }: PromptFormProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Student Notes</CardTitle>
        <CardDescription>
          Paste free-form counselor notes about a synthetic/fictional student, or start from a template.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-2 sm:grid-cols-3">
          {PROMPT_TEMPLATES.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => onChange(template.prompt)}
              className="rounded-md border border-slate-200 bg-slate-50 p-3 text-left text-sm transition-colors hover:border-primary hover:bg-secondary"
            >
              <p className="font-medium text-foreground">{template.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{template.description}</p>
            </button>
          ))}
        </div>

        <Textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. Jane Doe has a 3.9 GPA, 1480 SAT, wants computer science in California..."
          className="min-h-40"
        />

        <div className="flex justify-end">
          <Button onClick={onSubmit} disabled={isLoading || value.trim().length === 0}>
            {isLoading ? (
              <>
                <Loader2 className="animate-spin" />
                Generating list...
              </>
            ) : (
              <>
                <Sparkles />
                Generate College List
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
