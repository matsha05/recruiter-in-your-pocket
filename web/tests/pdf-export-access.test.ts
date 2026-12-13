import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  getNextUsesRemaining,
  getTierDefaults,
  hasPdfExportAccess,
  isPassActive,
  type PassLike,
} from "../lib/billing/entitlements";
import { readAuthoritativePassAccess } from "../lib/billing/accountPassStatus";
import { buildGroundedReportTrustMetadata } from "../lib/reports/report-trust";
import { schemaValidReport } from "./helpers/report-fidelity-fixture";

type RuntimeModule = typeof Module & {
  _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
};

async function run() {
  const now = new Date();
  const ownerId = "11111111-1111-4111-8111-111111111111";
  const otherOwnerId = "22222222-2222-4222-8222-222222222222";
  const reportId = "33333333-3333-4333-8333-333333333333";
  const defaults = getTierDefaults("30d", { now });
  const lastCreditPass = {
    user_id: ownerId, tier: "30d", uses_remaining: 1,
    expires_at: defaults.expiresAt, revoked_at: null,
  };
  const exhaustedPass = { ...lastCreditPass, uses_remaining: getNextUsesRemaining(lastCreditPass) };
  assert.equal(exhaustedPass.uses_remaining, 0);
  assert.equal(isPassActive(exhaustedPass, now), false, "PDF access must not restore generation credits");
  // The PDF is free for every signed-in report (Matt, M2): the gate is sign-in, not a pass.
  assert.equal(hasPdfExportAccess({ userId: ownerId }), true);
  assert.equal(hasPdfExportAccess({ userId: null }), false, "anonymous reports are not stored, so there is nothing to export");
  assert.equal(hasPdfExportAccess(null), false);
  assert.deepEqual(
    readAuthoritativePassAccess(true, { ok: true, passes: [exhaustedPass] }, now),
    { membership: "free", canExportPdf: true, postingReads: true },
    "the final credit changes generation membership; the PDF and the posting reads stay for the pass's term",
  );
  assert.deepEqual(
    readAuthoritativePassAccess(true, { ok: true, passes: [lastCreditPass] }, now),
    { membership: "credit", paidUsesLeft: 1, canExportPdf: true, postingReads: true,
      activeCreditPassCount: 1, nextReportExpiry: { count: 1, expiresAt: defaults.expiresAt } },
  );
  const invalidPasses: Array<PassLike | null> = [
    null, {}, { ...exhaustedPass, tier: "unknown" },
    { ...exhaustedPass, expires_at: null },
    { ...exhaustedPass, expires_at: "not-a-date" },
    { ...exhaustedPass, expires_at: now.toISOString() },
    { ...exhaustedPass, revoked_at: now.toISOString() },
  ];
  for (const passes of [[], invalidPasses]) {
    assert.equal(readAuthoritativePassAccess(true, { ok: true, passes }, now).canExportPdf, true, "a signed-in account without a pass can still export");
  }
  for (const tier of ["monthly", "lifetime", "single_use", "30d", "90d"]) {
    assert.equal(isPassActive({ ...exhaustedPass, tier }, now), tier === "monthly" || tier === "lifetime");
  }

  const originalSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "pdf-export-entitlement-test-secret";
  const runtimeModule = Module as RuntimeModule;
  const originalLoad = runtimeModule._load;
  const trustedRow = {
    id: reportId, user_id: ownerId, report_json: schemaValidReport,
    ...buildGroundedReportTrustMetadata(schemaValidReport, ownerId),
  };
  let passes: Array<PassLike & { user_id: string }> = [];
  let storedRows: any[] = [trustedRow];
  let signedIn = true;
  let passQueryError = false;
  let generatedPdfs = 0;
  let reportLookups = 0;
  const client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: ownerId } : null }, error: null }) },
    from(table: string) {
      assert.ok(table === "passes" || table === "reports", `unexpected table: ${table}`);
      const filters: Array<(row: any) => boolean> = [];
      let selected: string[] = [];
      const execute = () => {
        if (table === "reports") reportLookups += 1;
        const rows = (table === "passes" ? passes : storedRows)
          .filter((row) => filters.every((filter) => filter(row)))
          .map((row) => Object.fromEntries(selected.map((field) => [field, (row as any)[field]])));
        return { data: rows, error: table === "passes" && passQueryError ? new Error("Pass lookup unavailable") : null };
      };
      const query: any = {
        select(value: string) { selected = value.split(",").map((field) => field.trim()); return query; },
        eq(field: string, value: unknown) { filters.push((row) => row[field] === value); return query; },
        maybeSingle: async () => { const result = execute(); return { ...result, data: result.data[0] || null }; },
        then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve().then(execute).then(resolve, reject),
      };
      return query;
    },
  };

  runtimeModule._load = function loadExportMocks(request, parent, isMain) {
    if (request === "@/lib/backend/pdf") return {
      generatePdfBuffer: async () => { generatedPdfs += 1; return Buffer.from("%PDF-entitlement-test"); },
    };
    if (request === "@/lib/supabase/serverClient") return { createSupabaseServerClient: async () => client };
    if (request === "@/lib/billing/access") return { isDevelopmentPaywallBypassEnabled: () => false };
    if (request === "@/lib/security/rateLimit") return { rateLimitAsync: async () => ({ ok: true }) };
    if (request === "@/lib/observability/logger") return { hashForLogs: () => "hash", logInfo() {}, logWarn() {}, logError() {} };
    if (request === "@/lib/observability/requestContext") return { getRequestId: () => "export_test", routeLabel: () => ({ method: "POST", path: "/api/export-pdf" }) };
    if (request.startsWith("@/")) return originalLoad(path.join(process.cwd(), request.slice(2)), parent, isMain);
    return originalLoad(request, parent, isMain);
  };

  try {
    const { POST } = require("../app/api/export-pdf/route") as { POST: (request: NextRequest) => Promise<Response> };
    const exportRequest = (body: unknown = { report_id: reportId }, versions?: string) => POST(new NextRequest("http://localhost/api/export-pdf", {
      method: "POST",
      headers: { "content-type": "application/json", ...(versions !== undefined && { "X-RIYP-Answer-Versions": versions }) },
      body: JSON.stringify(body),
    }));
    const assertDenied = async (status: number, errorCode: string, body?: unknown, versions?: string) => {
      const before = generatedPdfs;
      const response = await exportRequest(body, versions);
      assert.equal(response.status, status);
      const error = await response.json();
      assert.equal(error.errorCode, errorCode);
      assert.equal(generatedPdfs, before, "denied requests must not invoke PDF rendering");
      return error;
    };

    // Use actual request parsing, trusted stored-report signature checks, and
    // normalization. Only external services and the expensive renderer are fake.
    for (const pass of [lastCreditPass, exhaustedPass]) {
      passes = [pass];
      const response = await exportRequest();
      assert.equal(response.status, 200, "both the fourth and fifth paid reports can be exported");
      assert.equal(response.headers.get("content-type"), "application/pdf");
    }
    assert.equal(generatedPdfs, 2);
    assert.equal(reportLookups, 2);
    assert.equal(exhaustedPass.uses_remaining, 0, "export must not mutate the credit balance");

    // No pass, an expired one, a revoked one, someone else's: a signed-in owner exports all the same.
    for (const anyPasses of [
      [], [{ ...lastCreditPass, user_id: otherOwnerId }], [{ ...lastCreditPass, tier: "unknown" }],
      [{ ...exhaustedPass, expires_at: now.toISOString() }], [{ ...lastCreditPass, revoked_at: now.toISOString() }],
    ]) {
      passes = anyPasses;
      assert.equal((await exportRequest()).status, 200, `the PDF is free for a signed-in report (${JSON.stringify(anyPasses).slice(0, 40)})`);
    }
    passQueryError = true;
    assert.equal((await exportRequest()).status, 200, "the pass table is not consulted, so its outage cannot block the PDF");
    passQueryError = false;

    // A tab with no local edits still needs to notice another tab's changes.
    const saved = "2026-11-05T16:02:03.000Z";
    const cleared = "2026-11-05T16:02:03.000001Z";
    const current = { "0": saved, "11": cleared };
    assert.equal((await exportRequest(undefined, "{}")).status, 200, "no answers in either tab");
    for (const invalid of [
      "", "{", "null", "[]", "false", '{"0":null}', '{"0":"2026-02-31T00:00:00Z"}',
      JSON.stringify({ "0": { updated_at: saved } }), JSON.stringify({ "12": saved }), JSON.stringify({ "01": saved }),
    ]) {
      await assertDenied(400, "INVALID_ANSWER_VERSIONS", undefined, invalid);
    }
    const answer = {
      answers: [{ question: "What changed?", kind: "answered", text: "Private answer" }],
      line: "Private line", source: "literal",
    };
    const tombstone = { checked: true, cleared: true, updated_at: cleared };
    storedRows = [{ ...trustedRow, line_answers: {
      "0": { ...answer, checked: true, updated_at: saved }, "11": tombstone,
    } }];
    // A tab opened before the rollout sends no revisions. Only an untouched
    // report can safely print without checking what that reader saw.
    const olderTab = await assertDenied(409, "ANSWERS_CHANGED");
    assert.deepEqual(olderTab, {
      ok: false, errorCode: "ANSWERS_CHANGED",
      message: "We couldn’t check your saved answers. Copy any edits you want to keep, then reopen the report before downloading.",
    });
    const beforeLookup = reportLookups;
    assert.equal((await exportRequest(undefined, JSON.stringify(current))).status, 200);
    assert.equal(reportLookups, beforeLookup + 1, "check and render the same stored snapshot");
    for (const stale of [
      {}, { "0": saved }, { "11": cleared }, { ...current, "1": saved },
      { ...current, "0": cleared }, { ...current, "11": "2026-11-05T16:02:03.000002Z" },
    ]) {
      const error = await assertDenied(409, "ANSWERS_CHANGED", undefined, JSON.stringify(stale));
      assert.deepEqual(error, {
        ok: false, errorCode: "ANSWERS_CHANGED",
        message: "This report changed in another tab. Copy any edits you want to keep, then reopen the report before downloading.",
      }, "send guidance without private answers or version metadata");
    }
    storedRows = [{ ...trustedRow, line_answers: { "11": tombstone } }];
    await assertDenied(409, "ANSWERS_CHANGED");
    assert.equal((await exportRequest(undefined, JSON.stringify({ "11": cleared }))).status, 200);
    storedRows = [{ ...trustedRow, line_answers: { "0": null } }];
    assert.equal((await exportRequest()).status, 200, "a null slot carries no revision");
    // A report can contain an old line that can't be restored as answers.
    // It still occupies its slot in the database when the owner starts again.
    storedRows = [{ ...trustedRow, line_answers: {
      "0": answer, "1": { answers: [] }, "2": { line: "An earlier draft" }, "3": null, "11": tombstone,
    } }];
    const { GET } = require("../app/api/reports/[id]/route") as typeof import("../app/api/reports/[id]/route");
    const reopen = async () => {
      const response = await GET(new NextRequest(`http://localhost/api/reports/${reportId}`), { params: Promise.resolve({ id: reportId }) });
      assert.equal(response.status, 200);
      return response.json();
    };
    const opened = await reopen();
    const epoch = "1970-01-01T00:00:00.000Z";
    assert.deepEqual(Object.keys(opened.lineAnswers), ["0"], "only valid answers return to the editor");
    assert.deepEqual(opened.answerVersions, { "0": epoch, "1": epoch, "2": epoch, "11": cleared },
      "the editor receives the revision expected by the database, even on an undated line");
    await assertDenied(409, "ANSWERS_CHANGED");
    const beforeEdit = JSON.stringify(opened.answerVersions);
    assert.equal((await exportRequest(undefined, beforeEdit)).status, 200);
    await assertDenied(409, "ANSWERS_CHANGED", undefined, JSON.stringify({ "11": cleared }));
    storedRows[0].line_answers["2"] = { ...answer, updated_at: saved };
    await assertDenied(409, "ANSWERS_CHANGED", undefined, beforeEdit);
    const edited = await reopen();
    assert.equal(edited.answerVersions["2"], saved);
    assert.equal((await exportRequest(undefined, JSON.stringify(edited.answerVersions))).status, 200);

    passes = [exhaustedPass];
    signedIn = false;
    await assertDenied(401, "UNAUTHORIZED");
    await assertDenied(401, "UNAUTHORIZED", undefined, "invalid");
    signedIn = true;
    await assertDenied(400, "REPORT_ID_REQUIRED", { report: schemaValidReport });
    await assertDenied(400, "REPORT_ID_REQUIRED", { report_id: "not-a-report-id" });
    await assertDenied(413, "PAYLOAD_TOO_LARGE", { report_id: reportId, oversized: "x".repeat(256 * 1024) });
    storedRows = [{ ...trustedRow, user_id: otherOwnerId }];
    await assertDenied(409, "UNTRUSTED_REPORT");
    await assertDenied(409, "UNTRUSTED_REPORT", undefined, "invalid");
    storedRows = [{ ...trustedRow, report_json: { ...schemaValidReport, score: 99 } }];
    await assertDenied(409, "UNTRUSTED_REPORT");
    storedRows = [{ ...trustedRow, ...buildGroundedReportTrustMetadata(schemaValidReport, otherOwnerId) }];
    await assertDenied(409, "UNTRUSTED_REPORT");
    storedRows = [];
    await assertDenied(409, "UNTRUSTED_REPORT");
  } finally {
    runtimeModule._load = originalLoad;
    if (originalSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = originalSecret;
  }
  console.log("PDF export entitlement and stored-report access tests passed");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
