import { expect, test, type Page } from "@playwright/test";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";
import { billingEnabled, purchasesEnabled } from "./purchase-availability";
import { installSignedInSession } from "./signed-in-session";

// The signed-in holes wave (Nov 6, 2026; docs/audits/2026-11-report-and-signed-in-review.md): a returning person is
// offered their last report, isn't promised a free report the server hasn't confirmed, and is told a report was kept.

const RESUME = "Alex Rivera\nCustomer Operations\nExperience\nBuilt customer workflows in HubSpot for 120 customers.\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with account managers and kept the checklist current.";
const REPORT_ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";

async function openWorkspace(page: Page) {
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible().catch(() => false)) await decline.click();
}

test("a returning signed-in person is offered their last saved report", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route("**/api/reports?limit=1", (route) => route.fulfill({ json: { ok: true, reports: [{ id: REPORT_ID, score: 72, created_at: "2026-11-05T12:00:00.000Z" }] } }));
  await openWorkspace(page);
  const last = page.getByTestId("workspace-open-last-report");
  await expect(last).toBeVisible({ timeout: 15_000 });
  await last.click();
  await expect(page).toHaveURL(new RegExp(`/reports/${REPORT_ID}$`));
});

test("until the server answers, a signed-in person isn't promised a free report", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 1 });
  // Hold the status call so the workspace renders before it knows what's left.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/free-status", async (route) => { await held; await route.fulfill({ json: { ok: true, free_uses_left: 1, free_uses_remaining: 1 } }); });
  await page.route("**/api/reports?limit=1", (route) => route.fulfill({ json: { ok: true, reports: [] } }));
  await openWorkspace(page);
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Get my report");
  release();
  await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Get your free report", { timeout: 15_000 });
});

test("a report the server kept says so at the end", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 1 });
  await page.route("**/api/reports?limit=1", (route) => route.fulfill({ json: { ok: true, reports: [] } }));
  await page.route("**/api/resume-feedback-stream", (route) => route.fulfill({
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    body: `${JSON.stringify({ type: "complete", ok: true, data: { ...MOCK_WORKLIST_REPORT, score_label: "Needs more context" }, report_id: REPORT_ID, report_receipt: null, operation_id: route.request().postDataJSON().recovery_id, free_uses_remaining: 0 })}\n`,
  }));
  await openWorkspace(page);
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await page.getByTestId("workspace-run-report").click();
  await expect(page.getByTestId("worklist-report")).toBeVisible({ timeout: 30_000 });
  const kept = page.getByTestId("report-kept");
  await expect(kept).toContainText("Kept in My reports.");
  await expect(kept.getByRole("link", { name: "My reports" })).toHaveAttribute("href", "/reports");
});

