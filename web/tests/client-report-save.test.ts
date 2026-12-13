import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  needsReceiptValidatedSave,
  saveReceiptValidatedReport,
} from "../lib/reports/client-report-save";
import {
  attachAnonymousReportRecoveryMarker,
  readAnonymousReportRecoveryMarker,
  watchAnonymousReportRecovery,
} from "../lib/reports/anonymous-report-recovery-client";
import {
  bindCheckoutWorkspaceState, clearUnlockContext, getUnlockContext, readCheckoutWorkspaceState,
  saveCheckoutWorkspaceState, saveUnlockContext, scheduleCheckoutWorkspaceExpiry, takeCheckoutWorkspaceState,
} from "../lib/unlock/unlockContext";
import { loadCheckoutReport } from "../components/workspace/hooks/useCheckoutReportRestoration";
import { createWorklistSaves, worklistPatch } from "../lib/reports/worklist-saves";
import { mergeLineAnswers, type StoredLineAnswersByFix } from "../lib/reports/line-answers";
import { blankAnswersFromStored } from "../lib/reports/worklist-presentation";
import { buildPdfExportRequest } from "../lib/reports/pdf-export";
import { schemaValidReport } from "./helpers/report-fidelity-fixture";

async function run() {
  const report = { ...structuredClone(schemaValidReport), report_receipt: "signed-receipt" };
  const reportId = "123e4567-e89b-42d3-a456-426614174000";
  let requests = 0;
  const ownerId = "11111111-1111-4111-8111-111111111111";
  const otherId = "22222222-2222-4222-8222-222222222222";
  const fakeFetch: typeof fetch = async (_url, init) => {
    assert.equal(new Headers(init?.headers).has("x-riyp-expected-user-id"), false);
    requests += 1;
    return Response.json({ ok: true, reportId });
  };

  assert.equal(needsReceiptValidatedSave(report), true);
  const [restored, exportRetry] = await Promise.all([
    saveReceiptValidatedReport(report, fakeFetch),
    saveReceiptValidatedReport(report, fakeFetch),
  ]);
  assert.equal(requests, 1, "restoration and immediate export must share one in-flight receipt save");
  assert.deepEqual(buildPdfExportRequest(restored), { report_id: reportId });
  assert.deepEqual(buildPdfExportRequest(exportRetry), { report_id: reportId });
  assert.equal(needsReceiptValidatedSave(restored), false);

  // Neither another account nor an older caller can adopt a pending claim.
  {
    const posted: (string | null)[] = [];
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const claim: typeof fetch = async (url, init) => {
      assert.equal(url, "/api/reports");
      assert.equal(init?.credentials, "include");
      assert.deepEqual(JSON.parse(String(init?.body)), { report });
      const expected = new Headers(init?.headers).get("x-riyp-expected-user-id");
      posted.push(expected);
      if (expected === otherId) await wait;
      return Response.json({ ok: true, reportId });
    };
    const first = saveReceiptValidatedReport(report, claim, ownerId);
    const second = saveReceiptValidatedReport(report, claim, otherId);
    assert.equal(saveReceiptValidatedReport(report, claim, ownerId), first);
    assert.notEqual(first, second);
    const legacy = saveReceiptValidatedReport(report, claim);
    assert.deepEqual(posted, [ownerId, otherId, null]);
    await Promise.all([first, legacy]);
    assert.equal(saveReceiptValidatedReport(report, claim, otherId), second, "an earlier completion must keep the other account’s pending save");
    release();
    await second;
  }

  // Checkout can start while a card is still saving. The return must load the
  // whole saved card before a single field can replace the other answers.
  {
    const sample = JSON.parse(readFileSync("public/sample-report.json", "utf8"));
    const example = sample.cards[1].example;
    const savedReport = { ...sample, report_id: reportId };
    let stored: StoredLineAnswersByFix = {};
    let finish!: (ok: boolean) => void;
    const queue = createWorklistSaves(async (id, patch) => {
      assert.equal(id, reportId);
      const ok = await new Promise<boolean>((resolve) => { finish = resolve; });
      if (ok) stored = mergeLineAnswers(stored, patch);
      return ok;
    });
    assert.equal(queue.hasUnattachedAnswers(), false);
    queue.stage(worklistPatch(1, example, ["", ""], true), () => {});
    assert.equal(queue.hasUnattachedAnswers(), true, "a deliberate skip is a decision to keep");
    queue.stage(worklistPatch(1, example, ["", ""], false), () => {});
    assert.equal(queue.hasUnattachedAnswers(), false, "an empty draft needs no warning");
    queue.stage(worklistPatch(1, example, ["contract reviews", "90% retention"], false), () => {});
    assert.equal(queue.hasUnattachedAnswers(), true);
    const failed = queue.flush(reportId);
    assert.equal(queue.hasUnattachedAnswers(), false, "the saved report now uses the normal flush and retry path");
    finish(false);
    assert.equal(await failed, false);
    const retry = queue.flush(reportId);
    assert.deepEqual(stored, {});
    finish(true);
    assert.equal(await retry, true);

    const controller = new AbortController();
    const read: typeof fetch = async (url, options) => {
      assert.equal(url, "/api/reports/" + reportId);
      assert.equal(options?.credentials, "same-origin");
      assert.equal(options?.cache, "no-store");
      return Response.json({ ok: true, report: savedReport, lineAnswers: stored });
    };
    const opened = await loadCheckoutReport(reportId, controller.signal, read);
    assert.equal(opened?.report.report_id, reportId);
    const initial = blankAnswersFromStored(example, opened?.lineAnswers?.[1]);
    assert.deepEqual(initial?.answers, ["contract reviews", "90% retention"]);
    stored = mergeLineAnswers(stored, worklistPatch(1, example, ["quarterly reviews", initial!.answers[1]], false));
    assert.deepEqual(blankAnswersFromStored(example, stored[1])?.answers, ["quarterly reviews", "90% retention"]);

    const payload = { ok: true, report: savedReport };
    for (const invalid of [
      Response.json(payload), // absent answers cannot be assumed empty
      Response.json({ ...payload, lineAnswers: stored }, { status: 401 }),
      Response.json({ ...payload, report: { report_id: "other" }, lineAnswers: stored }),
    ]) {
      assert.equal(await loadCheckoutReport(reportId, controller.signal, async () => invalid), null);
    }
    const empty = await loadCheckoutReport(reportId, controller.signal, async () => Response.json({ ...payload, lineAnswers: null }));
    assert.equal(empty?.lineAnswers, null);
    const late = loadCheckoutReport(reportId, controller.signal, read);
    controller.abort();
    assert.equal(await late, null, "a late response after account or route change must not open the card");
  }

  const recoveryId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
  const previousWindow = (globalThis as any).window;
  const tab = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => tab.get(key) ?? null,
    setItem: (key: string, value: string) => { tab.set(key, value); },
    removeItem: (key: string) => { tab.delete(key); },
  };
  (globalThis as any).window = { localStorage, sessionStorage };
  try {
    // Some browsers deny the storage property itself, before getItem can run.
    (globalThis as any).window = {
      get localStorage() { throw new Error("Storage blocked"); },
      get sessionStorage() { throw new Error("Storage blocked"); },
    };
    assert.equal(readCheckoutWorkspaceState(), null);
    assert.equal(takeCheckoutWorkspaceState(), null);
    scheduleCheckoutWorkspaceExpiry();
    saveUnlockContext({ section: "export_pdf" });
    assert.equal(getUnlockContext(), null);
    clearUnlockContext();
    assert.throws(() => saveCheckoutWorkspaceState({ report, resumeText: "", jobDescription: "" }), /Storage blocked/);
    (globalThis as any).window = { localStorage, sessionStorage };

    attachAnonymousReportRecoveryMarker({}, {
      storage: localStorage,
      randomUUID: () => recoveryId,
    });
    const recoveryReport = { ...structuredClone(schemaValidReport), recovery_id: recoveryId };
    await assert.rejects(saveReceiptValidatedReport(recoveryReport, async (_url, init) => {
      assert.equal(new Headers(init?.headers).get("x-riyp-expected-user-id"), otherId);
      return Response.json({ ok: false, errorCode: "ACCOUNT_CHANGED", message: "Check your account." }, { status: 409 });
    }, otherId), /Check your account/);
    assert.equal(readAnonymousReportRecoveryMarker({ storage: localStorage })?.recoveryId, recoveryId);

    let claimUrl = "";
    let claimInit: RequestInit | undefined;
    const claimed = await saveReceiptValidatedReport(recoveryReport, async (url, init) => {
      claimUrl = String(url);
      claimInit = init;
      return Response.json({ ok: true, reportId });
    }, ownerId);
    assert.equal(new Headers(claimInit?.headers).get("x-riyp-expected-user-id"), ownerId);
    assert.equal(claimUrl, "/api/reports/recovery");
    assert.equal(claimInit?.credentials, "include");
    assert.deepEqual(JSON.parse(String(claimInit?.body)), { recovery_id: recoveryId });
    assert.deepEqual(buildPdfExportRequest(claimed), { report_id: reportId });
    assert.equal(readAnonymousReportRecoveryMarker({ storage: localStorage }), null);

    // Only the chosen account's tab should be able to retry a guest checkout.
    // A second tab may have started its lookup before the account was chosen.
    attachAnonymousReportRecoveryMarker({}, { storage: localStorage, randomUUID: () => recoveryId });
    const checkout = { report: recoveryReport, resumeText: "Synthetic input", jobDescription: "" };
    saveCheckoutWorkspaceState(checkout);
    const guest = readCheckoutWorkspaceState()!;
    const write = sessionStorage.setItem;
    sessionStorage.setItem = () => {};
    assert.throws(() => saveCheckoutWorkspaceState({ ...checkout, resumeText: "Another synthetic input" }));
    assert.throws(() => bindCheckoutWorkspaceState(guest, ownerId));
    sessionStorage.setItem = () => { throw new Error("No space"); };
    assert.throws(() => bindCheckoutWorkspaceState(guest, ownerId));
    sessionStorage.setItem = write;
    assert.equal(readAnonymousReportRecoveryMarker()?.recoveryId, recoveryId, "keep the marker without a verified fallback");
    assert.deepEqual(readCheckoutWorkspaceState(), guest);

    let lookups = 0;
    let restores = 0;
    let deliver!: () => void;
    const waiting = new Promise<void>(resolve => { deliver = resolve; });
    const watch = () => watchAnonymousReportRecovery({
      storage: localStorage, eventTarget: null,
      fetchImpl: async () => {
        lookups++;
        await waiting;
        return Response.json({ ok: true, report: schemaValidReport, recovery_id: recoveryId });
      },
      onRestore: () => { restores++; },
    });
    const stopEarlier = watch();
    assert.equal(lookups, 1);
    assert.equal(bindCheckoutWorkspaceState(guest, ownerId), "forgotten");
    const stopFresh = watch();
    deliver();
    await new Promise(resolve => setImmediate(resolve));
    stopEarlier();
    stopFresh();
    assert.equal(lookups, 1, "another tab has no guest lookup to start");
    assert.equal(restores, 0, "a pending lookup must recheck the marker");
    await assert.rejects(saveReceiptValidatedReport(guest.report, async () =>
      Response.json({ ok: false, errorCode: "ACCOUNT_CHANGED" }, { status: 409 }), ownerId));
    const retry = readCheckoutWorkspaceState()!;
    assert.deepEqual(retry, { ...guest, accountId: ownerId }, "the chosen account keeps its original expiry");
    assert.throws(() => bindCheckoutWorkspaceState(retry, otherId));
    assert.equal(readAnonymousReportRecoveryMarker(), null);

    // Another guest tab can start a new report before the original claim succeeds.
    const unrelated = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    attachAnonymousReportRecoveryMarker({}, { storage: localStorage, randomUUID: () => unrelated });
    assert.equal(bindCheckoutWorkspaceState(retry, ownerId), "changed");
    const saved = await saveReceiptValidatedReport(retry.report, async (_url, init) => {
      assert.equal(new Headers(init?.headers).get("x-riyp-expected-user-id"), ownerId);
      assert.deepEqual(JSON.parse(String(init?.body)), { recovery_id: recoveryId });
      return Response.json({ ok: true, reportId });
    }, ownerId);
    assert.deepEqual(buildPdfExportRequest(saved), { report_id: reportId });
    assert.deepEqual(takeCheckoutWorkspaceState(retry.timestamp), retry);
    assert.equal(readAnonymousReportRecoveryMarker()?.recoveryId, unrelated);
    const remove = localStorage.removeItem;
    localStorage.removeItem = () => { throw new Error("Removal blocked"); };
    saveCheckoutWorkspaceState({ ...checkout, report: { recovery_id: unrelated }, accountId: ownerId });
    assert.equal(readAnonymousReportRecoveryMarker()?.recoveryId, unrelated);
    localStorage.removeItem = remove;
    assert.equal(readCheckoutWorkspaceState()?.accountId, ownerId, "a reload can retry a blocked marker removal");
    assert.equal(readAnonymousReportRecoveryMarker(), null, "a signed-in checkout already has its own fallback");
    assert.equal(takeCheckoutWorkspaceState()?.accountId, ownerId);

    for (const [status, errorCode, message] of [
      [409, "REPORT_RECEIPT_CONSUMED", "This report belongs to another account."],
      [410, "RECOVERED_REPORT_GONE", "This recovered report is no longer in your account."],
    ] as const) {
      attachAnonymousReportRecoveryMarker({}, { storage: localStorage, randomUUID: () => recoveryId });
      await assert.rejects(
        () => saveReceiptValidatedReport(
          { ...structuredClone(schemaValidReport), recovery_id: recoveryId },
          async () => Response.json({ ok: false, errorCode, message }, { status }),
        ),
        new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"),
      );
      assert.equal(
        readAnonymousReportRecoveryMarker({ storage: localStorage }),
        null,
        `${errorCode} is terminal and must clear the unusable marker`,
      );
    }
  } finally {
    if (previousWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = previousWindow;
  }

  const restorationHook = readFileSync(path.join(
    process.cwd(), "components/workspace/hooks/useCheckoutReportRestoration.ts",
  ), "utf8");
  const workspace = readFileSync(path.join(process.cwd(), "components/workspace/WorkspaceClient.tsx"), "utf8");
  assert.match(restorationHook, /takeCheckoutWorkspaceState/);
  assert.match(restorationHook, /saveReceiptValidatedReport\(original, fetch, owner\)/);
  assert.match(workspace, /needsReceiptValidatedSave\(payload\)/);
  assert.match(workspace, /payload = await saveReceiptValidatedReport\(payload, fetch, signedInId\)/);
  assert.match(
    workspace,
    /enabled:\s*!isLoading && !isStreaming && report === null && !recoveryDismissed/,
    "the recovery watcher must restart after a competing run ends without a report",
  );
}

run().then(() => console.log("client report save tests passed")).catch((error) => {
  console.error(error);
  process.exit(1);
});
