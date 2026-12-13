import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import path from "node:path";

const WEB_ROOT = path.resolve(__dirname, "../..");
const requireExtension = createRequire(path.resolve(WEB_ROOT, "../extension/package.json"));
const { build } = requireExtension("esbuild");
interface HarnessPlugin {
  onResolve(options: { filter: RegExp }, callback: (args: { path: string }) => { path: string; namespace: string } | undefined): void;
  onLoad(options: { filter: RegExp; namespace: string }, callback: (args: { path: string }) => { contents: string; loader: string; resolveDir: string }): void;
}
const ORIGIN = "http://127.0.0.1:3100";
const REVISION_PATH = "/workspace?revision=16e8e371-607f-4f90-a677-37d87dc70b2a";
const RESTORE_PATH = `/purchase/restore?returnTo=${encodeURIComponent(REVISION_PATH)}`;
const PRICING_PATH = `/pricing?returnTo=${encodeURIComponent(REVISION_PATH)}`;
const SESSION_ID = "cs_test_revision_return";
const CONFIRMED_PATH = `/purchase/confirmed?session_id=${SESSION_ID}&tier=30d&returnTo=${encodeURIComponent(REVISION_PATH)}`;
let harnessScript = "";
let harnessStyles = "";

async function buildCheckoutHarness() {
  const mocks: Record<string, string> = {
    "next/link": `import React from "react";
      export default function Link({href, children, ...props}) { return <a href={href} {...props}>{children}</a>; }`,
    "next/navigation": `import {useMemo} from "react";
      export function useSearchParams() { return useMemo(() => new URLSearchParams(window.location.search), []); }
      export function useRouter() { return {push: (href) => window.location.assign(href)}; }`,
    "@/components/providers/AuthProvider": `const user = JSON.parse(sessionStorage.getItem("checkout-harness-user") || "null");
      const refreshUser = async () => {
        sessionStorage.setItem("checkout-harness-refreshes", String(Number(sessionStorage.getItem("checkout-harness-refreshes") || 0) + 1));
        if (sessionStorage.getItem("checkout-harness-defer-refresh")) {
          await new Promise((resolve) => { window.completeCheckoutAccountRefresh = resolve; });
        }
      };
      export function useOptionalAuthUser() { return useAuth()?.user ?? null; }
      export function useAuth() { return {user, isLoading: false, refreshUser}; }`,
    "@/lib/analytics": `export const Analytics = new Proxy({}, {get: () => () => {}});`,
    "@/lib/supabase/browserClient": `export function createSupabaseBrowserClient() { throw new Error("Unexpected real account operation"); }`,
  };
  const result = await build({
    absWorkingDir: WEB_ROOT,
    stdin: {
      contents: `import React from "react";
        import {createRoot} from "react-dom/client";
        import {Toaster} from "sonner";
        import AuthClient from "@/components/auth/AuthClient";
        import PricingPageClient from "@/components/marketing/PricingPageClient";
        import PurchaseConfirmedClient from "@/components/purchase/PurchaseConfirmedClient";
        import PurchaseRestoreClient from "@/components/purchase/PurchaseRestoreClient";
        import { cadenceEnabled } from "@/lib/launch/flags";
        if (cadenceEnabled) document.documentElement.dataset.identity = "cadence";
        const params = new URLSearchParams(window.location.search);
        const component = window.location.pathname === "/pricing"
          ? <PricingPageClient returnTo={params.get("returnTo")} paymentCancelled={params.get("payment") === "cancelled"} />
          : window.location.pathname === "/purchase/confirmed"
            ? <PurchaseConfirmedClient />
            : window.location.pathname === "/auth"
              ? <AuthClient />
              : <PurchaseRestoreClient />;
        createRoot(document.getElementById("root")).render(<>{component}<Toaster /></>);`,
      loader: "tsx", resolveDir: WEB_ROOT, sourcefile: "checkout-revision-return-harness.tsx",
    },
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    outdir: "/tmp/riyp-checkout-revision-return-bundle",
    define: {
      "process.env.NODE_ENV": JSON.stringify("test"),
      "process.env": JSON.stringify({
        NEXT_PUBLIC_ENABLE_CADENCE: process.env.NEXT_PUBLIC_ENABLE_CADENCE,
        NEXT_PUBLIC_ENABLE_BILLING_UNLOCK: "true",
      }),
    },
    plugins: [{
      name: "checkout-browser-boundaries",
      setup(plugin: HarnessPlugin) {
        plugin.onResolve({ filter: /^(next\/|@\/)/ }, ({ path: modulePath }) => (
          modulePath in mocks ? { path: modulePath, namespace: "checkout-test-mock" } : undefined
        ));
        plugin.onLoad({ filter: /.*/, namespace: "checkout-test-mock" }, ({ path: modulePath }) => ({
          contents: mocks[modulePath], loader: "tsx", resolveDir: WEB_ROOT,
        }));
      },
    }],
  });
  harnessScript = result.outputFiles.find((file: { path: string }) => file.path.endsWith(".js")).text;
  harnessStyles = result.outputFiles.find((file: { path: string }) => file.path.endsWith(".css"))?.text || "";
}

