import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { purchasesEnabled } from "./purchase-availability";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";
import { schemaValidReport } from "../helpers/report-fidelity-fixture";
import { ResumeFeedbackResponseSchema } from "../../lib/validation/resume-report-schema";
import { LINE_ANSWER_LIMITS, parseLineAnswersPatch, type StoredLineAnswers } from "../../lib/reports/line-answers";
import { installSignedInSession } from "./signed-in-session";
import { answerStore, answerWrite } from "./answer-writes";

// W3 (Nov 2026): the answer you can keep. The guard names the word it objects to and never suggests
// adding something untrue; a signed-in report leads with "Save this version"; the answers and the
// chosen line stay with a saved report and come back on another device.

const SOURCE = "Built customer workflows in HubSpot for 120 customers.";
const ANSWER = "for the onboarding team";
const RESUME = `Alex Rivera\nCustomer Operations\nExperience\n${SOURCE}\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with account managers and kept the checklist current.`;
const REPORT_ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const REPORT = ResumeFeedbackResponseSchema.parse({
  ...schemaValidReport,
  top_fixes: [{
    ...schemaValidReport.top_fixes[0],
    fix: "Put the HubSpot workflow first in the customer bullet.",
    evidence: { excerpt: SOURCE, section: "Experience" },
  }],
  rewrites: [],
});

async function runReport(page: Page, options: { signedIn: boolean; reportId?: string; receipt?: string }) {
  if (options.signedIn) await installSignedInSession(page, { freeUsesLeft: 1 });
  else {
    await page.route("**/auth/v1/user", (route) => route.fulfill({ status: 401, json: { message: "Auth session missing" } }));
    await page.route("**/api/free-status", (route) => route.fulfill({ json: { ok: true, free_uses_left: 1 } }));
  }
  await page.route("**/api/revise-line", (route) => route.fulfill({ status: 500, body: "" }));
  await page.route("**/api/resume-feedback-stream", (route) => route.fulfill({
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    body: `${JSON.stringify({ type: "complete", ok: true, data: REPORT, report_id: options.reportId ?? null, report_receipt: options.receipt ?? null, operation_id: route.request().postDataJSON().recovery_id, free_uses_remaining: 0 })}\n`,
  }));
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible().catch(() => false)) await decline.click();
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await page.getByTestId("workspace-run-report").click();
  const miss = page.getByTestId("critical-miss");
  await expect(miss).toBeVisible({ timeout: 30_000 });
  return miss;
}

async function answerFirstQuestion(miss: ReturnType<Page["getByTestId"]>) {
  const questions = miss.getByTestId("lift-question");
  await questions.first().locator("input").fill(ANSWER);
  for (let index = (await questions.count()) - 1; index > 0; index -= 1) {
    await questions.nth(index).getByRole("button", { name: "I don't know", exact: true }).click();
  }
  await expect(miss.getByRole("button", { name: "Copy", exact: true })).toBeEnabled();
}

test("a pasted resume stays out of wording requests except for the line being revised", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const { writes, save } = answerStore();
  const requests: unknown[] = [];
  const otherDetails = "PrivateUnrelatedRoleForThisTest";
  const payloads: string[] = [];
  page.on("request", request => {
    payloads.push(request.url(), request.postData() || "");
  });
  await page.route(`**/api/reports/${REPORT_ID}`, route => route.fulfill({ json: {
    ok: true, report: { ...REPORT, report_id: REPORT_ID }, lineAnswers: null, answerVersions: {},
  } }));
  await page.route(`**/api/reports/${REPORT_ID}/answers`, save);
  await page.route("**/api/revise-line", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, line: null } });
  });
  await page.goto(`/reports/${REPORT_ID}`, { waitUntil: "domcontentloaded" });
  const miss = page.getByTestId("critical-miss");
  await expect(miss).toBeVisible({ timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  await miss.getByRole("button", { name: "Paste your resume to work on the whole line" }).click();
  const paste = miss.getByLabel("Paste the resume you ran this report on");
  await expect(paste).toHaveAccessibleDescription(/line and your answers to OpenAI/);
  const wholeLine = "Customer onboarding. " + SOURCE;
  await paste.fill(RESUME.replace(SOURCE, wholeLine) + "\n" + otherDetails);
  await miss.getByRole("button", { name: "Use this resume" }).click();
  await expect(paste).toHaveCount(0);
  expect(requests).toHaveLength(0);
  expect(writes).toHaveLength(0);
  await expect(miss.getByTestId("lift-question").first().locator("input")).toHaveAccessibleDescription(/line and your answers to OpenAI/);
  await answerFirstQuestion(miss);
  await expect.poll(() => requests).toEqual([{
    context: { reportId: REPORT_ID }, excerpt: SOURCE, line: wholeLine, answers: [ANSWER],
  }]);
  await expect.poll(() => writes.at(-1)?.line).toContain("Customer onboarding");
  expect(payloads.join("\n")).not.toContain(otherDetails);
  expect(payloads.join("\n")).not.toContain("Documented the workflow");
});

