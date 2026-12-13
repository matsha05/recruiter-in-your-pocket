import { LINE_ANSWER_LIMITS, sendLineAnswers, type LineAnswersPatch } from "./line-answers";
import { prepareExample, storedAnswersForCard, type BlankAnswers } from "./worklist-presentation";

export type SaveStatus = "saving" | "kept" | "failed";
type Edit = { patch: LineAnswersPatch; notify: (state: SaveStatus) => void };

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
export function createWorklistSaves(send = sendLineAnswers) {
  let reportId: string | undefined;
  const pending = new Map<number, Edit>();
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  const writing = new Map<number, Promise<boolean>>();

  function cancelTimer(index: number) {
    clearTimeout(timers.get(index));
    timers.delete(index);
  }

  async function drain(id: string, index: number) {
    while (pending.has(index)) {
      cancelTimer(index);
      const edit = pending.get(index)!;
      edit.notify("saving");
      const ok = await send(id, edit.patch, fetch, AbortSignal.timeout(15_000)).catch(() => false);
      if (pending.get(index) !== edit) continue;
      if (ok) pending.delete(index);
      edit.notify(ok ? "kept" : "failed");
      return ok;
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
    stage(patch: LineAnswersPatch, notify: Edit["notify"]) {
      const index = patch.fix_index;
      pending.set(index, { patch, notify });
      if (!reportId) return;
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
