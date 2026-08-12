import { GraduationCap } from "lucide-react";

export function Header() {
  return (
    <header className="border-b border-slate-200 bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <GraduationCap className="size-5" />
          </span>
          <div>
            <p className="text-sm font-semibold leading-none text-foreground">College List Builder</p>
            <p className="mt-1 text-xs text-muted-foreground">Counselor Workspace</p>
          </div>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground">
          Synthetic Student Data Only
        </span>
      </div>
    </header>
  );
}