async function installCheckoutHarness(page: Page) {
  // The pricing, confirmation, restoration, sign-in, payment polling hook, and action
  // links are the production components. Only Next, auth providers, analytics, and HTTP
  // are mocked; component styles are emitted and included with the harness.
  // This suite needs no app server, app build, account, or purchase.
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== ORIGIN) {
      await route.abort("blockedbyclient");
      throw new Error(`Unexpected external request in checkout harness: ${url.origin}${url.pathname}`);
    }
    if (["/pricing", "/purchase/confirmed", "/purchase/restore", "/auth"].includes(url.pathname)) {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html><head><meta charset="utf-8">
        <title>Checkout revision return — browser contract</title><style>${harnessStyles}
          body { font: 16px system-ui; margin: 24px; } #root { max-width: 1050px; margin: auto; }
          button, input { padding: 8px; margin: 4px; } button { cursor: pointer; }
          svg { width: 20px; height: 20px; } a { display: inline-block; margin: 4px; }
        </style></head><body><main id="root"></main><script src="/checkout-return-harness.js"></script></body></html>` });
    }
    if (url.pathname === "/checkout-return-harness.js") return route.fulfill({ contentType: "text/javascript", body: harnessScript });
    if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
    await route.abort("blockedbyclient");
    throw new Error(`Unmocked checkout harness request: ${url.pathname}`);
  });
}

async function setUser(page: Page, membership: "free" | "credit" | "monthly", postingReads = false) {
  await page.addInitScript((value) => {
    sessionStorage.setItem("checkout-harness-user", JSON.stringify({ id: "user_checkout_return", email: "checkout@example.test", ...value }));
  }, { membership, postingReads, freeUsesLeft: 0 });
}

async function confirmPayment(page: Page, ok = true, reportsLeft = 5) {
  await page.route("**/api/billing/confirm", (route) => {
    expect(route.request().postDataJSON()).toEqual({ sessionId: SESSION_ID });
    return route.fulfill({
      status: ok ? 200 : 400,
      json: ok
        ? { ok: true, state: "unlocked", message: "Your purchase is confirmed.", pass: { id: "pass_return", tier: "30d", active: reportsLeft > 0, uses_remaining: reportsLeft, expires_at: "2099-10-04T00:00:00.000Z" } }
        : { ok: false, state: "not_paid", message: "This checkout could not be confirmed." },
    });
  });
}

test.describe("saved-report checkout return", () => {
  let runtimeErrors: string[] = [];
  test.beforeAll(buildCheckoutHarness);
  test.beforeEach(async ({ page }) => {
    runtimeErrors = [];
    page.on("pageerror", (error) => runtimeErrors.push(error.message));
    await installCheckoutHarness(page);
  });
  test.afterEach(() => {
    expect(runtimeErrors, "Production purchase components must not throw browser runtime errors").toEqual([]);
  });

  test("cancelled pricing retains the comparison in its purchase and recovery actions", async ({ page }) => {
    let checkoutBody: Record<string, unknown> | undefined;
    await page.route("**/api/checkout", (route) => {
      checkoutBody = route.request().postDataJSON();
      return route.fulfill({ status: 503, json: { ok: false, message: "Checkout test stopped before purchase." } });
    });
    await page.goto(`${ORIGIN}${PRICING_PATH}&payment=cancelled`);
    // Check the rendered offer so a missing harness flag can’t silently exercise the other layout.
    const review = process.env.NEXT_PUBLIC_ENABLE_CADENCE === "true" ? "Full resume review" : "First report";
    await expect(page.getByRole("heading", { name: review, exact: true })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Checkout canceled." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to my comparison", exact: true })).toHaveAttribute("href", REVISION_PATH);
    await expect(page.getByRole("link", { name: "Restore access", exact: true })).toHaveAttribute("href", RESTORE_PATH);
    await page.getByTestId("pricing-hero-paid-action").click();
    await expect.poll(() => checkoutBody).toMatchObject({ tier: "30d", source: "pricing", returnTo: REVISION_PATH });
    expect(checkoutBody?.idempotencyKey).toEqual(expect.any(String));
    expect(Object.keys(checkoutBody || {}).sort()).toEqual(["idempotencyKey", "returnTo", "source", "tier"]);
  });

  test("a paid signed-in confirmation returns to the saved comparison after refreshing access", async ({ page }) => {
    await setUser(page, "credit");
    await confirmPayment(page);
    await page.goto(`${ORIGIN}${CONFIRMED_PATH}`);
    await expect(page.getByRole("link", { name: "Compare my revision", exact: true })).toHaveAttribute("href", REVISION_PATH);
    // Access is already active, so recovery is not offered.
    await expect(page.getByRole("link", { name: "Restore access", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("checkout-harness-refreshes"))).toBe("1");
    await expect(page.getByText("Your purchase is confirmed.", { exact: true })).toBeVisible();
    await expect(page.getByText("You can run a report on this account. Check Billing to see purchases linked to your sign-in email.", { exact: true })).toBeVisible();
  });

  test("confirmed payment waits for the account refresh before claiming access is ready", async ({ page }) => {
    await setUser(page, "credit");
    await page.addInitScript(() => sessionStorage.setItem("checkout-harness-defer-refresh", "1"));
    await confirmPayment(page);
    await page.goto(`${ORIGIN}${CONFIRMED_PATH}`);
    await expect(page.getByText("Your purchase is confirmed. We’re checking your account balance.", { exact: true })).toBeVisible();
    await expect(page.getByText("Checking your account", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Checking access…", exact: true })).toBeDisabled();
    await expect(page.getByText("Your pass is ready.", { exact: true })).toHaveCount(0);
    await expect(page.getByText(/You can run a report on this account/)).toHaveCount(0);
    await page.evaluate(() => (window as any).completeCheckoutAccountRefresh());
    await expect(page.getByText("Your purchase is confirmed.", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Compare my revision", exact: true })).toHaveAttribute("href", REVISION_PATH);
  });

  test("a signed-out confirmation carries the comparison through sign-in with an existing code", async ({ page }) => {
    await confirmPayment(page);
    await page.goto(`${ORIGIN}${CONFIRMED_PATH}`);
    const signIn = page.getByRole("link", { name: "Sign in to use your pass", exact: true });
    await expect(signIn).toBeVisible();
    const signInUrl = new URL((await signIn.getAttribute("href"))!, ORIGIN);
    expect(signInUrl.pathname).toBe("/auth");
    expect(signInUrl.searchParams.get("next")).toBe(REVISION_PATH);
    expect(signInUrl.searchParams.get("from")).toBe("paywall");
    await expect(page.getByRole("link", { name: "Compare my revision", exact: true })).toHaveCount(0);
    await expect(page.getByText("Your purchase is confirmed.", { exact: true })).toBeVisible();
    await expect(page.getByText("Sign in with the email you used at checkout. Your pass is tied to that address.", { exact: true })).toBeVisible();
    await expect(page.getByText("Your pass is ready.", { exact: true })).toHaveCount(0);
    await expect(page.getByText(/You can run a report on this account/)).toHaveCount(0);

    const attempts: unknown[] = [];
    let sends = 0;
    await page.route("**/api/auth/send-code", (route) => {
      sends += 1;
      return route.fulfill({ json: { ok: true } });
    });
    await page.route("**/api/auth/verify-code", (route) => {
      attempts.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, user: { firstName: "Candidate" } } });
    });
    await page.route(`${ORIGIN}${REVISION_PATH}`, (route) => route.fulfill({ contentType: "text/html", body: "<title>Comparison</title>" }));
    await signIn.press("Enter");
    await expect(page).toHaveURL(signInUrl.href);
    const email = page.getByLabel("Email address", { exact: true });
    const useCode = page.getByRole("button", { name: "I already have a code", exact: true });
    const code = page.getByLabel("Sign-in code", { exact: true });
    await expect(email).toBeFocused();
    await page.keyboard.type("incomplete@");
    await useCode.press("Enter");
    await expect(page.getByRole("alert")).toBeFocused();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    await expect(email).toHaveAccessibleDescription(/That email address doesn’t look right/);
    await expect(code).toHaveCount(0);
    await email.fill("Checkout@Example.test");
    await useCode.press("Enter");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Enter your sign-in code", exact: true })).toBeVisible();
    await expect(code).toBeFocused();
    await expect(code).toHaveAccessibleDescription(/Use the 8-digit code you received at checkout@example\.test/);
    await page.keyboard.type("33334444");
    await expect(page).toHaveURL(`${ORIGIN}${REVISION_PATH}`);
    expect(attempts).toEqual([{ email: "checkout@example.test", code: "33334444" }]);
    expect(sends).toBe(0);
  });

  test("confirmation without paid account access preserves context while requesting verification", async ({ page }) => {
    await setUser(page, "free");
    await confirmPayment(page);
    await page.goto(`${ORIGIN}${CONFIRMED_PATH}`);
    await expect(page.getByRole("link", { name: "Check for my pass", exact: true })).toHaveAttribute("href", RESTORE_PATH);
    await expect(page.getByRole("link", { name: "Restore access", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Compare my revision", exact: true })).toHaveCount(0);
    await expect(page.getByText("Your purchase is confirmed.", { exact: true })).toBeVisible();
    await expect(page.getByText("Check for your pass with the email you used at checkout. You don’t need to buy it again.", { exact: true })).toBeVisible();
    await expect(page.getByText("Your pass is ready.", { exact: true })).toHaveCount(0);
    await expect(page.getByText(/You can run a report on this account/)).toHaveCount(0);
  });

  for (const membership of ["free", "monthly"] as const) {
    test("a spent receipt points to Billing with " + membership + " account access", async ({ page }) => {
      await setUser(page, membership, true);
      await confirmPayment(page, true, 0);
      await page.goto(ORIGIN + CONFIRMED_PATH);
      const section = page.locator('[data-visual-anchor="purchase-confirmed"]');
      await expect(section.getByRole("heading", { name: "Your purchase is confirmed." })).toBeVisible();
      await expect(section).toContainText("This pass has no reports left.");
      await expect(section).toContainText("It still covers job comparisons");
      await expect(section.getByRole("link", { name: "Billing settings" })).toHaveAttribute("href", "/settings/billing");
      await expect(section.getByRole("link", { name: "Back to my comparison" })).toHaveAttribute("href", REVISION_PATH);
      await expect(section.locator('a[href*="/purchase/restore"]')).toHaveCount(0);
      await expect(section).not.toContainText(/pass is ready|isn’t showing|five more reports|check for my pass/i);
    });
  }

  test("an unrelated monthly plan permits a comparison without claiming this pass is on the account", async ({ page }) => {
    await setUser(page, "monthly", true);
    await confirmPayment(page);
    await page.goto(ORIGIN + CONFIRMED_PATH);
    const section = page.locator('[data-visual-anchor="purchase-confirmed"]');
    await expect(section.getByRole("link", { name: "Compare my revision" })).toHaveAttribute("href", REVISION_PATH);
    await expect(section.getByRole("link", { name: "Billing settings" })).toHaveAttribute("href", "/settings/billing");
    await expect(section).toContainText("You can run a report on this account.");
    await expect(section).not.toContainText(/pass is ready|pass is active|five more reports/i);
    await expect(section.locator('a[href*="/purchase/restore"]')).toHaveCount(0);
  });

  test("a failed confirmation keeps its pricing and recovery continuations", async ({ page }) => {
    await confirmPayment(page, false);
    await page.goto(`${ORIGIN}${CONFIRMED_PATH}`);
    await expect(page.getByRole("link", { name: "Back to pricing", exact: true })).toHaveAttribute("href", PRICING_PATH);
    await expect(page.getByRole("link", { name: "Restore access", exact: true })).toHaveAttribute("href", RESTORE_PATH);
    await expect(page.getByRole("link", { name: "Compare my revision", exact: true })).toHaveCount(0);
  });

  test("restore sign-in and back links keep the saved comparison", async ({ page }) => {
    await page.goto(`${ORIGIN}${RESTORE_PATH}`);
    const signIn = page.getByRole("link", { name: "Sign in", exact: true });
    await expect(signIn).toBeVisible();
    const signInUrl = new URL((await signIn.getAttribute("href"))!, ORIGIN);
    expect(signInUrl.pathname).toBe("/auth");
    expect(signInUrl.searchParams.get("next")).toBe(RESTORE_PATH);
    expect(signInUrl.searchParams.get("from")).toBe("paywall");
    await expect(page.getByRole("link", { name: "Back to my comparison", exact: true })).toHaveAttribute("href", REVISION_PATH);
  });

  test("restoring signed-in access leaves the saved comparison available", async ({ page }) => {
    await setUser(page, "free");
    await page.route("**/api/billing/restore", (route) => route.fulfill({ json: { ok: true, restored: 1, message: "Purchase access restored." } }));
    await page.goto(`${ORIGIN}${RESTORE_PATH}`);
    const feedback = page.getByRole("button", { name: "Restore access", exact: true }).locator("[data-feedback-state]");
    await expect(feedback.locator(":scope > span:visible"), "Only the current action label is visible; sizing copies retain their component CSS").toHaveCount(1);
    await page.getByRole("button", { name: "Restore access", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Purchase access restored." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to my comparison", exact: true })).toHaveAttribute("href", REVISION_PATH);
  });

  test("untrusted return destinations fall back across pricing, confirmation, and restore", async ({ page }) => {
    const foreignReturnTo = encodeURIComponent(`https://example.org${REVISION_PATH}`);
    let checkoutBody: Record<string, unknown> | undefined;
    await page.route("**/api/checkout", (route) => {
      checkoutBody = route.request().postDataJSON();
      return route.fulfill({ status: 503, json: { ok: false, message: "Checkout test stopped before purchase." } });
    });
    await page.goto(`${ORIGIN}/pricing?returnTo=${foreignReturnTo}`);
    await expect(page.getByRole("link", { name: "Back to my comparison", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Restore access", exact: true })).toHaveAttribute("href", "/purchase/restore");
    await page.getByTestId("pricing-hero-paid-action").click();
    await expect.poll(() => checkoutBody).toBeTruthy();
    expect(checkoutBody).not.toHaveProperty("returnTo");

    await confirmPayment(page);
    await page.goto(`${ORIGIN}/purchase/confirmed?session_id=${SESSION_ID}&returnTo=${foreignReturnTo}`);
    await expect(page.getByRole("link", { name: "Sign in to use your pass", exact: true })).toHaveAttribute("href", "/auth?next=%2Fworkspace&from=paywall");
    await expect(page.getByRole("link", { name: "Restore access", exact: true })).toHaveAttribute("href", "/purchase/restore");

    await page.goto(`${ORIGIN}/purchase/restore?returnTo=${foreignReturnTo}`);
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/auth?from=paywall&next=/purchase/restore");
    await expect(page.getByRole("link", { name: "Back to workspace", exact: true })).toHaveAttribute("href", "/workspace");
    await expect(page.locator('a[href*="example.org"]')).toHaveCount(0);
  });
});
