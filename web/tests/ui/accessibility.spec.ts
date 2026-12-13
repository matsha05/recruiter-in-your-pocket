import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function waitForAppHydration(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
}

// Entrance fades blend text with the page mid-animation, and people read the settled color, so scan after
// finite animations end. Looping indicators (loading pulses) never end and are skipped.
async function waitForSettledAnimations(page: Page) {
  await expect.poll(() => page.evaluate(() => document.getAnimations()
    .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().iterations !== Infinity)
    .map((animation) => {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      const name = "animationName" in animation ? String(animation.animationName) : animation.constructor.name;
      return `${name} on ${target instanceof Element ? `${target.tagName.toLowerCase()}.${String(target.className).split(" ")[0]}` : "unknown"}`;
    })), { message: "animations still running before the axe scan", timeout: 10_000 }).toEqual([]);
}

const routes = [
  "/",
  "/pricing",
  "/sample-report",
  "/workspace",
  "/auth",
  "/settings/account",
  "/settings/billing",
  "/privacy",
  "/terms",
  "/methodology",
  "/research",
  "/guides",
  "/help",
  "/purchase/restore",
];

test.describe("a11y baseline", () => {
  for (const route of routes) {
    test(`axe has no serious violations on ${route}`, async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.clear();
        sessionStorage.clear();
      });

      await page.goto(route, { waitUntil: "domcontentloaded" });
      await waitForAppHydration(page);
      await waitForSettledAnimations(page);

      const results = await new AxeBuilder({ page }).analyze();
      const blockingViolations = results.violations.filter((violation) =>
        violation.impact === "critical" || violation.impact === "serious"
      );

      expect(blockingViolations, JSON.stringify(blockingViolations, null, 2)).toEqual([]);
    });
  }
});

// Phones get their own labels and layouts, so the pages people decide on are scanned at the narrowest
// width too. A desktop-only scan missed a Label in Name failure on the report's tabs in Nov 2026.
const phoneRoutes = ["/", "/pricing", "/sample-report", "/workspace", "/methodology"];

test.describe("a11y baseline at 320px", () => {
  for (const route of phoneRoutes) {
    test(`axe has no serious violations on ${route} at 320px`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      await page.addInitScript(() => {
        localStorage.clear();
        sessionStorage.clear();
      });

      await page.goto(route, { waitUntil: "domcontentloaded" });
      await waitForAppHydration(page);
      await waitForSettledAnimations(page);

      const results = await new AxeBuilder({ page }).analyze();
      const blockingViolations = results.violations.filter((violation) =>
        violation.impact === "critical" || violation.impact === "serious"
      );

      expect(blockingViolations, JSON.stringify(blockingViolations, null, 2)).toEqual([]);
    });
  }

  // On phones the report's section tabs slide in only after the opening read, and axe skips hidden
  // elements, so the scan above never sees them. Their short labels must stay part of their names (WCAG 2.5.3).
  test("report section tabs pass axe at 320px once they slide in", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/sample-report", { waitUntil: "domcontentloaded" });
    await waitForAppHydration(page);
    await page.evaluate(() => {
      const section = document.getElementById("section-fixes")!;
      window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY, behavior: "instant" });
    });
    const sections = page.getByRole("navigation", { name: "Resume report sections" });
    await expect(sections).toBeVisible();
    // The section links already have their own navigation landmark in both layouts.
    await expect(page.getByRole("complementary").filter({ has: sections })).toHaveCount(0);
    await waitForSettledAnimations(page);

    const results = await new AxeBuilder({ page }).analyze();
    const blockingViolations = results.violations.filter((violation) =>
      violation.impact === "critical" || violation.impact === "serious"
    );

    expect(blockingViolations, JSON.stringify(blockingViolations, null, 2)).toEqual([]);
  });
});

