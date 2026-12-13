"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { needsReceiptValidatedSave, saveReceiptValidatedReport } from "../../../lib/reports/client-report-save";
import { parseAnswerVersions, parseStoredLineAnswers, type StoredLineAnswersByFix } from "../../../lib/reports/line-answers";
import { buildPdfExportRequest } from "../../../lib/reports/pdf-export";
import { bindCheckoutWorkspaceState, readCheckoutWorkspaceState, takeCheckoutWorkspaceState, type CheckoutWorkspaceState } from "../../../lib/unlock/unlockContext";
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
  identityUnavailable?: boolean;
  report: unknown;
  replace: (href: string) => void;
  allowRestore?: boolean;
  setResumeText: Setter<string>;
  setJobDescription: Setter<string>;
  setReport: Setter<any>;
  setSkipSample: Setter<boolean>;
}) {
  const { userId, isAuthLoading, identityUnavailable, report, replace, allowRestore = true, setResumeText, setJobDescription, setReport, setSkipSample } = input;
  const [choice, setChoice] = useState<CheckoutWorkspaceState | null>(null);
  const openedAt = useRef<number | null>(null);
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
    if (!allowRestore) {
      takeCheckoutWorkspaceState();
      setChoice(null);
      setPending(null);
      setConfirmed(null);
      return;
    }
    if (pending || choice) return;
    const state = readCheckoutWorkspaceState();
    // Read-only storage must not reopen the same handoff after every render.
    if (!state || openedAt.current === state.timestamp) return;
    openedAt.current = state.timestamp;
    setSkipSample(true);
    const id = buildPdfExportRequest(state.report)?.report_id;
    // Keep the original handoff (including its expiry) through refresh until
    // the account is known. Neither reading nor paying is consent to claim it.
    if (!id) {
      setChoice(state);
      return;
    }
    takeCheckoutWorkspaceState();
    setPending({ id, state, original: report, fromReceipt: false });
  }, [allowRestore, choice, pending, report, setSkipSample]);

  const openChoice = useCallback(() => {
    if (!choice || !allowRestore || isAuthLoading || identityUnavailable) return;
    const state = readCheckoutWorkspaceState();
    if (!state || state.timestamp !== choice.timestamp) {
      setChoice(null);
      toast.info("That report is no longer available in this tab.");
      return;
    }
    if (state.accountId && state.accountId !== userId) return;
    if (userId && needsReceiptValidatedSave(state.report)) {
      try {
        if (bindCheckoutWorkspaceState(state, userId) === "blocked") {
          // The claim itself can still retire the server's guest copy.
          toast.warning("This browser may still reopen the report in another tab until the save finishes.");
        }
      } catch {
        toast.error("We couldn’t keep the report in this tab. Check your browser’s site storage settings and try again.");
        return;
      }
      setPending({ state, owner: userId, original: state.report, fromReceipt: true });
    } else {
      takeCheckoutWorkspaceState(state.timestamp);
    }
    setChoice(null);
    show(state, state.report);
  }, [allowRestore, choice, identityUnavailable, isAuthLoading, show, userId]);

  const wrongAccount = Boolean(choice?.accountId && choice.accountId !== userId);
  useEffect(() => {
    // A returning guest can reopen their own tab without creating an account.
    if (choice && !userId && !wrongAccount) openChoice();
  }, [choice, openChoice, userId, wrongAccount]);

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
      void saveReceiptValidatedReport(original, fetch, owner).then((saved) => {
        if (controller.signal.aborted) return;
        const savedId = buildPdfExportRequest(saved)?.report_id;
        if (!savedId) throw new Error("Missing report ID");
        takeCheckoutWorkspaceState(state.timestamp);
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
    choice || (pending && (!pending.fromReceipt || (pending.owner && pending.owner !== userId)))
    || (current && (isAuthLoading || current.owner !== userId)),
  );
  const answerRecovery: CheckoutAnswerRecovery | undefined = pending?.fromReceipt && pending.original === report
    ? { error: pending.error, retry: () => setPending({ ...pending, error: undefined }) }
    : undefined;
  return {
    restoring,
    accountChoice: choice && !isAuthLoading && (identityUnavailable || wrongAccount || userId) ? {
      wrongAccount, canSave: needsReceiptValidatedSave(choice.report), open: openChoice,
      dismiss: () => {
        takeCheckoutWorkspaceState(choice.timestamp);
        setChoice(null);
      },
    } : null,
    answerRecovery,
    lineAnswers: restoring ? null : current?.lineAnswers ?? null,
    answerVersions: restoring ? null : current?.answerVersions ?? null,
  };
}
