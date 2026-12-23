"use client";

import React, { useEffect, useState } from "react";
import { CheckCheck, Lock, Save } from "lucide-react";
import { AppLayout } from "@/components/layout/app-layout";
import { RoleGuard } from "@/components/layout/role-guard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ApplicationFilters,
  ApplicationRows,
  FilterTabs,
  PageHeading,
  StudentIdentity,
  useApplicationFilters,
} from "@/components/application-list";
import type { AccountsFeeStatus, BroadcastNotice, ExamApplication } from "@/lib/data-store";
import { areFeesCleared } from "@/lib/fees";
import { formatDate } from "@/lib/utils";

type FeeField = "collegeFees" | "hostelFees" | "busFees" | "fine";
type Tab = "pending" | "cleared" | "all";

const FEES: { field: FeeField; label: string; options: string[] }[] = [
  { field: "collegeFees", label: "College", options: ["Pending", "No Due"] },
  { field: "hostelFees", label: "Hostel", options: ["Pending", "No Due", "N/A"] },
  { field: "busFees", label: "Bus", options: ["Pending", "No Due", "N/A"] },
  { field: "fine", label: "Fine", options: ["Pending", "Paid", "N/A"] },
];

export default function AccountsPage() {
  const [applications, setApplications] = useState<ExamApplication[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastNotice[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("pending");
  const [edits, setEdits] = useState<Record<number, Partial<AccountsFeeStatus>>>({});
  const [savingId, setSavingId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const filters = useApplicationFilters(applications);

  useEffect(() => {
    Promise.all([fetch("/api/exam-applications"), fetch("/api/broadcasts")])
      .then(async ([appRes, broadcastRes]) => {
        if (appRes.ok) setApplications(await appRes.json());
        if (broadcastRes.ok) {
          const list: BroadcastNotice[] = await broadcastRes.json();
          setBroadcasts(list.filter((b) => b.isOpen).sort((a, b) => a.semester - b.semester));
        }
      })
      .catch(() => setMessage({ text: "Could not load the applications. Refresh the page.", error: true }))
      .finally(() => setLoading(false));
  }, []);

  const save = async (app: ExamApplication, status: Partial<AccountsFeeStatus>) => {
    setSavingId(app.id);
    setMessage(null);
    try {
      const res = await fetch("/api/exam-applications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateFee", applicationId: app.id, status }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Fee status could not be saved.");
      setApplications((prev) => prev.map((a) => (a.id === app.id ? data : a)));
      setEdits(({ [app.id]: _saved, ...rest }) => rest);
      setMessage({
        text: `${app.studentName}: ${areFeesCleared(data.accountsStatus) ? "all fees cleared." : "saved, dues still pending."}`,
      });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : "Fee status could not be saved.", error: true });
    } finally {
      setSavingId(null);
    }
  };

  // Only pending items change: "N/A" stays as it is
  const clearAll = (app: ExamApplication) => {
    const current = { ...app.accountsStatus, ...edits[app.id] };
    save(app, {
      collegeFees: "No Due",
      hostelFees: current.hostelFees === "Pending" ? "No Due" : current.hostelFees,
      busFees: current.busFees === "Pending" ? "No Due" : current.busFees,
      fine: current.fine === "Pending" ? "Paid" : current.fine,
    });
  };

  const pending = filters.filtered.filter((a) => !areFeesCleared(a.accountsStatus));
  const cleared = filters.filtered.filter((a) => areFeesCleared(a.accountsStatus));
  const visible = tab === "pending" ? pending : tab === "cleared" ? cleared : filters.filtered;

  return (
    <AppLayout>
      <RoleGuard allowedRoles={["ACCOUNTS"]}>
        <div className="space-y-5 max-w-6xl mx-auto">
          <PageHeading
            title="Fee clearance"
            description={
              broadcasts.length > 0
                ? `Open now: ${broadcasts.map((b) => `semester ${b.semester} until ${formatDate(b.deadline)}`).join(", ")}. Clear dues so tickets can be issued.`
                : "Clear dues so hall tickets can be issued."
            }
          />
          <ApplicationFilters filters={filters} applications={applications} />
          <FilterTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "pending", label: "Dues pending", count: pending.length },
              { value: "cleared", label: "Cleared", count: cleared.length },
              { value: "all", label: "All", count: filters.filtered.length },
            ]}
          />

          {message && (
            <p
              role="status"
              className={`rounded-[5px] border px-4 py-3 text-sm ${
                message.error
                  ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {message.text}
            </p>
          )}

          <ApplicationRows
            loading={loading}
            empty={visible.length === 0}
            onReset={() => {
              filters.reset();
              setTab("all");
            }}
          >
            {visible.map((app) => {
              const current = { ...app.accountsStatus, ...edits[app.id] };
              const dirty = FEES.some(({ field }) => current[field] !== app.accountsStatus[field]);
              const locked = app.stage === "HALL_TICKET_ISSUED";
              return (
                <div key={app.id} className="flex flex-col xl:flex-row xl:items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <StudentIdentity app={app} />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {FEES.map(({ field, label, options }) => (
                      <label key={field} className="text-[11px] text-[var(--muted-foreground)]">
                        {label}
                        <select
                          value={current[field]}
                          disabled={locked || savingId === app.id}
                          onChange={(e) =>
                            setEdits((prev) => ({ ...prev, [app.id]: { ...prev[app.id], [field]: e.target.value } }))
                          }
                          className={`mt-1 block h-8 w-full xl:w-24 rounded-[4px] border bg-[var(--background)] px-2 text-xs font-medium outline-none focus:border-[var(--foreground)] disabled:opacity-60 ${
                            current[field] === "Pending"
                              ? "border-amber-500/60 text-amber-700 dark:text-amber-400"
                              : "border-[var(--border)] text-[var(--foreground)]"
                          }`}
                        >
                          {options.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  <div className="xl:w-36 flex xl:justify-end">
                    {locked ? (
                      <span className="text-xs text-[var(--muted-foreground)] flex items-center gap-1.5">
                        <Lock size={12} /> Ticket issued
                      </span>
                    ) : dirty ? (
                      <Button size="sm" disabled={savingId !== null} onClick={() => save(app, current)}>
                        <Save size={13} />
                        {savingId === app.id ? "Saving..." : "Save changes"}
                      </Button>
                    ) : areFeesCleared(app.accountsStatus) ? (
                      <Badge variant="success">Cleared</Badge>
                    ) : (
                      <Button size="sm" disabled={savingId !== null} onClick={() => clearAll(app)}>
                        <CheckCheck size={13} />
                        {savingId === app.id ? "Saving..." : "Clear all dues"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </ApplicationRows>
        </div>
      </RoleGuard>
    </AppLayout>
  );
}