test("the guard names the word it objects to, in the person's words, and ends with the if-it's-true clause", async ({ page }) => {
  const miss = await runReport(page, { signedIn: false });
  await answerFirstQuestion(miss);
  await miss.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = miss.getByLabel("Edit your revised line");
  await edit.fill(`${await edit.inputValue()} Saved 999 hours.`);
  await expect(miss.getByRole("button", { name: "Done", exact: true })).toBeDisabled();
  await expect(miss.getByRole("button", { name: "Copy", exact: true })).toBeDisabled();
  const note = miss.locator("p[aria-live='polite']");
  await expect(note).toContainText("999");
  await expect(note).toContainText("isn't in your line or your answers");
  await expect(note).toContainText("if it's true");
  await expect(note).not.toContainText("This changes a detail from your resume");
});

test("a signed-in report ends with Save this version, the re-check second, and no $29 button", async ({ page }) => {
  // A report with a receipt and no id is the one a signed-in person can still save (needsReceiptValidatedSave).
  const miss = await runReport(page, { signedIn: true, receipt: "receipt-for-this-report" });
  await answerFirstQuestion(miss);
  const ending = page.getByTestId("report-save-version");
  await expect(ending).toContainText("Save this version");
  await expect(ending.getByTestId("report-save-version-button")).toHaveText("Save this version");
  await expect(ending.getByRole("button", { name: /Compare my revision/ })).toBeVisible();
  await expect(ending).not.toContainText("$29");
  await expect(page.getByTestId("post-report-purchase-decision")).toHaveCount(0);

  const saves: unknown[] = [];
  const { writes: answers, save } = answerStore();
  await page.route(`**/api/reports/${REPORT_ID}/answers`, save);
  await page.route("**/api/reports", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    saves.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true, reportId: REPORT_ID } });
  });
  await ending.getByTestId("report-save-version-button").click();
  await expect.poll(() => saves.length).toBe(1);
  await expect.poll(() => answers.at(-1)).toMatchObject({
    fix_index: 0,
    answers: expect.arrayContaining([expect.objectContaining({ kind: "answered", text: ANSWER })]),
  });
});

