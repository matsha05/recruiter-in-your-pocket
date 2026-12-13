import { expect, test, type Locator, type Page } from "@playwright/test";
import { allowClipboardCheck } from "./clipboard";
import { JOB_SEARCH_PASS_DECISION } from "../../lib/billing/pricing";
import { cadenceEnabled } from "../../lib/launch/flags";
import { purchasesEnabled } from "./purchase-availability";
import jordan from "../../public/sample-report.json";
import { schemaValidReport } from "../helpers/report-fidelity-fixture";
import { installSignedInSession } from "./signed-in-session";
import { answerStore, answerWrite } from "./answer-writes";

async function openAnswers(card: Locator) {
  if (cadenceEnabled) await card.getByTestId("worklist-add").click();
  return card.getByTestId("worklist-blank");
}

test("a new answer replaces accepted wording with a draft until the reader copies and keeps it", async ({ page, context }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await allowClipboardCheck(context);

  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const index = 2;
  const answer = "They stopped logging in after the first week.";
  const accepted = "Introduced monthly renewal-risk reviews across the portfolio to identify customers who stopped logging in after the first week.";
  const fragment = "accounts with declining usage";
  const replacement = "Introduced monthly renewal-risk reviews across the portfolio to identify accounts with declining usage";

  // Reopening reads only the answers the signed-in report actually sent.
  const saved = answerStore();
  await page.route(`**/api/reports/${id}`, (route) => route.fulfill({ json: {
    ok: true, report: { ...jordan, report_id: id }, lineAnswers: saved.lineAnswers, answerVersions: saved.answerVersions,
    jdPreview: null, targetRole: jordan.fit.roles[0],
  } }));
  await page.route(`**/api/reports/${id}/answers`, saved.save);
  await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("worklist-card").nth(index);
  const copy = card.getByTestId("worklist-copy");
  const finished = page.getByTestId("finished-line");
  const expectSave = async (text: string, source: "literal" | "edited" | "draft", line: string | null) => {
    await expect.poll(() => saved.writes.at(-1)).toEqual({
      fix_index: index, source, line, ...(line && { approved: true }),
      answers: [{ question: "renewal risks identified", kind: "answered", text }],
    });
    const status = source === "draft" ? "Draft saved" : source === "literal" && !line ? "Your answer is saved" : "Kept";
    await expect(card.getByTestId("worklist-kept")).toContainText(status);
  };

  await expect(card).toBeVisible({ timeout: 30_000 });
  const blank = await openAnswers(card);
  await blank.fill(answer);
  await expectSave(answer, "literal", null);
  await expect(copy).toHaveCount(0);
  await expect(finished).toHaveCount(0);

  await expect(card.getByTestId("worklist-wording")).toHaveValue(jordan.cards[index].line);
  await expect(card.getByRole("button", { name: "Use this wording", exact: true })).toBeDisabled();
  await card.getByTestId("worklist-wording").fill(accepted);
  await expect(copy).toHaveCount(0);
  await expect(finished).toHaveCount(0);
  await card.getByRole("button", { name: "Use this wording", exact: true }).click();
  await expectSave(answer, "edited", accepted);
  await expect(finished).toContainText(accepted);
  await expect(copy).toHaveAccessibleName(cadenceEnabled ? "Copy your edit" : "Copy the line");
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(accepted);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(blank).toHaveValue(answer);
  await expect(finished).toContainText(accepted);
  await expect(copy).toBeVisible();
  await blank.fill(answer + " ");
  await expect(finished).toContainText(accepted);
  await blank.fill(fragment);
  await expectSave(fragment, "draft", null);
  await expect(finished).toHaveCount(0);
  await expect(copy).toHaveAccessibleName("Copy and keep");

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(blank).toHaveValue(fragment);
  await expect(card.getByTestId("worklist-add")).toHaveCount(0);
  await expect(card.getByTestId("worklist-use")).toHaveAccessibleName("Keep this line");
  await expect(finished).toHaveCount(0);
  await expect(copy).toHaveAccessibleName("Copy and keep");
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(replacement);
  await expectSave(fragment, "literal", replacement);
  await expect(finished).toContainText(replacement);
  await expect(finished).not.toContainText(accepted);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(blank).toHaveValue(fragment);
  await expect(finished).toContainText(replacement);
  await expect(card.getByTestId("worklist-use")).toHaveCount(0);
  await expect(copy).toHaveAccessibleName(cadenceEnabled ? "Copy your edit" : "Copy the line");
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(replacement);
});

