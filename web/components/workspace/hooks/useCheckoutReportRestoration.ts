"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { saveReceiptValidatedReport } from "../../../lib/reports/client-report-save";
import { parseStoredLineAnswers, type StoredLineAnswersByFix } from "../../../lib/reports/line-answers";
import { buildPdfExportRequest } from "../../../lib/reports/pdf-export";
import { takeCheckoutWorkspaceState, type CheckoutWorkspaceState } from "../../../lib/unlock/unlockContext";
import { getClientActionError } from "../../../lib/client-action-error";
import type { ReportData } from "../report/ReportTypes";

type Setter<T> = Dispatch<SetStateAction<T>>;
type SavedCheckout = {
  report: ReportData & { report_id: string };
  lineAnswers: StoredLineAnswersByFix | null;
};

/** An edit replaces a whole card. Load its answers and the exact report they belong to together. */
export async function loadCheckoutReport(id: string, signal: AbortSignal, request: typeof fetch = fetch): Promise<SavedCheckout | null> {
  const response = await request(`/api/reports/${encodeURIComponent(id)}`, {
    signal, credentials: "same-origin", cache: "no-store",
  });
  if (!response.ok || signal.aborted) return null;
  const data = await response.json();
  if (signal.aborted || data?.ok !== true || data.report?.report_id !== id) return null;
  const lineAnswers = parseStoredLineAnswers(data.lineAnswers);
  if (data.lineAnswers !== null && !lineAnswers) return null;
  return { report: data.report, lineAnswers };
}

export function useCheckoutReportRestoration(input: {
  userId: string | null;
  isAuthLoading: boolean;
  report: unknown;
  replace: (href: string) => void;
  allowRestore?: boolean;
  setResumeText: Setter<string>;
  setJobDescription: Setter<string>;
  setReport: Setter<any>;
  setSkipSample: Setter<boolean>;
}) {
  const { userId, isAuthLoading, report, replace, allowRestore = true, setResumeText, setJobDescription, setReport, setSkipSample } = input;
  const restoredReport = useRef<unknown>(null);
  const saveStarted = useRef(false);
  const [pending, setPending] = useState<{ id: string; state: CheckoutWorkspaceState } | null>(null);
  const [confirmed, setConfirmed] = useState<(SavedCheckout & { owner: string }) | null>(null);
  const current = confirmed && confirmed.report === report ? confirmed : null;

  const show = useCallback((state: CheckoutWorkspaceState, restored: unknown) => {
    setResumeText(state.resumeText || "");
    setJobDescription(state.jobDescription || "");
    setReport(restored);
    toast.success("Your report is back", {
      description: "You can continue from the report you opened before checkout.",
    });
  }, [setJobDescription, setReport, setResumeText]);

  useEffect(() => {
    const restored = takeCheckoutWorkspaceState();
    if (!allowRestore) {
      restoredReport.current = null;
      saveStarted.current = false;
      setPending(null);
      setConfirmed(null);
      return;
    }
    if (!restored) return;
    setSkipSample(true);
    const id = buildPdfExportRequest(restored.report)?.report_id;
    if (id) {
      setPending({ id, state: restored });
      return;
    }
    // An unsaved receipt has no server-side answers to fetch.
    restoredReport.current = restored.report;
    show(restored, restored.report);
  }, [allowRestore, setSkipSample, show]);

  useEffect(() => {
    if (!allowRestore || isAuthLoading) return;
    if (current && current.owner !== userId) {
      replace(`/reports/${current.report.report_id}`);
      return;
    }
    if (!pending) return;
    const { id, state } = pending;
    // The saved report route already handles sign-in, deletion and retry.
    const openSaved = () => replace(`/reports/${id}`);
    if (!userId) return openSaved();
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    void loadCheckoutReport(id, signal).then((saved) => {
      if (controller.signal.aborted) return;
      if (!saved) return openSaved();
      setConfirmed({ ...saved, owner: userId });
      show(state, saved.report);
      setPending(null);
    }, () => { if (!controller.signal.aborted) openSaved(); });
    return () => controller.abort();
  }, [allowRestore, current, isAuthLoading, pending, replace, show, userId]);

  useEffect(() => {
    if (!allowRestore || isAuthLoading || !userId || !restoredReport.current || saveStarted.current) return;
    saveStarted.current = true;
    const original = restoredReport.current;
    void saveReceiptValidatedReport(original).then((saved) => {
      restoredReport.current = saved;
      setReport((current: any) => current === original ? saved : current);
    }).catch((error: any) => {
      saveStarted.current = false;
      toast.error("Your report is restored but not saved yet", {
        description: getClientActionError(error, "Try exporting the report again to retry saving it."),
      });
    });
  }, [allowRestore, isAuthLoading, userId, setReport]);

  const restoring = Boolean(pending || (current && (isAuthLoading || current.owner !== userId)));
  return { restoring, lineAnswers: restoring ? null : current?.lineAnswers ?? null };
}
