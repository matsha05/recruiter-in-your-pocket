import { expect, test, type Page } from "@playwright/test";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";
import { ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY as KEY } from "../../lib/reports/anonymous-report-recovery-client";

const RESUME = "Alex Rivera\nCustomer Operations\nExperience\nBuilt customer workflows in HubSpot for 120 customers.\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with account managers and kept the checklist current.";

async function openGuestReport(page: Page) {
  const requests = { generations: 0, restores: 0 };
  let id = "";
  const context = page.context();
  await context.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await context.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await context.route("**/api/**", route => route.abort("blockedbyclient"));
  await context.route("**/api/generation-status", route => route.fulfill({ json: { ok: true, paused: false } }));
  await context.route("**/api/free-status", route => route.fulfill({
    json: { ok: true, free_uses_left: id ? 0 : 1, free_uses_remaining: id ? 0 : 1 },
  }));
  await context.route("**/api/resume-feedback-stream", route => {
    requests.generations++;
    id = route.request().postDataJSON().recovery_id;
    return route.fulfill({
      contentType: "text/event-stream",
      body: JSON.stringify({
        type: "complete", ok: true, data: MOCK_WORKLIST_REPORT,
        report_id: null, recovery_id: id, free_uses_remaining: 0,
      }) + "\n",
    });
  });
  await context.route("**/api/reports/recovery**", route => {
    requests.restores++;
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ json: { ok: true, recovery_id: id, report: MOCK_WORKLIST_REPORT } });
  });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await page.getByTestId("workspace-run-report").click();
  const forget = page.getByRole("button", { name: "Forget this report", exact: true });
  await expect(forget).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Forget this report in this browser?" });
  const confirm = dialog.getByRole("button", { name: "Forget report", exact: true });
  return { requests, forget, dialog, confirm };
}

test("a guest can cancel, keep an answer, then forget this report without restoring it in a new tab", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { requests, forget, dialog, confirm } = await openGuestReport(page);
  await page.reload();
  await expect(forget).toBeVisible();
  const marker = await page.evaluate(key => localStorage.getItem(key), KEY);
  expect(marker).toBeTruthy();
  const add = page.getByTestId("worklist-add").first();
  if (await add.isVisible()) await add.click();
  const field = page.getByTestId("worklist-blank").first();
  await field.fill("Customer success");
  await forget.click();
  await expect(dialog).toContainText("lose your unsaved answers");
  await expect(dialog.getByRole("button", { name: "Stay on this report" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(forget).toBeFocused();
  await expect(field).toHaveValue("Customer success");
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(marker);

  await forget.click();
  await confirm.click();
  await expect(page.getByTestId("workspace-paste-mode")).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBeNull();
  const after = { ...requests };
  expect(after.generations).toBe(1);
  expect(after.restores).toBeGreaterThan(0);
  await page.reload();
  const tab = await page.context().newPage();
  await tab.goto("/workspace", { waitUntil: "domcontentloaded" });
  for (const view of [page, tab]) {
    await expect(view.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
    await expect(view.getByTestId("workspace-open-last-report")).toHaveCount(0);
    await expect(view.getByTestId("worklist-card")).toHaveCount(0);
    await view.getByTestId("workspace-paste-mode").click();
    await expect(view.getByTestId("workspace-resume-text")).toHaveValue("");
    await view.getByTestId("workspace-resume-text").fill(RESUME);
    await expect(view.getByText("Sign in to check for a free report")).toBeVisible();
  }
  expect(requests).toEqual(after);
});

test("forgetting a completed report never clears another operation that arrived during confirmation", async ({ page }) => {
  const { forget, dialog, confirm } = await openGuestReport(page);
  await forget.click();
  await expect(dialog).toBeVisible();
  const next = await page.evaluate(key => {
    const value = JSON.stringify({ version: 1, recoveryId: crypto.randomUUID(), createdAt: Date.now() });
    localStorage.setItem(key, value);
    return value;
  }, KEY);
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(forget).toBeFocused();
  await expect(page.getByTestId("worklist-card").first()).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), KEY)).toBe(next);
});
