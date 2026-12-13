import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { SAMPLE_PREVIEWS } from "../../lib/reports/sample-previews";
import { samplePath } from "../../lib/reports/sample-reports";
import jordan from "../../public/sample-report.json";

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
  test.describe("the opening edit on a scrolled phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      test(`the free action yields to a longer sample’s advice before its link appears (${reducedMotion})`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 600 });
        await page.emulateMedia({ reducedMotion });
        await page.goto("/");
        await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
        await page.evaluate(() => document.fonts.ready);
        await page.locator("#how-it-works").evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
        await page.getByRole("tab", { name: "Senior" }).tap();

        const sample = page.getByRole("tabpanel", { name: "Senior" });
        const advice = sample.locator("[data-sample-advice]");
        const open = sample.getByRole("link", { name: "Open Wei’s report" });
        const rail = page.getByTestId("mobile-report-cta");
        // Start before the advice, then read far enough to see it without its link.
        const belowFold = (el: Element) => window.scrollBy({ top: el.getBoundingClientRect().top - innerHeight - 12, behavior: "instant" });
        await advice.evaluate(belowFold);
        await expect(rail).toBeVisible();
        await open.evaluate(belowFold);
        await expect(advice).toBeInViewport({ ratio: 0.5 });
        await expect(open).not.toBeInViewport();
        await expect(rail).toBeHidden();
      });

      test(`edit and undo reveal only clipped bullets (${reducedMotion})`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion });
        await page.goto("/");
        const review = page.locator("#review");
        await expect(review.locator("#edit")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const first = review.locator('ul[aria-hidden="false"] > li').first();

        for (const offset of [0, 516]) {
          for (const [button, focus] of [["#edit", "#see"], ["#undo", "#edit"]]) {
            await page.evaluate(top => window.scrollTo({ top, behavior: "instant" }), offset);
            await expect(review.locator(button)).toBeInViewport({ ratio: 1 });
            if (offset) await expect(first).not.toBeInViewport();
            // A stale viewport offset sends the dollar amount outside the list
            // for the first frame, even though it lands correctly at the end.
            await review.evaluate(el => {
              el.removeAttribute("data-first-frame");
              el.removeAttribute("data-first-visibility");
              el.addEventListener("click", () => requestAnimationFrame(() => {
                const list = el.querySelector('ul[aria-hidden="false"]')!;
                const mark = list.querySelector("mark")!;
                const box = mark.getBoundingClientRect();
                const bounds = list.getBoundingClientRect();
                const inside = box.top >= bounds.top && box.bottom <= bounds.bottom;
                // The amount can have correct bounds and still be hidden for a frame in WebKit.
                el.setAttribute("data-first-visibility", getComputedStyle(mark).visibility);
                el.setAttribute("data-first-frame", inside ? (mark.getAnimations().length ? "moving" : "still") : "outside");
              }), { once: true });
            });
            await review.locator(button).tap();
            await expect(review.locator(focus)).toBeFocused();
            await expect(review).toHaveAttribute("data-first-frame", reducedMotion === "reduce" ? "still" : "moving");
            await expect(review).toHaveAttribute("data-first-visibility", "visible");
            await expect.poll(() => review.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
            await expect(first).toBeInViewport({ ratio: 1 });
            await expect(review.locator(focus)).toBeInViewport({ ratio: 1 });
            if (offset === 0) expect(await page.evaluate(() => scrollY)).toBe(0);
            else await expect.poll(() => first.evaluate(el => Math.abs(el.getBoundingClientRect().top - 16))).toBeLessThan(1);
          }
        }
      });
    }
  });

  test("a rapid double-click stays on the edit and the note still points to the amount", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const review = page.locator("#review");
    const sheet = review.getByRole("article");
    const edit = review.getByRole("button", { name: "See the edit" });
    await expect(edit).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const before = (await sheet.boundingBox())!;
    const portfolio = (await review.getByRole("listitem").nth(1).innerText()).replace(/\s+/gu, " ");
    await edit.dblclick();
    const link = review.getByRole("link", { name: "Open Jordan’s report" });
    await expect(link).toBeFocused();
    await expect(link).toHaveAttribute("href", "/sample-report");
    await expect(link).toHaveAccessibleDescription(/32\s+B2B SaaS accounts with \$2\.4M/);
    await expect(review.getByRole("listitem").first()).toHaveText(portfolio);
    expect(jordan.cards[0].example).toBe("Customer Success Manager | " + portfolio);
    await expect(review.getByRole("listitem")).toHaveCount(2);
    await expect(review.getByRole("heading", { name: "Here’s what I’d ask next." })).toBeVisible();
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