test("a long paste stays intact and a conflict keeps the reader’s own answer visible", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const clearedAt = "2026-12-01T10:12:00.000023Z";
  const sent: (string | null)[] = [];
  let downloads = 0;
  await page.route("**/api/export-pdf", route => {
    downloads++;
    return route.abort("blockedbyclient");
  });
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
    ok: true, report: { ...jordan, report_id: id }, lineAnswers: null, answerVersions: { "2": clearedAt },
  } }));
  await page.route(`**/api/reports/${id}/answers`, async route => {
    sent.push(answerWrite(route.request()).previous);
    await route.fulfill({ status: 409, json: { ok: false, errorCode: "ANSWER_CHANGED" } });
  });
  await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("worklist-card").nth(2);
  const field = await openAnswers(card);
  const paste = "a".repeat(301);
  await field.fill(paste);
  await expect(field).toHaveValue(paste);
  await expect(field).toHaveAccessibleDescription(/301 characters.*300/);
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(card.getByTestId("worklist-copy")).toHaveCount(0);
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  const download = page.getByRole("button", { name: "Export report as PDF" });
  await download.click();
  const warning = page.locator("[data-sonner-toast]").filter({ hasText: "We couldn’t save your latest answers" });
  await expect(warning).toContainText("300 characters");
  await warning.getByRole("button", { name: "Show answer" }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(paste);
  await expect(warning).toHaveCount(0);
  const revision = "customers who stopped logging in";
  await field.fill(revision);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  const status = card.getByTestId("worklist-kept");
  await expect(status).toContainText("This line changed elsewhere");
  await expect(field).toHaveValue(revision);
  await expect(status).not.toContainText("Kept");
  await expect(status).not.toContainText("Draft saved");
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await expect(status.getByRole("button")).toHaveCount(0);
  await download.click();
  await expect(warning).toContainText("Copy the edits");
  await expect(warning).not.toContainText("Try downloading");
  await warning.getByRole("button", { name: "Show answer" }).click();
  await expect(field).toBeFocused();
  expect(await field.evaluate((input: HTMLTextAreaElement | HTMLInputElement) => input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0))).toBe(revision);
  expect(sent).toEqual([clearedAt]);
  expect(downloads).toBe(0);
});

