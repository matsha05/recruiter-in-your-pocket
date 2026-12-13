import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import jordan from "../../public/sample-report.json";
import { answerStore } from "./answer-writes";
import { installSignedInSession } from "./signed-in-session";

const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
const answer = "They stopped logging in after the first week.";
const sentence = "Introduced monthly renewal reviews to flag accounts that went quiet after the first week.";
const revision = "Started monthly renewal reviews to spot accounts that stopped logging in.";

function refreshWarns(page: Page) {
  return page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
}

async function openReport(page: Page) {
  const saved = answerStore();
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
    ok: true, report: { ...jordan, report_id: id }, lineAnswers: saved.lineAnswers,
    answerVersions: saved.answerVersions, targetRole: jordan.fit.roles[0], jdPreview: null,
  } }));
  await page.route(`**/api/reports/${id}/answers`, saved.save);
  await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  const card = page.locator("#section-card-3");
  if (cadenceEnabled) await card.getByTestId("worklist-add").click();
  const blank = card.getByTestId("worklist-blank");
  const wording = card.getByTestId("worklist-wording");
  const status = card.getByTestId("worklist-kept");
  await blank.fill(answer);
  await expect(status).toContainText("Your answer is saved");
  expect(await refreshWarns(page)).toBe(false);
  await wording.fill(sentence);
  await expect(wording).toHaveAccessibleDescription(/Your draft is only in this tab/);
  await expect(status).toHaveCount(0);
  return { card, blank, wording, status, saved };
}

test("saving the answer never discards the unconfirmed sentence", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { card, blank, wording, status, saved } = await openReport(page);
  const accept = card.getByRole("button", { name: "Use this wording" });
  expect(await refreshWarns(page)).toBe(true);
  await blank.clear();
  await expect(wording).toHaveValue(sentence);
  await expect(accept).toBeDisabled();
  await blank.fill("They didn't sign in after the first week.");
  await expect(wording).toHaveValue(sentence);
  await expect(accept).toBeEnabled();

  const home = page.getByRole("link", { name: "Recruiter in Your Pocket home" });
  await home.click();
  const guard = page.getByRole("dialog", { name: "Leave without your draft?" });
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(wording).toBeFocused();
  await expect(wording).toHaveValue(sentence);
  expect(JSON.stringify(saved.writes)).not.toContain(sentence);
  expect(await page.evaluate(value => JSON.stringify([localStorage, sessionStorage]).includes(value), sentence)).toBe(false);

  await accept.click();
  await expect(status).toContainText("Kept");
  expect(saved.lineAnswers["2"].line).toBe(sentence);
  expect(await refreshWarns(page)).toBe(false);
  await card.getByRole("button", { name: "Edit wording" }).click();
  await wording.fill(revision);
  await expect(card.getByTestId("worklist-copy")).toHaveCount(0);
  await expect(status).toHaveCount(0);
  await card.getByRole("button", { name: "Discard draft" }).click();
  await expect(status).toContainText("Kept");
  expect(await refreshWarns(page)).toBe(false);
  await card.getByRole("button", { name: "Edit wording" }).click();
  await expect(wording).toHaveValue(sentence);
  await wording.fill(revision);
  await home.click();
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL("/");
  expect(saved.lineAnswers["2"].line).toBe(sentence);
  expect(JSON.stringify(saved.writes)).not.toContain(revision);
});

test("downloading the last approved version leaves the next draft editable", async ({ page }) => {
  const { card, wording, status, saved } = await openReport(page);
  const requests: unknown[] = [];
  await page.route("**/api/export-pdf", async (route) => {
    expect(JSON.parse(route.request().headers()["x-riyp-answer-versions"])).toEqual(saved.answerVersions);
    requests.push({ body: route.request().postDataJSON(), line: saved.lineAnswers["2"].line });
    await route.fulfill({ contentType: "application/pdf", body: "test" });
  });
  await card.getByRole("button", { name: "Use this wording" }).click();
  await expect(status).toContainText("Kept");
  await card.getByRole("button", { name: "Edit wording" }).click();
  await wording.fill(revision);
  const pdf = page.getByRole("button", { name: "Export report as PDF" });
  const guard = page.getByRole("dialog", { name: "Download without your draft?" });
  await pdf.click();
  await expect(guard).toContainText("Your draft stays in this tab.");
  await expect(page.locator('[aria-label="Exporting report as PDF"]')).toHaveCount(0);
  await guard.getByRole("button", { name: "Keep editing" }).click();
  await expect(wording).toBeFocused();
  expect(requests).toEqual([]);
  await pdf.click();
  await Promise.all([page.waitForEvent("download"), guard.getByRole("button", { name: "Download without draft" }).click()]);
  expect(requests).toEqual([{ body: { report_id: id }, line: sentence }]);
  await expect(wording).toHaveValue(revision);
  expect(await refreshWarns(page)).toBe(true);
  await card.getByRole("button", { name: "Use this wording" }).click();
  await expect(status).toContainText("Kept");
  expect(saved.lineAnswers["2"].line).toBe(revision);
  expect(await refreshWarns(page)).toBe(false);
});

test("a stale PDF warning can be dismissed without losing an edit or leaving the phone header covered", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  const { card, status, blank, saved } = await openReport(page);
  await card.getByRole("button", { name: "Use this wording" }).click();
  await expect(status).toContainText("Kept");
  const downloads: string[] = [];
  page.on("download", file => downloads.push(file.suggestedFilename()));
  let attempts = 0;
  await page.route("**/api/export-pdf", route => {
    attempts++;
    const request = route.request();
    expect(request.postDataJSON()).toEqual({ report_id: id });
    expect(JSON.parse(request.headers()["x-riyp-answer-versions"])).toEqual(saved.answerVersions);
    return route.fulfill({ status: 409, json: {
      ok: false, errorCode: "ANSWERS_CHANGED",
      message: "This report changed in another tab. Copy any edits you want to keep, then reopen the report before downloading.",
    } });
  });
  const pdf = page.getByRole("button", { name: "Export report as PDF", exact: true });
  await pdf.click();
  const warning = page.locator("[data-sonner-toast]").filter({ hasText: "This report changed in another tab" });
  const close = warning.getByRole("button", { name: "Dismiss notification", exact: true });
  await expect(close).toBeInViewport({ ratio: 1 });
  // Wait for Sonner’s entrance transform to settle before measuring the touch target.
  await expect.poll(async () => {
    const box = await close.boundingBox();
    return box ? Math.min(box.width, box.height) : 0;
  }).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(warning).toHaveCount(0);
  await pdf.click();
  await expect(warning).toBeVisible();
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(warning).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(downloads).toHaveLength(0);
  await expect(blank).toHaveValue(answer);
  expect(saved.lineAnswers["2"].line).toBe(sentence);
});
