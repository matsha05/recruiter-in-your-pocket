import assert from "node:assert/strict";
import { createWorklistSaves, worklistPatch, type SaveStatus } from "../lib/reports/worklist-saves";
import { lineProgress } from "../lib/reports/report-history";
import {
  liftAnswersFromStored,
  mergeLineAnswers,
  parseAnswerVersions,
  parseLineAnswersPatch,
  parseStoredLineAnswers,
  storedAnswersFromLift,
  sendLineAnswers,
  LINE_ANSWER_LIMITS,
} from "../lib/reports/line-answers";

// ============================================
// The request body: bounded, typed, and never the resume
// ============================================

const good = {
  fix_index: 0,
  answers: [
    { question: "Which inventory feature did you develop?", kind: "answered", text: "  the low-stock   alert view " },
    { question: "What task did it help users perform?", kind: "unknown" },
  ],
  line: "Responsible for developing features: the low-stock alert view.",
  source: "literal",
};
const parsed = parseLineAnswersPatch(good);
assert.ok(parsed);
assert.equal(parsed!.answers[0].kind, "answered");
assert.equal((parsed!.answers[0] as { text: string }).text, "the low-stock alert view", "whitespace is collapsed");
assert.equal(parsed!.answers[1].kind, "unknown");
assert.equal(parsed!.source, "literal");

assert.equal(parseLineAnswersPatch({ ...good, fix_index: LINE_ANSWER_LIMITS.fixes }), null, "only a card position the report can have");
assert.equal(parseLineAnswersPatch({ ...good, fix_index: "0" }), null);
assert.equal(parseLineAnswersPatch({ ...good, answers: [] }), null, "nothing to keep");
assert.equal(parseLineAnswersPatch({ ...good, answers: [{ question: "Q?", kind: "answered", text: "" }] }), null, "an empty answer is not an answer");
assert.equal(parseLineAnswersPatch({ ...good, answers: [{ question: "Q?", kind: "answered", text: "x".repeat(LINE_ANSWER_LIMITS.text + 1) }] }), null);
assert.equal(parseLineAnswersPatch({ ...good, answers: [{ question: "Q?", kind: "open" }] }), null, "open questions are not stored");
assert.equal(parseLineAnswersPatch({ ...good, source: "model" }), null);
assert.equal(parseLineAnswersPatch({ ...good, line: "" }), null, "an empty string is not a line; null clears it");
assert.ok(parseLineAnswersPatch({ ...good, line: null }));
assert.equal(parseLineAnswersPatch({ ...good, line: "x".repeat(LINE_ANSWER_LIMITS.line + 1) }), null);
assert.equal(parseLineAnswersPatch(null), null);

// ============================================
// The stored column: one entry per fix, merged without losing the others
// ============================================

const first = mergeLineAnswers(null, parsed!, new Date("2026-11-02T20:00:00Z"));
assert.deepEqual(Object.keys(first), ["0"]);
assert.equal(first["0"].updated_at, "2026-11-02T20:00:00.000Z");
const second = mergeLineAnswers(first, { fix_index: 2, answers: [{ question: "Scope?", kind: "not_mine" }], line: null, source: "literal" }, new Date("2026-11-02T20:05:00Z"));
assert.deepEqual(Object.keys(second).sort(), ["0", "2"]);
assert.equal(second["0"].line, good.line, "an earlier fix's answers survive a later fix's save");
const replaced = mergeLineAnswers(second, { fix_index: 0, answers: [{ question: "Q?", kind: "unknown" }], line: null, source: "literal" });
assert.equal(replaced["0"].line, null, "saving a fix again replaces its entry");
const clear = { fix_index: 0, clear: true, answers: [], line: null, source: "literal" };
const clearing = parseLineAnswersPatch(clear);
assert.ok(clearing?.clear);
assert.equal(parseLineAnswersPatch({ ...clear, clear: undefined }), null);
assert.equal(parseLineAnswersPatch({ ...clear, line: "stale" }), null);
assert.equal(parseLineAnswersPatch({ ...clear, answers: good.answers }), null);
assert.equal(parseLineAnswersPatch({ ...clear, source: "edited" }), null);
assert.deepEqual(mergeLineAnswers(second, clearing), { "2": second["2"] });
assert.deepEqual(parseStoredLineAnswers({ ...second, "0": null }), { "2": second["2"] });

