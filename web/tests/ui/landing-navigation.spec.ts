import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";

async function visit(page: Page, path: string) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
}

for (const width of [320, 820]) {
    test(`menu section links keep their destination and focus at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        for (const [label, id] of [["How it works", "how-it-works"], ["About", "about"]]) {
            await visit(page, "/");
            await page.getByRole("button", { name: "Open navigation" }).click();
            const link = page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: label, exact: true });
            if (id === "about") {
                await link.focus();
                await page.keyboard.press("Enter");
            } else {
                await link.click();
            }
            await expect(page.getByRole("dialog")).toHaveCount(0);
            await expect(page).toHaveURL(new RegExp(`#${id}$`));
            const destination = page.locator(`#${id}`);
            await expect(destination).toBeFocused();
            await expect.poll(async () => (await destination.boundingBox())!.y).toBeLessThanOrEqual(100);
            expect((await destination.boundingBox())!.y).toBeGreaterThanOrEqual(-1);
            expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500);
        }
    });
}

test("dismissing the mobile menu still restores keyboard focus", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, "/");
    const trigger = page.getByRole("button", { name: "Open navigation" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("a section link from another marketing route focuses the landing section", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, "/sample-report");
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "How it works", exact: true }).click();
    await expect(page).toHaveURL(/\/#how-it-works$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const destination = page.locator("#how-it-works");
    await expect(destination).toBeFocused();
    await expect.poll(async () => (await destination.boundingBox())!.y).toBeLessThanOrEqual(100);
    expect((await destination.boundingBox())!.y).toBeGreaterThanOrEqual(-1);
});

test("ordinary mobile navigation moves focus into the destination page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, "/");
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Sample report", exact: true }).click();
    await expect(page).toHaveURL(/\/sample-report$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("#main-content")).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("a section reached before the hero finishes arriving stays put", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 844 });
    const section = page.locator("#how-it-works");
    if (!cadenceEnabled) {
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await expect(page.getByTestId("landing-pile")).toBeVisible();
        await section.evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
        await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(1500); // Let the legacy stack finish arriving.
        const y = (await section.boundingBox())!.y;
        expect(y).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(-1);
        return;
    }

    // Hold hydration and fonts separately so the initial jump always precedes both.
    const scripts = Promise.withResolvers<void>();
    const fonts = Promise.withResolvers<void>();
    await page.route("**/_next/static/chunks/**", async route => {
        await scripts.promise;
        await route.continue();
    });
    await page.route("**/fonts/cadence/**", async route => {
        await fonts.promise;
        await route.continue();
    });
    const distance = async () => Math.abs((await section.boundingBox())!.y);
    try {
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await expect(page.locator("#review")).toBeVisible();
        await expect(page.getByTestId("privacy-panel")).toHaveCount(0);
        await section.evaluate(el => el.scrollIntoView({ block: "start", behavior: "instant" }));
        expect(await distance()).toBeLessThanOrEqual(1);
        scripts.resolve();
        await expect(page.locator("#landing-privacy").getByTestId("privacy-panel")).toBeVisible();
        await expect.poll(distance).toBeLessThanOrEqual(1);
        fonts.resolve();
        await page.evaluate(() => document.fonts.ready);
        await expect.poll(distance).toBeLessThanOrEqual(1);
    } finally {
        scripts.resolve();
        fonts.resolve();
    }
});
