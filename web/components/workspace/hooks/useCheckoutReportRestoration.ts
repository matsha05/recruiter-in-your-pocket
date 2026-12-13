"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { needsReceiptValidatedSave, saveReceiptValidatedReport } from "../../../lib/reports/client-report-save";
import { parseAnswerVersions, parseStoredLineAnswers, type StoredLineAnswersByFix } from "../../../lib/reports/line-answers";
import { buildPdfExportRequest } from "../../../lib/reports/pdf-export";
import { takeCheckoutWorkspaceState, type CheckoutWorkspaceState } from "../../../lib/unlock/unlockContext";
import { getClientActionError } from "../../../lib/client-action-error";
import type { ReportData } from "../report/ReportTypes";

type Setter<T> = Dispatch<SetStateAction<T>>;
export type CheckoutAnswerRecovery = { error?: string; retry: () => void };
type PendingReturn = {
  state: CheckoutWorkspaceState;
  original: unknown;
  fromReceipt: boolean;
  id?: string;
  owner?: string;
  error?: string;
};
type SavedCheckout = {
  report: ReportData & { report_id: string };
  lineAnswers: StoredLineAnswersByFix | null;
  answerVersions?: Record<string, string>;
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
  return {
    report: data.report,
    lineAnswers,
    ...(data.answerVersions != null && { answerVersions: parseAnswerVersions(data.answerVersions) }),
  };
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
  const [pending, setPending] = useState<PendingReturn | null>(null);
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
    const state = takeCheckoutWorkspaceState();
    if (!allowRestore) {
      setPending(null);
      setConfirmed(null);
      return;
    }
    if (!state) return;
    setSkipSample(true);
    const id = buildPdfExportRequest(state.report)?.report_id;
    if (id) {
      setPending({ id, state, original: report, fromReceipt: false });
      return;
    }
    // The receipt may already have been claimed on another device. Show the
    // original read and pass notice, but wait for the owner's copy before edits.
    if (needsReceiptValidatedSave(state.report)) {
      setPending({ state, original: state.report, fromReceipt: true });
    }
    show(state, state.report);
  }, [allowRestore, report, setSkipSample, show]);

  useEffect(() => {
    if (!allowRestore || isAuthLoading) return;
    if (current && current.owner !== userId) {
      replace(`/reports/${current.report.report_id}`);
      return;
    }
    if (!pending) return;
    if (pending.original !== report) {
      setPending(null);
      return;
    }
    const { id, state, owner, original } = pending;
    // The saved report route already handles sign-in, deletion and retry.
    const openSaved = () => replace(id ? `/reports/${id}` : "/reports");
    if (owner && owner !== userId) return openSaved();
    if (!userId) {
      if (id) return openSaved();
      setPending(null);
      return;
    }
    if (!owner) {
      setPending({ ...pending, owner: userId });
      return;
    }
    if (pending.error) return;

    const controller = new AbortController();
    if (!id) {
      void saveReceiptValidatedReport(original).then((saved) => {
        if (controller.signal.aborted) return;
        const savedId = buildPdfExportRequest(saved)?.report_id;
        if (!savedId) throw new Error("Missing report ID");
        setPending({ ...pending, id: savedId });
      }).catch((error) => {
        if (controller.signal.aborted) return;
        setPending({ ...pending, error: getClientActionError(error, "We couldn’t check for saved answers. Keep this tab open and try again.") });
      });
    } else {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
      void loadCheckoutReport(id, signal).then((saved) => {
        if (controller.signal.aborted) return;
        if (!saved) return openSaved();
        setConfirmed({ ...saved, owner });
        if (pending.fromReceipt) setReport((value: unknown) => value === original ? saved.report : value);
        else show(state, saved.report);
        setPending(null);
      }, () => { if (!controller.signal.aborted) openSaved(); });
    }
    return () => controller.abort();
  }, [allowRestore, current, isAuthLoading, pending, replace, report, setReport, show, userId]);

  const restoring = Boolean(
    (pending && (!pending.fromReceipt || (pending.owner && pending.owner !== userId)))
    || (current && (isAuthLoading || current.owner !== userId)),
  );
  const answerRecovery: CheckoutAnswerRecovery | undefined = pending?.fromReceipt && pending.original === report
    ? { error: pending.error, retry: () => setPending({ ...pending, error: undefined }) }
    : undefined;
  return {
    restoring,
    answerRecovery,
    lineAnswers: restoring ? null : current?.lineAnswers ?? null,
    answerVersions: restoring ? null : current?.answerVersions ?? null,
  };
}
