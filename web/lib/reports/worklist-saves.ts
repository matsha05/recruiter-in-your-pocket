import { LINE_ANSWER_LIMITS, parseAnswerVersions, parseLineAnswersPatch, sendLineAnswers, type AnswerSavePause, type LineAnswersPatch, type StoredLineAnswersByFix } from "./line-answers";
import { prepareExample, storedAnswersForCard, type BlankAnswers } from "./worklist-presentation";

export type SaveStatus = "saving" | "kept" | "failed" | "conflict" | AnswerSavePause;
type Edit = {
  operation: string;
  patch: LineAnswersPatch;
  notify: (state: SaveStatus) => void;
  state?: "sending" | "paused";
};

export type AnswerIssue = {
  index: number;
  kind: "conflict" | "length" | "unsupported";
  hasText: boolean;
} | { index: number; kind: "paused"; retryAt: number; hasText: boolean };

export function worklistPatch(index: number, example: string, values: BlankAnswers, left: boolean, edited?: string | null, intent: "keep" | "draft" = "keep"): LineAnswersPatch {
  // Preserve both the place and the words when someone decides to stick
  // with the original. Empty skips still use the earlier all-unknown shape.
  const hasText = values.some(value => value.trim());
  const answers = storedAnswersForCard(example, values, left && !hasText);
  const ready = answers.length ? prepareExample(example, values, edited, Boolean(edited)) : null;
  const line = ready?.line;
  if ((left && hasText) || (line && intent === "draft")) {
    return {
      fix_index: index, answers, line: null, source: left ? "skipped" : "draft",
      ...(edited && line === edited && edited !== ready?.draft && { draftWording: edited }),
    };
  }
  return {
    fix_index: index,
    answers,
    ...(!answers.length && { clear: true }),
    // Each blank can hold up to 300 characters. The PDF and report can reconstruct
    // a longer sentence from the answers without storing a second copy of it.
    line: line && line.length <= LINE_ANSWER_LIMITS.line ? line : null,
    source: line && line !== ready?.draft ? "edited" : "literal",
    ...(line && { approved: true as const }),
  };
}

/**
 * One mounted report, never browser storage. A guest's drafts can get an owner
 * when that same report is saved. Different cards can write concurrently, but
 * a late reply for one card must never undo a more recent edit to that card.
 */
