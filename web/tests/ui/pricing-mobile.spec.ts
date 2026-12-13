import { expect, test } from "@playwright/test";

import { cadenceEnabled } from "../../lib/launch/flags";
import { POSTING_READS_PER_DAY } from "../../lib/reports/posting-read-terms";
import { billingEnabled, purchasesEnabled } from "./purchase-availability";
import { installSignedInSession } from "./signed-in-session";

const guestPassAccess = "At checkout, use an email you can access. You’ll sign in with it to use your pass.";
const guestHomeAccess = "You’ll sign in with your checkout email to use the pass.";

test.describe("mobile pricing actions", () => {
  test("keeps both actions above the fold with checkout open", async ({ page }) => {
    test.skip(!purchasesEnabled, "Checkout is closed in this build.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });

    const freeAction = page.getByTestId("pricing-hero-free-action");
    const paidAction = page.getByTestId("pricing-hero-paid-action");

    await expect(freeAction).toBeVisible();
    await expect(freeAction).toHaveAttribute("href", "/workspace");
    await expect(paidAction).toBeVisible();
    await expect(paidAction).toBeEnabled();
    await expect(paidAction).toContainText("Get 5 more reports · $29");
    const access = page.getByText(guestPassAccess, { exact: true });
    await expect(access).toBeVisible();
    await expect(paidAction).toHaveAccessibleDescription(guestPassAccess);
    if (cadenceEnabled) {
      await expect(page.getByRole("region", { name: "Full resume review" })).toContainText("Daily capacity limits apply.");
      const pass = page.getByRole("region", { name: "Job Search Pass" });
      await expect(pass).not.toContainText("Daily capacity limits apply.");
      await expect(page.getByRole("region", { name: "Full resume review" })).toContainText("Sign in to save your report and download a PDF for free.");
      const limits = pass.getByTestId("pricing-posting-reads");
      await expect(limits).toContainText("up to " + POSTING_READS_PER_DAY + " job postings a day without using another report");
      await expect(limits).toContainText("We use the pass before any free report.");
      await expect(access).toBeInViewport({ ratio: 1 });
      const note = (await access.boundingBox())!;
      const terms = (await limits.boundingBox())!;
      expect(terms.y + terms.height).toBeLessThanOrEqual(note.y);
      expect(note.y + note.height).toBeLessThanOrEqual((await paidAction.boundingBox())!.y);
      await expect(pass.getByRole("link", { name: "Restore access" })).toBeVisible();
    }
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your first report is free.");

    const actionsBottom = await paidAction.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(actionsBottom).toBeLessThanOrEqual(820);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  for (const signedIn of [false, true]) {
    test(`billing offline gives a ${signedIn ? "signed-in buyer" : "guest"} help and a way back to their comparison`, async ({ page, baseURL }) => {
      test.skip(billingEnabled, "Existing purchases can still be checked in this build.");
      await page.setViewportSize({ width: 390, height: 844 });
      const origin = new URL(baseURL!).origin;
      const billingRequests: string[] = [];
      await page.route(url => url.origin !== origin || url.pathname.startsWith("/api/"), route => {
        const { pathname } = new URL(route.request().url());
        if (pathname.startsWith("/api/billing/") || pathname === "/api/checkout") billingRequests.push(pathname);
        return route.abort();
      });
      if (signedIn) await installSignedInSession(page, { freeUsesLeft: 0 });

      const comparison = "/workspace?revision=16e8e371-607f-4f90-a677-37d87dc70b2a";
      const returnTo = encodeURIComponent(comparison);
      const restore = "/purchase/restore?returnTo=" + returnTo;
      await page.goto("/pricing?returnTo=" + returnTo);
      const help = page.getByRole("link", { name: "Get help with your pass" });
      await expect(help).toHaveAttribute("href", restore);
      await expect(page.locator("footer").getByRole("link", { name: "Purchase help" })).toHaveAttribute("href", "/purchase/restore");
      const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
      if (await decline.isVisible()) await decline.click();
      await help.click();
      await expect(page).toHaveURL(restore);

      for (const afterCheckout of [false, true]) {
        if (afterCheckout) await page.goto("/purchase/confirmed?session_id=cs_test_paused&returnTo=" + returnTo);
        const panel = page.locator(afterCheckout ? '[data-visual-anchor="purchase-confirmed"]' : '[data-visual-anchor="purchase-restore"]');
        await expect(panel.getByRole("heading", { level: 1 })).toHaveText(afterCheckout
          ? "We can’t confirm your payment right now." : "We can’t look up purchases right now.");
        await expect(panel).toContainText("If you see a charge, you don’t need to pay again.");
        await expect(panel.getByRole("link", { name: "Email support" })).toHaveAttribute("href", "mailto:support@recruiterinyourpocket.com");
        await expect(panel.getByRole("link", { name: "Back to my comparison" })).toHaveAttribute("href", comparison);
        const signIn = panel.getByRole("link", { name: "Sign in", exact: true });
        if (signedIn) {
          await expect(panel).toContainText("Signed in as candidate@example.test");
          await expect(signIn).toHaveCount(0);
        } else {
          await expect(signIn).toHaveAttribute("href", "/auth?from=paywall&next=" + encodeURIComponent(restore));
        }
        await expect(panel.getByRole("button")).toHaveCount(0);
        await expect(panel.getByRole("link", { name: /Billing settings|Restore access/ })).toHaveCount(0);
      }
      expect(billingRequests).toEqual([]);
    });
  }

  test("billing offline falls back to the workspace without a valid comparison", async ({ page, baseURL }) => {
    test.skip(billingEnabled, "Existing purchases can still be checked in this build.");
    await page.setViewportSize({ width: 390, height: 844 });
    const origin = new URL(baseURL!).origin;
    await page.route(url => url.origin !== origin || url.pathname.startsWith("/api/"), route => route.abort());
    const invalid = encodeURIComponent("https://example.test/workspace?revision=16e8e371-607f-4f90-a677-37d87dc70b2a");
    for (const path of ["/purchase/restore", "/purchase/confirmed?session_id=cs_test_paused&returnTo=" + invalid]) {
      await page.goto(path);
      const panel = page.locator('[data-visual-anchor^="purchase-"]');
      await expect(panel.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/auth?from=paywall&next=/purchase/restore");
      await expect(panel.getByRole("link", { name: "Back to workspace" })).toHaveAttribute("href", "/workspace");
      await expect(panel.getByRole("link", { name: "Back to my comparison" })).toHaveCount(0);
      await expect(panel.locator('a[href*="example.test"]')).toHaveCount(0);
    }
  });

  test("keeps the free action above the fold and shows a truthful closed-checkout state", async ({ page }) => {
    test.skip(purchasesEnabled, "Checkout is open in this build.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });

    const freeAction = page.getByTestId("pricing-hero-free-action");
    const paidState = page.getByTestId("pricing-hero-paid-action");

    await expect(freeAction).toBeVisible();
    await expect(freeAction).toHaveAttribute("href", "/workspace");
    await expect(paidState).toBeVisible();
    await expect(paidState).toBeDisabled();
    await expect(paidState).toContainText("Passes are paused for now");
    await expect(page.getByText(guestPassAccess)).toHaveCount(0);
    await expect(paidState).not.toHaveAttribute("href", /.+/);
    if (billingEnabled) {
      await expect(page.getByRole("main").getByRole("link", { name: "Restore access", exact: true }).first()).toHaveAttribute("href", "/purchase/restore");
    }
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

  test("the homepage explains how guests access a pass only when checkout is open", async ({ page }) => {
    await page.goto("/");
    const offer = page.locator("#pricing");
    await expect(offer.getByRole("link", { name: "Get your free report", exact: true })).toBeVisible();
    if (purchasesEnabled) await expect(offer).toContainText(guestHomeAccess);
    else await expect(offer).not.toContainText(guestHomeAccess);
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
        await expect(pricing.getByTestId("pricing-hero-paid-action")).toHaveCount(0);
        await expect(pricing).not.toContainText(guestPassAccess);
      } finally {
        hold.resolve();
      }

      await expect(pricing.getByText(balance)).toBeVisible();
      await expect(pricing).not.toContainText(guestPassAccess);
      const reportAction = pricing.getByTestId("pricing-hero-free-action");
      await expect(reportAction).toHaveAccessibleName(action);
      await expect(reportAction).toHaveAttribute("href", href);
      await expect(reportAction).toBeInViewport();
      await expect(pricing).not.toContainText(freeOffer, { useInnerText: true });
    });
  }

  for (const tier of ["lifetime", "monthly"]) {
    test(tier + " access offers another review without another purchase", async ({ page }) => {
      await installSignedInSession(page, {
        passes: [{ tier, expires_at: new Date(Date.now() + 60 * 86_400_000).toISOString() }],
      });
      await page.goto("/pricing");
      await expect(page.getByTestId("pricing-hero-free-action")).toHaveAccessibleName("New report");
      await expect(page.getByTestId("pricing-hero-paid-action")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Choose a saved report" })).toHaveAttribute("href", "/reports");
      await expect(page.locator("#included-title")).toHaveText("Your account");
    });
  }

  test("an unverified identity cannot trigger a purchase or a free run, and retry keeps the pasted resume", async ({ page }) => {
    const resume = "Managed customer renewals, documented account risks and led monthly portfolio reviews. ".repeat(5);
    const requests: string[] = [];
    await installSignedInSession(page, {
      passes: [{ tier: "30d", uses_remaining: 2, expires_at: new Date(Date.now() + 60 * 86_400_000).toISOString() }],
    });
    let offline = true;
    await page.route("**/auth/v1/user", route => offline
      ? route.fulfill({ status: 400, json: { message: "Account check failed" } })
      : route.fallback());
    await page.route(/\/api\/(?:checkout|resume-feedback-stream)$/, route => {
      requests.push(route.request().url());
      return route.abort();
    });
    await page.goto("/pricing");
    const retry = page.getByRole("button", { name: "Check my account again" });
    await expect(retry).toBeVisible();
    await expect(page.getByTestId("pricing-hero-paid-action")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(/free report|\$0/i, { useInnerText: true });
    await page.goto("/workspace?new=1");
    await expect(retry).toBeVisible();
    await page.getByTestId("workspace-paste-mode").click();
    const text = page.getByTestId("workspace-resume-text");
    await text.fill(resume);
    const run = page.getByTestId("workspace-run-report");
    await expect(run).toBeDisabled();
    await expect(run).toHaveAccessibleName("Get my report");
    offline = false;
    await retry.click();
    await expect(run).toBeEnabled();
    await expect(page.locator("#workspace-run-hint")).toContainText("2 reports left");
    await expect(text).toHaveValue(resume);
    expect(requests).toEqual([]);
  });

  test("failed pass lookup with a free allowance waits for a successful check before offering either action", async ({ page }) => {
    await installSignedInSession(page, { freeUsesLeft: 1 });
    let unavailable = true;
    await page.route("**/api/passes", route => unavailable
      ? route.fulfill({ status: 503, json: { ok: false } })
      : route.fallback());
    await page.goto("/pricing");
    const retry = page.getByRole("button", { name: "Check my balance again" });
    await expect(retry).toBeVisible();
    await expect(page.getByTestId("pricing-hero-paid-action")).toHaveCount(0);
    await expect(page.locator('section[aria-labelledby="pricing-page-title"]')).not.toContainText(/free report|\$0/i);
    unavailable = false;
    await retry.click();
    await expect(page.getByTestId("pricing-hero-free-action")).toHaveAccessibleName("Get your free report");
    if (purchasesEnabled) await expect(page.getByTestId("pricing-posting-reads")).toContainText("We use the pass before any free report.");
  });

  test("after the free report, pricing and the homepage go back to My reports", async ({ page }) => {
    await installSignedInSession(page, { freeUsesLeft: 0 });
    for (const [path, selector] of [["/pricing", 'section[aria-labelledby="included-title"]'], ["/", "#pricing"]]) {
      await page.goto(path);
      const offer = page.locator(selector);
      await expect(offer).toContainText("You’ve used your free report");
      await expect(offer).not.toContainText("0 free reports");
      if (path === "/") await expect(offer).not.toContainText(guestHomeAccess);
      await expect(offer.getByRole("link", { name: "My reports", exact: true })).toHaveAttribute("href", "/reports");
    }
  });

  test("a guest returning from canceled checkout can recover the comparison or get purchase help", async ({ page }) => {
    const comparison = "/workspace?revision=16e8e371-607f-4f90-a677-37d87dc70b2a";
    const returnTo = encodeURIComponent(comparison);
    await page.goto(`/pricing?payment=cancelled&returnTo=${returnTo}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("status").filter({ hasText: "Checkout canceled. Nothing was charged." })).toBeVisible();
    const back = page.getByRole("link", { name: "Back to my comparison", exact: true });
    const restore = page.getByRole("link", { name: billingEnabled ? "Restore access" : "Get help with your pass", exact: true });
    await expect(back).toBeVisible();
    await expect(back).toHaveAttribute("href", comparison);
    await expect(restore).toBeVisible();
    await expect(restore).toHaveAttribute("href", `/purchase/restore?returnTo=${returnTo}`);
    await expect(page.getByTestId("pricing-hero-free-action")).toHaveAccessibleName("Get your free report");
  });

  test("a guest can retry after checkout fails without losing the free report", async ({ page }) => {
    test.skip(!purchasesEnabled, "Checkout is closed in this build.");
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