test("active navigation exposes the current page across site, app, mobile, and legal shells", async ({ page }) => {
  await page.goto("/pricing", { waitUntil: "domcontentloaded" });
  await waitForAppHydration(page);
  const siteHeader = page.locator("header.site-header");
  await expect(siteHeader.getByRole("link", { name: "Pricing", exact: true })).toHaveAttribute("aria-current", "page");

  await page.setViewportSize({ width: 390, height: 844 });
  await siteHeader.getByRole("button", { name: "Open navigation" }).click();
  const siteMobileNav = page.getByRole("navigation", { name: "Mobile navigation" });
  await expect(siteMobileNav.getByRole("link", { name: "Pricing", exact: true })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await waitForAppHydration(page);
  const appHeader = page.locator("header.app-shell-header");
  await expect(appHeader.getByRole("link", { name: "New report", exact: true })).toHaveAttribute("aria-current", "page");

  await page.goto("/privacy", { waitUntil: "domcontentloaded" });
  await waitForAppHydration(page);
  const legalNav = page.getByRole("navigation", { name: "Trust and legal pages" });
  await expect(legalNav.getByRole("link", { name: "Privacy", exact: true })).toHaveAttribute("aria-current", "page");
});

function contrastRatio(foreground: string, background: string) {
  function luminance(color: string) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (!rgb) throw new Error(`Expected opaque sRGB, received ${color}`);
    const [r, g, b] = rgb.slice(1).map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function surfaceBehind(element: Element) {
  let node: Element | null = element;
  while (node) {
    const background = getComputedStyle(node).backgroundColor;
    if (background !== "rgba(0, 0, 0, 0)") return background;
    node = node.parentElement;
  }
  throw new Error("No opaque surface found");
}

test("sign-in input keeps its visible default boundary and exposes its error state", async ({ page }) => {
  const authRequests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/auth/send-code")) {
      authRequests.push(request.url());
    }
  });

  await page.goto("/auth", { waitUntil: "domcontentloaded" });
  await waitForAppHydration(page);

  const emailInput = page.getByRole("textbox", { name: "Email address" });
  await expect(emailInput).toBeFocused();

  // Resolve the active identity's HSL channels in the browser, then check the actual
  // boundary against both adjacent surfaces. A matching token alone can still be too faint.
  const colors = await emailInput.evaluate((input) => {
    const swatch = document.createElement("span");
    input.after(swatch);
    const color = (token: string) => {
      swatch.style.color = `hsl(var(--${token}))`;
      return getComputedStyle(swatch).color;
    };
    const palette = {
      focus: color("brand"), rest: color("control-line"), error: color("destructive"),
      field: color("card"), invalid: color("destructive-surface"),
    };
    swatch.remove();
    return palette;
  });
  expect(new Set([colors.rest, colors.focus, colors.error]).size).toBe(3);
  const surface = await emailInput.locator("..").evaluate(surfaceBehind);
  async function expectBoundary(border: string, fill: string) {
    await expect(emailInput).toHaveCSS("border-color", border);
    await expect(emailInput).toHaveCSS("background-color", fill);
    await expect(emailInput).not.toHaveCSS("border-top-width", "0px");
    expect(contrastRatio(border, surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(border, fill)).toBeGreaterThanOrEqual(3);
  }
  await expectBoundary(colors.focus, colors.field);
  await expect.poll(() => emailInput.evaluate((input) => getComputedStyle(input).boxShadow)).toContain(colors.focus);
  await page.keyboard.press("Tab");
  await expectBoundary(colors.rest, colors.field);

  const error = page.locator("#auth-error");
  async function expectError(message: string) {
    await page.getByRole("button", { name: "Send sign-in code" }).click();
    await expect(error).toHaveText(message);
    await expect(emailInput).toHaveAttribute("aria-invalid", "true");
    await expect(emailInput).toHaveAttribute("aria-describedby", "auth-error");
    await expectBoundary(colors.error, colors.invalid);
    await expect(error).toHaveCSS("color", colors.error);
    expect(contrastRatio(colors.error, await error.evaluate(surfaceBehind))).toBeGreaterThanOrEqual(4.5);
  }
  await expectError("Enter your email address.");
  await emailInput.fill("not-an-email");
  await expectError("That email address doesn’t look right. Check it and try again.");
  expect(authRequests).toEqual([]);
});

test("production-protected internal routes render a stable not-found page", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const response = await page.goto("/internal/system-lab", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(404);
  await waitForAppHydration(page);

  await expect(page.getByRole("heading", { name: "We can’t find that page." })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("open mobile workspace navigation exposes the current page and has no serious axe violations", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await waitForAppHydration(page);
  await page.getByRole("button", { name: "Open navigation", exact: true }).click();

  const mobileSheet = page.getByRole("dialog");
  await expect(mobileSheet.getByRole("link", { name: "New report", exact: true })).toHaveAttribute("aria-current", "page");
  await waitForSettledAnimations(page);

  const results = await new AxeBuilder({ page }).analyze();
  const blockingViolations = results.violations.filter((violation) =>
    violation.impact === "critical" || violation.impact === "serious"
  );
  expect(blockingViolations, JSON.stringify(blockingViolations, null, 2)).toEqual([]);
});

test("keyboard resume upload announces success and moves focus to the file action", async ({ page }) => {
  await page.route("**/api/parse-resume", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        text: "Senior product manager who led onboarding improvements across product, sales, and support. Ran the weekly launch review, wrote the onboarding playbook, and trained new account managers on the customer handoff.",
      }),
    });
  });

  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await waitForAppHydration(page);
  const chooseFile = page.getByRole("button", { name: "Choose a file" });
  await chooseFile.focus();

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: "candidate-resume.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4 test resume"),
  });

  const readyStatus = page.getByRole("status").filter({ hasText: "Ready to review" });
  await expect(readyStatus).toContainText("candidate-resume.pdf");
  const removeFile = page.getByRole("button", { name: "Remove candidate-resume.pdf" });
  await expect(removeFile).toBeFocused();
});
