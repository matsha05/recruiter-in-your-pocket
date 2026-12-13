import { expect, test } from "@playwright/test";
import sampleReport from "../../public/sample-report.json";
import { scoreBandFor, worklistBandFor } from "../../lib/reports/score-band";

for (const width of [320, 390]) {
  test.describe(`resume experience at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, contextOptions: { reducedMotion: "reduce" } });

    test("file selection and the next step fit together, and paste/job inputs keep their behavior", async ({ page }) => {
      // Verify the known allowance. An unavailable lookup has its own case below.
      await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1, free_uses_remaining: 1 } }));
      await page.goto("/workspace", { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      // Complete the fresh visitor's privacy choice before this resume journey.
      await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
      await expect(page.getByTestId("privacy-panel")).toBeHidden();

      const chooseFile = page.getByRole("button", { name: "Choose a file", exact: true });
      const run = page.getByTestId("workspace-run-report");
      const chooseBounds = await chooseFile.boundingBox();
      expect(chooseBounds!.height).toBeGreaterThanOrEqual(44);
      const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
      if (cadence) {
        await expect(chooseFile).toBeInViewport({ ratio: 1 });
        const paste = page.getByTestId("workspace-paste-mode");
        await expect(paste).toBeInViewport({ ratio: 1 });
        expect((await paste.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await expect(page.getByTestId("workspace-role-toggle")).toBeInViewport({ ratio: 1 });
        await expect(page.getByTestId("workspace-sample-link")).toHaveAttribute("href", "/sample-report");
        await expect(run).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      } else {
        const runBounds = await run.boundingBox();
        expect(runBounds!.y + runBounds!.height).toBeLessThanOrEqual(844);
        await expect(run).toBeDisabled();
      }

      // Exercise the real chooser without selecting or transmitting a file.
      const chooserPromise = page.waitForEvent("filechooser");
      await chooseFile.click();
      await (await chooserPromise).setFiles([]);

      await page.getByTestId("workspace-paste-mode").click();
      const resume = page.getByTestId("workspace-resume-text");
      await expect(resume).toBeFocused();
      await expect(run).toBeDisabled();
      if (cadence) await expect(page.getByTestId("workspace-sample-link")).toHaveCount(0);
      const draft = "Alex Morgan\nExperience\n" + "Led onboarding and documented the launch process. ".repeat(35);
      await resume.fill(draft);
      await expect(run).toBeEnabled();
      await expect(run).toContainText("Get your free report");

      const jobToggle = page.getByTestId("workspace-role-toggle");
      await jobToggle.click();
      const job = page.getByRole("textbox", { name: "Job posting", exact: true });
      await expect(job).toBeVisible();
      await job.fill("Program Manager: coordinate launches and improve onboarding.");
      await jobToggle.click();
      await expect(job).toBeHidden();
      await jobToggle.click();
      await expect(job).toHaveValue("Program Manager: coordinate launches and improve onboarding.");
      await expect(resume).toHaveValue(draft);
    });

    test("a failed allowance lookup never promises a free report or loses pasted words", async ({ page }) => {
      await page.route("**/api/free-status", route => route.fulfill({ status: 503, json: { ok: false } }));
      const status = page.waitForResponse("**/api/free-status");
      await page.goto("/workspace", { waitUntil: "domcontentloaded" });
      await status;
      await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
      await page.getByTestId("workspace-paste-mode").click();
      const resume = page.getByTestId("workspace-resume-text");
      const draft = "Supported onboarding and documented the process for hiring managers. ".repeat(5);
      await resume.fill(draft);
      await expect(page.getByTestId("workspace-run-report")).toHaveAccessibleName("Get my report");
      await expect(resume).toHaveValue(draft);
    });

    test("a fragment can't start a report, and an upload shows what was read before the run", async ({ page }) => {
      const parsed = ["Alex Morgan", "Experience", "Led onboarding and documented the launch process for three regional teams.",
        "Ran the weekly launch review with product and support, and kept the checklist current.",
        "Trained new account managers on the customer handoff."].join("\n");
      await page.route("**/api/parse-resume", (route) => route.fulfill({ json: { ok: true, text: parsed } }));
      await page.goto("/workspace", { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
      await page.getByRole("button", { name: "Decline analytics", exact: true }).click();

      const run = page.getByTestId("workspace-run-report");
      await page.getByTestId("workspace-paste-mode").click();
      const resume = page.getByTestId("workspace-resume-text");
      await resume.fill("Alex Morgan\nProgram Manager\nLed launches.");
      await expect(run).toBeDisabled();
      await expect(run).toHaveAccessibleName("Add more of your resume to begin");
      await expect(page.getByTestId("workspace-resume-too-short")).toContainText("We need at least 200");
      await expect(resume).toHaveAttribute("aria-describedby", "workspace-resume-length");
      await resume.fill(parsed);
      await expect(run).toBeEnabled();
      await expect(page.getByTestId("workspace-resume-too-short")).toHaveCount(0);

      await page.getByTestId("workspace-upload-mode").click();
      await page.getByLabel("Upload resume file (PDF or DOCX)", { exact: true }).setInputFiles({ name: "alex-morgan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 mocked") });
      const preview = page.getByTestId("workspace-read-preview");
      await expect(preview).toContainText("What we read");
      await expect(preview).toContainText(`${parsed.split(/\s+/).length} words`);
      // What came out of the file, before a report is spent: this text has a heading and nothing else we look for.
      await expect(page.getByTestId("workspace-read-summary")).toContainText("We didn’t find 5 items. Check the ones you included.");
      await preview.locator("summary").click();
      const findings = page.getByTestId("workspace-read-findings");
      await expect(findings).toContainText("Choose “Fix the text” below to correct what we read. Your original file stays the same.");
      await expect(findings.locator("li[data-state='found']")).toHaveText(["An Experience section"]);
      await expect(findings.locator("li[data-state='missing']")).toHaveCount(5);
      await expect(findings).toContainText("No email address");
      await expect(preview.getByLabel("Text we read from your file")).toContainText("Ran the weekly launch review");
      const privacy = page.getByTestId("workspace-privacy-line");
      if (await page.locator("html").getAttribute("data-identity") === "cadence") {
        await expect(privacy).toContainText("We don’t keep the original or opt your data into model training.");
        await expect(privacy).toContainText("including quoted lines, in this browser for up to 24 hours");
      } else {
        await expect(privacy).toContainText("We don’t store the resume or opt it into model training.");
      }
      await expect(page.getByTestId("workspace-privacy-line").getByRole("link", { name: "How we handle your data" })).toHaveAttribute("href", "/privacy");

      await page.getByTestId("workspace-edit-read-text").click();
      await expect(resume).toHaveValue(parsed);
    });

    test("advice appears early and section jumps stay below the compact navigation", async ({ page }) => {
      // Measure the free action only after a real allowance has been established.
      // Pending and unavailable balances are covered in sample-eligibility.
      await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1, free_uses_remaining: 1 } }));
      await page.goto("/sample-report", { waitUntil: "domcontentloaded" });
      await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
      await expect(page.getByTestId("privacy-panel")).toBeHidden();

      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
      const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
      const opening = page.getByRole("heading", { level: 1 });
      const nav = page.getByRole("navigation", { name: "Resume report sections" });
      const band = cadence ? worklistBandFor(sampleReport.score) : scoreBandFor(sampleReport.score);
      await expect(page.getByTestId("score-band")).toContainText(band.name);
      await expect(page.getByTestId("score-band")).not.toContainText("/100");
      await expect(page.getByTestId("worklist-score")).toBeInViewport({ ratio: 1 });
      await expect(opening).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("worklist-report")).not.toContainText("Critical Miss");

      if (cadence) {
        const article = await page.getByTestId("report-header-row").evaluate((head) => {
          const rect = head.closest("article")!.getBoundingClientRect();
          return { width: rect.width, left: rect.left, right: rect.right };
        });
        expect(Math.abs(article.width - width * 0.895)).toBeLessThan(1);
        expect(Math.abs(article.left - (width - article.right))).toBeLessThan(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

        const start = page.locator("header #report-controls").getByRole("button", { name: "Free report", exact: true });
        await expect(start).toBeInViewport({ ratio: 1 });
        await expect(nav).toBeInViewport({ ratio: 1 });
        const [action, tabs] = await Promise.all([start.boundingBox(), nav.boundingBox()]);
        expect(tabs!.y).toBeGreaterThanOrEqual(action!.y + action!.height - 1);
        expect((await opening.boundingBox())!.y).toBeGreaterThanOrEqual(tabs!.y + tabs!.height - 1);
        const quote = page.getByTestId("first-note").locator("blockquote");
        await expect(quote).toHaveText(sampleReport.cards[0].example);
        await expect(quote).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
      } else {
        const openingBounds = await opening.boundingBox();
        expect(openingBounds!.y).toBeLessThan(300);
        expect(openingBounds!.width).toBeGreaterThanOrEqual(width - 36);
        // The legacy write-up begins on the 390px screen or just below the 320px screen.
        const firstParagraph = page.getByTestId("worklist-write-up").locator("p").first();
        if (width >= 390) expect((await firstParagraph.boundingBox())!.y).toBeLessThan(844 - 40);
        else expect((await firstParagraph.boundingBox())!.y).toBeLessThan(844 * 1.1);
        await expect(nav).toBeHidden();
      }

      await page.locator("#section-fixes").evaluate((section) => {
        window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY, behavior: "instant" });
      });
      await expect(nav).toBeVisible();
      const buttons = await nav.getByRole("button").all();
      const bounds = await Promise.all(buttons.map((button) => button.boundingBox()));
      // The worklist's three sections: Overview, Line by line, Role fit.
      expect(bounds.length).toBe(3);
      for (const box of bounds) {
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(Math.abs(box!.y - bounds[0]!.y)).toBeLessThan(1);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }

      for (const [label, section] of [["Lines", "section-fixes"], ["Role fit", "section-role"], ["Overview", "section-first-impression"]]) {
        // A CSS locator can still read the legacy tabs when they leave the screen at Overview.
        const button = page.locator(`nav[aria-label="Resume report sections"] button[data-section="${section}"]`);
        await expect(button).toHaveAccessibleName(label);
        await button.click();
        await expect(button).toHaveAttribute("aria-current", "location");
        if (cadence) {
          await expect(nav).toBeInViewport({ ratio: 1 });
          expect(Math.abs((await button.boundingBox())!.y - bounds[0]!.y)).toBeLessThan(1);
        }
        const heading = page.locator(`#${section}`).getByRole("heading").first();
        await expect(heading).toBeInViewport();
        // The selected section changes before the mobile scroll has settled.
        await expect.poll(() => heading.evaluate((element) => {
          const tabs = document.querySelector('nav[aria-label="Resume report sections"]')!.closest("[data-report-navigation]")!;
          return element.getBoundingClientRect().top - tabs.getBoundingClientRect().bottom;
        }), { message: `${label} should finish below the sticky section navigation` }).toBeGreaterThanOrEqual(0);
      }
    });
  });
}
