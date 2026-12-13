const assert = require("assert/strict");
const { randomUUID } = require("node:crypto");

// Migration 027: one card's answers are set inside a single UPDATE, so two saves for two cards keep each other.
async function verifyLineAnswerMerge(db) {
  const owner = "77777777-7777-4777-8777-777777777777";
  const stranger = "88888888-8888-4888-8888-888888888888";
  const report = "99999999-9999-4999-8999-999999999999";
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1, 'answers-owner@test.invalid'), ($2, 'answers-stranger@test.invalid')", [owner, stranger]);
  await db.query("INSERT INTO public.reports (id, user_id) VALUES ($1, $2)", [report, owner]);
  const entry = (text, updatedAt = "2026-11-17T00:00:00Z") => text === null ? null : JSON.stringify({
    answers: [{ question: "What changed?", kind: "answered", text }], line: null, source: "literal", updated_at: updatedAt,
  });
  const asService = async (sql, params) => {
    await db.exec("SET ROLE service_role");
    try {
      const result = await db.query(sql, params);
      return result.rows[0].stored;
    } finally {
      await db.exec("RESET ROLE");
    }
  };
  const set = (userId, index, text, updatedAt) => asService(
    "SELECT public.set_report_line_answer($1::uuid, $2::uuid, $3::text, $4::jsonb) AS stored",
    [report, userId, index, entry(text, updatedAt)],
  );
  const checked = (index, text, previous, operation = randomUUID(), userId = owner, updatedAt) => asService(
    "SELECT public.set_report_line_answer_if_current($1::uuid, $2::uuid, $3::text, $4::jsonb, $5::text, $6::uuid) AS stored",
    [report, userId, index, entry(text, updatedAt), previous, operation],
  );

  await db.query("UPDATE public.reports SET line_answers = NULL WHERE id = $1", [report]);
  await set(owner, "0", "first card");
  const both = await set(owner, "2", "third card");
  assert.deepEqual(Object.keys(both).sort(), ["0", "2"], "a second card keeps the first card's answers");
  const replaced = await set(owner, "0", "first card, edited");
  assert.equal(replaced["0"].answers[0].text, "first card, edited", "the same card is replaced");
  assert.equal(replaced["2"].answers[0].text, "third card");
  assert.equal(await set(stranger, "1", "not theirs"), null, "another account's report is never written");
  const stored = await db.query("SELECT line_answers FROM public.reports WHERE id = $1", [report]);
  assert.deepEqual(Object.keys(stored.rows[0].line_answers).sort(), ["0", "2"]);

  await db.query("UPDATE public.reports SET line_answers = '[]'::jsonb WHERE id = $1", [report]);
  assert.deepEqual(Object.keys(await set(owner, "1", "after a stray array")), ["1"], "a non-object starts from empty");

  // Migration 028. Changes to another card can arrive between a save and a retry.
  const conflict = { conflict: true };
  const firstOp = randomUUID();
  const first = await checked("0", "original", null, firstOp);
  const stamp = first.answers["0"].updated_at;
  assert.match(stamp, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
  assert.deepEqual(first.answers["0"], { ...JSON.parse(entry("original", stamp)), checked: true, operation: firstOp });
  const other = await set(owner, "2", "older server");
  assert.deepEqual(other["0"], first.answers["0"], "an older deployment can still write a different card");
  assert.equal(await set(owner, "0", "old write"), null, "an unchecked request cannot replace a checked entry");
  assert.equal(await set(owner, "0", null), null, "an unchecked request cannot clear a checked entry");
  assert.equal(await checked("0", "original", null, firstOp, stranger), null, "retrying never bypasses ownership");
  assert.deepEqual(await checked("0", "original", null, firstOp, owner, "2099-01-01T00:00:00Z"),
    { answers: other }, "a lost response replays the same operation despite a fresh request timestamp");
  assert.deepEqual(await checked("0", "original", null), conflict, "matching content from another tab cannot acquire the revision");
  assert.deepEqual(await checked("0", "different", null, firstOp), conflict, "the retry must carry the same content");
  assert.deepEqual(await checked("0", "different", stamp, firstOp), conflict, "a changed edit needs its own operation");
  assert.deepEqual(await checked("0", null, stamp, null), conflict, "a missing operation cannot write");

  const clearOp = randomUUID();
  const cleared = await checked("0", null, stamp, clearOp);
  const clearStamp = cleared.answers["0"].updated_at;
  assert.ok(clearStamp > stamp);
  assert.deepEqual(cleared.answers["0"], { checked: true, cleared: true, operation: clearOp, updated_at: clearStamp },
    "a clear retains no answer or line text");
  assert.deepEqual(cleared.answers["2"], other["2"]);
  assert.deepEqual(await checked("0", null, stamp, clearOp), cleared, "a lost clear response replays without advancing the revision");
  assert.deepEqual(await checked("0", null, stamp), conflict, "a different stale clear cannot acquire the revision");
  assert.deepEqual(await checked("0", "original", null, firstOp), conflict, "a delayed retry cannot resurrect a cleared answer");
  assert.equal(await set(owner, "0", "stale"), null, "an older deployment cannot restore a cleared answer");
  const clearedAgain = await checked("0", null, clearStamp);
  assert.ok(clearedAgain.answers["0"].updated_at > clearStamp, "a new clear advances the revision even on a cleared card");
  assert.deepEqual(await checked("0", "late", clearStamp), conflict);
  const restored = await checked("0", "original", clearedAgain.answers["0"].updated_at);
  assert.equal(restored.answers["0"].answers[0].text, "original");
  assert.equal(restored.answers["0"].cleared, undefined);
  assert.deepEqual(await checked("0", "original", null, firstOp), conflict, "a prior operation cannot replay across a revert");

  const empty = await checked("3", null, null);
  assert.equal(empty.answers["3"].cleared, true, "an explicit clear can reach the server before an earlier edit");
  assert.deepEqual(await checked("3", "late first edit", null), conflict);
  const future = "2999-02-03T04:05:06.123456Z";
  await set(owner, "4", "legacy", future);
  assert.deepEqual(await checked("4", "from empty", null), conflict);
  const same = await checked("4", "legacy", future);
  assert.equal(same.answers["4"].updated_at, "2999-02-03T04:05:06.123457Z",
    "returning to the original words advances even a future legacy timestamp");
  assert.deepEqual(await checked("4", "superseded", future), conflict);
  await set(owner, "5", null);
  assert.equal((await checked("5", "after legacy clear", null)).answers["5"].checked, true);

  // An existing undated line has a predecessor even if it cannot populate
  // the current editor. It must be replaceable exactly once from that state.
  await asService("SELECT public.set_report_line_answer($1::uuid, $2::uuid, '6', $3::jsonb) AS stored",
    [report, owner, JSON.stringify({ line: "An earlier draft" })]);
  const epoch = "1970-01-01T00:00:00.000Z";
  assert.deepEqual(await checked("6", "from empty", null), conflict);
  const updated = await checked("6", "replacement", epoch);
  assert.equal(updated.answers["6"].answers[0].text, "replacement");
  assert.deepEqual(await checked("6", "delayed edit", epoch), conflict);

  for (const signature of [
    "public.set_report_line_answer(uuid,uuid,text,jsonb)",
    "public.set_report_line_answer_if_current(uuid,uuid,text,jsonb,text,uuid)",
  ]) {
    const grants = await db.query(`
      SELECT
        has_function_privilege('anon', $1::text, 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', $1::text, 'EXECUTE') AS auth_exec,
        has_function_privilege('service_role', $1::text, 'EXECUTE') AS service_exec
    `, [signature]);
    assert.deepEqual(grants.rows[0], { anon_exec: false, auth_exec: false, service_exec: true }, signature);
  }
  await db.query("DELETE FROM public.reports WHERE id = $1", [report]);
  await db.query("DELETE FROM auth.users WHERE id IN ($1, $2)", [owner, stranger]);
}

module.exports = { verifyLineAnswerMerge };
