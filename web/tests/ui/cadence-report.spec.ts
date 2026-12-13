import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import sample from "../../public/sample-report.json";

if (cadenceEnabled) {
  for (const width of [390, 1024, 1440]) {
    test(`the note stays with the right line through an edit at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const writes: string[] = [];
      page.on("request", request => {
        if (request.url().includes("/answers")) writes.push(request.method());
      });
      await page.goto("/sample-report");
      const opening = page.getByTestId("first-note");
      const evidence = opening.locator("blockquote");
      await expect(evidence).toHaveText(sample.cards[2].line);
      await expect(evidence.locator("mark")).toHaveText("renewal-risk reviews");
      await expect(opening.getByRole("heading")).toHaveText(sample.cards[2].question);
      await expect(opening).toContainText(sample.cards[2].cannot_tell);
      await page.evaluate(() => document.fonts.ready);
      await expect.poll(() => opening.evaluate(node => {
        const dot = node.querySelector("[data-connector] circle")!.getBoundingClientRect();
        const fragments = node.querySelector("mark")!.getClientRects();
        const phrase = fragments[window.innerWidth === 390 ? fragments.length - 1 : 0];
        return Math.abs(dot.y + dot.height / 2 - phrase.y - phrase.height / 2);
      })).toBeLessThan(1);

      const score = page.getByTestId("worklist-score");
      await expect(score).toHaveText(String(sample.score));
      const details = page.getByRole("button", { name: "Score details" });
      await details.press("Enter");
      await expect(details).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator("#score-details li")).toHaveCount(5);
      await expect(page.locator("#score-details [aria-current]")).toHaveText(await page.getByTestId("score-band").innerText());
      await details.press("Space");

      const line = page.getByTestId("worklist-card").nth(2);
      const field = line.getByTestId("worklist-blank");
      await opening.getByRole("link", { name: "Edit this line" }).press("Enter");
      await expect(field).toBeFocused();
      await expect(field).toBeInViewport();
      const answer = "accounts with declining usage";
      await field.fill(answer);
      const edited = sample.cards[2].example.replace("[renewal risks identified]", answer);
      await expect(line.locator("blockquote")).toHaveText(edited);
      await expect(line.locator("blockquote mark")).toHaveText(answer);
      const before = await field.evaluate(node => node.getBoundingClientRect().top + scrollY);
      await line.getByRole("button", { name: "Original", exact: true }).click();
      await expect(line.locator("blockquote mark")).toHaveText("renewal-risk reviews");
      expect(Math.abs(await field.evaluate(node => node.getBoundingClientRect().top + scrollY) - before)).toBeLessThan(1);
      await expect(line.locator("blockquote")).toHaveText(sample.cards[2].line);
      await line.getByRole("button", { name: "Your edit", exact: true }).click();
      await expect(line.locator("blockquote")).toHaveText(edited);
      await expect(field).toHaveValue(answer);
      await expect(page.getByTestId("finished-line")).toContainText(edited);
      await expect(score).toHaveText(String(sample.score));

      await field.fill("");
      await expect(line.getByTestId("worklist-copy")).toHaveCount(0);
      await expect(line.locator("blockquote")).toHaveText(sample.cards[2].line);
      await line.getByRole("button", { name: "I don't know yet" }).click();
      await expect(line.getByTestId("worklist-left")).toBeVisible();
      await expect(page.getByTestId("finished-line")).toHaveCount(0);
      const revisit = line.getByRole("button", { name: "Add an answer" });
      await expect(revisit).toBeFocused();
      await revisit.press("Enter");
      await expect(field).toBeFocused();
      await expect(field).toHaveValue("");
      expect(writes).toEqual([]);
    });
  }
}
