import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";
import { installSignedInSession } from "./signed-in-session";

test("canceling Back on a reopened report keeps the workspace one step away", async ({ page }) => {
  const id = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
  const report = `/reports/${id}`;
  const answer = "four regional teams";
  await page.route("**/api/**", route => route.abort("blockedbyclient"));
  await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await installSignedInSession(page, { freeUsesLeft: 1 });
  await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [{ id }] } }));
  await page.route(`**/api${report}`, route => route.fulfill({
    json: { ok: true, report: { ...MOCK_WORKLIST_REPORT, report_id: id }, lineAnswers: null, answerVersions: {} },
  }));
  await page.route(`**/api${report}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));

  await page.goto("/");
  test.skip(!await page.evaluate(() => "navigation" in window), "Navigation events are unavailable in this browser.");
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  const home = page.getByTestId("landing-primary-cta").first();
  await home.click();
  await page.getByTestId("workspace-open-last-report").click();
  const field = page.getByTestId("worklist-blank").first();
  const add = page.getByTestId("worklist-add").first();
  await expect(cadenceEnabled ? add : field).toBeVisible();
  await page.getByRole("link", { name: "Recruiter in Your Pocket home" }).first().click();
  await expect(home).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(report);
  if (cadenceEnabled) await add.click();
  await field.fill(answer);
  await expect(page.getByTestId("worklist-kept").first()).toContainText("changed elsewhere");
  const length = await page.evaluate(() => history.length);

  // Going Home most recently must not erase the earlier workspace → report step.
  const dialogs: string[] = [];
  let leave = false;
  page.on("dialog", async dialog => {
    dialogs.push(dialog.type());
    if (leave && dialog.type() === "confirm") await dialog.accept();
    else await dialog.dismiss();
  });
  for (let attempt = 1; attempt <= 2; attempt++) {
    // A natively canceled traversal has no commit to await.
    await page.goBack({ waitUntil: "commit", timeout: 1250 }).catch((error: Error) => {
      if (error.name !== "TimeoutError") throw error;
    });
    expect(dialogs).toHaveLength(attempt);
    await expect(page).toHaveURL(report);
    await expect(field).toHaveValue(answer);
  }
  leave = true;
  await page.goBack();
  await expect(page).toHaveURL("/workspace");
  await expect(page.getByTestId("workspace-open-last-report")).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(report);
  if (cadenceEnabled) {
    await expect(add.or(field).first()).toBeVisible();
    if (!await field.isVisible()) await add.click();
  }
  await expect(field).toHaveValue("");
  expect(dialogs).toEqual(["confirm", "confirm", "confirm"]);
  expect(await page.evaluate(() => history.length)).toBe(length);
});