test("a blocked PDF points back to a hidden V2 answer without opening or losing it", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const answer = "for the onboarding team";
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
    ok: true, report: { ...schemaValidReport, report_id: id }, lineAnswers: null,
  } }));
  await page.route("**/api/revise-line", route => route.fulfill({ status: 503, body: "" }));
  await page.route(`**/api/reports/${id}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
  const miss = page.getByTestId("critical-miss");
  const field = miss.getByTestId("lift-question").first().locator("input");
  await field.fill(answer);
  await miss.getByRole("button", { name: /Hide this suggestion/ }).click();
  await page.getByRole("button", { name: "Export report as PDF" }).click();
  await page.getByRole("button", { name: "Show answer", exact: true }).click();
  const restore = miss.getByRole("button", { name: "Bring it back" });
  await expect(restore).toBeFocused();
  await restore.press("Enter");
  await expect(field).toHaveValue(answer);
  await expect(miss.getByTestId("line-kept")).toContainText("This line changed elsewhere");
});

test("a workspace PDF identifies each blocked note and leaves both answers in place", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const report = { ...jordan, report_id: id };
  let writes = 0;
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: { ok: true, report, lineAnswers: null } }));
  await page.route(`**/api/reports/${id}/answers`, route => {
    writes++;
    return route.fulfill({ status: 409, json: { ok: false } });
  });
  await page.addInitScript(report => {
    sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({ report, resumeText: "", jobDescription: "", timestamp: Date.now() }));
  }, report);
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  const fields = await openAnswers(page.getByTestId("worklist-card").nth(1));
  const other = await openAnswers(page.getByTestId("worklist-card").nth(2));
  const answer = "accounts with declining usage";
  const long = "a".repeat(301);
  await fields.last().fill(long);
  await other.fill(answer);
  await page.getByRole("button", { name: "Export report as PDF" }).click();
  const help = page.locator("[data-sonner-toast]").filter({ hasText: "300 characters" });
  await expect(help).toContainText("Copy the edits");
  await expect(help.getByRole("button", { name: "Show note 3" })).toBeVisible();
  await help.getByRole("button", { name: "Show note 2" }).click();
  await expect(fields.last()).toBeFocused();
  await expect(fields.last()).toHaveValue(long);
  await expect(other).toHaveValue(answer);
  expect(writes).toBe(1);
});

async function restoreWorkspaceReport(page: Page, report: object) {
  await page.addInitScript(report => {
    sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({ report, resumeText: "", jobDescription: "", timestamp: Date.now() }));
  }, report);
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("worklist-card").nth(2);
  await expect(card).toBeVisible();
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  return { card, field: await openAnswers(card) };
}

test("a signed-in owner’s PDF shortcut shows the conflicting answer even when the pass check fails", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(url => url.origin !== origin || url.pathname.startsWith("/api/"), route => route.abort());
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const report = { ...jordan, report_id: id };
  await page.route("**/api/passes", route => route.fulfill({ status: 503, json: { ok: false } }));
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: { ok: true, report, lineAnswers: null } }));
  await page.route(`**/api/reports/${id}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  const attempts: string[] = [];
  await page.route(/\/api\/(checkout|export-pdf)$/, route => {
    attempts.push(route.request().url());
    return route.abort("blockedbyclient");
  });

  const { card, field } = await restoreWorkspaceReport(page, report);
  const answer = "accounts with declining usage";
  await field.fill(answer);
  await expect(card.getByTestId("worklist-kept")).toContainText("This line changed elsewhere");
  await page.keyboard.press("Control+k");
  const commands = page.getByRole("dialog", { name: "Commands", exact: true });
  await commands.getByRole("option", { name: "Export PDF", exact: true }).click();
  const warning = page.locator("[data-sonner-toast]").filter({ hasText: "Copy the edits" });
  await expect(warning).toContainText("A note changed elsewhere");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await warning.getByRole("button", { name: "Show answer", exact: true }).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(answer);
  expect(await field.evaluate((input: HTMLTextAreaElement | HTMLInputElement) =>
    input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0))).toBe(answer);
  await expect(warning).toHaveCount(0);
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  expect(attempts).toEqual([]);
});

test("a guest’s unsaved answer survives a failed checkout and is protected again on retry", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(url => url.origin !== origin || url.pathname.startsWith("/api/"), route => route.abort());
  await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 0, free_uses_remaining: 0 } }));
  const requests: unknown[] = [];
  await page.route("**/api/checkout", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { ok: false } });
  });

  const { field } = await restoreWorkspaceReport(page, { ...jordan, report_receipt: "mock-receipt" });
  const answer = "accounts with declining usage";
  await field.fill(answer);
  const offer = page.getByTestId("post-report-purchase-decision").getByRole("button", { name: JOB_SEARCH_PASS_DECISION.cta });
  if (!purchasesEnabled) {
    const ending = page.getByTestId("report-next-step");
    await expect(ending).toContainText("New passes are paused for now.");
    await expect(offer).toHaveCount(0);
    await ending.getByRole("button", { name: "Save this report" }).click();
    await expect(page.getByRole("dialog", { name: "Save this report" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue(answer);
    expect(requests).toEqual([]);
    return;
  }
  await offer.click();

  const guard = page.getByRole("dialog", { name: "Keep your answers?" });
  await guard.getByRole("button", { name: "Continue without saving" }).click();
  const email = "candidate@example.test";
  await page.getByRole("textbox", { name: "Your email", exact: true }).fill(email);
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Continue to checkout", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Checkout could not start");
  expect(requests).toEqual([expect.objectContaining({ source: "paywall", email })]);
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue(answer);
  await offer.click();
  await guard.getByRole("button", { name: "Back to my report" }).click();
  await expect(field).toHaveValue(answer);
  expect(requests).toHaveLength(1);
});
