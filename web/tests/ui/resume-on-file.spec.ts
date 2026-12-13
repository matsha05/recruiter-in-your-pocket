import { expect, test } from "@playwright/test";
import { installSignedInSession } from "./signed-in-session";

// A resume kept on file for posting reads (Nov 11, 2026): a pass holder who opens a posting read from a saved
// report gets the resume filled in when the one on file is the one that report was written on, and can remove it.

const REPORT_ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const RESUME = "Alex Rivera\nCustomer Operations\nExperience\nBuilt customer workflows in HubSpot for 120 customers.\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with the sales team and cut handoff time from five days to two.";
const PASS = { id: "pass-1", tier: "job_search_pass", uses_remaining: 3, expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), created_at: new Date().toISOString(), revoked_at: null };

async function open(page: import("@playwright/test").Page, onFile: Record<string, unknown>, access = { freeUsesLeft: 0, passes: [PASS] }) {
  await installSignedInSession(page, access);
  let removed = false;
  await page.route("**/api/user/default-resume**", async (route) => {
    if (route.request().method() === "DELETE") { removed = true; return route.fulfill({ json: { success: true } }); }
    if (route.request().method() === "POST") return route.fulfill({ json: { success: true, data: {} } });
    return route.fulfill({ json: { success: true, data: onFile } });
  });
  await page.goto(`/workspace?posting=${REPORT_ID}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible().catch(() => false)) await decline.click();
  return { wasRemoved: () => removed };
}

test("a posting read from a saved report fills in the resume kept on file, and it can be removed", async ({ page }) => {
  const state = await open(page, { hasResume: true, resumeText: RESUME, resumeFilename: "alex-rivera.pdf", matchesReport: true });
  const notice = page.getByTestId("resume-on-file");
  await expect(notice).toHaveAttribute("data-state", "loaded");
  await expect(notice).toContainText("We filled in the resume you keep on file.");
  await expect(page.getByTestId("workspace-job-description")).toBeVisible();
  // The card shows the resume as a file instead of asking for one, and the line under the button says the read is included.
  await expect(page.getByText("alex-rivera.pdf")).toBeVisible();
  await expect(page.getByText("Add your resume.")).toHaveCount(0);
  await expect(page.getByText("Paste the posting and this read is included with your pass.")).toBeVisible();
  await expect(page.getByText("Another report needs a Job Search Pass")).toHaveCount(0);
  await page.getByTestId("workspace-job-description").fill("Customer Operations Manager. Requirements: HubSpot workflows, onboarding programs for B2B customers, weekly reporting to sales leadership.");
  await expect(page.getByText("Included with your pass. This one doesn't use a report.")).toBeVisible();
  await page.getByTestId("resume-on-file-remove").click();
  await expect(notice).toHaveAttribute("data-state", "removed");
  expect(state.wasRemoved()).toBe(true);
});

test("a resume kept without a file name still shows as the resume on file", async ({ page }) => {
  await open(page, { hasResume: true, resumeText: RESUME, resumeFilename: null, matchesReport: true });
  await expect(page.getByTestId("resume-on-file")).toHaveAttribute("data-state", "loaded");
  await expect(page.getByText("Your resume on file", { exact: true })).toBeVisible();
  await expect(page.getByText("Add your resume.")).toHaveCount(0);
  // Reading a different resume clears the field; the copy on file is not touched.
  await page.getByRole("button", { name: "Use a different resume" }).click();
  await expect(page.getByTestId("resume-on-file")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
});

test("a resume on file that isn't the one the report was written on is not filled in", async ({ page }) => {
  await open(page, { hasResume: true, resumeText: RESUME, resumeFilename: "alex-rivera.pdf", matchesReport: false });
  await expect(page.getByTestId("workspace-posting-read-help")).toContainText("Saved reports don’t include the file. Add the resume you used for this one, then paste the posting.");
  await expect(page.getByTestId("resume-on-file")).toHaveCount(0);
});

// An account keeps one resume on file, so keeping another replaces it (Nov 17, 2026): the offer says so, where it
// used to offer "Keep it on file" and save one resume over the other without a word.
test("with a different resume on file, the offer says keeping this one replaces it", async ({ page }) => {
  const OTHER = "Patricia Gomez\nBranch Manager\nExperience\nManaged a branch of 12 bankers and grew deposits 18% in two years.";
  const state = await open(page, { hasResume: true, resumeText: OTHER, resumeFilename: null, matchesReport: false });
  let kept: unknown = null;
  page.on("request", (request) => { if (request.method() === "POST" && request.url().includes("/api/user/default-resume")) kept = request.postDataJSON(); });
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  const notice = page.getByTestId("resume-on-file");
  await expect(notice).toHaveAttribute("data-offer", "replace");
  await expect(notice).toContainText("You keep a different resume on file.");
  await expect(notice).not.toContainText("Keep this resume on file");
  await expect(page.getByTestId("resume-on-file-keep")).toHaveText("Replace it with this one");
  await page.getByTestId("resume-on-file-keep").click();
  await expect(notice).toHaveAttribute("data-state", "kept");
  expect((kept as { resumeText?: string } | null)?.resumeText).toBe(RESUME);
  expect(state.wasRemoved()).toBe(false);
});

test("with the same resume already on file, nothing offers to keep it again", async ({ page }) => {
  await open(page, { hasResume: true, resumeText: RESUME, resumeFilename: null, matchesReport: false });
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await expect(page.getByTestId("workspace-resume-text")).toHaveValue(RESUME);
  await expect(page.getByTestId("resume-on-file")).toHaveCount(0);
});

test("with nothing on file, the person adds the resume and is offered to keep it", async ({ page }) => {
  await open(page, { hasResume: false });
  await expect(page.getByTestId("workspace-posting-read-help")).toBeVisible();
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  const notice = page.getByTestId("resume-on-file");
  await expect(notice).toContainText("Keep this resume on file");
  await expect(notice).toHaveAttribute("data-offer", "keep");
  await expect(page.getByTestId("resume-on-file-keep")).toHaveText("Keep it on file");
  await page.getByTestId("resume-on-file-keep").click();
  await expect(notice).toHaveAttribute("data-state", "kept");
  await expect(notice).toContainText("until you remove it");
});

const POSTING = "Customer Operations Manager. Coach the onboarding team and improve its HubSpot workflows.";

async function captureChecks(page: import("@playwright/test").Page, ...errors: string[]) {
  const requests: Array<{ text: string; jobDescription?: string; posting_read?: { report_id: string } }> = [];
  await page.route("**/api/resume-feedback-stream", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: {
      ok: false, errorCode: errors.shift() ?? "VALIDATION_ERROR", access_consumed: false,
      message: "Check the resume you used for the original report.",
    } });
  });
  return requests;
}

test("a spent pass still checks a posting, but a missing or unusable posting never starts a report", async ({ page }) => {
  const requests = await captureChecks(page, "POSTING_READ_RATE_LIMITED");
  await open(page, { hasResume: true, resumeText: RESUME, matchesReport: true }, {
    freeUsesLeft: 0, passes: [{ ...PASS, uses_remaining: 0 }],
  });
  await expect(page.getByTestId("resume-on-file")).toHaveAttribute("data-state", "loaded");
  const job = page.getByTestId("workspace-job-description");
  const run = page.getByTestId("workspace-run-report");
  await expect(run).toBeDisabled();
  await job.fill(" \n\u200B ");
  await expect(run).toBeDisabled();
  await job.fill("x".repeat(8001));
  await expect(run).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("command-palette:action", { detail: "run-analysis" })));
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Shorten the posting" })).toBeVisible();
  expect(requests).toHaveLength(0);

  await job.fill(POSTING);
  await run.click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0]).toMatchObject({ text: RESUME, jobDescription: POSTING, posting_read: { report_id: REPORT_ID } });
});

test("retrying a refused check never spends a report unless the reader explicitly switches", async ({ page }) => {
  const requests = await captureChecks(page, "POSTING_READ_RESUME_CHANGED", "POSTING_READ_SOURCE_UNKNOWN");
  await open(page, { hasResume: false });
  await expect(page.getByTestId("workspace-posting-read-help")).toBeVisible();
  await page.getByTestId("workspace-paste-mode").click();
  const resume = page.getByTestId("workspace-resume-text");
  const job = page.getByTestId("workspace-job-description");
  const run = page.getByTestId("workspace-run-report");
  await resume.fill(RESUME);
  await job.fill(POSTING);
  for (const count of [1, 2]) {
    await run.click();
    await expect.poll(() => requests.length).toBe(count);
    expect(requests[count - 1].posting_read).toEqual({ report_id: REPORT_ID });
    await expect(run).toHaveAccessibleName("Check this posting");
  }

  const different = RESUME.replace("Alex Rivera", "Sam Taylor");
  await resume.fill(different);
  await page.getByRole("button", { name: "Switch to a new report" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(resume).toHaveValue(different);
  await expect(job).toHaveValue(POSTING);
  await expect(run).toHaveAccessibleName("Get my report");
  expect(requests).toHaveLength(2);
  await run.click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2]).toMatchObject({ text: different, jobDescription: POSTING });
  expect(requests[2].posting_read).toBeUndefined();
});

test("losing pass access during a check does not redirect Retry to a free report", async ({ page }) => {
  const requests = await captureChecks(page, "POSTING_READ_NO_PASS");
  await open(page, { hasResume: true, resumeText: RESUME, matchesReport: true });
  await expect(page.getByTestId("resume-on-file")).toHaveAttribute("data-state", "loaded");
  await page.route("**/api/passes", route => route.fulfill({ json: { ok: true, passes: [] } }));
  await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1, free_uses_remaining: 1 } }));
  await page.getByTestId("workspace-job-description").fill(POSTING);
  const run = page.getByTestId("workspace-run-report");
  await run.click();
  await expect(page.getByText("We couldn’t confirm your pass. Check Billing before trying again.")).toBeVisible();
  await expect(run).toBeDisabled();
  expect(requests).toHaveLength(1);
  await page.getByRole("button", { name: "Switch to a new report" }).click();
  await expect(run).toHaveAccessibleName("Get your free report");
  await expect(run).toBeEnabled();
});

test("a free account that chose to check a posting must add it first", async ({ page }) => {
  const requests = await captureChecks(page);
  await open(page, { hasResume: false }, { freeUsesLeft: 1, passes: [] });
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  const run = page.getByTestId("workspace-run-report");
  await expect(run).toHaveAccessibleName("Get your free report");
  await expect(run).toBeDisabled();
  await page.getByTestId("workspace-job-description").fill(POSTING);
  await run.click();
  await expect.poll(() => requests.length).toBe(1);
  expect(requests[0].jobDescription).toBe(POSTING);
  expect(requests[0].posting_read).toBeUndefined();
});
