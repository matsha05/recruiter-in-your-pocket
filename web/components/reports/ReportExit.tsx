"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { createWorklistSaves } from "@/lib/reports/worklist-saves";
import { useReportLinkCapture, useReportExitGuard, type BeforeReportExit } from "./report-exit-guard";

export function ReportNavigationBoundary({ children }: { children: ReactNode }) {
  const onClickCapture = useReportLinkCapture();
  return <div className="min-h-screen flex flex-col bg-background" onClickCapture={onClickCapture}>{children}</div>;
}

export function useReportExit(saves: ReturnType<typeof createWorklistSaves> | null, reportId?: string, owner?: string | null) {
  const { boundary, leave } = useReportExitGuard();
  const pending = useRef<((leave: boolean) => void) | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [blocked, setBlocked] = useState(false);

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
        setBlocked(true);
        return;
      }
      void saves.flush(reportId).catch(() => false).then((saved) => {
        if (pending.current !== resolve) return;
        if (saved) settle(true);
        else setBlocked(true);
      });
    });
  }, [boundary, owner, reportId, saves, settle]);

  useLayoutEffect(() => {
    setBlocked(false);
    if (boundary) boundary.current = beforeExit;
    return () => {
      // Never carry a previous report's navigation into a later account or read.
      settle(false);
      trigger.current = null;
      if (boundary?.current === beforeExit) boundary.current = null;
    };
  }, [boundary, beforeExit, settle]);

  const stay = () => {
    settle(false);
    setBlocked(false);
  };
  const dialog = (
    <Dialog open={blocked} onOpenChange={(open) => { if (!open) stay(); }}>
      <DialogContent className="max-w-[420px] p-6 sm:p-7" onCloseAutoFocus={(event) => {
        if (!trigger.current?.isConnected) return;
        event.preventDefault();
        trigger.current.focus({ preventScroll: true });
      }}>
        <DialogHeader>
          <DialogTitle className="pr-7 font-display text-heading">
            {!reportId ? "Leave without your answers?" : "We couldn’t save your changes"}
          </DialogTitle>
          <DialogDescription>
            {!reportId
              ? "Your answers are only in this tab. Stay and copy what you want to keep before you leave."
              : "Stay here to copy your answers. If you leave now, you may lose your latest edits."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button type="button" onClick={stay}>Stay on this report</Button>
          <Button type="button" variant="quiet" onClick={() => {
            if (!pending.current) return;
            saves?.abandon();
            trigger.current = null;
            setBlocked(false);
            settle(true);
          }}>Leave without saving</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
  return { beforeExit, leave, dialog };
}
