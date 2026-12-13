import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { installSignedInSession } from "./signed-in-session";
import sample from "../../public/sample-report.json";

if (cadenceEnabled) {
  for (const width of [390, 1440]) {
    test(`Continue editing lands on the notes after saved data arrives at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      await installSignedInSession(page, { freeUsesLeft: 0 });
      const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
      await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
        ok: true, report: { ...sample, report_id: id }, lineAnswers: {}, jdPreview: null, targetRole: sample.fit.roles[0],
      } }));
      await page.goto(`/reports/${id}#section-fixes`, { waitUntil: "domcontentloaded" });
      const title = page.locator("#fixes-title");
      await expect(title).toBeFocused({ timeout: 15_000 });
      await expect(title).toBeInViewport();
      await expect(page.locator('button[data-section="section-fixes"]')).toHaveAttribute("aria-current", "location");
      await page.keyboard.press("Tab");
      const field = page.locator("#section-fixes").getByTestId("copy-suggestion").first();
      await expect(field).toBeFocused();
      await expect(field).toBeInViewport();
    });

    test(`Next note follows keyboard focus and leaves a tapped question readable at ${width}px`, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/sample-report");
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
      await page.getByTestId("first-note").getByRole("link", { name: "What I’d ask next" }).press("Enter");
      const current = page.locator("#section-card-3");
      const next = current.getByRole("link", { name: "Next note" });
      const destination = page.locator("#section-card-4");
      const field = destination.getByTestId("worklist-blank");
      await expect(current.getByRole("heading")).toBeFocused();
      await expect(current.getByTestId("worklist-blank")).toHaveCount(0);
      await current.getByTestId("worklist-add").press("Enter");
      await expect(current.getByTestId("worklist-blank")).toBeFocused();
      await current.getByTestId("worklist-blank").fill("accounts with declining usage");
      // By default macOS WebKit uses Option+Tab to include buttons and links.
      const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
      await page.keyboard.press(tab);
      await expect(current.getByTestId("worklist-copy")).toBeFocused();
      await page.keyboard.press(tab);
      await expect(current.getByTestId("worklist-use")).toBeFocused();
      await page.keyboard.press(tab);
      await expect(next).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/#section-card-4$/);
      await expect(destination.getByTestId("worklist-add")).toBeFocused();
      await destination.getByTestId("worklist-add").press("Enter");
      await expect(field).toBeFocused();
      await expect(field).toBeInViewport({ ratio: 1 });
      await expect(field).toHaveCSS("outline-style", "solid");

      await destination.getByRole("button", { name: "I don't know yet" }).press("Enter");
      const revisit = destination.getByRole("button", { name: "Add an answer" });
      await expect(revisit).toBeFocused();
      await next.press("Enter");
      await expect(revisit).toBeFocused();
      await revisit.press("Enter");
      await expect(field).toBeFocused();

      await next.click();
      await expect(destination.getByRole("heading")).toBeInViewport();
      // Wait through the frame used for keyboard activation before ruling out a focus transfer.
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
      await expect(field).not.toBeFocused();
    });
  }

  test("trimming an overlong answer updates the description without repeating the live warning", async ({ page }) => {
    await page.goto("/sample-report");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    const card = page.locator("#section-card-3");
    await card.getByTestId("worklist-add").click();
    const field = card.getByTestId("worklist-blank");
    const warning = card.getByRole("status").filter({ hasText: "Shorten it" });
    await field.fill("a".repeat(304));
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(/304 characters.*300/);
    await expect(warning).toHaveText("Shorten it to 300 so it fits.");
    for (const length of [303, 302, 301]) {
      await field.press("Backspace");
      await expect(field).toHaveAccessibleDescription(new RegExp(length + " characters.*300"));
      await expect(warning).toHaveText("Shorten it to 300 so it fits.");
    }
    await field.press("Backspace");
    await expect(field).not.toHaveAttribute("aria-invalid", "true");
    await expect(warning).toHaveCount(0);
  });

  test("wording guidance distinguishes a sentence from the character limit", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/sample-report");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    const card = page.locator("#section-card-3");
    await card.getByTestId("worklist-add").click();
    await card.getByTestId("worklist-blank").fill("They stopped logging in.");
    const wording = card.getByTestId("worklist-wording");
    await expect(wording).toHaveAccessibleDescription(/Work your answer into the line below, or try a short phrase in the first box\./);
    await expect(wording).not.toHaveAttribute("aria-invalid", "true");
    const warning = card.getByRole("status").filter({ hasText: "Shorten the line" });
    await wording.fill("a".repeat(604));
    await expect(wording).toHaveAttribute("aria-invalid", "true");
    for (const length of [604, 603, 602, 601]) {
      await expect(wording).toHaveAccessibleDescription(new RegExp("600 characters.*" + length + " now"));
      await expect(warning).toHaveText("Shorten the line to 600 characters.");
      await wording.press("Backspace");
    }
    await expect(wording).not.toHaveAttribute("aria-invalid", "true");
    await expect(warning).toHaveCount(0);

    const multiple = page.locator("#section-card-2");
    await multiple.getByTestId("worklist-add").click();
    await multiple.getByTestId("worklist-blank").first().fill("I scheduled renewal reviews.");
    await multiple.getByTestId("worklist-blank").last().fill("renewals completed on time");
    await expect(multiple.getByTestId("worklist-wording")).toHaveAccessibleDescription(/Work your answers into the line below, or try short phrases in the boxes above\./);
  });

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
      await expect(evidence).toHaveText(sample.cards[0].example);
      await expect(evidence.locator("mark")).toHaveText("$2.4M");
      await expect(opening.getByRole("heading")).toHaveText("Why I’d change the original");
      await expect(opening).toContainText(sample.cards[0].cannot_tell);
      await expect(opening.getByTestId("copy-suggestion")).toHaveAccessibleName("Copy suggestion");
      await expect(page.getByTestId("worklist-blank")).toHaveCount(0);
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
      await opening.getByRole("link", { name: "What I’d ask next" }).press("Enter");
      await expect(line.getByRole("heading")).toHaveText(sample.cards[2].question);
      await expect(line.getByRole("heading")).toBeFocused();
      await line.getByTestId("worklist-add").press("Enter");
      await expect(field).toBeFocused();
      await expect(field).toBeInViewport();
      const answer = "accounts with declining usage";
      await field.fill(answer);
      const edited = sample.cards[2].example.replace("[renewal risks identified]", answer);
      await expect(line.locator("blockquote")).toHaveText(edited);
      await expect(line.locator("blockquote mark")).toHaveText(answer);
      await expect(line).toContainText("Does your draft answer this?");
      await expect(page.getByTestId("finished-line")).toHaveCount(0);
      const why = line.locator("summary").filter({ hasText: "Why we asked" });
      const reason = line.getByText(sample.cards[2].cannot_tell, { exact: true });
      await expect(reason).toBeHidden();
      await why.press("Enter");
      await expect(reason).toBeVisible();
      await why.press("Enter");
      await expect(reason).toBeHidden();
      const before = await field.evaluate(node => node.getBoundingClientRect().top + scrollY);
      await line.getByRole("button", { name: "Original", exact: true }).click();
      await expect(line.locator("blockquote mark")).toHaveText("renewal-risk reviews");
      expect(Math.abs(await field.evaluate(node => node.getBoundingClientRect().top + scrollY) - before)).toBeLessThan(1);
      await expect(line.locator("blockquote")).toHaveText(sample.cards[2].line);
      await line.getByRole("button", { name: "Draft", exact: true }).click();
      await line.getByTestId("worklist-use").click();
      await expect(line.getByRole("button", { name: "Your edit", exact: true })).toHaveAttribute("aria-pressed", "true");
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
