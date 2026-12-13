"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ClientActionError, getClientActionError } from "../../lib/client-action-error";
import { buildPdfExportRequest } from "../../lib/reports/pdf-export";
import { reportPdfFileName } from "../../lib/reports/report-document";
import { pdfRequestHeaders, type useWorklistSaves } from "../workspace/report/worklist/useWorklistSaves";

type ExportView = {
  ownerId: string | null;
  identity: unknown;
  signal: AbortSignal;
  running: boolean;
};

export function useReportPdfExport({
  ownerId, report, answerSaves, beforeDownload, showAnswerIssues,
}: {
  ownerId: string | null;
  report: unknown;
  answerSaves: ReturnType<typeof useWorklistSaves>;
  beforeDownload: () => boolean | Promise<boolean>;
  showAnswerIssues: () => boolean;
}) {
  // Both V2 and V3 retain their queue when a receipt acquires its saved ID.
  // A new read or account gets a new lifetime, even when returning to the same URL.
  const identity = answerSaves ?? report;
  const active = useRef<ExportView | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  useLayoutEffect(() => {
    const controller = new AbortController();
    active.current = { ownerId, identity, signal: controller.signal, running: false };
    return () => {
      controller.abort();
      active.current = null;
      setIsExporting(false);
    };
  }, [ownerId, identity]);

  const exportPdf = useCallback(async (getReport: (signal: AbortSignal) => unknown) => {
    const view = active.current;
    if (!ownerId || !identity || !view || view.ownerId !== ownerId || view.identity !== identity || view.running) return false;
    const { signal } = view;
    view.running = true;
    try {
      if (!await beforeDownload() || signal.aborted) return false;
      setIsExporting(true);
      const payload = await getReport(signal);
      if (signal.aborted) return false;
      const requestBody = buildPdfExportRequest(payload);
      if (!requestBody) {
        toast.error("This report is missing details needed for a PDF. Contact support for help exporting it.");
        return false;
      }
      const saved = !answerSaves || await answerSaves.flush(requestBody.report_id);
      if (signal.aborted) return false;
      if (!saved) {
        if (!showAnswerIssues()) toast.error("We couldn’t save your latest answers. Try downloading the PDF again.");
        return false;
      }
      const response = await fetch("/api/export-pdf", {
        method: "POST",
        signal,
        headers: pdfRequestHeaders(answerSaves),
        body: JSON.stringify(requestBody),
      });
      if (signal.aborted) return false;
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new ClientActionError(error?.message, "The PDF couldn’t download. Try exporting again.");
      }

      const blob = await response.blob();
      if (signal.aborted) return false;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download = reportPdfFileName(payload);
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        URL.revokeObjectURL(url);
      }
      return true;
    } catch (error) {
      if (!signal.aborted) toast.error(getClientActionError(error, "The PDF couldn’t download. Try exporting again."));
      return false;
    } finally {
      view.running = false;
      if (!signal.aborted) setIsExporting(false);
    }
  }, [ownerId, identity, answerSaves, beforeDownload, showAnswerIssues]);

  return { isExporting, exportPdf };
}
