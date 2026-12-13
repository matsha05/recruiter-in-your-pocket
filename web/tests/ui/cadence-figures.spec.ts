import { expect, test, type Locator, type Page } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";

async function articleFigure(page: Page, slug: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/research/${slug}`, { waitUntil: "domcontentloaded" });
  await page.locator("html[data-app-hydrated=true]").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page.locator("figure").first();
}

async function checkLayout(page: Page, figure: Locator) {
  for (const width of [320, 390, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    const measured = await figure.evaluate(node => ({
      overflow: Math.max(node.scrollWidth - node.clientWidth, document.documentElement.scrollWidth - innerWidth),
      targets: Array.from(node.querySelectorAll("button"), button => button.getBoundingClientRect().height),
    }));
    expect(measured.overflow, String(width)).toBeLessThanOrEqual(1);
    for (const height of measured.targets) expect(height).toBeGreaterThanOrEqual(44);
  }
}

test("the gap comparison stops at twelve months and keeps the inconclusive result", async ({ page }) => {
  const figure = await articleFigure(page, "gaps-and-pivots");
  await expect(figure).toContainText("7–12 months");
  await expect(figure).toContainText("statistically inconclusive");
  await expect(figure).not.toContainText(/stopped helping|7\+ mo/);
  if (!cadenceEnabled) return;
  const table = figure.getByRole("table");
  const rates = ["14.67%", "5.83%", "16.11%", "8.33%", "12.22%", "4.17%", "1.94%", "0.56%"];
  await expect(table.locator("td")).toHaveText(rates);
  await expect(figure.locator("b")).toHaveText(rates);
  const labels = await figure.locator("b").evaluateAll(nodes => nodes.map(el => {
    const box = el.getBoundingClientRect();
    return { width: box.width, height: box.height, line: parseFloat(getComputedStyle(el).lineHeight) };
  }));
  for (const { width, height, line } of labels) {
    expect(width).toBeGreaterThan(24);
    expect(height).toBeLessThanOrEqual(Math.ceil(line));
  }
  await checkLayout(page, figure);
  await page.emulateMedia({ forcedColors: "active" });
  await expect(table.getByText("0.56%")).toBeVisible();
  await page.emulateMedia({ media: "print", forcedColors: "none" });
  await expect(table.getByText("1.94%")).toBeVisible();
});

if (cadenceEnabled) {
  test("referral grids compare different populations and keep source precision in the table", async ({ page }) => {
    const figure = await articleFigure(page, "referral-advantage");
    await checkLayout(page, figure);
    const groups = figure.locator("dl > div");
    await expect(groups.locator("dt")).toHaveText(["Applications", "Hires"]);
    const counts = async (applied: number, hired: number) => {
      for (const [index, count] of [applied, hired].entries()) {
        await expect(groups.nth(index)).toContainText(`${count}%`);
        await expect(groups.nth(index).locator("dd span")).toHaveCount(100);
        await expect(groups.nth(index).locator("[data-source]")).toHaveCount(count);
      }
    };
    await counts(6, 29);
    await expect(figure.getByRole("status")).toContainText("Of everyone this firm hired");
    const stages = figure.getByRole("button", { name: "See all four stages" });
    await stages.press("Enter");
    await expect(stages).toHaveAttribute("aria-expanded", "true");
    await expect(figure.locator("td")).toHaveText(["6.1%", "21%", "27%", "29.1%"]);
    const boards = figure.getByRole("button", { name: "Job boards" });
    await boards.press("Space");
    await expect(boards).toHaveAttribute("aria-pressed", "true");
    await counts(60, 24);
    // Cross the narrow container breakpoint. WebKit can keep the old gap when sizing square tracks.
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 844 });
      const edges = await groups.locator("dd[aria-hidden]").evaluateAll(grids => grids.map(grid => {
        const bounds = grid.getBoundingClientRect();
        const last = grid.lastElementChild!.getBoundingClientRect();
        return Math.max(Math.abs(last.right - bounds.right), Math.abs(last.bottom - bounds.bottom));
      }));
      expect(edges).toHaveLength(2);
      for (const edge of edges) expect(edge, String(width)).toBeLessThanOrEqual(1);
    }
    await expect(figure.getByRole("table")).toHaveCount(0);
    await expect(figure).not.toContainText("Interviewed");
    await figure.getByRole("button", { name: "Referrals" }).press("Enter");
    await stages.press("Space");
    await expect(figure.getByRole("table")).toHaveCount(0);
    await page.emulateMedia({ media: "print" });
    await expect(figure.getByRole("table")).toBeVisible();
    await expect(stages).toBeHidden();
  });

  test("STAR connects each selected phrase to its own note and prints the selected part", async ({ page }) => {
    const figure = await articleFigure(page, "star-method");
    await expect(figure).toContainText("Fictional example");
    await expect(figure.locator("mark")).toHaveText("the team now uses for repeat issues");
    await checkLayout(page, figure);
    for (const width of [1024, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [part, phrase] of Object.entries({
        Situation: "Customer Support Specialist", Task: "Handled billing escalations",
        Action: "wrote the troubleshooting guide", Result: "the team now uses for repeat issues",
      })) {
        const choice = figure.getByRole("button", { name: part });
        await choice.press("Enter");
        await expect(choice).toHaveAttribute("aria-pressed", "true");
        await expect(figure.locator("mark")).toHaveText(phrase);
        await expect(figure.locator("[aria-live=polite]")).toContainText(phrase);
        await expect.poll(() => figure.evaluate(el => {
          const dot = el.querySelector("[data-connector] circle")!.getBoundingClientRect();
          const words = el.querySelector("mark")!.getClientRects();
          const match = words[innerWidth <= 820 ? words.length - 1 : 0];
          return Math.abs(dot.y + dot.height / 2 - match.y - match.height / 2);
        })).toBeLessThan(1);
      }
    }
    await page.emulateMedia({ media: "print" });
    await expect(figure.getByRole("button")).toHaveCount(0);
    await expect(figure.locator("figcaption")).toHaveText(/Result · “the team now uses/, { useInnerText: true });
    await expect(figure.locator("figcaption")).not.toHaveText(/Select a part/, { useInnerText: true });
  });
}
