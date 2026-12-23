import type { AccountsFeeStatus, ExamApplicationStage } from "@/lib/data-store";

export function areFeesCleared(status: AccountsFeeStatus): boolean {
  return (
    status.collegeFees === "No Due" &&
    (status.hostelFees === "No Due" || status.hostelFees === "N/A") &&
    (status.busFees === "No Due" || status.busFees === "N/A") &&
    (status.fine === "Paid" || status.fine === "N/A")
  );
}

/** Stage of an application that has no ticket yet. A Principal decision outranks the fee status. */
export function resolveStage(
  fees: AccountsFeeStatus,
  principal: "Pending" | "Approved" | "Rejected"
): ExamApplicationStage {
  if (principal === "Approved") return "PRINCIPAL_APPROVED";
  if (principal === "Rejected") return "REJECTED";
  return areFeesCleared(fees) ? "ACCOUNTS_CLEARED" : "UNDER_ACCOUNTS_REVIEW";
}
