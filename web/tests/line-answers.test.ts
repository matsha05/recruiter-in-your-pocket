import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { mock } from "node:test";
import { NextRequest } from "next/server";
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

// Exercise the real PATCH boundary with an in-memory owner and database.
async function testAnswerProtocol() {
  const id = "1ec2778f-9c09-42fd-9910-fc5ec3f47e44";
  const url = `/api/reports/${id}/answers`;
  const version = "2026-12-01T10:12:00.000023Z";
  const operation = crypto.randomUUID();
  const requests: Array<{ name: string; args: Record<string, unknown> }> = [];
  let result: unknown = { answers: { "0": { updated_at: version }, "1": second["2"] } };
  let resetMs = 0;
  const runtime = Module as typeof Module & { _load(request: string, parent: NodeModule | null, main: boolean): unknown };
  const load = runtime._load;
  runtime._load = function (request, parent, main) {
    if (request === "@/lib/security/rateLimit") return {
      rateLimitAsync: async (_key: string, limit: number, windowMs: number) => {
        assert.deepEqual([limit, windowMs], [120, 3_600_000]);
        return { ok: !resetMs, resetMs };
      },
    };
    if (request === "@/lib/observability/logger") return { hashForLogs: () => "owner" };
    if (request === "@/lib/supabase/serverClient") return {
      createSupabaseServerClient: async () => ({
        auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
        from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id } }) }),
      }),
    };
    if (request === "@/lib/supabase/adminClient") return {
      createSupabaseAdminClient: () => ({
        rpc: async (name: string, args: Record<string, unknown>) => {
          requests.push({ name, args });
          return { data: result };
        },
      }),
    };
    return load(request.startsWith("@/") ? path.join(process.cwd(), request.slice(2)) : request, parent, main);
  };
  try {
    const { PATCH } = require("../app/api/reports/[id]/answers/route") as typeof import("../app/api/reports/[id]/answers/route");
    const invoke = (payload: unknown) => PATCH(
      new NextRequest("http://localhost" + url, { method: "PATCH", body: JSON.stringify(payload) }),
      { params: Promise.resolve({ id }) },
    );
    const checked = { patch: parsed!, previous: null, operation };
    assert.equal(parseLineAnswersPatch(checked), null, "a server expecting a flat patch cannot store a checked request");
    assert.equal((await invoke(parsed)).status, 428, "an older tab must reload before it can save");
    assert.equal((await invoke(clear)).status, 428);
    for (const invalid of [
      { ...checked, patch: {} }, { ...checked, previous: undefined }, { ...checked, operation: undefined },
      { ...checked, previous: "empty" }, { ...checked, previous: "2026-02-30T12:45:00Z" },
      { ...checked, operation: "invalid" }, { ...checked, ...parsed },
    ]) assert.equal((await invoke(invalid)).status, 400);
    assert.equal(requests.length, 0);

    let sent: RequestInit | undefined;
    let destination: string | undefined;
    let returned: unknown;
    const api: typeof fetch = async (target, init) => {
      destination = String(target);
      sent = init;
      const response = await invoke(JSON.parse(String(init?.body)));
      returned = await response.clone().json();
      return response;
    };
    assert.equal(await sendLineAnswers("not-a-uuid", parsed!, api), false);
    assert.equal(await sendLineAnswers(id, parsed!, api, undefined, "empty"), false);
    assert.equal(requests.length, 0);
    assert.deepEqual(await sendLineAnswers(id, parsed!, api, undefined, null, operation), { version });
    assert.equal(destination, url);
    assert.equal(sent?.method, "PATCH");
    assert.equal(sent?.keepalive, true);
    assert.deepEqual(sent?.headers, { "Content-Type": "application/json" });
    assert.deepEqual(JSON.parse(String(sent?.body)), checked);
    assert.deepEqual(returned, { ok: true, version }, "a successful write returns only its revision");
    assert.equal(requests[0].name, "set_report_line_answer_if_current");
    assert.equal(requests[0].args.p_previous, null);
    assert.equal(requests[0].args.p_operation, operation);
    assert.equal(requests[0].args.p_fix_index, "0");
    assert.deepEqual((requests[0].args.p_entry as { answers: unknown }).answers, parsed!.answers);

    result = { conflict: true };
    assert.equal(await sendLineAnswers(id, clearing!, api, undefined, version), "conflict");
    assert.equal(requests[1].args.p_previous, version);
    assert.equal(requests[1].args.p_entry, null);
    result = { answers: { "0": { updated_at: "invalid" } } };
    assert.equal(await sendLineAnswers(id, parsed!, api), false, "the route rejects a missing or malformed database revision");

    for (const oldOrInvalid of [
      { ok: true }, { ok: true, lineAnswers: first }, { ok: true, version: null },
      { ok: true, version: "2026-13-01T10:00:00Z" }, { ok: true, version: "not-a-version" }, { ok: false, version },
    ]) assert.equal(await sendLineAnswers(id, parsed!, async () => Response.json(oldOrInvalid)), false);
    assert.equal(await sendLineAnswers(id, parsed!, async () => Response.json({}, { status: 428 })), "conflict");
    assert.equal(await sendLineAnswers(id, parsed!, async () => new Response("<html>Sign in</html>")), false);
    assert.equal(await sendLineAnswers(id, parsed!, async () => Response.json({ ok: true, version }, { status: 500 })), false);
    assert.equal(await sendLineAnswers(id, parsed!, async () => { throw new Error("offline"); }), false);

    resetMs = 1_800_001;
    const beforeLimit = requests.length;
    const denied = await invoke(checked);
    assert.equal(denied.status, 429);
    assert.equal(denied.headers.get("retry-after"), "1801");
    assert.deepEqual(await denied.json(), {
      ok: false, errorCode: "RATE_LIMITED", message: "Saving is paused. Copy your changes before leaving. Try again later.",
    });
    const now = Date.now();
    const pause = await sendLineAnswers(id, parsed!, api);
    assert.ok(typeof pause === "object" && "retryAt" in pause && pause.retryAt !== null);
    assert.ok(pause.retryAt >= now + 1_801_000 && pause.retryAt <= Date.now() + 1_801_000);
    assert.equal(requests.length, beforeLimit, "limited saves never reach storage");
    const limited = (header?: string) => sendLineAnswers(id, parsed!, async () =>
      new Response(null, { status: 429, headers: header ? { "Retry-After": header } : {} }));
    const reset = new Date(now + 120_000).toUTCString();
    assert.deepEqual(await limited(reset), { retryAt: Date.parse(reset) });
    for (const value of [undefined, "invalid", "-2", "9999999999999"]) {
      assert.deepEqual(await limited(value), { retryAt: null }, "no invented wait for an unusable header");
    }
  } finally {
    runtime._load = load;
  }
}

