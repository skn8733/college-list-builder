"use client";

import { useState } from "react";
import { X, Pencil, Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { StudentProfile } from "@/features/counselor-input/types";

interface InferredBadgesProps {
  profile: StudentProfile;
  onChange: (profile: StudentProfile) => void;
}

type ListField = "targetStates" | "preferredMajors" | "preferenceTags";

const LIST_FIELD_LABELS: Record<ListField, string> = {
  targetStates: "Target States",
  preferredMajors: "Preferred Majors",
  preferenceTags: "Preferences",
};

function EditableScalarBadge({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  if (editing) {
    return (
      <div className="flex items-center gap-1 rounded-full border border-primary bg-secondary px-2 py-0.5">
        <span className="text-xs font-semibold text-secondary-foreground">{label}:</span>
        <Input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              onSave(draft);
              setEditing(false);
            }
            if (e.key === "Escape") {
              setDraft(value);
              setEditing(false);
            }
          }}
          className="h-5 w-24 border-none bg-transparent p-0 text-xs shadow-none focus-visible:ring-0"
        />
        <button
          type="button"
          onClick={() => {
            onSave(draft);
            setEditing(false);
          }}
          className="text-primary hover:text-primary/70"
          aria-label={`Save ${label}`}
        >
          <Check className="size-3" />
        </button>
      </div>
    );
  }

  return (
    <Badge
      variant="secondary"
      className="cursor-pointer gap-1"
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
    >
      {label}: {value || "—"}
      <Pencil className="size-3 opacity-60" />
    </Badge>
  );
}

export function InferredBadges({ profile, onChange }: InferredBadgesProps) {
  function removeListItem(field: ListField, item: string) {
    onChange({ ...profile, [field]: profile[field].filter((v) => v !== item) });
  }

  function updateScalar<K extends keyof StudentProfile>(field: K, value: StudentProfile[K]) {
    onChange({ ...profile, [field]: value });
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <EditableScalarBadge
          label="Student"
          value={profile.studentName}
          onSave={(v) => updateScalar("studentName", v)}
        />
        <EditableScalarBadge
          label="GPA"
          value={profile.gpa !== null ? String(profile.gpa) : ""}
          onSave={(v) => updateScalar("gpa", v ? parseFloat(v) : null)}
        />
        <EditableScalarBadge
          label="SAT"
          value={profile.sat !== null ? String(profile.sat) : ""}
          onSave={(v) => updateScalar("sat", v ? parseInt(v, 10) : null)}
        />
        <Badge
          variant={profile.financialAidNeed ? "default" : "outline"}
          className="cursor-pointer"
          onClick={() => updateScalar("financialAidNeed", !profile.financialAidNeed)}
        >
          Financial Aid Need: {profile.financialAidNeed ? "Yes" : "No"}
        </Badge>
      </div>

      {(Object.keys(LIST_FIELD_LABELS) as ListField[]).map((field) => {
        const items = profile[field];
        if (items.length === 0) return null;
        return (
          <div key={field} className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-muted-foreground">
              {LIST_FIELD_LABELS[field]}:
            </span>
            {items.map((item) => (
              <Badge key={item} variant="outline" className={cn("gap-1 pr-1.5")}>
                {item}
                <button
                  type="button"
                  onClick={() => removeListItem(field, item)}
                  aria-label={`Remove ${item}`}
                  className="rounded-full hover:bg-muted"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        );
      })}

      {profile.targetStates.length === 0 &&
        profile.preferredMajors.length === 0 &&
        profile.preferenceTags.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No target states, majors, or preferences were detected yet. Add more detail to the notes above.
          </p>
        )}
    </div>
  );
}
