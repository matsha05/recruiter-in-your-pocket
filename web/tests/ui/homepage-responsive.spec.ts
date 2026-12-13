import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";

const widths = [320, 390, 640, 768, 960, 1024, 1280, 1440];
if (cadenceEnabled) widths.push(820, 821, 1100, 1101);

for (const width of widths) {
  test(`homepage copy and controls stay inside the viewport at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("landing-primary-cta")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);

    // overflow-x:clip can hide an oversized child without increasing scrollWidth.
    // Measure the actual copy and controls rather than the body alone. The pile of
    // sheets is left out; its own width is checked in mobile-landing.spec.ts.
    const hero = page.locator("section[aria-labelledby='hero-title']");
    await expect(hero.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("#how-it-works")).toBeVisible();

    const clipped = await page.locator([
      "header :is(a, button, .site-wordmark):visible",
      "section[aria-labelledby='hero-title'] h1",
      "section[aria-labelledby='hero-title'] :is(p, a):not([data-testid='landing-pile'] *)",
      "[data-testid='landing-read'] :is(h2, p, a):visible",
      "#how-it-works :is(h2, p, a):visible",
      ...(cadenceEnabled ? [
        "#review :is(h2, li, button, mark):visible",
        "#how-it-works :is([role=tablist], h3, h4, blockquote):visible",
        "#about :is(h2, blockquote, button):visible",
        "#pricing :is(h2, h3, a, summary):visible",
      ] : []),
    ].join(", ")).evaluateAll((elements) => {
      const viewportWidth = document.documentElement.clientWidth;
      return elements.flatMap((element) => {
        const bounds = element.getBoundingClientRect();
        if (bounds.left >= -1 && bounds.right <= viewportWidth + 1) return [];
        return [{ text: element.textContent?.trim().slice(0, 80), left: bounds.left, right: bounds.right, viewportWidth }];
      });
    });
    expect(clipped).toEqual([]);

    const header = page.getByRole("banner");
    const brand = await header.getByRole("link", { name: "Recruiter in Your Pocket home" }).boundingBox();
    const nav = await header.getByRole("navigation", { name: "Main navigation" }).boundingBox();
    expect(nav!.x - (brand!.x + brand!.width)).toBeGreaterThanOrEqual(8);
    if (cadenceEnabled) {
      await expect(page.getByTestId("landing-primary-cta")).toHaveAccessibleName(width <= 820 ? "Free report" : "Get your free report");
      const resume = (await page.locator("#review article").boundingBox())!;
      const note = (await page.locator("#review [aria-live]").boundingBox())!;
      if (width <= 820) expect(note.y).toBeGreaterThan(resume.y + resume.height);
      else expect(note.x).toBeGreaterThan(resume.x + resume.width);
    }

    const menu = page.getByRole("button", { name: "Open navigation", exact: true });
    if (cadenceEnabled ? width <= 1100 : width < 1280) {
      await expect(menu).toBeVisible();
      await menu.click();
      const navigation = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
      await expect(navigation).toBeVisible();
      await navigation.getByRole("link", { name: "How it works", exact: true }).click();
      await expect(navigation).toBeHidden();
      await expect(page).toHaveURL(/\/#how-it-works$/);
    } else {
      await expect(menu).toBeHidden();
      const howItWorks = header.getByRole("link", { name: "How it works", exact: true });
      await expect(howItWorks).toBeVisible();
      const lineCount = await howItWorks.evaluate((link) => {
        const range = document.createRange();
        range.selectNodeContents(link);
        return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
      });
      expect(lineCount).toBe(1);
    }
  });
}
