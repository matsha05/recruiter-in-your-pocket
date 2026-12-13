"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { createWorklistSaves } from "@/lib/reports/worklist-saves";
import { focusAnswerIssue } from "./AnswerSaveHelp";
import { useReportLinkCapture, useReportExitGuard, type BeforeReportExit } from "./report-exit-guard";

export function ReportNavigationBoundary({ children }: { children: ReactNode }) {
  const onClickCapture = useReportLinkCapture();
  return <div className="min-h-screen flex flex-col bg-background" onClickCapture={onClickCapture}>{children}</div>;
}

export function useReportExit(
  saves: ReturnType<typeof createWorklistSaves> | null,
  reportId?: string,
  owner?: string | null,
  forgetGuestReport?: () => boolean,
) {
  const { boundary, leave } = useReportExitGuard();
  const pending = useRef<((leave: boolean) => void) | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const active = useRef(saves);
  const returnToAnswer = useRef(false);
  const [open, setOpen] = useState(false);
  const [blocked, setBlocked] = useState<"guest" | "failed" | "draft" | "pdf" | "forget">("guest");
  const warn = useCallback((reason: typeof blocked) => {
    // Keep the same message throughout the dialog’s closing animation.
    returnToAnswer.current = false;
    setBlocked(reason);
    setOpen(true);
  }, []);

  const settle = useCallback((leave: boolean) => {
    pending.current?.(leave);
    pending.current = null;
  }, []);

  const beforeExit = useCallback<BeforeReportExit>((source) => {
    // A file can finish parsing after sign-in or after this report acquires an ID.
    if (boundary && boundary.current !== beforeExit) return Promise.resolve(false);
    if (!saves) return;
    if (reportId ? !owner || !saves.hasUnsavedChanges() : !saves.hasUnattachedAnswers()) return;
    settle(false);
    trigger.current = source ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
      if (!reportId) {
        warn("guest");
        return;
      }
      void saves.flush(reportId).catch(() => false).then((saved) => {
        if (pending.current !== resolve) return;
        if (!saved) warn("failed");
        else if (saves.hasDraft()) warn("draft");
        else settle(true);
      });
    });
  }, [boundary, owner, reportId, saves, settle, warn]);

  // A download can include the last accepted line without discarding the
  // draft in this tab. Let the reader decide which version they want.
  const beforeDownload = useCallback(() => {
    // Claiming a guest report adds an ID during export. Its queue is the same.
    if (active.current !== saves) return false;
    if (!saves?.hasDraft()) return true;
    settle(false);
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return new Promise<boolean>(resolve => {
      pending.current = resolve;
      warn("pdf");
    });
  }, [saves, settle, warn]);

  useLayoutEffect(() => {
    setOpen(false);
    active.current = saves;
    if (boundary) boundary.current = beforeExit;
    return () => {
      // Never carry a previous report's navigation into a later account or read.
      settle(false);
      active.current = null;
      trigger.current = null;
      if (boundary?.current === beforeExit) boundary.current = null;
    };
  }, [boundary, beforeExit, saves, settle]);

  const stay = () => {
    settle(false);
    if (blocked === "draft" || blocked === "pdf") {
      trigger.current = document.querySelector<HTMLTextAreaElement>("textarea[data-wording-draft]") ?? trigger.current;
    }
    setOpen(false);
  };
  // Use the same guard for a deliberate end to a guest session, even if
  // the reader never typed anything. Keep the draft on a failed removal.
  const confirmForget = forgetGuestReport && !reportId && !owner ? (source: HTMLElement) => {
    if (active.current !== saves) return;
    settle(false);
    trigger.current = source;
    warn("forget");
  } : undefined;
  const forgetting = blocked === "forget";
  const dialog = (
    <Dialog open={open} onOpenChange={(next) => { if (!next) stay(); }}>
      <DialogContent className="max-w-[420px] p-6 sm:p-7" onCloseAutoFocus={(event) => {
        if (returnToAnswer.current && active.current === saves && !trigger.current?.closest('[role="dialog"], [role="menu"], [data-testid="privacy-panel"]')) {
          const issue = saves?.blockedAnswers()[0];
          if (issue && focusAnswerIssue(issue)) {
            event.preventDefault();
            return;
          }
        }
        if (forgetting && !trigger.current) {
          const heading = document.querySelector<HTMLElement>('[data-visual-anchor="workspace-shell"]:not([data-document]) h1');
          if (heading) {
            event.preventDefault();
            heading.tabIndex = -1;
            heading.focus();
          }
          return;
        }
        if (!trigger.current?.isConnected) return;
        event.preventDefault();
        if (trigger.current.hasAttribute("data-wording-draft")) trigger.current.scrollIntoView({ block: "center" });
        trigger.current.focus({ preventScroll: true });
      }}>
        <DialogHeader>
          <DialogTitle className="pr-7 font-display text-heading">
            {forgetting ? "Forget this report in this browser?"
              : blocked === "pdf" ? "Download without your draft?"
              : blocked === "draft" ? "Leave without your draft?"
              : blocked === "guest" ? "Leave without your answers?" : "We couldn’t save your changes"}
          </DialogTitle>
          <DialogDescription>
            {forgetting ? <>
              You won’t be able to reopen it here. {saves?.hasUnattachedAnswers() && "You’ll lose your unsaved answers. "}
              The temporary copy on our servers expires within 24 hours. Close any other tabs showing this report, too.
            </> : blocked === "pdf" ? "Only confirmed edits go in the PDF. Your draft stays in this tab."
              : blocked === "draft" ? "Your answers are saved, but your latest wording is only in this tab. Finish the edit or copy it before you leave."
              : blocked === "guest" ? "Your answers aren’t saved with this report. Stay and copy what you want to keep."
              : "Stay here to copy your answers. If you leave now, you may lose your latest edits."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button type="button" onClick={() => {
            // Escape returns to the trigger. Choosing to stay after a conflict
            // or a length error takes the reader to the answer that needs work.
            returnToAnswer.current = blocked === "failed";
            stay();
          }}>{blocked === "pdf" || blocked === "draft" ? "Keep editing" : "Stay on this report"}</Button>
          <Button type="button" variant={forgetting ? "destructiveFinal" : "quiet"} onClick={() => {
            if (forgetting) {
              if (active.current !== saves || !forgetGuestReport?.()) {
                stay();
                return;
              }
            } else if (!pending.current) return;
            if (blocked !== "pdf") {
              saves?.abandon();
              trigger.current = null;
            }
            setOpen(false);
            settle(true);
          }}>{forgetting ? "Forget report" : blocked === "pdf" ? "Download without draft" : "Leave without saving"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { beforeExit, beforeDownload, leave, dialog, confirmForget };
}
