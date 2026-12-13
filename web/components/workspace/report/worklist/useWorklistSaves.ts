"use client";

import { createContext, useContext, useEffect, useMemo } from "react";
import { ReportExitContext } from "../../../reports/report-exit-guard";
import { isWorklistReport } from "../../../../lib/llm/worklist-schema";
import { storedAnswersFromLift, type LineAnswersPatch, type StoredLineAnswersByFix } from "../../../../lib/reports/line-answers";
import { buildPdfExportRequest, PDF_ANSWER_VERSIONS_HEADER } from "../../../../lib/reports/pdf-export";
import { createWorklistSaves, type SaveStatus } from "../../../../lib/reports/worklist-saves";
import type { LiftPersist } from "../markup/LineLift";

export const WorklistSaves = createContext<ReturnType<typeof createWorklistSaves> | null>(null);

// Read the revisions after the queue settles. No answers, resume or
// unfinished wording need to travel with a PDF request.
export function pdfRequestHeaders(saves: ReturnType<typeof createWorklistSaves> | null) {
  return {
    "Content-Type": "application/json",
    ...(saves && { [PDF_ANSWER_VERSIONS_HEADER]: JSON.stringify(saves.answerVersions()) }),
  };
}

export function useWorklistSaves(report: unknown, initial?: StoredLineAnswersByFix | null, versions?: Record<string, string> | null) {
  // Receipt validation preserves the array of v3 cards or v2 fixes. A new read
  // gets a new array and must never inherit the last report's answers.
  const rows = isWorklistReport(report) ? report.cards
    : report && typeof report === "object" && "top_fixes" in report ? report.top_fixes : null;
  const saves = useMemo(() => Array.isArray(rows) ? createWorklistSaves(undefined, initial, versions) : null, [rows, initial, versions]);
  const id = buildPdfExportRequest(report)?.report_id;
  const traversal = useContext(ReportExitContext)?.beforeTraversal;
  useEffect(() => {
    if (!saves) return;
    if (id) void saves.flush(id);
    const finish = () => { if (id) void saves.flush(); };
    const onVisibility = () => { if (document.hidden) finish(); };
    const atRisk = () => id ? saves.hasUnsavedChanges() : saves.hasUnattachedAnswers();
    const warnIfPending = (event: BeforeUnloadEvent) => {
      if (!atRisk()) return;
      finish();
      event.preventDefault();
      event.returnValue = true;
    };
    const beforeTraversal = () => {
      if (!atRisk()) return false;
      finish();
      return true;
    };
    if (traversal) traversal.current = beforeTraversal;
    window.addEventListener("beforeunload", warnIfPending);
    if (id) {
      window.addEventListener("pagehide", finish);
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      if (traversal?.current === beforeTraversal) traversal.current = null;
      window.removeEventListener("beforeunload", warnIfPending);
      window.removeEventListener("pagehide", finish);
      document.removeEventListener("visibilitychange", onVisibility);
      finish();
    };
  }, [id, saves, traversal]);
  return saves;
}

// Hiding a v2 suggestion unmounts its editor. Keep the latest draft and its
// save status with that row so bringing it back never revives the original GET.
export function createLiftSaves(saves: ReturnType<typeof createWorklistSaves>, index: number) {
  let snapshot: { draft: LiftPersist | null; status: SaveStatus | "idle" } | null = null;
  // Wording in the open V2 editor survives hiding the row. It never enters
  // the PATCH queue, even when an older answer finishes saving meanwhile.
  let wording: string | undefined;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    getDraftWording: () => wording,
    setDraftWording(value: string | undefined) {
      wording = value;
      saves.markDraft(index, Boolean(value?.trim()));
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    stage(change: LiftPersist) {
      const answers = storedAnswersFromLift(change.questions, change.answers);
      const patch: LineAnswersPatch = answers.length
        ? { fix_index: index, answers, line: change.line, source: change.source }
        : { fix_index: index, answers: [], clear: true, line: null, source: "literal" };
      const draft = patch.clear ? null : change;
      // Guests have no save status until this report acquires a verified ID.
      snapshot = { draft, status: "idle" };
      saves.stage(patch, (status) => {
        snapshot = { draft, status };
        listeners.forEach((listener) => listener());
      });
    },
    retry: () => saves.flushCard(index),
  };
}