assert.deepEqual(parseStoredLineAnswers({ "0": { answers: [{ question: "Q?", kind: "answered", text: "a" }], line: "L", source: "edited", updated_at: "2026-11-02T20:00:00.000Z" }, junk: 1, "5": {} }),
  { "0": { answers: [{ question: "Q?", kind: "answered", text: "a" }], line: "L", source: "edited", updated_at: "2026-11-02T20:00:00.000Z" } },
  "unknown keys and malformed entries are dropped, not fatal");
assert.equal(parseStoredLineAnswers("nope"), null);
assert.equal(parseStoredLineAnswers({ "0": { answers: [], line: null, source: "literal" } }), null, "an entry with no answers reads as nothing kept");

// ============================================
// Back into the report: matched by question text, so a reworded question starts fresh
// ============================================

const stored = first["0"];
const lifted = liftAnswersFromStored(stored, ["Which inventory feature did you develop?", "What task did it help users perform?", "Which roles helped?"]);
assert.ok(lifted);
assert.deepEqual(lifted!.answers, [{ kind: "answered", value: "the low-stock alert view" }, { kind: "unknown" }, { kind: "open" }]);
assert.equal(lifted!.line, good.line);
const different = liftAnswersFromStored(stored, ["A different question?"]);
assert.deepEqual(different?.answers, [{ kind: "open" }], "an old answer never fills a different question");
assert.equal(different?.line, null);
assert.deepEqual(different?.earlier, [
  { question: good.answers[0].question, answer: { kind: "answered", value: "the low-stock alert view" } },
  { question: good.answers[1].question, answer: { kind: "unknown" } },
]);
assert.equal(liftAnswersFromStored(undefined, ["Q?"]), null);

assert.deepEqual(storedAnswersFromLift(["Q1?", "Q2?", "Q3?"], [{ kind: "answered", value: " a  b " }, { kind: "open" }, { kind: "not_mine" }]),
  [{ question: "Q1?", kind: "answered", text: "a b" }, { question: "Q3?", kind: "not_mine" }]);

// ============================================
// Sending: a bad id or a failed request resolves false, never throws
// ============================================

