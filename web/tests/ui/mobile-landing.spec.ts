import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { JORDAN_EXAMPLE } from "../../lib/marketing/jordan-example";

for (const width of [320, 390, 430, 768]) {
  const phone = width < 768;
  const height = phone ? 844 : 1024;
  test.describe(`mobile landing at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });

    test("the headline, example and main action fit the opening screen", async ({ page }) => {
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
      await page.evaluate(() => document.fonts.ready);
      const example = cadenceEnabled ? page.getByRole("article", { name: "Fictional resume excerpt" }) : page.getByTestId("landing-pile");
      const title = page.getByRole("heading", { level: 1 });
      const action = page.getByTestId("landing-primary-cta");
      const sheet = (await example.boundingBox())!;
      const heading = (await title.boundingBox())!;
      expect(sheet.x).toBeGreaterThanOrEqual(0);
      expect(sheet.x + sheet.width).toBeLessThanOrEqual(width);
      if (cadenceEnabled) {
        await expect(action).toBeInViewport({ ratio: 1 });
        expect(sheet.y).toBeGreaterThan(heading.y + heading.height);
        const note = page.locator("#review [aria-live]");
        expect((await note.boundingBox())!.y).toBeGreaterThan(sheet.y + sheet.height);
        await expect(note).toBeInViewport({ ratio: 1 });
        if (width >= 390) await expect(page.locator("#edit")).toBeInViewport({ ratio: 1 });
      } else {
        expect(heading.y).toBeGreaterThan(sheet.y + sheet.height);
        if (phone) {
          const button = (await action.boundingBox())!;
          expect(button.y).toBeGreaterThan(heading.y + heading.height);
          expect(button.y + button.height).toBeLessThanOrEqual(height);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (phone) {
        await action.tap();
        await expect(page).toHaveURL(/\/workspace(?:[/?#]|$)/);
      }
    });
  });
}

test("phone visitors can read the sample and recruiter feedback without opening anything", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  if (cadenceEnabled) {
    const opening = page.locator("#review");
    await expect(opening.getByRole("listitem")).toHaveCount(3);
    await expect(opening.getByRole("listitem").nth(1)).toContainText("32 B2B SaaS accounts with $2.4M");
    await expect(opening.getByRole("heading", { name: /already written your opening line/ })).toBeVisible();
    const panel = page.getByRole("tabpanel", { name: "Mid-career" });
    await panel.scrollIntoViewIfNeeded();
    await expect(panel.locator("blockquote")).toHaveText(JORDAN_EXAMPLE.line);
    await expect(panel.locator("mark")).toHaveText("Introduced");
    await expect(panel.getByRole("heading", { level: 4 })).toHaveText(JORDAN_EXAMPLE.asks[0].question);
    await expect(page.locator("#price-title")).toHaveText("Your first report is free.");
  } else {
    const read = page.getByTestId("landing-read");
    await read.scrollIntoViewIfNeeded();
    await expect(read.getByRole("heading", { level: 2 })).toContainText("a recruiter has finished reading your resume.");
    const clipping = page.locator("#how-it-works figure").first();
    await clipping.scrollIntoViewIfNeeded();
    await expect(clipping).toContainText(JORDAN_EXAMPLE.line);
    await expect(clipping.getByText(JORDAN_EXAMPLE.note, { exact: false })).toBeVisible();
    await expect(page.locator("#main-content").getByRole("button", { expanded: false })).toHaveCount(0);
  }
});
