import { expect, test, type Page } from "@playwright/test";
import { MOCK_WORKLIST_REPORT as sample } from "../../lib/backend/mock-worklist-report";
import { installSignedInSession } from "./signed-in-session";

const ORIGINAL = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const JOB_A_REPORT = "168922ee-5460-43d6-97ce-2241f54cb580";
const JOB_B_REPORT = "c541202d-0ca3-48ee-97f7-d78715b702fc";
const RESUME = [
  "Alex Rivera", "Customer Operations", "Experience",
  "Built customer workflows in HubSpot for 120 customers.",
  ...sample.cards.filter(card => card.kind !== "structure").map(card => card.line),
].join("\n");
const JOB_A = "Onboarding Manager. Lead customer onboarding reviews and train account managers to run weekly customer check-ins.";
const JOB_B = "Operations Lead. Build HubSpot workflows and maintain the onboarding checklist for our customer operations team.";
const clean = {
  ...sample, score: 95, score_label: "Ready to send",
  cards: sample.cards.filter(card => card.kind === "keep"),
  verdict: "Your customer onboarding experience comes through clearly.",
};
function posting(job: string) {
  return {
    ...sample.fit, roles: ["Customer Operations", job.split(".")[0]],
    posting: { summary: job, missing: [] },
  };
}

test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: "reduce" }); });

async function openSaved(page: Page, balance: number | null, withPosting = false) {
  await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/api/checkout", route => route.abort("blockedbyclient"));
  await installSignedInSession(page, {
    freeUsesLeft: 0,
    passes: balance === null ? [] : [{
      id: "active-pass", tier: "90d", uses_remaining: balance,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(), revoked_at: null,
    }],
  });
  const id = withPosting ? JOB_A_REPORT : ORIGINAL;
  const data = withPosting ? { ...sample, fit: posting(JOB_A) } : clean;
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
    ok: true, report: { ...data, report_id: id }, jdPreview: withPosting ? JOB_A : null,
    lineAnswers: null, answerVersions: {},
  } }));
  await page.route("**/api/user/default-resume**", route => {
    expect(route.request().method()).toBe("GET");
    const source = new URL(route.request().url()).searchParams.get("forReport");
    return route.fulfill({ json: { success: true, data: {
      hasResume: true, matchesReport: source === id, resumeFilename: "alex.pdf", resumeText: RESUME,
    } } });
  });
  const requests: Record<string, unknown>[] = [];
  await page.route("**/api/resume-feedback-stream", route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    return route.fulfill({
      contentType: "text/event-stream",
      body: JSON.stringify({
        type: "complete", ok: true, data: { ...clean, fit: posting(body.jobDescription || JOB_B) },
        report_id: body.jobDescription === JOB_A ? JOB_A_REPORT : JOB_B_REPORT,
        free_uses_remaining: 0, posting_read: true,
      }) + "\n",
    });
  });
  await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("worklist-report")).toBeVisible({ timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  return requests;
}

async function check(page: Page, job: string, source: string, requests: Record<string, unknown>[]) {
  const field = page.getByTestId("workspace-job-description");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(page).not.toHaveURL(/revision=/);
  const before = requests.length;
  await field.fill(job);
  await expect(page.locator("#workspace-run-hint")).toContainText("doesn't use a report");
  await page.getByRole("button", { name: "Check this posting", exact: true }).click();
  await expect(page.getByTestId("first-pass-posting-role")).toHaveText(job.split(".")[0]);
  expect(requests).toHaveLength(before + 1);
  expect(requests[before]).toMatchObject({ text: RESUME, jobDescription: job, posting_read: { report_id: source } });
  expect(requests[before]).not.toHaveProperty("revises_report_id");
  expect(requests[before]).not.toHaveProperty("rebuild");
}

for (const balance of [3, 0]) {
  test(`a clean saved report and its fresh result both start included checks with ${balance} reports left`, async ({ page }) => {
    const requests = await openSaved(page, balance);
    const ending = page.getByTestId("report-next-step");
    await ending.getByRole("button", { name: "Read it against a posting" }).click();
    await expect(page).toHaveURL(new RegExp(`/workspace\\?posting=${ORIGINAL}$`));
    await expect(page.getByTestId("resume-on-file")).toHaveAttribute("data-state", "loaded");
    expect(requests).toHaveLength(0);
    await check(page, JOB_A, ORIGINAL, requests);
    await ending.getByRole("button", { name: "Check another posting" }).click();
    await expect(page.getByTestId("workspace-resume-text")).toHaveValue(RESUME);
    await check(page, JOB_B, JOB_A_REPORT, requests);
    expect(requests).toHaveLength(2);
  });

  test(`a saved Job A with open questions can check Job B on a phone with ${balance} reports left`, async ({ page }) => {
    const requests = await openSaved(page, balance, true);
    await page.getByTestId("first-pass").getByRole("button", { name: "Check another posting" }).click();
    await expect(page.getByTestId("resume-on-file")).toHaveAttribute("data-state", "loaded");
    await check(page, JOB_B, JOB_A_REPORT, requests);
    expect(requests).toHaveLength(1);
  });
}

test("without a pass the posting form never advertises an included check", async ({ page }) => {
  const requests = await openSaved(page, null);
  await page.getByTestId("report-next-step").getByRole("button", { name: "Read it against a posting" }).click();
  await page.getByTestId("workspace-job-description").fill(JOB_A);
  await expect(page.locator("#workspace-run-hint")).toHaveText("Another report needs a Job Search Pass");
  await expect(page.getByTestId("resume-on-file")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check this posting" })).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test("without a pass Job A does not offer a repeat check", async ({ page }) => {
  const requests = await openSaved(page, null, true);
  await expect(page.getByTestId("report-next-step").getByRole("button", { name: "Compare my revision" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check another posting" })).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test("the repeat check keeps a conflicted answer on screen when the reader stays", async ({ page }) => {
  const requests = await openSaved(page, 0, true);
  await page.route(`**/api/reports/${JOB_A_REPORT}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  if (await page.locator("html").getAttribute("data-identity") === "cadence") await page.getByTestId("worklist-add").first().click();
  const field = page.getByTestId("worklist-blank").first();
  await field.fill("Customer operations specialist");
  await page.getByTestId("first-pass").getByRole("button", { name: "Check another posting" }).click();
  await page.getByRole("button", { name: "Stay on this report" }).click();
  await expect(field).toHaveValue("Customer operations specialist");
  await expect(page).toHaveURL(new RegExp(`/reports/${JOB_A_REPORT}$`));
  expect(requests).toHaveLength(0);
});
