"use client";

import React, { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { AppLayout } from "@/components/layout/app-layout";
import { RoleGuard } from "@/components/layout/role-guard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import {
  ApplicationFilters,
  ApplicationRows,
  FilterTabs,
  PageHeading,
  StudentIdentity,
  useApplicationFilters,
} from "@/components/application-list";
import type { ExamApplication } from "@/lib/data-store";
import { areFeesCleared } from "@/lib/fees";
import { isAttendanceShort } from "@/lib/ticket-status";

type Decision = "Pending" | "Approved" | "Rejected";
type Tab = "needed" | "decided" | "all";

function DecisionModal({
  app,
  minAttendance,
  onClose,
  onSaved,
}: {
  app: ExamApplication;
  minAttendance: number;
  onClose: () => void;
  onSaved: (updated: ExamApplication) => void;
}) {
  const previous = app.principalStatus;
  const [waive, setWaive] = useState(Boolean(previous.fineWaived));
  const [note, setNote] = useState(previous.rejectionReason || previous.fineWaiverNote || "");
  const [saving, setSaving] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = async (status: Decision) => {
    if (status === "Rejected" && !note.trim()) {
      setError("Write a reason first. The student will see it.");
      return;
    }
    setSaving(status);
    setError(null);
    try {
      const res = await fetch("/api/exam-applications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "principalApproval",
          applicationId: app.id,
          status,
          fineWaived: status === "Approved" && waive,
          fineWaiverNote: status === "Approved" ? note.trim() : undefined,
          rejectionReason: status === "Rejected" ? note.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "The decision could not be saved.");
      onSaved(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The decision could not be saved.");
      setSaving(null);
    }
  };

  const fees = app.accountsStatus;
  return (
    <Modal isOpen onClose={onClose} title={app.studentName} subtitle={`${app.usn} · ${app.branch} · Semester ${app.semester}`} maxWidth="lg">
      <dl className="divide-y divide-[var(--border)] text-sm">
        {[
          [
            "Attendance",
            app.attendancePercentage === undefined ? "Not recorded" : `${app.attendancePercentage}% (minimum ${minAttendance}%)`,
          ],
          ["Fees", `College ${fees.collegeFees}, Hostel ${fees.hostelFees}, Bus ${fees.busFees}, Fine ${fees.fine}`],
          ["Arrears", app.arrears?.length ? app.arrears.map((a) => a.subjectCode).join(", ") : "None"],
          ["Current decision", previous.status === "Pending" ? "None yet" : previous.status],
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-2.5">
            <dt className="text-[var(--muted-foreground)] shrink-0">{label}</dt>
            <dd className="text-right text-[var(--foreground)]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 space-y-3">
        <Input
          label="Reason or note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Required when rejecting"
          error={error || undefined}
        />
        {!areFeesCleared(fees) && (
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
            Record this as a fee waiver
          </label>
        )}
        {!areFeesCleared(fees) && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            Fees are still pending. Approving allows the hall ticket to be issued anyway.
          </p>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2 mt-5">
        {previous.status !== "Pending" && (
          <Button variant="ghost" className="mr-auto" disabled={saving !== null} onClick={() => decide("Pending")}>
            Withdraw decision
          </Button>
        )}
        <Button variant="danger" disabled={saving !== null} onClick={() => decide("Rejected")}>
          {saving === "Rejected" ? "Saving..." : "Reject"}
        </Button>
        <Button disabled={saving !== null} onClick={() => decide("Approved")}>
          {saving === "Approved" ? "Saving..." : "Approve"}
        </Button>
      </div>
    </Modal>
  );
}

export default function PrincipalPage() {
  const [applications, setApplications] = useState<ExamApplication[]>([]);
  const [minAttendance, setMinAttendance] = useState(75);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState<Tab>("needed");
  const [reviewing, setReviewing] = useState<ExamApplication | null>(null);

  const filters = useApplicationFilters(applications);

  useEffect(() => {
    Promise.all([fetch("/api/exam-applications"), fetch("/api/settings")])
      .then(async ([appRes, settingsRes]) => {
        if (appRes.ok) setApplications(await appRes.json());
        else setLoadError(true);
        if (settingsRes.ok) setMinAttendance((await settingsRes.json()).minAttendance ?? 75);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, []);

  const needed = filters.filtered.filter(
    (a) => a.stage !== "HALL_TICKET_ISSUED" && a.principalStatus.status === "Pending" && isAttendanceShort(a, minAttendance)
  );
  const decided = filters.filtered.filter((a) => a.principalStatus.status !== "Pending");
  const visible = tab === "needed" ? needed : tab === "decided" ? decided : filters.filtered;

  return (
    <AppLayout>
      <RoleGuard allowedRoles={["PRINCIPAL"]}>
        <div className="space-y-5 max-w-6xl mx-auto">
          <PageHeading
            title="Approvals"
            description={`Students below ${minAttendance}% attendance need your decision. Everyone else goes straight to the exam cell once fees are cleared.`}
          />
          <ApplicationFilters filters={filters} applications={applications} />
          <FilterTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "needed", label: "Needs your decision", count: needed.length },
              { value: "decided", label: "Decided", count: decided.length },
              { value: "all", label: "All applications", count: filters.filtered.length },
            ]}
          />
          {loadError && (
            <p role="alert" className="rounded-[5px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
              Could not load the applications. Refresh the page.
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
              const short = isAttendanceShort(app, minAttendance);
              const status = app.principalStatus.status;
              return (
                <div key={app.id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <StudentIdentity app={app} />
                  </div>
                  <div className="flex items-center gap-6 text-xs sm:w-64">
                    <div>
                      <p className="text-[var(--muted-foreground)]">Attendance</p>
                      <p className={`text-sm font-semibold tabular-nums ${short ? "text-red-600 dark:text-red-400" : ""}`}>
                        {app.attendancePercentage ?? "-"}%
                      </p>
                    </div>
                    <div>
                      <p className="text-[var(--muted-foreground)]">Fees</p>
                      <p className="text-sm font-semibold">{areFeesCleared(app.accountsStatus) ? "Cleared" : "Pending"}</p>
                    </div>
                    {status !== "Pending" && <Badge variant={status === "Approved" ? "success" : "danger"}>{status}</Badge>}
                  </div>
                  <div className="sm:w-32 flex sm:justify-end">
                    {app.stage === "HALL_TICKET_ISSUED" ? (
                      <span className="text-xs text-[var(--muted-foreground)] flex items-center gap-1.5">
                        <Lock size={12} /> Ticket issued
                      </span>
                    ) : (
                      <Button size="sm" variant={status === "Pending" && short ? "primary" : "secondary"} onClick={() => setReviewing(app)}>
                        {status === "Pending" ? "Review" : "Change"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </ApplicationRows>
        </div>

        {reviewing && (
          <DecisionModal
            app={reviewing}
            minAttendance={minAttendance}
            onClose={() => setReviewing(null)}
            onSaved={(updated) => {
              setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
              setReviewing(null);
            }}
          />
        )}
      </RoleGuard>
    </AppLayout>
  );
}
