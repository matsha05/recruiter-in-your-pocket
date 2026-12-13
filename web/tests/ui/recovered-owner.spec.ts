import { expect, test } from "@playwright/test";
import { isLaunchFlagEnabled } from "../../lib/launch/flags";
import { JOB_SEARCH_PASS_DECISION } from "../../lib/billing/pricing";
import { ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY } from "../../lib/reports/anonymous-report-recovery-client";
import { mergeLineAnswers } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import jordan from "../../public/sample-report.json";
import { answerStore } from "./answer-writes";
import { installSignedInSession } from "./signed-in-session";

test("a lost signed-in completion opens the saved answers and exports the edited revision without a new run", async ({ page }) => {
  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const operation = "22222222-2222-4222-8222-222222222222";
  const stored = answerStore(mergeLineAnswers({}, worklistPatch(1, jordan.cards[1].example, ["contract reviews", "90% retention"], false)));
  const unexpected: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && (path.startsWith("/api/resume-feedback") || path.startsWith("/api/reports"))) unexpected.push(path);
  });
  await page.route("**/api/**", route => route.abort("blockedbyclient"));
  await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route("**/api/generation-status", route => route.fulfill({ json: { ok: true, paused: false } }));
  await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [] } }));
  await page.route(`**/api/reports/recovery?recovery_id=${operation}`, route => route.fulfill({ json: {
    ok: true, operation_id: operation, recovery_id: operation, reportId: id, report: jordan,
  } }));
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
    ok: true, report: { ...jordan, report_id: id }, lineAnswers: stored.lineAnswers, answerVersions: stored.answerVersions,
  } }));
  await page.route(`**/api/reports/${id}/answers`, stored.save);
  await page.route("**/api/export-pdf", route => {
    expect(route.request().postDataJSON()).toEqual({ report_id: id });
    expect(JSON.parse(route.request().headers()["x-riyp-answer-versions"])).toEqual(stored.answerVersions);
    return route.fulfill({ contentType: "application/pdf", body: "mock" });
  });
  await page.addInitScript(({ key, recoveryId }) => {
    if (location.pathname === "/workspace") localStorage.setItem(key, JSON.stringify({ version: 1, recoveryId, createdAt: Date.now() }));
  }, { key: ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY, recoveryId: operation });

  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(`/reports/${id}`);
  const ending = page.getByTestId("report-next-step");
  await expect(ending).toContainText(isLaunchFlagEnabled("billingUnlock") ? JOB_SEARCH_PASS_DECISION.whenToBuy : "New passes are paused for now.");
  await expect(ending).not.toContainText(JOB_SEARCH_PASS_DECISION.freeBoundary);
  await expect(ending.getByTestId("report-kept")).toBeVisible();
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  const fields = page.locator("#section-card-2").getByTestId("worklist-blank");
  await expect(fields.first()).toHaveValue("contract reviews");
  await expect(fields.last()).toHaveValue("90% retention");
  expect(await page.evaluate(key => localStorage.getItem(key), ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY)).toBeNull();
  await fields.first().fill("quarterly reviews");
  await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export report as PDF" }).click()]);
  expect(stored.writes).toHaveLength(1);
  expect(stored.writes[0]).toMatchObject({ source: "draft", line: null });
  await expect(page.getByTestId("finished-lines")).toHaveCount(0);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(fields.first()).toHaveValue("quarterly reviews");
  await expect(fields.last()).toHaveValue("90% retention");
  await expect(page.getByTestId("finished-lines")).toHaveCount(0);
  await page.locator("#section-card-2").getByTestId("worklist-use").click();
  await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export report as PDF" }).click()]);
  expect(stored.writes).toHaveLength(2);
  expect(stored.writes[1]).toMatchObject({ source: "literal", approved: true });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("finished-line")).toContainText("quarterly reviews");
  await expect(page.getByTestId("finished-line")).toContainText("90% retention");
  expect(unexpected).toEqual([]);
});

for (const failure of ["passes", "free-status", "both"] as const) {
  test(`a saved report stays exportable without an exhaustion notice when account lookups fail (${failure})`, async ({ page }) => {
    const id = "3926a371-5c7a-4643-bb49-613cf2523447";
    await page.route("**/api/**", route => route.abort("blockedbyclient"));
    await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
    await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
    await installSignedInSession(page, { freeUsesLeft: 0 });
    for (const endpoint of ["passes", "free-status"]) {
      if (failure === "both" || failure === endpoint) {
        await page.route(`**/api/${endpoint}`, route => route.fulfill({ status: 503, json: { ok: false } }));
      }
    }
    await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
      ok: true, report: { ...jordan, report_id: id }, lineAnswers: {}, answerVersions: {},
    } }));
    await page.route("**/api/export-pdf", route => {
      expect(route.request().postDataJSON()).toEqual({ report_id: id });
      return route.fulfill({ contentType: "application/pdf", body: "mock" });
    });

    await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
    const ending = page.getByTestId("report-next-step");
    await expect(ending).toBeVisible();
    await expect(ending).not.toContainText(JOB_SEARCH_PASS_DECISION.freeBoundary);
    await expect(ending).not.toContainText(JOB_SEARCH_PASS_DECISION.terms);
    const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
    if (await decline.isVisible()) await decline.click();
    const exportPdf = page.getByRole("button", { name: "Export report as PDF", exact: true });
    await expect(exportPdf).toBeVisible();
    await Promise.all([page.waitForEvent("download"), exportPdf.click()]);
  });
}
