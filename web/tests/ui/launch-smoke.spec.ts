import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";

test.describe("launch smoke", () => {
  test("health and public status endpoints report a coherent launch-safe snapshot", async ({ request }) => {
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);

    const status = await request.get("/api/status");
    expect(status.status()).toBe(200);

    const payload = await status.json();
    expect(Array.isArray(payload.services)).toBe(true);
    expect(Array.isArray(payload.incidents)).toBe(true);

    const hasLimitedService = payload.services.some(
      (service: { status: string }) => service.status === "limited"
    );
    const expectedOk = !hasLimitedService && payload.incidents.length === 0;

    expect(payload.ok).toBe(expectedOk);
    expect(payload.summary.status).toBe(expectedOk ? "configured" : "limited");
  });

  test("launch dashboard renders gate and rollback sections", async ({ page }) => {
    await page.goto("/launch", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-visual-anchor='launch-page']", { timeout: 30_000 });

    await expect(page.getByRole("heading", { name: /go or no-go, with receipts/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /rollback controls/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /vendor and privacy review/i })).toBeVisible();
  });

  test("public status page renders readiness checks", async ({ page }) => {
    await page.goto("/status", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-visual-anchor='legal-status']", { timeout: 30_000 });

    await expect(page.getByRole("heading", { name: "Configuration checks", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Checks by feature", exact: true })).toBeVisible();
    // The Nov 3 copy cut removed the status page's "Support and trust" block; support lives on /help.
    await expect(page.getByRole("heading", { name: "What needs attention", exact: true })).toBeVisible();
  });

  test("critical launch routes render", async ({ page }) => {
    const routes = [
      ["/", "[data-visual-anchor='landing-home']"],
      ["/pricing", "[data-visual-anchor='pricing-page']"],
      ["/auth", "[data-visual-anchor='auth-page']"],
      ["/privacy", "[data-visual-anchor='legal-privacy']"],
      ["/terms", "[data-visual-anchor='legal-terms']"],
      ["/help", "[data-visual-anchor='legal-help']"],
      ["/workspace", "[data-visual-anchor='workspace-resume-empty']"],
    ] as const;

    for (const [route, selector] of routes) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(selector, { timeout: 30_000 });
    }
  });

  test("public typography uses the branded font stack", async ({ page }) => {
    await page.goto("/research", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);

    const typography = await page.evaluate(() => {
      const body = getComputedStyle(document.body).fontFamily;
      const heading = getComputedStyle(document.querySelector("h1")!).fontFamily;
      const loaded = Array.from(document.fonts).filter(font => font.status === "loaded").map(font => font.family);
      return { body, heading, loaded };
    });

    const bodyFont = cadenceEnabled ? "Hanken Grotesk" : "Schibsted Grotesk";
    const headingFont = cadenceEnabled ? "Source Serif 4" : "Schibsted Grotesk";
    expect(typography.body).toContain(bodyFont);
    expect(typography.heading).toContain(headingFont);
    for (const family of [bodyFont, headingFont]) {
      expect(typography.loaded.some(loaded => loaded.includes(family)), family).toBe(true);
    }
    expect(typography.body).not.toMatch(/Times New Roman|Times/i);
    expect(typography.heading).not.toMatch(/Times New Roman|Times/i);
  });

  test("private beta surfaces stay out of the public launch", async ({ page, request }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Extension", exact: true })).toHaveCount(0);

    await page.goto("/pricing", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /lifetime/i })).toHaveCount(0);

    const extension = await request.get("/extension", { maxRedirects: 0 });
    expect(extension.status()).toBe(308);
    expect(extension.headers().location).toBe("/workspace");

    const jobs = await request.get("/jobs");
    expect(jobs.status()).toBe(404);
  });
});
