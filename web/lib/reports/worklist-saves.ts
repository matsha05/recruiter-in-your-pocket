import { LINE_ANSWER_LIMITS, parseAnswerVersions, parseLineAnswersPatch, sendLineAnswers, type LineAnswersPatch, type StoredLineAnswersByFix } from "./line-answers";
import { prepareExample, storedAnswersForCard, type BlankAnswers } from "./worklist-presentation";

export type SaveStatus = "saving" | "kept" | "failed" | "conflict";
type Edit = { operation: string; patch: LineAnswersPatch; notify: (state: SaveStatus) => void };

export type AnswerIssue = {
  index: number;
  kind: "conflict" | "length" | "unsupported";
  hasText: boolean;
};

export function worklistPatch(index: number, example: string, values: BlankAnswers, left: boolean, edited?: string | null): LineAnswersPatch {
  const answers = storedAnswersForCard(example, values, left);
  const ready = left || !answers.length ? null : prepareExample(example, values, edited);
  const line = ready?.line;
  return {
    fix_index: index,
    answers,
    ...(!answers.length && { clear: true }),
    // Each blank can hold up to 300 characters. The PDF and report can reconstruct
    // a longer sentence from the answers without storing a second copy of it.
    line: line && line.length <= LINE_ANSWER_LIMITS.line ? line : null,
    source: line && line !== ready?.draft ? "edited" : "literal",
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
  async function write(id: string, index: number, edit: Edit) {
    const attempt = (item: Edit) =>
      send(id, item.patch, fetch, AbortSignal.timeout(15_000), versions.get(index) ?? null, item.operation)
        .catch(() => false as const);
    const result = await attempt(edit);
    if (result === "conflict") {
      const earlier = uncertain.get(index);
      if (earlier && earlier !== edit) {
        // Only the same operation, with exactly the same contents, can
        // recover our version. Never adopt another tab's version from GET.
        const replay = await attempt(earlier);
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
      edit.notify("saving");
      const result = await write(id, index, edit);
      if (pending.get(index) !== edit || result === "recovered") continue;
      if (result === true) pending.delete(index);
      edit.notify(result === true ? "kept" : result === "conflict" ? "conflict" : "failed");
      return result === true;
    }
    return true;
  }

  function flushCard(index: number): Promise<boolean> {
    cancelTimer(index);
    if (!reportId || !pending.has(index)) return Promise.resolve(true);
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
    // Only surface problems that another attempt cannot fix. Keep the
    // reader's words in the editor, outside notifications and diagnostics.
    blockedAnswers(): AnswerIssue[] {
      const issues: AnswerIssue[] = [];
      for (const [index, { patch }] of pending) {
        const conflict = conflicts.has(index);
        if (!conflict && parseLineAnswersPatch(patch)) continue;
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
      // Keep the same operation on retry, even if the first response was lost.
      pending.set(index, { operation: crypto.randomUUID(), patch, notify });
      if (!reportId) return;
      if (conflicts.has(index)) { notify("conflict"); return; }
      notify("saving");
      cancelTimer(index);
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
      }
      return true;
    },
  };
}
