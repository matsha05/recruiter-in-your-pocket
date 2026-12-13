"use client";

import { useCallback, useEffect, useId, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LINE_ANSWER_LIMITS } from "@/lib/reports/line-answers";
import type { AnswerIssue, createWorklistSaves } from "@/lib/reports/worklist-saves";

// Both reports keep stable row IDs, including when a V2 suggestion is hidden.
export function focusAnswerIssue(issue: AnswerIssue) {
  const number = issue.index + 1;
  const row = document.getElementById(`section-card-${number}`) ?? document.getElementById(`section-fix-${number}`);
  if (!row) return false;
  const editor = row.querySelector('[data-testid="line-lift"]') ?? row;
  const fields = Array.from(editor.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"));
  const field = fields.find(item => item.getAttribute("aria-invalid") === "true")
    ?? fields.find(item => item.value.trim()) ?? fields[0];
  // In a hidden row, focus “Bring it back” without changing the reader's choice.
  const target = field ?? editor.querySelector("button");
  if (!target) return false;
  target.scrollIntoView({ block: "center" });
  target.focus({ preventScroll: true });
  if (field && issue.kind === "conflict") field.select();
  return true;
}

export function AnswerSaveHelp({ issues, onShow }: { issues: AnswerIssue[]; onShow: (issue: AnswerIssue) => void }) {
  const conflicts = issues.filter(issue => issue.kind === "conflict");
  return (
    <div className="grid gap-1">
      {issues.some(issue => issue.kind === "length") && (
        <p>Shorten each answer to {LINE_ANSWER_LIMITS.text} characters or fewer so we can save it.</p>
      )}
      {issues.some(issue => issue.kind === "unsupported") && (
        <p>This older suggestion can’t save every detail. Copy your edits before you leave.</p>
      )}
      {conflicts.length > 0 && (
        <p>{conflicts.length === 1 ? "A note changed elsewhere." : "Some notes changed elsewhere."}{" "}
          {conflicts.some(issue => issue.hasText)
            ? "Copy the edits you want to keep, then reopen the saved report."
            : "Reopen the saved report before making that change."}</p>
      )}
      <div className="flex max-h-36 flex-wrap gap-1 overflow-y-auto">
        {issues.map(issue => (
          <Button key={issue.index} type="button" variant="secondary" size="sm" onClick={() => onShow(issue)}>
            {issues.length === 1 ? "Show answer" : `Show note ${issue.index + 1}`}
          </Button>
        ))}
      </div>
    </div>
  );
}

// These actions are only valid for the report where the edit happened.
export function useAnswerSaveNotice(saves: ReturnType<typeof createWorklistSaves> | null) {
  const id = useId();
  const active = useRef(saves);
  useEffect(() => {
    active.current = saves;
    return () => {
      active.current = null;
      toast.dismiss(id);
    };
  }, [id, saves]);
  return useCallback(() => {
    if (active.current !== saves) return true;
    const issues = saves?.blockedAnswers();
    if (!issues?.length) return false;
    toast.error("We couldn’t save your latest answers.", {
      id,
      duration: 30_000,
      description: <AnswerSaveHelp issues={issues} onShow={(issue) => {
        // Sonner restores the previous focus on blur. Let that finish first
        // so WebKit can focus the requested field or button in this gesture.
        const outgoing = document.activeElement;
        if (outgoing instanceof HTMLElement && outgoing.closest("[data-sonner-toaster]")) outgoing.blur();
        toast.dismiss(id);
        if (active.current === saves) focusAnswerIssue(issue);
      }} />,
    });
    return true;
  }, [id, saves]);
}
