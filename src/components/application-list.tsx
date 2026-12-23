"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Search, User, Users } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { Department, ExamApplication } from "@/lib/data-store";

const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;

/** Semester, branch and search filters shared by the exam cell, accounts and principal lists */
export function useApplicationFilters(applications: ExamApplication[]) {
  const [semester, setSemester] = useState("ALL");
  const [branch, setBranch] = useState("ALL");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter(
      (a) =>
        (semester === "ALL" || String(a.semester) === semester) &&
        (branch === "ALL" || a.branch.toUpperCase() === branch.toUpperCase()) &&
        (!q || a.studentName.toLowerCase().includes(q) || a.usn.toLowerCase().includes(q))
    );
  }, [applications, semester, branch, search]);

  const reset = () => {
    setSemester("ALL");
    setBranch("ALL");
    setSearch("");
  };

  return { semester, setSemester, branch, setBranch, search, setSearch, filtered, reset };
}

export function ApplicationFilters({
  filters,
  applications,
}: {
  filters: ReturnType<typeof useApplicationFilters>;
  applications: ExamApplication[];
}) {
  const [departments, setDepartments] = useState<Department[]>([]);

  useEffect(() => {
    fetch("/api/departments")
      .then((r) => (r.ok ? r.json() : []))
      .then(setDepartments)
      .catch(() => {});
  }, []);

  const semesters = Array.from(new Set(applications.map((a) => a.semester))).sort((a, b) => a - b);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <Select label="Semester" value={filters.semester} onChange={(e) => filters.setSemester(e.target.value)} aria-label="Semester">
        <option value="ALL">All semesters</option>
        {semesters.map((s) => (
          <option key={s} value={String(s)}>
            {ordinal(s)} semester
          </option>
        ))}
      </Select>
      <Select label="Branch" value={filters.branch} onChange={(e) => filters.setBranch(e.target.value)} aria-label="Branch">
        <option value="ALL">All branches</option>
        {departments.map((d) => (
          <option key={d.id} value={d.code}>
            {d.name} ({d.code})
          </option>
        ))}
      </Select>
      <div className="relative">
        <Input
          label="Search"
          value={filters.search}
          onChange={(e) => filters.setSearch(e.target.value)}
          placeholder="USN or name"
          aria-label="Search by USN or name"
          className="pl-9"
        />
        <Search size={14} className="absolute left-3 bottom-[11px] text-[var(--muted-foreground)] pointer-events-none" />
      </div>
    </div>
  );
}

export function FilterTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: T; label: string; count: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 p-1 rounded-[6px] border border-[var(--border)] bg-[var(--muted)] w-fit max-w-full" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          onClick={() => onChange(tab.value)}
          className={cn(
            "h-8 px-3 rounded-[4px] text-xs font-medium transition-colors cursor-pointer flex items-center gap-2",
            value === tab.value
              ? "bg-[var(--background)] text-[var(--foreground)] shadow-sm"
              : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          )}
        >
          {tab.label}
          <span className="tabular-nums opacity-70">{tab.count}</span>
        </button>
      ))}
    </div>
  );
}

export function PageHeading({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-[var(--foreground)]">{title}</h2>
        <p className="text-sm text-[var(--muted-foreground)] mt-1">{description}</p>
      </div>
      {children && <div className="flex items-center gap-2 shrink-0">{children}</div>}
    </div>
  );
}

export function StudentIdentity({ app }: { app: ExamApplication }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className="h-10 w-10 rounded-full border border-[var(--border)] bg-[var(--muted)] overflow-hidden flex items-center justify-center shrink-0">
        {app.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={app.photoUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <User size={18} className="text-[var(--muted-foreground)]" />
        )}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[var(--foreground)] truncate">{app.studentName}</p>
        <p className="text-xs text-[var(--muted-foreground)] truncate">
          <span className="font-mono">{app.usn}</span> · {app.branch} · Sem {app.semester}
        </p>
      </div>
    </div>
  );
}

/** Bordered list with loading and empty states */
export function ApplicationRows({
  loading,
  empty,
  onReset,
  children,
}: {
  loading: boolean;
  empty: boolean;
  onReset: () => void;
  children: React.ReactNode;
}) {
  if (loading) {
    return (
      <Card className="p-10 text-center text-sm text-[var(--muted-foreground)] animate-pulse">Loading applications...</Card>
    );
  }
  if (empty) {
    return (
      <Card className="p-10 text-center">
        <Users size={24} className="mx-auto mb-3 text-[var(--muted-foreground)]" />
        <p className="text-sm font-semibold text-[var(--foreground)]">No students here</p>
        <p className="text-xs text-[var(--muted-foreground)] mt-1">Nobody matches this tab and these filters.</p>
        <button type="button" onClick={onReset} className="mt-3 text-xs font-semibold underline underline-offset-4 cursor-pointer">
          Clear filters
        </button>
      </Card>
    );
  }
  return <Card className="divide-y divide-[var(--border)] overflow-hidden">{children}</Card>;
}
