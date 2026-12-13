"use client";

import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { ReportData } from "./report/ReportTypes";
import AuthModal from "@/components/shared/AuthModal";
import HistorySidebar from "@/components/workspace/HistorySidebar";
import PaywallModal, { type CheckoutRevision } from "@/components/workspace/PaywallModal";
import SaveReportPrompt from "@/components/workspace/SaveReportPrompt";
import type { AuthContext } from "@/lib/auth/content";

// A prompt is not consent. Only the explicit save action carries a report
// through verification, and only for the lifetime of that dialog.
export type WorkspaceDialog =
  | { kind: "prompt"; report: ReportData; trigger: HTMLElement | null }
  | { kind: "save"; context: "report"; report: ReportData; trigger: HTMLElement | null }
  | { kind: "sign-in"; context: AuthContext };

export default function WorkspaceOverlays(props: {
  user: any;
  report: any;
  resumeText: string;
  jobDescription: string;
  freeUsesRemaining: number;
  isHistoryOpen: boolean;
  setIsHistoryOpen: (open: boolean) => void;
  isPaywallOpen: boolean;
  checkoutRevision?: CheckoutRevision;
  beforeCheckout?: () => Promise<boolean>;
  unsavedAnswers?: { hasDraft: boolean; onSave?: () => void; onDiscard: () => void };
  setIsPaywallOpen: (open: boolean) => void;
  dialog: WorkspaceDialog | null;
  setDialog: Dispatch<SetStateAction<WorkspaceDialog | null>>;
  refreshUser: () => Promise<unknown>;
  saveReportForCurrentUser: (report: any) => Promise<void>;
  loadReport: (reportId: string) => void;
}) {
  const { dialog, report, setDialog } = props;
  const active = useRef<WorkspaceDialog | null>(null);
  useLayoutEffect(() => {
    if (dialog && dialog.kind !== "sign-in" && dialog.report !== report) {
      setDialog(null);
      return;
    }
    active.current = dialog;
    return () => { active.current = null; };
  }, [dialog, report, setDialog]);

  function dismiss() {
    if (!dialog || active.current !== dialog) return;
    active.current = null;
    setDialog(null);
    if (dialog.kind === "sign-in") return;
    const trigger = dialog.trigger;
    requestAnimationFrame(() => {
      if (trigger?.isConnected && !active.current) trigger.focus({ preventScroll: true });
    });
  }

  return <>
    <HistorySidebar
      isOpen={props.isHistoryOpen}
      onClose={() => props.setIsHistoryOpen(false)}
      user={props.user ? { email: props.user.email || undefined } : null}
      onSignIn={() => {
        props.setIsHistoryOpen(false);
        setDialog({ kind: "sign-in", context: "history" });
      }}
      onLoadReport={async (reportId) => {
        props.setIsHistoryOpen(false);
        props.loadReport(reportId);
      }}
    />
    <PaywallModal
      checkoutRevision={props.checkoutRevision}
      beforeCheckout={props.beforeCheckout}
      unsavedAnswers={props.unsavedAnswers}
      isOpen={props.isPaywallOpen}
      onClose={() => props.setIsPaywallOpen(false)}
      creditsRemaining={props.freeUsesRemaining}
      hasCurrentReport={Boolean(props.report)}
      onSignInForFreeReport={() => {
        props.setIsPaywallOpen(false);
        setDialog({ kind: "sign-in", context: "free_report" });
      }}
      workspaceState={props.report
        ? { report: props.report, resumeText: props.resumeText, jobDescription: props.jobDescription }
        : null}
    />
    <AuthModal
      isOpen={dialog?.kind === "save" || dialog?.kind === "sign-in"}
      onClose={dismiss}
      context={dialog && dialog.kind !== "prompt" ? dialog.context : "default"}
      onSuccess={async () => {
        if (!dialog || active.current !== dialog) return;
        await props.refreshUser();
        // A replacement report, a dismissal or another sign-in invalidates this callback.
        if (active.current !== dialog || dialog.kind !== "save" || dialog.context !== "report" || dialog.report !== report) return;
        try {
          await props.saveReportForCurrentUser(dialog.report);
        } catch {
          // The report retains a persistent save error and an authenticated retry.
        }
      }}
    />
    <SaveReportPrompt
      isOpen={dialog?.kind === "prompt"}
      onClose={dismiss}
      report={report}
      onRequestAuth={() => {
        if (dialog?.kind !== "prompt" || active.current !== dialog || dialog.report !== report) return;
        setDialog({ kind: "save", context: "report", report: dialog.report, trigger: dialog.trigger });
      }}
    />
  </>;
}
