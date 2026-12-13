import { expect, test, type Page } from "@playwright/test";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";

const ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const RESUME = "Alex Rivera\nCustomer Operations\nExperience\nBuilt customer workflows in HubSpot for 120 customers.\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with account managers and kept the checklist current.";

async function guestReport(page: Page) {
  const claims: string[] = [];
  const answers: string[] = [];
  let available = 1;
  await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/api/**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/free-status") return route.fulfill({
      json: { ok: true, free_uses_left: available, free_uses_remaining: available },
    });
    if (path === "/api/generation-status") return route.fulfill({ json: { ok: true, paused: false } });
    if (path === "/api/resume-feedback-stream") {
      available = 0;
      return route.fulfill({ contentType: "text/event-stream", body: JSON.stringify({
        type: "complete", ok: true, data: MOCK_WORKLIST_REPORT, report_id: null,
        report_receipt: "guest-save-test", operation_id: request.postDataJSON().recovery_id,
        free_uses_remaining: 0,
      }) + "\n" });
    }
    if (path === "/api/auth/send-code") return route.fulfill({ json: { ok: true } });
    if (path === "/api/auth/verify-code") return route.fulfill({ json: { ok: true, user: { firstName: "Alex" } } });
    if (request.method() === "POST" && ["/api/reports", "/api/reports/recovery"].includes(path)) {
      claims.push(path);
      return route.fulfill({ json: { ok: true, reportId: ID } });
    }
    if (path === `/api/reports/${ID}/answers`) {
      answers.push(request.postData() ?? "");
      return route.fulfill({ json: { ok: true, version: "2026-12-13T01:00:00.000Z" } });
    }
    return route.abort("blockedbyclient");
  });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await page.getByTestId("workspace-run-report").click();
  await expect(page.getByTestId("report-guest-save")).toBeVisible();
  return { claims, answers };
}

async function verify(page: Page) {
  await page.getByRole("textbox", { name: "Email address" }).fill("guest@example.test");
  await page.getByRole("button", { name: "Send sign-in code" }).click();
  const response = page.waitForResponse("**/api/auth/verify-code");
  await page.getByRole("textbox", { name: "Sign-in code" }).fill("12345678");
  await response;
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test.use({ viewport: { width: 390, height: 844 } });

for (const dismiss of ["Maybe later", "Escape during sign-in"] as const) {
  test(`${dismiss} cannot attach an old report to a later free report check`, async ({ page }) => {
    const { claims } = await guestReport(page);
    if (dismiss === "Maybe later") {
      await page.getByTestId("workspace-keep-report").click();
      await page.getByRole("button", { name: "Maybe later" }).click();
    } else {
      const save = page.getByTestId("report-guest-save");
      await save.press("Enter");
      await expect(page.getByRole("textbox", { name: "Email address" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(save).toBeFocused();
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("link", { name: "New report", exact: true }).click();
    await page.getByTestId("workspace-paste-mode").click();
    await page.getByTestId("workspace-resume-text").fill(RESUME);
    await expect(page.getByText("Sign in to check for a free report")).toBeVisible();
    await page.getByTestId("workspace-run-report").click();
    await page.getByRole("button", { name: "Sign in to check", exact: true }).click();
    await verify(page);
    expect(claims).toEqual([]);
  });
}

test("the drawer saves this guest report in place with the partial answer", async ({ page }) => {
  const { claims, answers } = await guestReport(page);
  if (await page.locator("html").getAttribute("data-identity") === "cadence") await page.locator("#section-card-2").getByTestId("worklist-add").click();
  const field = page.locator("#section-card-2").getByTestId("worklist-blank").first();
  await field.fill("six");
  await page.getByRole("button", { name: "Open navigation" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("link", { name: "My reports" })).not.toHaveAttribute("aria-current", "page");
  await drawer.getByRole("button", { name: "Sign in to save" }).click();
  await expect(page.getByRole("textbox", { name: "Email address" })).toBeFocused();
  expect(claims).toEqual([]);
  await verify(page);
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(field).toHaveValue("six");
  await expect.poll(() => answers.length).toBe(1);
  expect(answers[0]).toContain("six");
  expect(claims).toHaveLength(1);
});