(async () => {
const calls: Array<{ url: string; body: unknown }> = [];
const fakeFetch = (async (url: string, init?: RequestInit) => {
  calls.push({ url, body: JSON.parse(String(init?.body)) });
  return Response.json({ ok: true });
}) as unknown as typeof fetch;
assert.equal(await sendLineAnswers("not-a-uuid", parsed!, fakeFetch), false);
assert.equal(calls.length, 0, "no request for a bad id");
assert.equal(await sendLineAnswers("1ec2778f-9c09-42fd-9910-fc5ec3f47e44", parsed!, fakeFetch), true);
assert.equal(await sendLineAnswers("1ec2778f-9c09-42fd-9910-fc5ec3f47e44", parsed!, async () => Response.json({ ok: false })), false);
assert.equal(await sendLineAnswers("1ec2778f-9c09-42fd-9910-fc5ec3f47e44", parsed!, async () => new Response("<html>Sign in</html>")), false);
assert.equal(calls[0].url, "/api/reports/1ec2778f-9c09-42fd-9910-fc5ec3f47e44/answers");
assert.equal(await sendLineAnswers("1ec2778f-9c09-42fd-9910-fc5ec3f47e44", parsed!, (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch), false);
assert.equal(await sendLineAnswers("1ec2778f-9c09-42fd-9910-fc5ec3f47e44", parsed!, (async () => { throw new Error("offline"); }) as unknown as typeof fetch), false);

// Saves on the same card are ordered. Edits made before a report acquires its ID
// stay in memory, and export must wait even if another request is already running.
{
  const id = "1ec2778f-9c09-42fd-9910-fc5ec3f47e44";
  const example = "Shortened [amount] to [amount]";
  const first = worklistPatch(0, example, ["five days", ""], false);
  const last = worklistPatch(0, example, ["", ""], false);
  const writes: unknown[] = [];
  const states: SaveStatus[] = [];
  let release!: (ok: boolean) => void;
  const saves = createWorklistSaves(async (reportId, patch) => {
    assert.equal(reportId, id);
    writes.push(patch);
    if (writes.length === 1) return new Promise<boolean>((resolve) => { release = resolve; });
    return true;
  });
  saves.stage(first, (state) => states.push(state));
  assert.deepEqual(writes, []);
  const attach = saves.flush(id);
  saves.stage(last, (state) => states.push(state));
  const beforeDownload = saves.flush(id);
  assert.deepEqual(writes, [first]);
  release(true);
  assert.equal(await attach, true);
  assert.equal(await beforeDownload, true);
  assert.deepEqual(writes, [first, last]);
  assert.equal(last.clear, true);
  assert.equal(states.filter((state) => state === "kept").length, 1, "the superseded write is never announced");
  assert.equal(await saves.flush("another-report"), false, "drafts cannot follow a different report");

  let tries = 0;
  const failing = createWorklistSaves(async () => ++tries > 1);
  failing.stage(first, (state) => states.push(state));
  assert.equal(await failing.flush(id), false);
  assert.equal(states.at(-1), "failed");
  assert.equal(await failing.flushCard(0), true);
  assert.equal(states.at(-1), "kept");
  assert.equal(await failing.flush(), true);
  assert.equal(tries, 2);

  // A clear from another card while the first request is in flight must reach
  // storage before an export proceeds. A failed clear blocks that export.
  for (const clearOk of [true, false]) {
    const sent: number[] = [];
    const crossCard = createWorklistSaves(async (_, patch) => {
      sent.push(patch.fix_index);
      if (!patch.clear) return new Promise<boolean>((resolve) => { release = resolve; });
      return clearOk;
    });
    crossCard.stage(first, () => {});
    assert.equal(await crossCard.flush(), true, "guest edits wait for an owner");
    assert.deepEqual(sent, []);
    const exportReady = crossCard.flush(id);
    crossCard.stage({ ...last, fix_index: 1 }, () => {});
    release(true);
    assert.equal(await exportReady, clearOk);
    assert.deepEqual(sent, [0, 1]);
  }

  // A later response from another tab must never overwrite a newer version.
  const firstVersion = "2026-12-01T10:11:12.345Z";
  const nextVersion = "2026-12-01T10:12:00.000023Z";
  const initial = mergeLineAnswers(null, first, new Date(firstVersion));
  const offered: Array<string | null | undefined> = [];
  const signedIn = createWorklistSaves(async (_id, _patch, _fetch, _signal, previous) => {
    offered.push(previous);
    if (offered.length === 1) return { version: nextVersion };
    return "conflict" as const;
  }, initial);
  signedIn.stage(first, () => {});
  assert.equal(await signedIn.flush(id), true);
  signedIn.stage(last, (state) => states.push(state));
  assert.equal(await signedIn.flush(), false);
  assert.equal(states.at(-1), "conflict");
  assert.deepEqual(offered, [firstVersion, nextVersion]);
  assert.equal(signedIn.hasUnsavedChanges(), true);
  const tooLarge = { ...first, line: "x".repeat(LINE_ANSWER_LIMITS.line + 1) };
  signedIn.stage(tooLarge, (state) => states.push(state));
  assert.equal(await signedIn.flush(), false);
  assert.equal(states.at(-1), "failed");
  assert.equal(offered.length, 2, "invalid local drafts must not make a request");
  const guardedFetch: typeof fetch = async (_, init) => {
    assert.equal(new Headers(init?.headers).get("X-RIYP-Answer-Version"), firstVersion);
    assert.equal(init?.keepalive, true);
    return Response.json({ ok: false, errorCode: "ANSWER_CHANGED" }, { status: 409 });
  };
  assert.equal(await sendLineAnswers(id, last, guardedFetch, undefined, firstVersion), "conflict");
  assert.deepEqual(await sendLineAnswers(id, first, async (_, init) => {
    assert.equal(new Headers(init?.headers).get("X-RIYP-Answer-Version"), "empty");
    return Response.json({ ok: true, lineAnswers: initial });
  }, undefined, null), { version: firstVersion });

  const cleared = { "0": { checked: true, cleared: true, updated_at: nextVersion, operation: crypto.randomUUID() } };
  assert.equal(parseStoredLineAnswers(cleared), null);
  assert.deepEqual(parseAnswerVersions(cleared), { "0": nextVersion });
  assert.deepEqual(parseAnswerVersions({ "0": nextVersion, "1": "old", "12": nextVersion }), { "0": nextVersion });
  const attempts: Array<[string | null | undefined, string | undefined]> = [];
  const retry = createWorklistSaves(async (_id, _patch, _fetch, _signal, previous, operation) => {
    attempts.push([previous, operation]);
    return attempts.length === 1 ? false : { version: firstVersion };
  }, null, parseAnswerVersions(cleared));
  retry.stage(first, () => {});
  assert.equal(await retry.flush(id), false);
  assert.equal(await retry.flushCard(0), true);
  assert.equal(attempts[0][0], nextVersion, "a cleared card still has a version");
  assert.ok(attempts[0][1]);
  assert.deepEqual(attempts[0], attempts[1], "a lost response can retry the same operation");
  retry.stage(last, () => {});
  await retry.flush();
  assert.equal(attempts[2][0], firstVersion);
  assert.notEqual(attempts[2][1], attempts[1][1], "a new edit is a new operation");
  assert.deepEqual(await sendLineAnswers(id, last, async (_, init) => {
    assert.equal(new Headers(init?.headers).get("X-RIYP-Answer-Operation"), attempts[2][1]);
    return Response.json({ ok: true, version: nextVersion, lineAnswers: {} });
  }, undefined, firstVersion, attempts[2][1]), { version: nextVersion });

  // When the first write landed but its response went missing, only a replay
  // of that operation may let a more recent edit or clear use its version.
  for (const during of [true, false]) {
    for (const intervened of [true, false]) {
      for (const final of [last, worklistPatch(0, example, ["eight days", "one day"], false)]) {
        const sequence: Array<[string | undefined, string | null | undefined]> = [];
        const lostResponse = createWorklistSaves(async (_, _patch, _fetch, _signal, previous, operation) => {
          sequence.push([operation, previous]);
          if (sequence.length === 1) return new Promise<boolean>(resolve => { release = resolve; });
          if (sequence.length === 2 || intervened) return "conflict" as const;
          if (sequence.length === 3) return { version: firstVersion };
          return { version: nextVersion };
        });
        lostResponse.stage(first, () => {});
        const starting = lostResponse.flush(id);
        if (during) lostResponse.stage(final, state => states.push(state));
        release(false);
        const initialResult = await starting;
        if (!during) {
          assert.equal(initialResult, false);
          lostResponse.stage(final, state => states.push(state));
        }
        assert.equal(during ? initialResult : await lostResponse.flush(), !intervened);
        assert.deepEqual(sequence[2], sequence[0], "only replay the uncertain original operation");
        if (intervened) {
          assert.equal(states.at(-1), "conflict");
          assert.equal(await lostResponse.flush(), false);
          assert.equal(sequence.length, 3, "do not repeat a known conflict on export");
          lostResponse.abandon();
          assert.equal(await lostResponse.flush(), true);
          assert.equal(sequence.length, 3, "unmount must not retry a discarded edit");
        } else {
          assert.equal(states.at(-1), "kept");
          assert.deepEqual(sequence[3], [sequence[1][0], firstVersion]);
          assert.equal(sequence.length, 4);
        }
      }
    }
  }

  const large = worklistPatch(0, example, ["A".repeat(300), "B".repeat(300)], false);
  assert.equal(large.line, null, "an oversized derived sentence must not prevent saving its answers");
  assert.ok(parseLineAnswersPatch(large));
  assert.deepEqual(lineProgress([{ kind: "line", example }], mergeLineAnswers(null, large)), { total: 1, answered: 1 });
}

console.log("line answers tests passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });
