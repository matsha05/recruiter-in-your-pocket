import { expect, test } from "@playwright/test";
import { categories, pillar, pillars } from "../../components/research/ResearchHubData";
import { cadenceEnabled } from "../../lib/launch/flags";

const read = pillar("read").articles[0];
const topics = [pillar("read"), ...pillars.filter(topic => topic.id !== "read")];

if (cadenceEnabled) {
  test.describe("Cadence research hub", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test.beforeEach(async ({ page }) => {
      await page.goto("/research", { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
      await page.evaluate(() => document.fonts.ready);
    });

    test("the selected dot leaves a visible gap and never shifts the label", async ({ page }) => {
      const item = page.getByRole("radio", { name: "Education" });
      const marker = () => item.evaluate(input => {
        const text = input.nextElementSibling!;
        const style = getComputedStyle(text, "::before");
        const width = parseFloat(style.width);
        const inset = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        return { width, dot: width - 2 * inset, x: text.getBoundingClientRect().x, fill: style.backgroundColor };
      });
      const empty = await marker();
      await item.check();
      const selected = await marker();
      expect(selected.width).toBe(empty.width);
      expect(selected.x).toBe(empty.x);
      expect(selected.fill).not.toBe(empty.fill);
      expect(selected.dot).toBeGreaterThanOrEqual(8);
      expect(selected.dot).toBeLessThan(selected.width - 2);
    });

    test("First look compares six sections and links to the original study in context", async ({ page, browserName }) => {
      // macOS WebKit uses Option+Tab to include radios and links in keyboard navigation.
      const nextControl = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
      const panel = page.getByRole("tabpanel", { name: "First look" });
      const figure = panel.getByRole("figure", { name: read.question });
      const section = figure.getByRole("radio", { name: "Experience" });
      const finding = figure.getByRole("status");
      const evidence = figure.getByRole("link", { name: "Read the evidence" });
      await expect(figure.getByRole("radio")).toHaveCount(6);
      await expect(section).toBeChecked();
      await expect(finding).toContainText("more likely to move the resume forward");
      await expect(figure).toContainText(read.evidence!.cite);
      await expect(figure).toContainText("A simulated screen in one US state");
      const heights = await figure.getByRole("radio").evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().height));
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);

      await page.getByRole("tab", { name: "First look" }).focus();
      await page.keyboard.press("Tab");
      await expect(panel).toBeFocused();
      await page.keyboard.press(nextControl);
      await expect(section).toBeFocused();
      for (const [name, result] of [["Education", "lesser extent"], ["Introduction", "no comparable result"]]) {
        await page.keyboard.press("ArrowLeft");
        const selected = figure.getByRole("radio", { name });
        await expect(selected).toBeChecked();
        await expect(selected).toBeFocused();
        await expect(figure.locator("label:focus-within")).toHaveCSS("outline-style", "solid");
        await expect(finding).toContainText(result);
      }
      await page.keyboard.press(nextControl);
      await expect(evidence).toBeFocused();
      await expect(evidence).toHaveAttribute("href", read.href);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(read.href);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(read.question);
      await expect(page.locator("#pina-2023")).toContainText("simulated screen");
      await expect(page.locator('#pina-2023 a[href="https://doi.org/10.3390/make5030038"]')).toBeAttached();
    });

    test("the topic tabs keep focus and open genuine questions and guides", async ({ page }) => {
      const tabs = page.getByRole("tablist", { name: "Research topics" }).getByRole("tab");
      const panel = page.getByRole("tabpanel");
      await expect(tabs).toHaveCount(topics.length);
      await tabs.first().focus();
      for (const [index, topic] of topics.entries()) {
        if (index) await page.keyboard.press("ArrowRight");
        await expect(tabs.nth(index)).toBeFocused();
        await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
        await expect(panel.getByRole("heading", { level: 2 })).toHaveText(topic.articles[0].question);
        await expect(panel.locator('a[data-button]')).toHaveAttribute("href", topic.articles[0].href);
        const evidence = topic.articles[0].evidence;
        if (evidence) await expect(panel).toContainText(evidence.cite);
      }
      await page.keyboard.press("ArrowRight");
      await expect(tabs.first()).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("tab", { name: "ATS" })).toBeFocused();
      await page.keyboard.press("Home");
      await expect(tabs.first()).toBeFocused();
    });

    test("local search matches study titles and keywords, then restores the topic and full index", async ({ page }) => {
      const search = page.getByRole("searchbox", { name: "Search research" });
      const index = page.locator("#research-index");
      const allQuestions = categories.filter(topic => topic.kind !== "method").flatMap(topic => topic.articles);
      const story = page.getByRole("tab", { name: "Story" });
      await story.click();
      await search.fill("Pina 2023");
      await expect(index.getByRole("heading", { level: 2 })).toHaveText("1 question");
      await expect(index.getByRole("link", { name: read.question })).toHaveAttribute("href", read.href);
      await search.fill("éye tracking");
      await expect(index.getByRole("link", { name: read.question })).toBeVisible();
      await search.fill("6 seconds");
      await expect(index.locator("li a")).toHaveText([read.question]);
      await search.fill("2023 seconds");
      await expect(index.locator("li a")).toHaveCount(0);
      await search.fill("how to ask for a referral");
      await expect(index.locator("li a")).toHaveAttribute("href", "/research/asking-for-a-referral");
      await search.fill("zz-no-matching-research");
      await expect(index.getByRole("heading", { level: 2 })).toHaveText("No matching questions");
      await expect(page).toHaveURL("/research");
      await search.press("Escape");
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await search.press("Escape");
      await expect(story).toBeFocused();
      await expect(story).toHaveAttribute("aria-selected", "true");
      expect(await index.locator("li a").evaluateAll(nodes => nodes.map(node => node.getAttribute("href"))))
        .toEqual(allQuestions.map(article => article.href));
    });

    test("compact and wide layouts keep the evidence legible and print every section", async ({ page }) => {
      for (const width of [320, 390, 820, 821, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const radio = page.getByRole("radio", { name: "Introduction" });
        await radio.check();
        const result = page.getByRole("tabpanel").getByRole("status");
        await expect(result).toContainText("Introduction");
        const choices = page.getByRole("radiogroup", { name: "Select a resume section" });
        await expect(choices.locator("svg")).toHaveCount(0);
        const selected = choices.locator("label:has(:checked)");
        await expect(selected).toHaveCSS("background-color", "rgb(229, 236, 230)");
        const group = (await choices.boundingBox())!;
        const answer = (await result.boundingBox())!;
        expect(answer.y - group.y - group.height, String(width)).toBeGreaterThanOrEqual(-1);
        expect(answer.y - group.y - group.height, String(width)).toBeLessThan(40);
        expect(answer.x, String(width)).toBeGreaterThanOrEqual(group.x);
        expect(answer.x + answer.width, String(width)).toBeLessThanOrEqual(group.x + group.width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBeLessThanOrEqual(1);
      }
      await page.emulateMedia({ media: "print" });
      await expect(page.getByRole("radio")).toHaveCount(0);
      await expect(page.locator("figure dt:visible")).toHaveCount(6);
      await expect(page.locator("figure figcaption")).toContainText(read.evidence!.cite);
    });
  });
}