test("Progress isn't open yet: /dashboard lands on My reports", async ({ request }) => {
  const response = await request.get("/dashboard", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(new URL(response.headers()["location"], "http://riyp.test").pathname).toBe("/reports");
});

// Live check, November 13, 2026: a pass with every report used read "0 free reports left" on My reports for about a
// second on every load, because the account's name arrives before its balance. Settings and the account menu wait
// for the balance, so there the same gap only shows when the balance can't be read at all.
async function visitSettings(page: Page, tab: "account" | "billing") {
  await page.goto(`/settings/${tab}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible().catch(() => false)) await decline.click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible({ timeout: 15_000 });
  return page.getByRole("main");
}

async function openSettings(page: Page) {
  await visitSettings(page, "account");
  await page.getByRole("button", { name: "Open account menu" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

test("when the balance can't be read, nothing is claimed about a free report", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route("**/api/passes", (route) => route.fulfill({ status: 503, json: { ok: false } }));
  await page.route("**/api/free-status", (route) => route.fulfill({ status: 503, json: { ok: false } }));
  await openSettings(page);
  await expect(page.getByRole("menu")).toContainText("Sign out");
  await expect(page.locator("body")).not.toContainText(/free report/i);
});

test("a pass with every report used is named as that in Settings and the account menu", async ({ page }) => {
  const spentPass = { id: "33333333-3333-4333-8333-333333333333", tier: "30d", uses_remaining: 0, expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(), created_at: "2026-11-05T21:00:00.000Z", price_id: null, revoked_at: null, revocation_reason: null };
  await installSignedInSession(page, { freeUsesLeft: 0, passes: [spentPass] });
  await openSettings(page);
  await expect(page.getByRole("menu")).toContainText("No reports left on your pass");
  await expect(page.locator("main")).toContainText("No reports left on your pass");
  await expect(page.locator("body")).not.toContainText(/free report/i);

  // The phone drawer renders its own balance, separate from the desktop menu.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  const balance = page.getByRole("dialog").getByText("No reports left on your pass", { exact: true });
  await expect(balance).toBeVisible();
  await expect(balance).toBeInViewport({ ratio: 1 });
  await expect(page.locator("body")).not.toContainText(/free report/i);
});

test.describe("signed-in settings on a phone", () => {
  test.use({ viewport: { width: 320, height: 844 }, timezoneId: "UTC" });

  test.beforeEach(async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    // Only the explicit fixtures below can handle writes or provider requests.
    await page.route("**/*", route => {
      const request = route.request();
      return request.method() === "GET" && new URL(request.url()).origin === origin ? route.continue() : route.abort();
    });
  });

  async function expectFit(page: Page, width: number) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBeLessThanOrEqual(1);
  }

  test("edit a first name, export a copy and cancel account deletion", async ({ page }) => {
    await installSignedInSession(page);
    let deletions = 0;
    await page.route("**/api/account/delete", route => { deletions++; return route.abort(); });
    const hold = Promise.withResolvers<void>();
    await page.route("**/api/account/export", async route => {
      await hold.promise;
      await route.fulfill({ json: { ok: true, job: { id: "fixture", status: "completed" } } });
    });
    await page.route("**/api/account/export?jobId=fixture&download=1", route => route.fulfill({ json: { reports: [] } }));

    const main = await visitSettings(page, "account");
    const name = main.getByRole("textbox", { name: "First name", exact: true });
    const save = main.getByRole("button", { name: "Save name", exact: true });
    const remove = main.getByRole("button", { name: "Delete account", exact: true });
    await expect(save).toBeDisabled();
    await name.fill("Alex");
    await expect(save).toBeEnabled();
    await expectFit(page, 320);
    const download = page.waitForEvent("download");
    await main.getByRole("button", { name: "Export data", exact: true }).click();
    try {
      await expect(remove).toBeDisabled();
    } finally {
      hold.resolve();
    }
    expect((await download).suggestedFilename()).toMatch(/\.json$/);
    await remove.click();
    const dialog = page.getByRole("dialog", { name: /delete your account/i });
    await expect(dialog.getByRole("button", { name: "Delete account", exact: true })).toBeVisible();
    await expectFit(page, 320);
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const keep = dialog.getByRole("button", { name: "Keep account", exact: true });
    const confirm = dialog.getByRole("button", { name: "Delete account", exact: true });
    await expect(keep).toBeFocused();
    expect((await keep.boundingBox())!.y).toBeLessThan((await confirm.boundingBox())!.y);
    await keep.click();
    await expect(dialog).toBeHidden();
    await expect(name).toHaveValue("Alex");
    expect(deletions).toBe(0);
  });

  test.describe("billing", () => {
    test.skip(!billingEnabled, "Billing redirects to Account when checkout is off.");

    test("reopening Billing checks the balance again before showing a purchase offer", async ({ page }) => {
      // Stay inside the 30-second cache window even on a slow test runner.
      await page.clock.setFixedTime(new Date());
      const pass = {
        id: "current", tier: "30d", uses_remaining: 3,
        created_at: new Date(Date.now() - 30 * 86_400_000).toISOString(),
        expires_at: new Date(Date.now() + 60 * 86_400_000).toISOString(),
      };
      await installSignedInSession(page, { freeUsesLeft: 0, passes: [pass] });
      await page.route("**/api/billing/receipts", route => route.fulfill({ json: { ok: true, receipts: [] } }));
      const main = await visitSettings(page, "billing");
      const tabs = main.getByRole("navigation", { name: "Settings sections" });
      const offer = main.getByRole("button", { name: /Get 5 more reports/ });
      async function checkOffer() {
        if (purchasesEnabled) {
          await expect(offer).toBeEnabled();
          return;
        }
        await expect(offer).toHaveCount(0);
        await expect(main).toContainText("New passes are paused for now.");
        await expect(main.getByRole("button", { name: "Restore access" })).toBeEnabled();
      }
      const oldBalance = main.getByText("3 reports left on your pass", { exact: true });
      await expect(oldBalance).toBeVisible();
      await checkOffer();
      await tabs.getByRole("link", { name: "Account", exact: true }).click();
      await expect(main.getByRole("textbox", { name: "First name" })).toBeVisible();

      // Auth and Billing both read /api/passes. Only replace the fixture after leaving Billing.
      const hold = Promise.withResolvers<void>();
      await page.route("**/api/passes", async route => {
        await hold.promise;
        await route.fulfill({ json: { ok: true, passes: [{ ...pass, uses_remaining: 2 }] } });
      });
      try {
        await Promise.all([
          page.waitForRequest("**/api/passes", { timeout: 10_000 }),
          tabs.getByRole("link", { name: "Billing", exact: true }).click(),
        ]);
        await expect(main.getByRole("button", { name: "Restore access" })).toBeVisible();
        await expect(oldBalance).toHaveCount(0);
        await expect(offer).toHaveCount(0);
      } finally {
        hold.resolve();
      }

      await expect(main.getByText("2 reports left on your pass", { exact: true })).toBeVisible();
      await expect(main.getByRole("listitem").filter({ hasText: "2 remaining" })).toBeVisible();
      await expect(oldBalance).toHaveCount(0);
      await checkOffer();
    });

    test("one combined balance keeps each purchase’s own end date", async ({ page }) => {
      const year = new Date().getUTCFullYear();
      await installSignedInSession(page, { freeUsesLeft: 0, passes: [
        { id: "new", tier: "30d", uses_remaining: 5, created_at: `${year}-12-12`, expires_at: `${year + 1}-03-12` },
        { id: "prior", tier: "30d", uses_remaining: 1, created_at: `${year}-11-25`, expires_at: `${year + 1}-02-23T00:30:00Z` },
        { id: "used", tier: "30d", uses_remaining: 0, created_at: `${year}-10-20`, expires_at: `${year + 1}-01-18` },
      ] });
      await page.route("**/api/billing/receipts", route => route.fulfill({ json: { ok: true, receipts: [
        { id: "invoice", number: "RIYP-003", currency: "usd", amount_paid: 2900, created_at: `${year}-12-12`, hosted_invoice_url: "https://example.test/receipt", invoice_pdf: "https://example.test/receipt.pdf" },
      ] } }));
      const main = await visitSettings(page, "billing");
      await expect(main.getByRole("link", { name: /^Receipt\b/ })).toHaveAttribute("href", "https://example.test/receipt");
      await expect(main.getByRole("link", { name: /^PDF\b/ })).toHaveAttribute("href", "https://example.test/receipt.pdf");
      const balance = main.getByText("6 reports available", { exact: true });
      await expect(balance).toHaveCount(1);
      await expect(balance).toBeVisible();
      // Intl separates the date and time with “at” in WebKit and a comma in Chromium.
      await expect(main.getByText(new RegExp(`^1 report expires Feb 23, ${year + 1}(?:,| at) 12:30 AM UTC[.]$`))).toBeVisible();
      await expect(main.getByRole("listitem").filter({ hasText: "remaining" }).first()).toContainText("1 remaining");
      const text = await main.innerText();
      if (purchasesEnabled) expect(text.indexOf("A new pass gives you")).toBeGreaterThan(text.indexOf("Receipts"));
      else expect(text).not.toContain("A new pass gives you");
      for (const [purchase, end, remaining] of [["Dec 12", "Mar 12", 5], ["Nov 25", "Feb 23", 1], ["Oct 20", "Jan 18", 0]] as const) {
        const date = `${end}, ${year + 1}`;
        const item = main.getByRole("listitem").filter({ hasText: date });
        await expect(item).toContainText(`${purchase}, ${year}`);
        await expect(item).toContainText(remaining ? "Active" : "Used");
        if (remaining) {
          await expect(item).toContainText(`${remaining} remaining`);
          await expect(item).toContainText(`Expires ${date}`);
        }
        // Only the nearest deadline also appears in the account summary.
        expect(text.split(date)).toHaveLength(remaining === 1 ? 3 : 2);
      }
      await expectFit(page, 1440);
      await expectFit(page, 390);
      await expectFit(page, 320);
    });

    for (const tier of ["monthly", "lifetime"]) {
      test(`${tier} access offers management and restore without selling another pass`, async ({ page }) => {
        await installSignedInSession(page, { freeUsesLeft: 0, passes: [
          { id: tier, tier, created_at: "2026-01-11", expires_at: "2099-01-11" },
        ] });
        await page.route("**/api/billing/receipts", route => route.fulfill({ json: { ok: true, receipts: [] } }));
        const main = await visitSettings(page, "billing");
        await expect(main.getByRole("button", { name: "Restore access", exact: true })).toBeEnabled();
        await expect(main.getByRole("button", { name: "Manage legacy plan", exact: true })).toBeEnabled();
        const offer = { name: /\$29|Get 5 more reports/ };
        await expect(main.getByRole("button", offer).or(main.getByRole("link", offer))).toHaveCount(0);
        await expectFit(page, tier === "monthly" ? 320 : 390);
      });
    }
  });
});
