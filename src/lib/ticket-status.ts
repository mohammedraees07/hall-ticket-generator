import type { ExamApplication } from "@/lib/data-store";
import { areFeesCleared } from "@/lib/fees";

export type TicketStatus = "issued" | "ready" | "blocked";

/** Mirrors the checks the server makes before issuing, so pages only offer what will succeed. */
export function getTicketStatus(
  app: ExamApplication,
  minAttendance: number
): { status: TicketStatus; reason: string; waitingOn?: "Accounts" | "Principal" } {
  if (app.stage === "HALL_TICKET_ISSUED") return { status: "issued", reason: "Hall ticket issued" };
  if (app.principalStatus.status === "Approved") return { status: "ready", reason: "Approved by Principal" };
  if (app.principalStatus.status === "Rejected") {
    return { status: "blocked", reason: "Rejected by Principal", waitingOn: "Principal" };
  }
  if (!areFeesCleared(app.accountsStatus)) {
    return { status: "blocked", reason: "Fees not cleared", waitingOn: "Accounts" };
  }
  if (isAttendanceShort(app, minAttendance)) {
    return { status: "blocked", reason: `Attendance ${app.attendancePercentage}%, needs approval`, waitingOn: "Principal" };
  }
  return { status: "ready", reason: "Fees cleared" };
}

export function isAttendanceShort(app: ExamApplication, minAttendance: number): boolean {
  return app.attendancePercentage !== undefined && app.attendancePercentage < minAttendance;
}
