import { expect, test, type Locator, type Page } from "@playwright/test";

// The sample is the worklist report (Nov 6, 2026): Overview, Line by line, Role fit.
const SECTIONS = [
  { id: "section-first-impression", label: "Overview" },
  { id: "section-fixes", label: "Lines" },
  { id: "section-role", label: "Role fit" },
] as const;

async function expectCurrent(page: Page, label: string) {
  const navigation = page.locator('nav[aria-label="Resume report sections"]');
  await expect(navigation.locator('[aria-current="location"]')).toHaveCount(1);
  // By section, so the check also reads the phone tabs while they wait off screen.
  const id = SECTIONS.find((section) => section.label === label)!.id;
  await expect(navigation.locator(`button[data-section="${id}"]`)).toHaveAttribute("aria-current", "location");
}

async function expectSectionBelowNavigation(page: Page, id: string) {
  await expect.poll(() => page.locator(`#${id}`).evaluate((section) => {
    const nav = document.querySelector('nav[aria-label="Resume report sections"]')!;
    const navBottom = nav.closest("[data-report-navigation]")!.getBoundingClientRect().bottom;
    const top = section.getBoundingClientRect().top;
    // The report scrolls with the page, so the last section may stop short of the tabs at the end of the page.
    const page = document.scrollingElement!;
    const atEnd = page.scrollTop + page.clientHeight >= page.scrollHeight - 2;
    return top >= navBottom - 1 && (top <= navBottom + 120 || (atEnd && top < window.innerHeight));
  })).toBe(true);
}

async function openReport(page: Page, path: string) {
  await page.goto(path);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  await expect(page.getByTestId("worklist-report")).toBeVisible();
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  await expect(page.getByTestId("privacy-panel")).toBeHidden();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expectCurrent(page, "Overview");
}

/** Only the legacy phone tabs need a scroll before the first jump. */
async function revealNavigation(page: Page) {
  const navigation = page.locator('nav[aria-label="Resume report sections"]');
  if (await page.locator("html").getAttribute("data-identity") === "cadence") {
    await expect(page.locator("#report-controls").getByRole("navigation", { name: "Resume report sections" })).toBeInViewport({ ratio: 1 });
    return navigation;
  }
  if (await navigation.isVisible()) return navigation;
  await page.locator("#section-fixes").evaluate((section) => {
    window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY, behavior: "instant" });
  });
  await expect(navigation).toBeVisible();
  return navigation;
}

async function expectInsideReadingViewport(element: Locator) {
  await expect(element).toBeVisible();
  await expect.poll(() => element.evaluate((node) => {
    const nav = document.querySelector('nav[aria-label="Resume report sections"]')!;
    const navBottom = nav.closest("[data-report-navigation]")!.getBoundingClientRect().bottom;
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const ring = node.matches(":focus-visible") ? parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset) : 0;
    return {
      belowNavigation: rect.top - ring >= navBottom - 1,
      aboveViewportBottom: rect.bottom + ring <= window.innerHeight + 1,
      insideLeftEdge: rect.left >= -1,
      insideRightEdge: rect.right <= window.innerWidth + 1,
    };
  }), "The complete text must fit in the visible reading area after the navigation jump").toEqual({
    belowNavigation: true,
    aboveViewportBottom: true,
    insideLeftEdge: true,
    insideRightEdge: true,
  });
}

async function scrollInsideSection(page: Page, id: string, fraction: number) {
  await page.locator(`#${id}`).evaluate((section, position) => {
    let container = section.parentElement!;
    while (container.parentElement && !(/auto|scroll/.test(getComputedStyle(container).overflowY) && container.scrollHeight > container.clientHeight)) {
      container = container.parentElement;
    }
    const navigation = document.querySelector('nav[aria-label="Resume report sections"]')!;
    const readingTop = navigation.closest("[data-report-navigation]")!.getBoundingClientRect().bottom + 24;
    const sectionRect = section.getBoundingClientRect();
    container.scrollTo({
      top: container.scrollTop + sectionRect.top + sectionRect.height * position - readingTop,
      behavior: "instant",
    });
  }, fraction);
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1024, height: 900 },
  { width: 1440, height: 900 },
]) {
  test(`sample report navigation follows all jumps and manual scrolling at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openReport(page, "/sample-report");
    const navigation = page.locator('nav[aria-label="Resume report sections"]');

    // Visit non-adjacent targets in both directions so intermediate scroll events
    // cannot leave the previous observer entry selected after a smooth jump.
    for (const index of [2, 0, 1]) {
      const section = SECTIONS[index];
      await revealNavigation(page);
      await navigation.getByRole("button", { name: section.label, exact: true }).click();
      await expectSectionBelowNavigation(page, section.id);
      await expectCurrent(page, section.label);
    }

    const firstCard = page.getByTestId("worklist-card").first();
    const [quote, example] = await Promise.all([
      firstCard.locator("blockquote").first().boundingBox(),
      firstCard.getByTestId("worklist-example").boundingBox(),
    ]);
    const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
    if (cadence && viewport.width >= 960) {
      // On a wide page the question and example share a column beside the resume.
      const question = await firstCard.getByRole("heading", { level: 3 }).boundingBox();
      expect(example!.x).toBeGreaterThan(quote!.x + quote!.width);
      expect(Math.abs(question!.x - example!.x)).toBeLessThanOrEqual(1);
      expect(example!.y).toBeGreaterThanOrEqual(question!.y + question!.height - 1);
    } else {
      expect(example!.y).toBeGreaterThan(quote!.y);
      if (viewport.width >= 960) expect(Math.abs(example!.x - quote!.x)).toBeLessThanOrEqual(1);
    }

    const fixesHeight = await page.locator("#section-fixes").evaluate((section) => section.getBoundingClientRect().height);
    expect(fixesHeight).toBeGreaterThan(viewport.height);
    await scrollInsideSection(page, "section-fixes", 0.7);
    await expectCurrent(page, "Lines");
    await scrollInsideSection(page, "section-role", 0.3);
    await expectCurrent(page, "Role fit");
    await scrollInsideSection(page, "section-fixes", 0.3);
    await expectCurrent(page, "Lines");
    await scrollInsideSection(page, "section-first-impression", 0.3);
    await expectCurrent(page, "Overview");
  });
}

for (const width of [320, 390]) {
  test(`the first card exposes its line and its question after the navigation jump at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openReport(page, "/sample-report");
    const navigation = await revealNavigation(page);
    await navigation.getByRole("button", { name: "Lines", exact: true }).click();
    await expectSectionBelowNavigation(page, "section-fixes");
    await expectCurrent(page, "Lines");

    // Inspect the heading and the first card's line themselves. No further scrolling occurs after the jump.
    await expectInsideReadingViewport(page.locator("#fixes-title"));
    await expectInsideReadingViewport(page.locator("#section-card-1 blockquote, #section-card-1 > p").first());
  });
}

