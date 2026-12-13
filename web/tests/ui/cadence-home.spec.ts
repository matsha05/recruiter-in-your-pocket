import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { SAMPLE_PREVIEWS } from "../../lib/reports/sample-previews";
import { samplePath } from "../../lib/reports/sample-reports";

test.describe("server-rendered opening", () => {
  test.use({ javaScriptEnabled: false });

  test("the sample report stays reachable before JavaScript loads", async ({ page }) => {
    await page.goto("/");
    const link = cadenceEnabled
      ? page.locator("#review").getByRole("link", { name: "Read sample report" })
      : page.getByRole("link", { name: "See Jordan’s report", exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/sample-report");
    if (cadenceEnabled) await expect(page.locator("#edit")).toHaveCount(0);
  });
});

if (cadenceEnabled) {
  test("a rapid double-click stays on the edit and the note still points to the amount", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const review = page.locator("#review");
    const sheet = review.getByRole("article");
    const edit = review.getByRole("button", { name: "See the edit" });
    await expect(edit).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = (await sheet.boundingBox())!;
    await edit.dblclick();
    const link = review.getByRole("link", { name: "Open Jordan’s report" });
    await expect(link).toBeFocused();
    await expect(link).toHaveAttribute("href", "/sample-report");
    await expect(link).toHaveAccessibleDescription(/32\s+B2B SaaS accounts worth \$2\.4M/);
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review.getByRole("heading", { name: "One line does the work of two." })).toBeVisible();
    await expect.poll(() => review.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
    expect(await sheet.boundingBox()).toEqual(before);
    const mark = (await sheet.locator("mark:visible").boundingBox())!;
    const dot = (await review.locator("[data-connector] circle").boundingBox())!;
    expect(Math.abs(mark.y + mark.height / 2 - dot.y - dot.height / 2)).toBeLessThan(1);
    await expect(page).toHaveURL("/");
  });

  test("keyboard selection and the opening edit survive a round trip to a full sample", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    await page.getByRole("button", { name: "See the edit" }).press("Enter");
    await expect(page.locator("#review")).toHaveAttribute("data-edited", "true");
    const tabs = page.getByRole("tablist", { name: "Sample resumes" });
    await expect(tabs.getByRole("tab")).toHaveCount(5);
    await tabs.getByRole("tab", { selected: true }).focus();
    // Check the wrap in both directions, then walk all five examples.
    for (const [key, index] of [["ArrowLeft", 4], ["ArrowRight", 0], ["ArrowRight", 1], ["ArrowRight", 2], ["ArrowRight", 3]] as const) {
      const sample = SAMPLE_PREVIEWS[index];
      await page.keyboard.press(key);
      const selected = tabs.getByRole("tab", { selected: true });
      await expect(selected).toHaveAccessibleName(sample.tab);
      await expect(selected).toBeFocused();
      await expect(selected).toBeInViewport();
      const panel = page.getByRole("tabpanel", { name: sample.tab });
      await expect(panel).toContainText(sample.name);
      await expect(panel.locator("mark")).toHaveText(sample.cue);
      await expect(panel.getByRole("img")).toHaveAccessibleName(`Score ${sample.score} out of 99, ${sample.band}`);
      await expect(panel.getByRole("link", { name: `Open ${sample.person}’s report` })).toHaveAttribute("href", samplePath(sample));
    }
    const laura = page.getByRole("tabpanel", { name: "After a gap" });
    await laura.getByRole("link", { name: "Open Laura’s report" }).press("Enter");
    await expect(page).toHaveURL("/sample-report/career-break");
    await expect(page.getByTestId("worklist-report")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL("/");
    await expect(tabs.getByRole("tab", { selected: true })).toHaveAccessibleName("After a gap");
    // A visited preview should show the final score immediately, without counting up again.
    expect(await laura.getByRole("img").textContent()).toBe("67");
    await expect(page.locator("#review")).toHaveAttribute("data-edited", "true");
    await expect(page.locator("#review").getByRole("link", { name: "Open Jordan’s report" })).toBeVisible();
  });
}
