"use client";

import { createContext, createRef, useCallback, useContext, useEffect, useMemo, useState, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { guardReportHistory } from "./report-history";

// App navigation, privacy controls and the keyboard palette share one active report.
export type BeforeReportExit = (trigger?: HTMLElement) => Promise<boolean> | undefined;
export function useReportExitBoundary() {
  // The report owns the in-place action. Navigation never receives its contents.
  const [guestSave, setGuestSave] = useState<{ start: (trigger: HTMLElement | null) => void } | null>(null);
  const [guard] = useState(() => ({
    beforeExit: createRef<BeforeReportExit>(),
    beforeTraversal: createRef<() => boolean>(),
  }));
  useEffect(() => guardReportHistory(() => guard.beforeTraversal.current?.() ?? false), [guard]);
  return useMemo(() => ({ ...guard, guestSave, setGuestSave }), [guard, guestSave]);
}
export const ReportExitContext = createContext<ReturnType<typeof useReportExitBoundary> | null>(null);

export function useReportExitGuard() {
  const guard = useContext(ReportExitContext);
  const boundary = guard?.beforeExit;
  const leave = useCallback((proceed: () => void) => {
    const decision = boundary?.current?.();
    if (!decision) return proceed();
    void decision.then((allowed) => { if (allowed) proceed(); });
  }, [boundary]);
  return { boundary, leave, guestSave: guard?.guestSave, setGuestSave: guard?.setGuestSave };
}

// React capture reaches links in the mobile drawer and account menu portals.
export function useReportLinkCapture() {
  const boundary = useContext(ReportExitContext)?.beforeExit;
  const router = useRouter();
  return (event: MouseEvent<HTMLElement>) => {
    if (!boundary?.current || event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")
      || link.origin !== location.origin || (link.pathname === location.pathname && link.search === location.search)) return;
    // A pointer-activated link is not necessarily the active element in WebKit.
    const decision = boundary.current(link);
    if (!decision) return;
    event.preventDefault();
    event.stopPropagation();
    const href = link.pathname + link.search + link.hash;
    void decision.then((allowed) => {
      if (!allowed) return;
      // Preserve the original link behavior unless opening the dialog dismissed its menu.
      if (link.isConnected) link.click();
      else router.push(href);
    });
  };
}
