"use client";

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, ClipboardCheck, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import type { ExamApplication } from "@/lib/data-store";

type Result = { app: ExamApplication; ticketNumber?: string; error?: string };

export async function issueTicket(applicationId: number) {
  const res = await fetch("/api/exam-applications", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "issueTicket", applicationId }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.hallTicket) throw new Error(data?.error || "Hall ticket could not be issued.");
  return data.hallTicket;
}

export function IssueAllModal({
  ready,
  blocked,
  scope,
  onClose,
}: {
  ready: ExamApplication[];
  blocked: { app: ExamApplication; reason: string }[];
  scope: string;
  onClose: (issuedAny: boolean) => void;
}) {
  // The list is fixed when the pop-up opens, so it does not change while issuing
  const [queue] = useState(ready);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [results, setResults] = useState<Result[]>([]);
  const [phase, setPhase] = useState<"confirm" | "running" | "done">("confirm");

  const selected = queue.filter((a) => !excluded.has(a.id));
  const issued = results.filter((r) => r.ticketNumber).length;
  const failed = results.length - issued;

  const close = () => {
    if (phase !== "running") onClose(issued > 0);
  };

  const toggle = (id: number) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const run = async () => {
    setPhase("running");
    // One at a time: ticket numbers are handed out in sequence
    for (const app of selected) {
      let result: Result;
      try {
        result = { app, ticketNumber: (await issueTicket(app.id)).number };
      } catch (err) {
        result = { app, error: err instanceof Error ? err.message : "Could not be issued." };
      }
      setResults((prev) => [...prev, result]);
    }
    setPhase("done");
  };

  return (
    <Modal isOpen onClose={close} title="Issue all hall tickets" subtitle={scope} maxWidth="2xl">
      <div className="space-y-4">
        {phase === "confirm" ? (
          <p className="text-sm text-[var(--foreground)]">
            {queue.length === 0
              ? "No student in this selection is ready. Fees must be cleared first, and low attendance needs the Principal's approval."
              : `${selected.length} of ${queue.length} ready students selected. Tickets appear in the student portal straight away.`}
          </p>
        ) : (
          <div className="space-y-2" aria-live="polite">
            <div className="flex justify-between text-sm">
              <span className="font-semibold text-[var(--foreground)]">
                {phase === "running" ? "Issuing tickets..." : `${issued} issued${failed ? `, ${failed} failed` : ""}`}
              </span>
              <span className="tabular-nums text-[var(--muted-foreground)]">
                {results.length} / {selected.length}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--muted)] overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${selected.length ? (results.length / selected.length) * 100 : 0}%` }}
              />
            </div>
          </div>
        )}

        {queue.length > 0 && (
          <div className="max-h-72 overflow-y-auto rounded-[5px] border border-[var(--border)] divide-y divide-[var(--border)]">
            {(phase === "confirm" ? queue : selected).map((app, index) => {
              const result = results.find((r) => r.app.id === app.id);
              return (
                <label key={app.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  {phase === "confirm" ? (
                    <input type="checkbox" checked={!excluded.has(app.id)} onChange={() => toggle(app.id)} className="h-4 w-4 accent-emerald-600" />
                  ) : result?.ticketNumber ? (
                    <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
                  ) : result ? (
                    <AlertCircle size={16} className="text-red-500 shrink-0" />
                  ) : (
                    <Loader2
                      size={16}
                      className={`shrink-0 text-[var(--muted-foreground)] ${index === results.length ? "animate-spin" : "opacity-30"}`}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-[var(--foreground)] truncate">{app.studentName}</span>
                    <span className="block text-xs text-[var(--muted-foreground)]">
                      {app.usn} · {app.branch} · Sem {app.semester}
                    </span>
                    {result?.error && <span className="block text-xs text-red-500">{result.error}</span>}
                  </span>
                  {result?.ticketNumber && <span className="font-mono text-xs">{result.ticketNumber}</span>}
                </label>
              );
            })}
          </div>
        )}

        {phase === "confirm" && blocked.length > 0 && (
          <details className="rounded-[5px] border border-[var(--border)] px-3 py-2.5 text-sm">
            <summary className="cursor-pointer text-[var(--muted-foreground)]">
              {blocked.length} not ready, will be skipped
            </summary>
            <ul className="mt-2 space-y-1 text-xs">
              {blocked.map(({ app, reason }) => (
                <li key={app.id} className="flex justify-between gap-3">
                  <span className="truncate">
                    {app.studentName} ({app.usn})
                  </span>
                  <span className="text-amber-600 dark:text-amber-400 shrink-0">{reason}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="flex justify-end gap-2 pt-2">
          {phase === "done" ? (
            <Button onClick={close}>Done</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={close} disabled={phase === "running"}>
                Cancel
              </Button>
              <Button onClick={run} disabled={phase === "running" || selected.length === 0}>
                <ClipboardCheck size={14} />
                {phase === "running" ? "Issuing..." : `Issue ${selected.length} ${selected.length === 1 ? "ticket" : "tickets"}`}
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