test("the phone overview links to the full assessment and the featured answer field", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openReport(page, "/sample-report");
  test.skip(await page.locator("html").getAttribute("data-identity") !== "cadence", "Only Cadence includes a featured note.");
  await page.getByRole("link", { name: "Full assessment", exact: true }).click();
  await expectInsideReadingViewport(page.getByRole("heading", { name: "Full assessment", exact: true }));
  await expectCurrent(page, "Overview");
  const overview = await revealNavigation(page);
  await overview.getByRole("button", { name: "Overview", exact: true }).click();
  await expectSectionBelowNavigation(page, "section-first-impression");
  const edit = page.getByTestId("first-note").getByRole("link", { name: "What I’d ask next" });
  await expect(edit).toHaveAttribute("href", "#section-card-3");
  await edit.click();
  const question = page.locator("#section-card-3");
  await expectInsideReadingViewport(question.getByRole("heading"));
  await expect(question.getByTestId("worklist-blank")).toHaveCount(0);
  await question.getByTestId("worklist-add").click();
  const field = page.locator("#section-card-3").getByTestId("worklist-blank").first();
  await expect(field).toBeFocused();
  await expectInsideReadingViewport(field);
  await expectCurrent(page, "Lines");
});

test("workspace report navigation supports keyboard jumps with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openReport(page, "/workspace?sample=1");
  const navigation = await revealNavigation(page);
  const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";

  for (const section of [...SECTIONS].reverse()) {
    const button = navigation.getByRole("button", { name: section.label, exact: true });
    await button.focus();
    await button.press("Enter");
    await expectSectionBelowNavigation(page, section.id);
    await expectCurrent(page, section.label);
    if (cadence) {
      const heading = page.locator(`#${section.id}`).getByRole("heading").first();
      await expect(heading).toBeFocused();
      await expectInsideReadingViewport(heading);
    } else {
      await expect(button).toBeFocused();
    }
  }

  // A keyboard jump does not pin the selection when the reader starts scrolling.
  await scrollInsideSection(page, "section-fixes", 0.5);
  await expectCurrent(page, "Lines");
});

for (const viewport of [{ width: 390, height: 740 }, { width: 1024, height: 860 }]) {
  test(`keyboard focus follows Lines and clears the report header in both directions at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openReport(page, "/sample-report");
    test.skip(await page.locator("html").getAttribute("data-identity") !== "cadence", "Only Cadence places section navigation in the masthead.");
    const navigation = await revealNavigation(page);
    await navigation.getByRole("button", { name: "Lines", exact: true }).press("Space");
    await expect(page.locator("#fixes-title")).toBeFocused();
    await page.keyboard.press("Tab");
    const firstField = page.locator("#section-fixes").getByTestId("copy-suggestion").first();
    await expect(firstField).toBeFocused();
    await expectInsideReadingViewport(firstField);

    const previous = page.locator("#section-card-2").getByTestId("worklist-add");
    const next = page.locator("#section-card-3").getByTestId("worklist-add");
    await next.focus();
    for (const [key, target] of [["Shift+Tab", previous], ["Tab", next]] as const) {
      // A reader can scroll the next target behind the bar without changing focus.
      await target.evaluate(node => {
        const bar = document.querySelector("#report-controls [data-report-navigation]")!.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        window.scrollBy({ top: (rect.top + rect.bottom - bar.top - bar.bottom) / 2, behavior: "instant" });
      });
      await page.keyboard.press(key);
      await expect(target).toBeFocused();
      await expectInsideReadingViewport(target);
    }
  });
}
