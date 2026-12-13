import { expect, test } from "@playwright/test";

import { cadenceEnabled } from "../../lib/launch/flags";
import { installSignedInSession } from "./signed-in-session";

const billingEnabled = process.env.NEXT_PUBLIC_ENABLE_BILLING_UNLOCK === "true";

test.describe("mobile pricing actions", () => {
  test("keeps both actions above the fold with checkout open", async ({ page }) => {
    test.skip(!billingEnabled, "Checkout is closed in this build.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });

    const freeAction = page.getByTestId("pricing-hero-free-action");
    const paidAction = page.getByTestId("pricing-hero-paid-action");

    await expect(freeAction).toBeVisible();
    await expect(freeAction).toHaveAttribute("href", "/workspace");
    await expect(paidAction).toBeVisible();
    await expect(paidAction).toBeEnabled();
    await expect(paidAction).toContainText("Get 5 more reports · $29");
    if (cadenceEnabled) {
      await expect(page.getByRole("region", { name: "Full resume review" })).toContainText("Daily capacity limits apply.");
      const pass = page.getByRole("region", { name: "Job Search Pass" });
      await expect(pass).not.toContainText("Daily capacity limits apply.");
      await expect(pass.getByRole("link", { name: "Restore access" })).toBeVisible();
    }
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your first report is free.");

    const actionsBottom = await paidAction.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(actionsBottom).toBeLessThanOrEqual(820);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("keeps the free action above the fold and shows a truthful closed-checkout state", async ({ page }) => {
    test.skip(billingEnabled, "Checkout is open in this build.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });

    const freeAction = page.getByTestId("pricing-hero-free-action");
    const paidState = page.getByTestId("pricing-hero-paid-action");

    await expect(freeAction).toBeVisible();
    await expect(freeAction).toHaveAttribute("href", "/workspace");
    await expect(paidState).toBeVisible();
    await expect(paidState).toBeDisabled();
    await expect(paidState).toContainText("Passes are paused for now");
    await expect(paidState).not.toHaveAttribute("href", /.+/);
    await expect(page.getByText(cadenceEnabled ? /No card required\./ : /Your first complete report is free\. No card required\./).first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your first report is free.");
    await expect(page.getByText(/Daily capacity limits apply/).first()).toBeVisible();

    const actionsBottom = await paidState.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(actionsBottom).toBeLessThanOrEqual(820);

    const mobileHeroPadding = await page.locator('[data-visual-anchor="pricing-page"]').evaluate((element) =>
      Number.parseFloat(window.getComputedStyle(element).paddingTop),
    );
    expect(mobileHeroPadding).toBeLessThan(152);
  });
});

test.describe("Cadence mobile pricing", () => {
  test.skip(!cadenceEnabled, "Cadence pricing is off in this build.");
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    await page.route(url => url.origin !== origin || url.pathname === "/api/checkout", route => route.abort());
  });

  for (const { remaining, balance, action, href } of [
    { remaining: 3, balance: "3 reports left on your pass", action: "New report", href: "/workspace?new=1" },
    { remaining: 0, balance: "No reports left on your pass", action: "My reports", href: "/reports" },
  ]) {
    test(`a pass with ${remaining} reports left leads to ${action} without promising a free report`, async ({ page }) => {
      await installSignedInSession(page, {
        freeUsesLeft: 0,
        passes: [{ tier: "30d", uses_remaining: remaining, expires_at: new Date(Date.now() + 60 * 86_400_000).toISOString() }],
      });

      // Keep the balance unresolved through hydration so a temporary free offer also fails.
      const hold = Promise.withResolvers<void>();
      await page.route("**/api/passes", async route => {
        await hold.promise;
        await route.fallback();
      });
      const pricing = page.locator('section[aria-labelledby="pricing-page-title"]');
      const freeOffer = /\bfree\b|\$0\b|No card required/i;
      try {
        await Promise.all([
          page.waitForRequest("**/api/passes"),
          page.goto("/pricing", { waitUntil: "domcontentloaded" }),
        ]);
        await expect(pricing).toBeVisible();
        expect(await pricing.innerText()).not.toMatch(freeOffer);
      } finally {
        hold.resolve();
      }

      await expect(pricing.getByText(balance)).toBeVisible();
      const reportAction = pricing.getByTestId("pricing-hero-free-action");
      await expect(reportAction).toHaveAccessibleName(action);
      await expect(reportAction).toHaveAttribute("href", href);
      await expect(reportAction).toBeInViewport();
      await expect(pricing).not.toContainText(freeOffer, { useInnerText: true });
    });
  }

  test("a guest returning from canceled checkout can recover the comparison or restore access", async ({ page }) => {
    const comparison = "/workspace?revision=16e8e371-607f-4f90-a677-37d87dc70b2a";
    const returnTo = encodeURIComponent(comparison);
    await page.goto(`/pricing?payment=cancelled&returnTo=${returnTo}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("status").filter({ hasText: "Checkout canceled. Nothing was charged." })).toBeVisible();
    const back = page.getByRole("link", { name: "Back to my comparison", exact: true });
    const restore = page.getByRole("link", { name: "Restore access", exact: true });
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute("href", comparison);
    await expect(restore).toBeVisible();
    await expect(restore).toHaveAttribute("href", `/purchase/restore?returnTo=${returnTo}`);
    await expect(page.getByTestId("pricing-hero-free-action")).toHaveAccessibleName("Get your free report");
  });

  test("a guest can retry after checkout fails without losing the free report", async ({ page }) => {
    test.skip(!billingEnabled, "Checkout is closed in this build.");
    const message = "Purchases are temporarily unavailable.";
    await page.route("**/api/checkout", route => route.fulfill({ status: 503, json: { ok: false, message } }));
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });
    const free = page.getByTestId("pricing-hero-free-action");
    const paid = page.getByTestId("pricing-hero-paid-action");
    await expect(free).toHaveAccessibleName("Get your free report");
    const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
    if (await decline.isVisible()) await decline.click();
    await paid.click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(paid).toBeEnabled();
    await expect(paid).toHaveText("Get 5 more reports · $29");
    await Promise.all([page.waitForRequest("**/api/checkout"), paid.click()]);
    await expect(paid).toBeEnabled();
    await expect(free).toHaveAccessibleName("Get your free report");
    await expect(free).toHaveAttribute("href", "/workspace");
    await expect(page).toHaveURL(/\/pricing$/);
  });
});
