import { expect, test } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { JORDAN_EXAMPLE } from "../../lib/marketing/jordan-example";

const headline = cadenceEnabled ? "Your resume through a recruiter’s eyes." : "244 people applied for the job you wanted.";

test("an unavailable saved theme does not take down the landing page", async ({ page }) => {
    await page.addInitScript(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key: string, value: string) {
            if (key === "theme") throw new DOMException("Theme persistence is disabled", "SecurityError");
            return setItem.call(this, key, value);
        };
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    await expect(page.getByRole("heading", { level: 1, name: headline })).toBeVisible();
    await expect(cadenceEnabled ? page.locator("#edit") : page.getByTestId("landing-pile")).toBeVisible();
    await expect(page.getByTestId("landing-primary-cta")).toHaveAttribute("href", "/workspace");
});

test("a failed font leaves the main action usable from the keyboard", async ({ page }) => {
    let blocked = false;
    await page.route(cadenceEnabled ? "**/fonts/cadence/**" : "**/fonts/schibsted-grotesk/**", route => {
        blocked = true;
        return route.abort();
    });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(blocked).toBe(true);
    await page.getByTestId("landing-primary-cta").focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/workspace(?:[/?#]|$)/);
});

test("the main sections are in reading order and the example has an accessible name", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    const sections = cadenceEnabled
        ? ["#hero-title", "#review", "#example-title", "#founder-note", "#price-title"]
        : ["#hero-title", "#read-title", "#example-title", "#what-we-look-for", "#progress-title", "#founder-note", "#close-title"];
    const order = await page.evaluate(selectors => selectors.map(selector => document.querySelector(selector)!.getBoundingClientRect().top), sections);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    if (cadenceEnabled) {
        await expect(page.getByRole("article", { name: "Fictional resume excerpt" })).toBeVisible();
        await expect(page.locator("#review [aria-live=polite]")).toHaveAttribute("aria-atomic", "true");
        await expect(page.getByTestId("landing-pile")).toHaveCount(0);
    } else {
        await expect(page.getByTestId("landing-pile")).toHaveAttribute("aria-label", /244 small sheets/);
    }
    await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(headline);
});

test("reduced motion leaves the example readable and the decision in place", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    if (cadenceEnabled) {
        const review = page.locator("#review");
        const edit = review.getByRole("button", { name: "See the edit" });
        await edit.press("Enter");
        await expect(review.getByRole("link", { name: "Open Jordan’s report" })).toBeFocused();
        expect(await review.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
        await expect(review.getByRole("listitem")).toHaveCount(2);
        await page.keyboard.press("Tab");
        await expect(review.getByRole("button", { name: "Show original" })).toBeFocused();
        await page.keyboard.press("Space");
        await expect(edit).toBeFocused();
        await expect(review.getByRole("listitem")).toHaveCount(3);
        await expect(page.locator("[data-score=sample] [role=img]")).toHaveText("75");
        return;
    }
    expect(await page.getByTestId("landing-pile").locator("span").first().evaluate((sheet) => getComputedStyle(sheet).animationName)).toBe("none");
    const read = page.getByTestId("landing-read");
    await expect(read).toHaveAttribute("data-on", "true");
    await expect(read.getByText("Nobody tells you why.", { exact: true })).toBeVisible();
});

test("the assessment starts in view and settles on the final decision", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    if (cadenceEnabled) {
        const score = page.locator("[data-score=sample] [role=img]");
        await expect(score).not.toBeInViewport();
        await expect(score).toHaveText("0");
        await expect(score).toHaveAccessibleName(/^Score 75 out of 99,/);
        await score.scrollIntoViewIfNeeded();
        await expect(score).toHaveText("75");
        await expect(score.locator("circle").last()).toHaveAttribute("stroke-dasharray", "75 99");
        return;
    }
    const read = page.getByTestId("landing-read");
    // Nothing has started while the read is below the fold.
    await expect(read).not.toHaveAttribute("data-lit", "true");
    await read.scrollIntoViewIfNeeded();
    await expect(read).toHaveAttribute("data-lit", "true");
    // Five seconds of pen, then the two choices and the ending.
    await expect(read).toHaveAttribute("data-on", "true", { timeout: 15_000 });
    await expect(read.getByText("Reject", { exact: true })).toBeVisible();
    await expect(read.getByText("We do, before you apply for the next one.", { exact: true })).toBeVisible();
    // The read doesn't ask again (Nov 11, 2026): the hero's button is one scroll up and the header's stays on screen.
    await expect(read.getByRole("link", { name: "Get your free report" })).toHaveCount(0);
});

test("the recruiter’s note draws attention to the relevant words", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
    if (cadenceEnabled) {
        const words = page.locator("#laura-line mark");
        const founder = page.locator("#about");
        await expect(words).toHaveText("every two weeks");
        await expect(founder.locator("blockquote")).toHaveText("Ran new hire orientation every two weeks");
        await expect(founder).toContainText("a regular part of Laura’s job");
        await expect(founder).toContainText("did you organize the day, lead the session, or both?");
        await expect(founder).toContainText("About how many new hires were in each group?");
        await expect(words).toHaveAttribute("aria-hidden", "false");
        await page.getByRole("button", { name: "Read it without them" }).press("Enter");
        await expect(words).toHaveAttribute("aria-hidden", "true");
        await expect(founder.getByRole("button", { name: "Put them back" })).toBeFocused();
        await expect(founder.locator("#laura-note")).toContainText("Did Laura do this once");
        await page.getByRole("button", { name: "Put them back" }).press("Space");
        await expect(founder.locator("#laura-note")).toContainText("the first word I’d ask about");
        await expect(words).toHaveAttribute("aria-hidden", "false");
        return;
    }
    const clipping = page.locator("#how-it-works figure").first();
    await expect(clipping).not.toHaveAttribute("data-marked", "true");
    await clipping.scrollIntoViewIfNeeded();
    await expect(clipping).toHaveAttribute("data-marked", "true");
    await expect(clipping.getByText(JORDAN_EXAMPLE.note, { exact: false })).toBeVisible();
});