test("answers and the chosen line are stored with a signed-in report once they check out", async ({ page }) => {
  const { writes: stored, save } = answerStore();
  await page.route(`**/api/reports/${REPORT_ID}/answers`, save);
  const miss = await runReport(page, { signedIn: true, reportId: REPORT_ID });
  await answerFirstQuestion(miss);
  await expect.poll(() => stored.length, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(stored.at(-1)).toMatchObject({
    fix_index: 0,
    line: `${SOURCE.replace(/\.$/u, "")}: ${ANSWER}.`,
    source: "literal",
    answers: expect.arrayContaining([expect.objectContaining({ kind: "answered", text: ANSWER })]),
  });
});

test("a long paste stays editable, keeps the answers that fit and saves corrected wording", async ({ page }) => {
  const { writes, save } = answerStore();
  await page.route(`**/api/reports/${REPORT_ID}/answers`, save);
  const miss = await runReport(page, { signedIn: true, reportId: REPORT_ID });
  const input = miss.getByTestId("lift-question").first().locator("input");
  const kept = miss.getByTestId("line-kept");
  const copy = miss.getByRole("button", { name: "Copy", exact: true });
  const hideAndReturn = async () => {
    await miss.getByRole("button", { name: /Hide this suggestion/ }).click();
    await miss.getByRole("button", { name: "Bring it back" }).click();
  };

  const overlong = "a".repeat(LINE_ANSWER_LIMITS.text + 1);
  await input.fill(overlong);
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(input).toHaveAccessibleDescription(/301 characters.*300/);
  await expect(copy).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await hideAndReturn();
  await expect(input).toHaveValue(overlong);
  await expect(kept).toHaveCount(0);
  expect(writes).toHaveLength(0);

  await answerFirstQuestion(miss);
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(kept).toContainText("Kept");
  await miss.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = miss.getByLabel("Edit your revised line");
  const valid = await edit.inputValue();
  const draft = "b".repeat(LINE_ANSWER_LIMITS.line + 1);
  await edit.fill(draft);
  await expect(edit).toHaveAccessibleDescription(/601 characters.*600/);
  await expect(edit).toHaveAttribute("aria-invalid", "true");
  await expect(copy).toBeDisabled();
  await expect(kept).toContainText("Your draft is only in this tab.");
  expect(writes.at(-1)).toMatchObject({
    line: valid, source: "literal",
    answers: expect.arrayContaining([expect.objectContaining({ text: ANSWER })]),
  });
  expect(JSON.stringify(writes)).not.toContain(draft);
  await hideAndReturn();
  // The editor can keep a draft that cannot go into the signed-in report.
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await page.getByRole("link", { name: "Recruiter in Your Pocket home" }).click();
  await page.getByRole("dialog", { name: "Leave without your draft?" }).getByRole("button", { name: "Keep editing" }).click();
  await expect(edit).toHaveValue(draft);
  await edit.clear();
  await expect(edit).toBeFocused();
  const corrected = "Built HubSpot customer workflows for the onboarding team for 120 customers.";
  await edit.fill(corrected);
  await expect(edit).not.toHaveAttribute("aria-invalid", "true");
  await expect(copy).toBeDisabled();
  await miss.getByRole("button", { name: "Done", exact: true }).click();
  await expect(copy).toBeEnabled();
  await expect(kept).toContainText("Kept");
  expect(writes.at(-1)).toMatchObject({ line: corrected, source: "edited" });
});

test("V2 keeps pending wording in the row until Done and preserves the previous sentence on discard", async ({ page }) => {
  const store = answerStore();
  await page.route(`**/api/reports/${REPORT_ID}/answers`, store.save);
  const miss = await runReport(page, { signedIn: true, reportId: REPORT_ID });
  await answerFirstQuestion(miss);
  await expect(miss.getByTestId("line-kept")).toContainText("Kept");
  const original = store.lineAnswers[0].line!;
  const writes = store.writes.length;
  await miss.getByRole("button", { name: "Edit", exact: true }).click();
  const input = miss.getByLabel("Edit your revised line");
  const done = miss.getByRole("button", { name: "Done", exact: true });
  for (const value of ["idk", "not sure", "yes", "working on"]) {
    await input.fill(value);
    await expect(done).toBeDisabled();
  }
  const validDraft = "Built HubSpot customer workflows for the onboarding team for 120 customers.";
  await input.fill(validDraft);
  await expect(done).toBeEnabled();
  await miss.getByRole("button", { name: /Hide this suggestion/ }).click();
  await miss.getByRole("button", { name: "Bring it back" }).click();
  await expect(input).toHaveValue(validDraft);
  expect(await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  await miss.getByRole("button", { name: "Discard draft" }).click();
  await expect(miss.getByTestId("revised-line")).toHaveText(original);
  await expect(miss.getByRole("button", { name: "Copy", exact: true })).toBeEnabled();
  expect(store.writes).toHaveLength(writes);
  expect(store.lineAnswers[0].line).toBe(original);
});

test("a conflicting edit keeps the candidate's text and does not offer a blind retry", async ({ page }) => {
  await page.route(`**/api/reports/${REPORT_ID}/answers`, (route) => route.fulfill({ status: 409, json: { ok: false } }));
  const miss = await runReport(page, { signedIn: true, reportId: REPORT_ID });
  const input = miss.getByTestId("lift-question").first().locator("input");
  await input.fill(ANSWER);
  const kept = miss.getByTestId("line-kept");
  await expect(kept).toContainText("This line changed elsewhere.");
  await expect(kept.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(input).toHaveValue(ANSWER);
});

for (const version of ["V2", "V3"] as const) {
  test(`${version} preserves a rate-limited answer and respects Retry-After before a manual retry`, async ({ page }) => {
    const report = version === "V2" ? REPORT : MOCK_WORKLIST_REPORT;
    const answer = version === "V2" ? ANSWER : "12";
    const retrySeconds = 90;
    const saved = answerStore();
    const attempts: ReturnType<typeof answerWrite>[] = [];
    await page.clock.install();
    await installSignedInSession(page, { freeUsesLeft: 0 });
    await page.route("**/api/revise-line", route => route.fulfill({ status: 500 }));
    await page.route(`**/api/reports/${REPORT_ID}`, route => route.fulfill({ json: {
      ok: true, report: { ...report, report_id: REPORT_ID }, lineAnswers: saved.lineAnswers, answerVersions: saved.answerVersions,
    } }));
    await page.route(`**/api/reports/${REPORT_ID}/answers`, async route => {
      attempts.push(answerWrite(route.request()));
      if (attempts.length === 1) return route.fulfill({
        status: 429, headers: { "Retry-After": String(retrySeconds) }, json: { ok: false, errorCode: "RATE_LIMITED" },
      });
      await saved.save(route);
    });

    await page.goto(`/reports/${REPORT_ID}`, { waitUntil: "domcontentloaded" });
    const card = version === "V2" ? page.getByTestId("critical-miss")
      : page.getByTestId("worklist-card").nth(MOCK_WORKLIST_REPORT.cards.findIndex(item => item.kind === "line"));
    const field = version === "V2" ? card.getByTestId("lift-question").first().locator("input")
      : card.getByTestId("worklist-blank").first();
    const kept = card.getByTestId(version === "V2" ? "line-kept" : "worklist-kept");
    const retry = kept.getByRole("button", { name: "Try again", exact: true });
    const wouldWarn = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
    if (version === "V3" && cadenceEnabled) await card.getByTestId("worklist-add").click();
    await expect(field).toBeVisible({ timeout: 30_000 });
    const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
    if (await decline.isVisible()) await decline.click();
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    await field.fill(answer);
    await expect(kept).toContainText("Saving…");
    await page.clock.fastForward(2_000); // Flush the debounced edit with the clock still paused.
    await expect(kept).toContainText("Saving is paused. Copy your changes before leaving.");
    const retryAt = await page.evaluate(seconds => new Date(Date.now() + seconds * 1000).toLocaleTimeString(), retrySeconds);
    await expect(kept).toContainText(`Try again after ${retryAt}.`);
    await expect(field).toBeVisible();
    await expect(field).toHaveValue(answer);
    await expect(retry).toBeDisabled();
    expect(await wouldWarn()).toBe(true);

    await page.clock.fastForward((retrySeconds - 1) * 1000);
    await expect(retry).toBeDisabled();
    await page.clock.fastForward(1000);
    await expect(kept).toContainText("You can try saving again now.");
    await expect(retry).toBeEnabled();
    expect(attempts).toHaveLength(1);
    expect(saved.writes).toHaveLength(0);
    await page.clock.resume();
    await retry.click();
    await expect(kept).toContainText(version === "V2" ? "Kept with this report." : "Draft saved.");
    await expect(field).toHaveValue(answer);
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(saved.writes[0].answers).toContainEqual(expect.objectContaining({ kind: "answered", text: answer }));
    expect(await wouldWarn()).toBe(false);
  });
}

test("clearing the last answer blocks PDF export until the clear succeeds, even after hiding the suggestion", async ({ page }) => {
  let canSave = true;
  const stored = answerStore();
  const exports: unknown[] = [];
  await page.route(`**/api/reports/${REPORT_ID}/answers`, async (route) => {
    if (!canSave) return route.fulfill({ status: 503, json: { ok: false } });
    await stored.save(route);
  });
  await page.route("**/api/export-pdf", async (route) => {
    exports.push({ body: route.request().postDataJSON(), stored: stored.writes.at(-1) });
    await route.fulfill({ contentType: "application/pdf", body: "test" });
  });
  const miss = await runReport(page, { signedIn: true, reportId: REPORT_ID });
  const input = miss.getByTestId("lift-question").first().locator("input");
  const kept = miss.getByTestId("line-kept");
  const download = page.getByRole("button", { name: "Export report as PDF" });
  await input.fill(ANSWER);
  await miss.getByRole("button", { name: /Hide this suggestion/ }).click();
  await miss.getByRole("button", { name: "Bring it back" }).click();
  await expect(input).toHaveValue(ANSWER);
  await expect(kept).toContainText("Kept");
  expect(stored.writes.at(-1)).toMatchObject({ answers: [expect.objectContaining({ text: ANSWER })] });

  canSave = false;
  await input.fill("");
  await download.click();
  await expect(kept).toContainText("couldn’t save");
  expect(exports).toEqual([]);
  canSave = true;
  await kept.getByRole("button", { name: "Try again" }).click();
  await expect(kept).toContainText("cleared");
  await download.click();
  await expect.poll(() => exports).toEqual([{
    body: { report_id: REPORT_ID },
    stored: { fix_index: 0, answers: [], line: null, source: "literal", clear: true },
  }]);
});

test("leaving before the debounce sends the latest answer and reopening a skipped question clears it", async ({ page }) => {
  const { writes, save } = answerStore();
  await page.route(`**/api/reports/${REPORT_ID}/answers`, save);
  const miss = await runReport(page, { signedIn: true, reportId: REPORT_ID });
  const question = miss.getByTestId("lift-question").first();
  await question.getByRole("button", { name: "I don't know", exact: true }).click();
  await expect(miss.getByTestId("line-kept")).toContainText("Kept");
  expect(writes.at(-1)).toMatchObject({ answers: [expect.objectContaining({ kind: "unknown" })] });
  await question.getByRole("button", { name: "Answer it" }).click();
  await expect(miss.getByTestId("line-kept")).toContainText("cleared");
  expect(writes.at(-1)).toMatchObject({ clear: true });
  await question.locator("input").fill(ANSWER);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect.poll(() => writes.at(-1)).toMatchObject({ answers: [expect.objectContaining({ text: ANSWER })] });
});

test("an older V2 answer needs a position and keeps earlier questions through an adjacent undo", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const question = "Who used the dashboard?";
  const earlier = { question: "Which team reviewed it?", kind: "answered" as const, text: "Sales" };
  const skipped = { question: "What was the customer count?", kind: "unknown" as const };
  let saved: StoredLineAnswers = {
    answers: [{ question, kind: "answered", text: ANSWER }, earlier, skipped],
    line: null, source: "literal", updated_at: "2026-11-02T20:00:00.000Z",
  };
  let writes = 0;
  await page.route("**/api/revise-line", (route) => route.fulfill({ status: 500 }));
  await page.route(`**/api/reports/${REPORT_ID}`, (route) => route.fulfill({ json: {
    ok: true,
    report: { ...REPORT, report_id: REPORT_ID, top_fixes: [{ ...REPORT.top_fixes[0], why: "Who  used the dashboard? Who used the dashboard?" }] },
    lineAnswers: { "0": saved },
  } }));
  await page.route(`**/api/reports/${REPORT_ID}/answers`, async (route) => {
    const write = answerWrite(route.request());
    const patch = parseLineAnswersPatch(write.patch);
    expect(patch).toBeTruthy();
    expect(write.previous).toBe(saved.updated_at);
    saved = { ...patch!, updated_at: new Date(Date.parse(saved.updated_at) + 1).toISOString() };
    writes++;
    await route.fulfill({ json: { ok: true, version: saved.updated_at } });
  });
  await page.goto(`/reports/${REPORT_ID}`, { waitUntil: "domcontentloaded" });
  const miss = page.getByTestId("critical-miss");
  const choose = miss.getByRole("button", { name: "Use for question 2" });
  await expect(choose).toBeVisible({ timeout: 30_000 });
  await expect(miss).toContainText(ANSWER);
  expect(writes).toBe(0);
  await choose.click();
  const first = miss.getByLabel("Question 1. Who used the dashboard?", { exact: true });
  const second = miss.getByLabel("Question 2. Who used the dashboard?", { exact: true });
  await expect(second).toHaveValue(ANSWER);
  await expect(first).toHaveValue("");
  await expect.poll(() => writes).toBe(1);
  const placed = { question, kind: "answered", text: ANSWER, lift_position: 1 };
  expect(saved.answers).toEqual([placed, earlier, skipped]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(second).toHaveValue(ANSWER);
  await expect(choose).toHaveCount(0);
  const history = miss.getByTestId("earlier-answers");
  await history.locator("summary").click();
  await expect(history).toContainText("Which team reviewed it? Sales");
  await miss.getByTestId("lift-question").first().getByRole("button", { name: "I don't know", exact: true }).click();
  await expect.poll(() => writes).toBe(2);
  expect(saved.answers).toEqual([{ question, kind: "unknown", lift_position: 0 }, placed, earlier, skipped]);
  await miss.getByRole("button", { name: "Answer it", exact: true }).click();
  await expect.poll(() => writes).toBe(3);
  expect(saved.answers).toEqual([placed, earlier, skipped]);
});

test("V2 keeps uncertainty editable without polishing, copying or reviving it as a finished line", async ({ page }) => {
  await page.clock.install();
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const store = answerStore({ "0": {
    answers: [{ question: "What would you add to this line?", kind: "answered", text: "idk" }],
    line: "Built customer workflows in HubSpot for 120 customers: idk.", source: "literal", updated_at: "2026-11-02T20:00:00.000Z",
  } });
  let requests = 0;
  await page.route("**/api/revise-line", route => {
    requests++;
    return route.fulfill({ json: { ok: true, line: null } });
  });
  await page.route(`**/api/reports/${REPORT_ID}/answers`, store.save);
  await page.route(`**/api/reports/${REPORT_ID}`, route => route.fulfill({ json: {
    ok: true, report: { ...REPORT, report_id: REPORT_ID, top_fixes: [{ ...REPORT.top_fixes[0], why: undefined }] },
    lineAnswers: store.lineAnswers, answerVersions: store.answerVersions,
  } }));
  await page.goto(`/reports/${REPORT_ID}`, { waitUntil: "domcontentloaded" });
  const lift = page.getByTestId("critical-miss").getByTestId("line-lift");
  const input = lift.getByTestId("lift-question").first().locator("input");
  await expect(input).toHaveValue("idk", { timeout: 30_000 });
  await expect(lift).toHaveAttribute("data-state", "open");
  await expect(lift.getByTestId("revised-line")).toHaveCount(0);
  await expect(lift.getByRole("button", { name: "Copy", exact: true })).toHaveCount(0);
  await page.clock.fastForward(2_000);
  expect(store.writes).toEqual([]);

  await input.fill("not sure");
  await expect(input).toHaveAccessibleDescription(/skip this one/);
  await page.clock.fastForward(2_000);
  await expect.poll(() => store.writes.at(-1)).toMatchObject({
    answers: [expect.objectContaining({ kind: "answered", text: "not sure" })], line: null,
  });
  await expect(lift.getByTestId("line-kept")).toHaveText("Kept with this report.");
  expect(requests).toBe(0);
  await input.clear();
  await page.clock.fastForward(2_000);
  await expect.poll(() => store.writes.at(-1)).toMatchObject({ clear: true, answers: [], line: null });
  await expect(lift.getByTestId("line-kept")).toHaveText("Answer cleared.");
  await input.fill(ANSWER);
  await expect(lift.getByTestId("revised-line")).toContainText(ANSWER);
  await expect(lift.getByRole("button", { name: "Copy", exact: true })).toBeEnabled();
});

// A literal line may have been composed from a longer resume line than the saved excerpt.
const savedLines = {
  polished: "Built customer workflows in HubSpot for the onboarding team for 120 customers.",
  literal: "Built customer workflows in HubSpot for 120 customers during onboarding: for the onboarding team.",
  edited: "Built HubSpot customer workflows for the onboarding team for 120 customers.",
};

for (const [source, line] of Object.entries(savedLines)) {
  test(`a saved report reopened elsewhere keeps the ${source} line through Copy and hide/reopen`, async ({ page }) => {
    await page.clock.install();
    await installSignedInSession(page, { freeUsesLeft: 0 });
    const requests: unknown[] = [];
    const saved: StoredLineAnswers = {
      answers: [
        { question: "What would you add to this line?", kind: "answered", text: ANSWER },
        { question: "What was the customer count?", kind: "unknown" },
      ],
      line, source: source as StoredLineAnswers["source"], updated_at: "2026-11-02T20:00:00.000Z",
    };
    const { writes, save } = answerStore({ "0": saved });
    await page.route("**/api/revise-line", async (route) => {
      const request = route.request().postDataJSON();
      requests.push(request);
      // A different proposal which passes the guard, even with the original answer.
      await route.fulfill({ json: { ok: true, line: `Built customer workflows in HubSpot for 120 customers ${request.answers[0]}.` } });
    });
    await page.route(`**/api/reports/${REPORT_ID}/answers`, save);
    await page.route(`**/api/reports/${REPORT_ID}`, (route) => route.fulfill({ json: {
      ok: true,
      report: { ...REPORT, report_id: REPORT_ID, top_fixes: [{ ...REPORT.top_fixes[0], why: undefined }] },
      jdPreview: null,
      targetRole: null,
      lineAnswers: { "0": saved },
    } }));
    await page.goto(`/reports/${REPORT_ID}`, { waitUntil: "domcontentloaded" });
    const miss = page.getByTestId("critical-miss");
    const revised = miss.getByTestId("revised-line");
    const copy = miss.getByRole("button", { name: "Copy", exact: true });
    await expect(miss).toBeVisible({ timeout: 30_000 });
    await expect(miss.getByTestId("lift-question").first().locator("input")).toHaveValue(ANSWER);
    await expect(revised).toHaveText(line);
    await expect(copy).toBeEnabled();
    await expect(miss).toContainText("Addressed");
    await expect(miss.getByTestId("line-kept")).toContainText("Kept with this report");
    await expect(page.getByTestId("report-save-version")).toHaveCount(0);
    const ending = page.getByTestId("report-next-step");
    const compare = ending.getByRole("button", { name: "Compare my revision" });
    if (purchasesEnabled) {
      await expect(compare).toBeVisible();
    } else {
      await expect(ending).toContainText("New passes are paused for now.");
      await expect(compare).toHaveCount(0);
    }

    await page.clock.fastForward(2_000);
    await miss.getByRole("button", { name: /Hide this suggestion/ }).click();
    await miss.getByRole("button", { name: "Bring it back" }).click();
    await expect(revised).toHaveText(line);
    await page.clock.fastForward(2_000);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: async (text: string) => { sessionStorage.setItem("copied-line", text); } },
      });
    });
    await copy.click();
    expect(await page.evaluate(() => sessionStorage.getItem("copied-line"))).toBe(line);
    expect(requests).toEqual([]);
    expect(writes).toEqual([]);

    if (source === "polished") {
      // A real answer change must still generate, validate and save the new wording.
      const next = "for the operations team";
      const proposal = `Built customer workflows in HubSpot for 120 customers ${next}.`;
      await miss.getByTestId("lift-question").first().locator("input").fill(next);
      await expect(revised).toContainText(next);
      await page.clock.fastForward(2_000);
      await expect(revised).toHaveText(proposal);
      expect(requests).toEqual([{ context: { reportId: REPORT_ID }, excerpt: SOURCE, line: SOURCE, answers: [next] }]);
      await page.clock.fastForward(2_000);
      await expect.poll(() => writes.at(-1)).toMatchObject({ source: "polished", line: proposal });
    }
  });
}

