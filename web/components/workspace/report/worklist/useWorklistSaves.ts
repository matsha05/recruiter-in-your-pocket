"use client";

import { createContext, useEffect, useMemo } from "react";
import { isWorklistReport } from "@/lib/llm/worklist-schema";
import { buildPdfExportRequest } from "@/lib/reports/pdf-export";
import { createWorklistSaves } from "@/lib/reports/worklist-saves";

export const WorklistSaves = createContext<ReturnType<typeof createWorklistSaves> | null>(null);

export function useWorklistSaves(report: unknown) {
  // Attaching a receipt-validated ID preserves the same cards. A different read
  // creates a new array and must never inherit the last report's answers.
  const cards = isWorklistReport(report) ? report.cards : null;
  const saves = useMemo(() => cards ? createWorklistSaves() : null, [cards]);
  const id = buildPdfExportRequest(report)?.report_id;
  useEffect(() => {
    if (!saves || !id) return;
    void saves.flush(id);
    const finish = () => { void saves.flush(); };
    const onVisibility = () => { if (document.hidden) finish(); };
    window.addEventListener("pagehide", finish);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", finish);
      document.removeEventListener("visibilitychange", onVisibility);
      finish();
    };
  }, [id, saves]);
  return saves;
}
