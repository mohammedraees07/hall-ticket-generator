import type { AccountsFeeStatus } from "@/lib/data-store";

export function areFeesCleared(status: AccountsFeeStatus): boolean {
  return (
    status.collegeFees === "No Due" &&
    (status.hostelFees === "No Due" || status.hostelFees === "N/A") &&
    (status.busFees === "No Due" || status.busFees === "N/A") &&
    (status.fine === "Paid" || status.fine === "N/A")
  );
}