test("a saved report is named and deleted from the report itself", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const calls: { method: string; body: unknown }[] = [];
  await page.route(`**/api/reports/${REPORT_ID}`, (route) => {
    const method = route.request().method();
    if (method === "GET") return route.fulfill({ json: { ok: true, report: { ...REPORT, report_id: REPORT_ID }, jdPreview: null, targetRole: null, lineAnswers: null, name: null } });
    calls.push({ method, body: method === "PATCH" ? route.request().postDataJSON() : null });
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(`/reports/${REPORT_ID}`, { waitUntil: "domcontentloaded" });
  const manage = page.getByTestId("report-manage");
  await expect(manage).toBeVisible({ timeout: 30_000 });

  // No name yet: the menu offers to give it one.
  await manage.click();
  await page.getByRole("menuitem", { name: "Name this report", exact: true }).click();
  await page.getByLabel("Report name", { exact: true }).fill("After the rewrite");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => calls).toEqual([{ method: "PATCH", body: { name: "After the rewrite" } }]);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Named now: the same item renames, and deleting asks first, then leaves the report.
  await manage.click();
  await expect(page.getByRole("menuitem", { name: "Rename", exact: true })).toBeVisible();
  await page.getByRole("menuitem", { name: "Delete report", exact: true }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toContainText("After the rewrite will be permanently deleted.");
  await confirm.getByRole("button", { name: "Delete report", exact: true }).click();
  await expect.poll(() => calls.at(-1)?.method).toBe("DELETE");
  await expect(page).not.toHaveURL(new RegExp(REPORT_ID));
});
