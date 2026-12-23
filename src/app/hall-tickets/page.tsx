"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, Eye, FileText, X } from "lucide-react";
import { AppLayout } from "@/components/layout/app-layout";
import { RoleGuard } from "@/components/layout/role-guard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { HallTicketDocument } from "@/components/hall-ticket-document";
import {
  ApplicationFilters,
  ApplicationRows,
  FilterTabs,
  PageHeading,
  StudentIdentity,
  useApplicationFilters,
} from "@/components/application-list";
import { IssueAllModal, issueTicket } from "@/components/issue-all-modal";
import type { CollegeSettings, ExamApplication, HallTicket } from "@/lib/data-store";
import { areFeesCleared } from "@/lib/fees";
import { getTicketStatus, type TicketStatus } from "@/lib/ticket-status";

type Tab = TicketStatus | "all";

export default function HallTicketsPage() {
  const [applications, setApplications] = useState<ExamApplication[]>([]);
  const [tickets, setTickets] = useState<HallTicket[]>([]);
  const [settings, setSettings] = useState<CollegeSettings | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("ready");

  const [details, setDetails] = useState<ExamApplication | null>(null);
  const [viewTicket, setViewTicket] = useState<HallTicket | null>(null);
  const [issueAllOpen, setIssueAllOpen] = useState(false);
  const [issuingId, setIssuingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ ticket?: HallTicket; error?: string } | null>(null);

  const filters = useApplicationFilters(applications);

  const loadData = async () => {
    try {
      const [appRes, ticketRes, settingsRes] = await Promise.all([
        fetch("/api/exam-applications"),
        fetch("/api/hall-tickets"),
        fetch("/api/settings"),
      ]);
      if (appRes.ok) setApplications(await appRes.json());
      if (ticketRes.ok) setTickets(await ticketRes.json());
      if (settingsRes.ok) setSettings(await settingsRes.json());
    } catch (err) {
      console.error("Failed to load hall tickets data:", err);
      setNotice({ error: "Could not load the applications. Check your connection and refresh the page." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const minAttendance = settings?.minAttendance ?? 75;
  const rows = filters.filtered.map((app) => ({ app, ...getTicketStatus(app, minAttendance) }));
  const withStatus = (status: TicketStatus) => rows.filter((r) => r.status === status);
  const visible = tab === "all" ? rows : withStatus(tab);
  const ready = withStatus("ready");

  const ticketOf = (app: ExamApplication) =>
    tickets.find((t) => t.id === app.hallTicketId) ||
    tickets.find((t) => t.studentId === app.studentId && t.examinationId === app.examinationId);

  const handleIssue = async (app: ExamApplication) => {
    setIssuingId(app.id);
    setNotice(null);
    try {
      const ticket: HallTicket = await issueTicket(app.id);
      setDetails(null);
      setNotice({ ticket });
      await loadData();
    } catch (err) {
      setNotice({ error: err instanceof Error ? err.message : "Hall ticket could not be issued." });
    } finally {
      setIssuingId(null);
    }
  };

  const scope = [
    filters.semester === "ALL" ? "All semesters" : `Semester ${filters.semester}`,
    filters.branch === "ALL" ? "all branches" : filters.branch,
    ...(filters.search.trim() ? [`matching "${filters.search.trim()}"`] : []),
  ].join(", ");

  const detailStatus = details ? getTicketStatus(details, minAttendance) : null;

  return (
    <AppLayout>
      <RoleGuard allowedRoles={["ADMIN", "STAFF"]}>
        <div className="space-y-5 max-w-6xl mx-auto">
          <PageHeading title="Hall tickets" description="Issue tickets to students whose fees and attendance are cleared.">
            <Button size="lg" onClick={() => setIssueAllOpen(true)} disabled={loading}>
              <ClipboardCheck size={16} />
              Issue all tickets ({ready.length})
            </Button>
          </PageHeading>

          <ApplicationFilters filters={filters} applications={applications} />

          <FilterTabs<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "ready", label: "Ready to issue", count: ready.length },
              { value: "issued", label: "Issued", count: withStatus("issued").length },
              { value: "blocked", label: "Not ready", count: withStatus("blocked").length },
              { value: "all", label: "All", count: rows.length },
            ]}
          />

          {notice && (
            <div
              role="status"
              className={`flex items-center gap-3 rounded-[5px] border px-4 py-3 text-sm ${
                notice.error
                  ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {notice.ticket && <CheckCircle2 size={16} className="shrink-0" />}
              <span className="flex-1">
                {notice.error || `${notice.ticket?.number} issued to ${notice.ticket?.studentName}. It is now in the student portal.`}
              </span>
              {notice.ticket && (
                <button type="button" onClick={() => setViewTicket(notice.ticket!)} className="font-semibold underline underline-offset-4 cursor-pointer">
                  View ticket
                </button>
              )}
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="cursor-pointer">
                <X size={14} />
              </button>
            </div>
          )}

          <ApplicationRows
            loading={loading}
            empty={visible.length === 0}
            onReset={() => {
              filters.reset();
              setTab("all");
            }}
          >
            {visible.map(({ app, status, reason }) => {
              const ticket = ticketOf(app);
              return (
                <div key={app.id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <StudentIdentity app={app} />
                  </div>
                  <div className="sm:w-52 shrink-0">
                    <Badge variant={status === "issued" ? "success" : status === "ready" ? "default" : "warning"} className="normal-case tracking-normal text-[11px]">
                      {status === "issued" ? ticket?.number || "Issued" : reason}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 sm:w-48 sm:justify-end">
                    <Button variant="ghost" size="sm" onClick={() => setDetails(app)}>
                      <Eye size={13} />
                      Details
                    </Button>
                    {status === "issued" && ticket && (
                      <Button variant="secondary" size="sm" onClick={() => setViewTicket(ticket)}>
                        <FileText size={13} />
                        View ticket
                      </Button>
                    )}
                    {status === "ready" && (
                      <Button size="sm" onClick={() => handleIssue(app)} disabled={issuingId !== null}>
                        {issuingId === app.id ? "Issuing..." : "Issue ticket"}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </ApplicationRows>
        </div>

        {issueAllOpen && (
          <IssueAllModal
            ready={ready.map((r) => r.app)}
            blocked={withStatus("blocked")}
            scope={scope}
            onClose={(issuedAny) => {
              setIssueAllOpen(false);
              if (issuedAny) {
                setTab("issued");
                loadData();
              }
            }}
          />
        )}

        {details && detailStatus && (
          <Modal isOpen onClose={() => setDetails(null)} title={details.studentName} subtitle={`${details.usn} · ${details.course}`} maxWidth="lg">
            <dl className="divide-y divide-[var(--border)] text-sm">
              {[
                ["Examination", details.examinationName],
                ["Ticket status", detailStatus.reason],
                ["Fees", areFeesCleared(details.accountsStatus) ? "Cleared by Accounts" : "Not cleared"],
                ["Attendance", details.attendancePercentage === undefined ? "Not recorded" : `${details.attendancePercentage}% (minimum ${minAttendance}%)`],
                ["Principal", details.principalStatus.rejectionReason || details.principalStatus.fineWaiverNote
                  ? `${details.principalStatus.status}: ${details.principalStatus.rejectionReason || details.principalStatus.fineWaiverNote}`
                  : details.principalStatus.status === "Pending" ? "No decision recorded" : details.principalStatus.status],
                ["Subjects", details.subjectsConfirmed ? "Confirmed by student" : `Problem reported: ${details.subjectIssueNote || "no note"}`],
                ["Arrears", details.arrears?.length ? details.arrears.map((a) => `${a.subjectCode} ${a.subjectName}`).join(", ") : "None"],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-6 py-2.5">
                  <dt className="text-[var(--muted-foreground)] shrink-0">{label}</dt>
                  <dd className="text-right text-[var(--foreground)]">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4">
              <p className="text-sm text-[var(--muted-foreground)] mb-2">Fee receipt</p>
              {details.feeReceiptUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={details.feeReceiptUrl} alt="Fee receipt" className="max-h-56 rounded-[5px] border border-[var(--border)] object-contain" />
              ) : (
                <p className="text-sm">No receipt uploaded</p>
              )}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <Button variant="secondary" onClick={() => setDetails(null)}>
                Close
              </Button>
              {detailStatus.status === "ready" && (
                <Button onClick={() => handleIssue(details)} disabled={issuingId !== null}>
                  {issuingId === details.id ? "Issuing..." : "Issue ticket"}
                </Button>
              )}
            </div>
          </Modal>
        )}

        {viewTicket && (
          <Modal isOpen onClose={() => setViewTicket(null)} title={`Hall ticket ${viewTicket.number}`} maxWidth="4xl">
            <HallTicketDocument ticket={viewTicket} settings={settings} onClose={() => setViewTicket(null)} />
          </Modal>
        )}
      </RoleGuard>
    </AppLayout>
  );
}