(async () => {
await testAnswerProtocol();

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
  assert.deepEqual(failing.blockedAnswers(), [], "a transient failure still has a useful retry");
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

  // Report every permanent block in reading order, without the reader's text.
  const blocked = createWorklistSaves(async (_, patch) => patch.fix_index === 2 ? true : "conflict" as const);
  const tooLong = worklistPatch(2, example, ["", "x".repeat(301)], false);
  blocked.stage({ ...last, fix_index: 4 }, () => {});
  blocked.stage(tooLong, () => {});
  blocked.stage(first, () => {});
  blocked.stage({ ...first, fix_index: 3, answers: [{ question: "", kind: "unknown" }] }, () => {});
  assert.deepEqual(blocked.blockedAnswers().map(issue => issue.index), [2, 3], "length errors need no network request");
  assert.equal(await blocked.flush(id), false);
  assert.deepEqual(blocked.blockedAnswers(), [
    { index: 0, kind: "conflict", hasText: true },
    { index: 2, kind: "length", hasText: true },
    { index: 3, kind: "unsupported", hasText: false },
    { index: 4, kind: "conflict", hasText: false },
  ]);
  blocked.stage({ ...first, fix_index: 2 }, () => {});
  assert.equal(await blocked.flushCard(2), true);
  assert.deepEqual(blocked.blockedAnswers().map(issue => issue.index), [0, 3, 4]);
  assert.equal(blocked.hasUnsavedChanges(), true);
  blocked.abandon();
  assert.deepEqual(blocked.blockedAnswers(), []);

  // A later response from another tab must never overwrite a newer version.
  const firstVersion = "2026-12-01T10:11:12.345Z";
  const nextVersion = "2026-12-01T10:12:00.000023Z";
  const initial = mergeLineAnswers(null, first, new Date(firstVersion));
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse(nextVersion) });
  try {
    const retryAt = Date.now() + 90_000;
    const newest = worklistPatch(0, example, ["eight days", "one day"], false);
    const limitedWrites: unknown[] = [];
    const pausedStates: SaveStatus[] = [];
    const limited = createWorklistSaves(async (_, patch) => {
      limitedWrites.push(patch);
      return limitedWrites.length === 1 ? { retryAt } : { version: nextVersion };
    }, initial);
    limited.stage(first, () => {});
    const saving = limited.flush(id);
    limited.stage(last, status => pausedStates.push(status));
    assert.equal(await saving, false);
    assert.deepEqual(pausedStates.at(-1), { retryAt }, "a late 429 belongs to the latest pending change");
    limited.stage(newest, status => pausedStates.push(status));
    limited.stage({ ...last, fix_index: 1 }, () => {});
    assert.deepEqual(limited.blockedAnswers(), [
      { index: 0, kind: "paused", retryAt, hasText: true },
      { index: 1, kind: "paused", retryAt, hasText: false },
    ]);
    mock.timers.tick(89_999);
    assert.equal(await limited.flush(), false, "downloads and checkout must wait");
    assert.equal(await limited.flushCard(0), false);
    assert.equal(limited.hasUnsavedChanges(), true);
    assert.deepEqual(limited.answerVersions(), { "0": firstVersion });
    assert.ok(!pausedStates.includes("kept"));
    mock.timers.tick(1);
    assert.deepEqual(limitedWrites, [first], "expiry alone does not write");
    assert.deepEqual(limited.blockedAnswers(), []);
    assert.equal(await limited.flushCard(0), true);
    assert.equal(pausedStates.at(-1), "kept");
    assert.equal(await limited.flush(), true);
    assert.deepEqual(limitedWrites, [first, newest, { ...last, fix_index: 1 }]);

    // The pause ends before the 1.2s debounce. Neither an old timer nor an
    // earlier in-flight write may submit a replacement shown as paused.
    const deadline = Date.now() + 1_000;
    const crossWrites: typeof first[] = [];
    const queued: SaveStatus[] = [];
    const sending: SaveStatus[] = [];
    const replaced: SaveStatus[] = [];
    const untouched: SaveStatus[] = [];
    let finishEarlier!: (value: { version: string }) => void;
    const cross = createWorklistSaves(async (_, patch, _fetch, _signal, previous) => {
      crossWrites.push(patch);
      if (patch.fix_index === 0) return { retryAt: deadline };
      if (patch.fix_index === 2 && previous === null) {
        return new Promise<{ version: string }>(resolve => { finishEarlier = resolve; });
      }
      return { version: nextVersion };
    });
    await cross.flush(id);
    cross.stage({ ...first, fix_index: 2 }, state => sending.push(state));
    const earlier = cross.flushCard(2);
    cross.stage({ ...first, fix_index: 1 }, state => queued.push(state));
    cross.stage({ ...first, fix_index: 3 }, state => untouched.push(state));
    cross.stage(first, () => {});
    assert.equal(await cross.flushCard(0), false);
    assert.equal(sending.at(-1), "saving", "the active request can still succeed");
    assert.deepEqual(cross.blockedAnswers().map(issue => issue.index), [0, 1, 3]);
    assert.deepEqual(untouched.at(-1), { retryAt: deadline });
    const clearQueued = { ...last, fix_index: 1 };
    const replaceSending = { ...newest, fix_index: 2 };
    cross.stage(clearQueued, state => queued.push(state));
    cross.stage(replaceSending, state => replaced.push(state));
    mock.timers.tick(1_300);
    assert.deepEqual(crossWrites.map(patch => patch.fix_index), [2, 0], "expiry cannot flush a queued change or a replacement clear");
    finishEarlier({ version: firstVersion });
    assert.equal(await earlier, false, "the original drain leaves the replacement pending");
    assert.deepEqual(crossWrites.map(patch => patch.fix_index), [2, 0]);
    assert.deepEqual(queued.at(-1), { retryAt: deadline });
    assert.deepEqual(replaced.at(-1), { retryAt: deadline });
    assert.deepEqual(cross.answerVersions(), { "2": firstVersion });
    assert.equal(await cross.flushCard(1), true);
    assert.equal(await cross.flushCard(2), true);
    assert.deepEqual(crossWrites.slice(2), [clearQueued, replaceSending]);
    assert.deepEqual(cross.answerVersions(), { "1": nextVersion, "2": nextVersion });
    cross.abandon();

    // A report-wide flush can also resume after an unrelated card was paused.
    let finishOther!: (value: true) => void;
    const otherStates: SaveStatus[] = [];
    let tries = 0;
    const report = createWorklistSaves(async (_, patch) => {
      if (patch.fix_index === 1) return new Promise<true>(resolve => { finishOther = resolve; });
      return ++tries === 1 ? { retryAt: Date.now() + 1_000 } : true;
    });
    report.stage({ ...first, fix_index: 1 }, state => otherStates.push(state));
    const flushing = report.flush(id);
    report.stage(first, () => {});
    assert.equal(await report.flushCard(0), false);
    mock.timers.tick(1_300);
    finishOther(true);
    assert.equal(await flushing, false, "a flush started before the pause cannot retry it");
    assert.equal(otherStates.at(-1), "kept");
    assert.equal(tries, 1);
    assert.equal(await report.flush(), true);
    assert.equal(tries, 2);

    // The first operation may have committed. Limiting its replay cannot turn
    // that uncertainty into either a success or a permanent conflict.
    const calls: Array<[string | undefined, string | null | undefined]> = [];
    const recovery = createWorklistSaves(async (_, _patch, _fetch, _signal, previous, operation) => {
      calls.push([operation, previous]);
      if (calls.length === 1) return false;
      if (calls.length === 2 || calls.length === 4) return "conflict" as const;
      if (calls.length === 3) return { retryAt: Date.now() + 5_000 };
      return { version: calls.length === 5 ? firstVersion : nextVersion };
    });
    recovery.stage(first, () => {});
    assert.equal(await recovery.flush(id), false);
    recovery.stage(last, status => states.push(status));
    assert.equal(await recovery.flush(), false);
    assert.deepEqual(states.at(-1), { retryAt: Date.now() + 5_000 });
    assert.equal(await recovery.flush(), false);
    assert.equal(calls.length, 3);
    mock.timers.tick(5_000);
    assert.equal(await recovery.flushCard(0), true);
    assert.deepEqual(calls[2], calls[0]);
    assert.deepEqual(calls[4], calls[0], "replay only our earlier operation");
    assert.deepEqual(calls[5], [calls[1][0], firstVersion]);
    assert.deepEqual(recovery.answerVersions(), { "0": nextVersion });
  } finally {
    mock.timers.reset();
  }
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
    assert.deepEqual(JSON.parse(String(init?.body)), { patch: last, previous: firstVersion, operation: attempts[2][1] });
    return Response.json({ ok: true, version: nextVersion });
  }, undefined, firstVersion, attempts[2][1]), { version: nextVersion });

  // When the first write landed but its response went missing, only a replay
  // of that operation may let a more recent edit or clear use its version.
  const neighbor = mergeLineAnswers(null, worklistPatch(1, example, ["three days", "two days"], false), new Date(firstVersion));
  const wording = "Cut the review time from five days to one day.";
  const setAside = worklistPatch(0, example, ["five days", "one day"], true, wording);
  for (const during of [true, false]) {
    for (const intervened of [true, false]) {
      for (const final of [last, worklistPatch(0, example, ["eight days", "one day"], false)]) {
        const reply = final.clear ? setAside : first;
        let saved = neighbor;
        const sent: typeof first[] = [];
        const sequence: Array<[string | undefined, string | null | undefined]> = [];
        const lostResponse = createWorklistSaves(async (_, patch, _fetch, _signal, previous, operation) => {
          sent.push(patch);
          sequence.push([operation, previous]);
          if (sequence.length === 1) {
            saved = mergeLineAnswers(saved, patch, new Date(firstVersion));
            return new Promise<boolean>(resolve => { release = resolve; });
          }
          if (sequence.length === 2 || intervened) return "conflict" as const;
          if (sequence.length === 3) return { version: firstVersion };
          saved = mergeLineAnswers(saved, patch, new Date(nextVersion));
          return { version: nextVersion };
        }, neighbor);
        lostResponse.stage(reply, () => {});
        const starting = lostResponse.flush(id);
        if (final.clear) assert.equal(saved["0"].draftWording, wording);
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
          assert.deepEqual(sent, [reply, final, reply, final]);
          if (final.clear) {
            assert.deepEqual(saved, neighbor, "discard removes the reply and custom wording from this note alone");
            assert.deepEqual(lostResponse.answerVersions(), { "0": nextVersion, "1": firstVersion });
          }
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