export function createWorklistSaves(send = sendLineAnswers, initial?: StoredLineAnswersByFix | null, openedVersions?: Record<string, string> | null) {
  const versions = new Map(Object.entries(initial ?? {}).map(([key, entry]) => [Number(key), entry.updated_at]));
  for (const [key, stamp] of Object.entries(openedVersions ?? {})) versions.set(Number(key), stamp);
  let reportId: string | undefined;
  const pending = new Map<number, Edit>();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  const writing = new Map<number, Promise<boolean>>();

  function cancelTimer(index: number) {
    clearTimeout(timers.get(index));
    timers.delete(index);
  }

  // Keep one uncertain request per card. The server may have committed it
  // even though we did not receive the response. A newer edit can proceed
  // immediately if it still has the right version.
  const uncertain = new Map<number, Edit>();
  // Only confirmed wording can be persisted. Keep a flag for the separate,
  // local draft so even a successful save cannot silently discard it.
  const drafts = new Set<number>();
  const conflicts = new Set<number>();
  // The limit covers every card. Keep edits local during the pause, including
  // when a download, checkout or navigation asks to flush the report.
  let retryAt = 0;
  const paused = () => retryAt > Date.now();

  function pauseEdit(edit: Edit, pause: AnswerSavePause) {
    if (edit.state === "sending" || conflicts.has(edit.patch.fix_index)) return;
    edit.state = "paused";
    edit.notify(parseLineAnswersPatch(edit.patch) ? pause : "failed");
  }

  async function write(id: string, index: number, edit: Edit) {
    const attempt = (item: Edit) =>
      paused() ? { retryAt } : send(id, item.patch, fetch, AbortSignal.timeout(15_000), versions.get(index) ?? null, item.operation)
        .catch(() => false as const);
    const result = await attempt(edit);
    if (typeof result === "object" && "retryAt" in result) return result;
    if (result === "conflict") {
      const earlier = uncertain.get(index);
      if (earlier && earlier !== edit) {
        // Only the same operation, with exactly the same contents, can
        // recover our version. Never adopt another tab's version from GET.
        const replay = await attempt(earlier);
        if (typeof replay === "object" && "retryAt" in replay) return replay;
        if (typeof replay === "object" && replay.version) {
          versions.set(index, replay.version);
          uncertain.delete(index);
          return "recovered" as const;
        }
        if (!replay) return false;
      }
      conflicts.add(index);
      uncertain.delete(index);
      return result;
    }
    if (!result) {
      uncertain.set(index, edit);
      return false;
    }
    uncertain.delete(index);
    if (typeof result === "object") versions.set(index, result.version);
    return true;
  }

  async function drain(id: string, index: number) {
    while (pending.has(index)) {
      cancelTimer(index);
      const edit = pending.get(index)!;
      if (!parseLineAnswersPatch(edit.patch)) {
        edit.notify("failed");
        return false;
      }
      if (conflicts.has(index)) {
        edit.notify("conflict");
        return false;
      }
      // A previous write can finish after the deadline. Only a new flush
      // can release a replacement the reader saw as paused.
      if (edit.state === "paused") return false;
      if (paused()) {
        pauseEdit(edit, { retryAt });
        return false;
      }
      edit.state = "sending";
      edit.notify("saving");
      const result = await write(id, index, edit);
      edit.state = undefined;
      if (typeof result === "object") {
        // The rejected write never reached the database. Preserve any earlier
        // uncertain operation and give the latest edit the retry control.
        retryAt = Math.max(retryAt, result.retryAt ?? 0);
        const active = paused();
        for (const [card, waiting] of pending) {
          if (!active && card !== index) continue;
          cancelTimer(card);
          pauseEdit(waiting, active ? { retryAt } : result);
        }
        return false;
      }
      if (pending.get(index) !== edit || result === "recovered") continue;
      if (result === true) pending.delete(index);
      edit.notify(result === true ? "kept" : result === "conflict" ? "conflict" : "failed");
      return result === true;
    }
    return true;
  }

  function flushCard(index: number): Promise<boolean> {
    cancelTimer(index);
    const edit = pending.get(index);
    if (!reportId || !edit) return Promise.resolve(true);
    if (edit.state === "paused" && !paused()) edit.state = undefined;
    const current = writing.get(index);
    if (current) return current;
    const write = drain(reportId, index).finally(() => writing.delete(index));
    writing.set(index, write);
    return write;
  }

  return {
    markDraft(index: number, dirty: boolean) {
      if (dirty) drafts.add(index);
      else drafts.delete(index);
    },
    hasDraft: () => drafts.size > 0,
    // Surface problems that an immediate retry cannot fix. Keep the
    // reader's words in the editor, outside notifications and diagnostics.
    blockedAnswers(): AnswerIssue[] {
      const issues: AnswerIssue[] = [];
      for (const [index, { patch, state }] of pending) {
        const conflict = conflicts.has(index);
        if (!conflict && parseLineAnswersPatch(patch)) {
          if (paused() && state !== "sending") issues.push({ index, kind: "paused", retryAt, hasText: patch.answers.some(answer => answer.kind === "answered") });
          continue;
        }
        const values = patch.answers.flatMap(answer => answer.kind === "answered" ? [answer.text] : []);
        const long = values.some(text => text.length > LINE_ANSWER_LIMITS.text);
        issues.push({ index, kind: conflict ? "conflict" : long ? "length" : "unsupported", hasText: values.length > 0 });
      }
      return issues.sort((a, b) => a.index - b.index);
    },
    // A tab with no edits can still be out of date when someone asks for a PDF.
    answerVersions: () => parseAnswerVersions(Object.fromEntries(versions)),
    // Checkout leaves the page. A guest's answers and deliberate skips live
    // only here, while clearing the last one leaves nothing to lose.
    hasUnattachedAnswers() {
      return !reportId && (drafts.size > 0 || Array.from(pending.values()).some(({ patch }) => !patch.clear && patch.answers.length > 0));
    },
    hasUnsavedChanges: () => drafts.size > 0 || pending.size > 0,
    // After an explicit decision to leave, unmount must not retry discarded work.
    abandon() {
      for (const index of timers.keys()) cancelTimer(index);
      pending.clear();
      drafts.clear();
      uncertain.clear();
      conflicts.clear();
    },
    stage(patch: LineAnswersPatch, notify: Edit["notify"]) {
      const index = patch.fix_index;
      cancelTimer(index);
      // Keep the same operation on retry, even if the first response was lost.
      const edit: Edit = { operation: crypto.randomUUID(), patch, notify };
      pending.set(index, edit);
      if (!reportId) return;
      if (conflicts.has(index)) { notify("conflict"); return; }
      if (paused()) { pauseEdit(edit, { retryAt }); return; }
      notify("saving");
      timers.set(index, setTimeout(() => void flushCard(index), 1200));
    },
    flushCard,
    async flush(id?: string) {
      if (id && reportId && reportId !== id) return false;
      reportId ??= id;
      if (!reportId) return true;
      // An edit to a different card may arrive during the request. Export must
      // also wait for that card, and stop on any failure instead of retrying.
      while (pending.size > 0) {
        const results = await Promise.all(Array.from(pending.keys(), flushCard));
        if (!results.every(Boolean)) return false;
        // A different card may have been paused while this flush waited.
        if (Array.from(pending.values()).some(edit => edit.state === "paused")) return false;
      }
      return true;
    },
  };
}
