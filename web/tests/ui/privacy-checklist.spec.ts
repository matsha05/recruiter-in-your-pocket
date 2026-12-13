import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { schemaValidReport } from "../helpers/report-fidelity-fixture";
import { ResumeFeedbackResponseSchema } from "../../lib/validation/resume-report-schema";

const consentKey = "riyp:analytics-consent:v1";

async function interceptAnalytics(page: Page) {
  const events: { event: string; properties: Record<string, unknown> }[] = [];
  await page.route(/https:\/\/[^/]*mixpanel\.com\//, async route => {
    const body = route.request().postData();
    if (body) {
      const encoded = new URLSearchParams(body).get("data");
      let payload: any;
      try { payload = JSON.parse(body); }
      catch {
        try { payload = JSON.parse(encoded || ""); }
        catch { payload = JSON.parse(Buffer.from(encoded || "", "base64").toString()); }
      }
      events.push(...(Array.isArray(payload) ? payload : [payload]).filter(item => item.event));
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "1" });
  });
  return events;
}

test("analytics needs consent, tracks the real funnel, and stops after withdrawal", async ({ page, context }) => {
  test.skip(process.env.RIYP_ANALYTICS_TEST_ENABLED !== "1", "Use npm run test:consent-ui against an analytics-enabled test build.");
  const events = await interceptAnalytics(page);
  await page.goto("/?candidate=private@example.com");
  await expect(page.getByTestId("privacy-panel")).toBeVisible();
  await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
  await page.getByTestId("landing-primary-cta").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.waitForTimeout(700);
  expect(events).toHaveLength(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("mp_") || key.startsWith("__mpq_")))).toEqual([]);
  await page.goto("/");
  await expect(page.getByTestId("privacy-panel")).toHaveCount(0);
  await page.getByRole("button", { name: "Privacy choices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your privacy choices" })).toBeFocused();
  await page.getByRole("button", { name: "Allow analytics", exact: true }).click();
  await page.getByTestId("landing-primary-cta").click();
  await expect.poll(() => events.some(item => item.event === "landing_cta_clicked"), { timeout: 15_000 }).toBe(true);
  expect(events.some(item => item.event === "page_viewed")).toBe(true);
  expect(JSON.stringify(events)).not.toContain("private@example.com");
  expect(events.every(item => !("$current_url" in item.properties))).toBe(true);
  await page.goto("/sample-report");
  await expect.poll(() => events.some(item => item.event === "sample_report_viewed"), { timeout: 15_000 }).toBe(true);
  // Revoke in a second tab. The first tab's queued and future events must stop.
  const other = await context.newPage();
  await interceptAnalytics(other);
  await other.goto("/privacy");
  await other.getByRole("button", { name: "Privacy choices", exact: true }).click();
  await other.getByRole("button", { name: "Decline analytics", exact: true }).click();
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), consentKey)).toBe("declined");
  const count = events.length;
  await page.goto("/");
  await page.getByTestId("landing-primary-cta").click();
  await page.waitForTimeout(6000);
  expect(events).toHaveLength(count);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("mp_") || key.startsWith("__mpq_")))).toEqual([]);
});

test("research records the article read and the report click, only with consent", async ({ page }) => {
  test.skip(process.env.RIYP_ANALYTICS_TEST_ENABLED !== "1", "Use the analytics-enabled test build.");
  const events = await interceptAnalytics(page);
  await page.goto("/research/how-recruiters-read");
  await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
  await page.getByRole("complementary", { name: "Apply this to your resume" }).getByRole("link", { name: /Get your free report/ }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.waitForTimeout(700);
  expect(events).toHaveLength(0);
  await page.evaluate(key => localStorage.setItem(key, "accepted"), consentKey);
  await page.goto("/research/how-recruiters-read");
  await expect.poll(() => events.find(item => item.event === "research_article_viewed")?.properties.slug, { timeout: 15_000 }).toBe("how-recruiters-read");
  await page.getByRole("complementary", { name: "Apply this to your resume" }).getByRole("link", { name: /Get your free report/ }).click();
  await expect.poll(() => events.find(item => item.event === "landing_cta_clicked")?.properties.cta, { timeout: 15_000 }).toBe("research_bridge");
  expect(events.every(item => !("$current_url" in item.properties))).toBe(true);
});

test("consented analytics excludes search terms from the referring page", async ({ page }) => {
  test.skip(process.env.RIYP_ANALYTICS_TEST_ENABLED !== "1", "Use the analytics-enabled test build.");
  const events = await interceptAnalytics(page);
  const fields = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "utm_id", "utm_source_platform", "utm_campaign_id", "utm_creative_format", "utm_marketing_tactic", "dclid", "fbclid", "gclid", "ko_click_id", "li_fat_id", "msclkid", "sccid", "ttclid", "twclid", "wbraid"];
  const query = new URLSearchParams(fields.map(key => [key, "private-resume-query"]));
  await page.goto(`/?${query}`, { referer: "https://www.google.com/search?q=private-resume-query" });
  await page.getByRole("button", { name: "Allow analytics", exact: true }).click();
  await expect.poll(() => events.some(item => item.event === "page_viewed"), { timeout: 15_000 }).toBe(true);
  expect(JSON.stringify(events)).not.toContain("private-resume-query");
  expect(events.every(item => !("mp_keyword" in item.properties))).toBe(true);
  // Someone else's tags are dropped; the visit keeps only the kind of site it came from.
  expect(events.find(item => item.event === "page_viewed")?.properties).toMatchObject({ entry_source: "google", entry_medium: "organic" });
});

test("a tagged link's channel rides from the landing page to the finished report", async ({ page }) => {
  test.skip(process.env.RIYP_ANALYTICS_TEST_ENABLED !== "1", "Use the analytics-enabled test build.");
  test.setTimeout(120_000);
  const events = await interceptAnalytics(page);
  // The report itself is stubbed: this test follows the analytics, not generation.
  const report = ResumeFeedbackResponseSchema.parse(schemaValidReport);
  await page.route("**/auth/v1/user", route => route.fulfill({ status: 401, json: { message: "Auth session missing" } }));
  await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1 } }));
  await page.route("**/api/resume-feedback-stream", route => route.fulfill({
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    body: `${JSON.stringify({ type: "complete", ok: true, data: report, report_id: null, report_receipt: null, operation_id: route.request().postDataJSON().recovery_id, free_uses_remaining: 0 })}\n`,
  }));
  await page.goto("/?utm_source=reddit&utm_medium=community&utm_campaign=r-resumes&utm_content=answer&gclid=private-click-id");
  await page.getByRole("button", { name: "Allow analytics", exact: true }).click();
  await page.getByTestId("landing-primary-cta").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill([
    "ALEX RIVERA", "Senior Program Manager",
    "Led cross-functional launches across product, operations, and support teams.",
    "Built review cadences, clarified ownership, and kept deadlines on track.",
    "Reduced rework by creating clearer launch checklists and decision logs.",
  ].join("\n"));
  await page.getByTestId("workspace-run-report").click();
  await expect(page.locator("#section-first-impression h1")).toBeVisible({ timeout: 35_000 });
  await expect.poll(() => events.some(item => item.event === "report_completed"), { timeout: 15_000 }).toBe(true);
  const entry = { entry_source: "reddit", entry_medium: "community", entry_campaign: "r-resumes", entry_variant: "answer" };
  for (const name of ["page_viewed", "landing_cta_clicked", "report_started", "report_completed"]) {
    expect(events.find(item => item.event === name)?.properties, name).toMatchObject(entry);
  }
  expect(JSON.stringify(events)).not.toContain("private-click-id");
});

for (const signal of ["doNotTrack", "globalPrivacyControl"]) {
  test(`${signal} overrides stored acceptance`, async ({ page }) => {
    const events = await interceptAnalytics(page);
    await page.addInitScript(({ signal, key }) => {
      localStorage.setItem(key, "accepted");
      Object.defineProperty(navigator, signal, { value: signal === "doNotTrack" ? "1" : true });
    }, { signal, key: consentKey });
    await page.goto("/");
    await page.getByRole("button", { name: "Privacy choices", exact: true }).click();
    await expect(page.getByTestId("privacy-panel")).toContainText("Optional analytics stays off");
    await expect(page.getByRole("button", { name: "Allow analytics", exact: true })).toHaveCount(0);
    expect(events).toHaveLength(0);
  });
}

test("withdrawal works when storage is readable but privacy writes fail", async ({ page }) => {
  const events = await interceptAnalytics(page);
  await page.addInitScript(key => {
    localStorage.setItem(key, "accepted");
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage full", "QuotaExceededError");
      return write.call(this, name, value);
    };
  }, consentKey);
  await page.goto("/");
  await page.getByRole("button", { name: "Privacy choices", exact: true }).click();
  await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
  await expect(page.getByTestId("privacy-panel")).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), consentKey)).not.toBe("accepted");
  const count = events.length;
  await page.getByTestId("landing-primary-cta").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.waitForTimeout(6000);
  expect(events).toHaveLength(count);
});

test("mobile CTA appears after the hero, yields to privacy choices, and opens the workspace", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
  await expect(page.getByTestId("mobile-report-cta")).toHaveCount(0);
  const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
  // On a short phone the sample action is below the fold, so the sticky action is useful.
  if (cadence) await page.setViewportSize({ width: 390, height: 640 });
  const section = page.locator(cadence ? "#how-it-works" : "#what-we-look-for");
  const showSection = () => section.evaluate(element => element.scrollIntoView({ block: "start" }));
  await showSection();
  await expect(page.getByTestId("mobile-report-cta")).toBeHidden();
  await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
  await showSection();
  await expect(page.getByTestId("mobile-report-cta")).toBeVisible();
  if (cadence) {
    await page.locator('[data-analytics-cta="example_sample"]').evaluate(element => element.scrollIntoView({ block: "center" }));
    await expect(page.getByTestId("mobile-report-cta")).toBeHidden();
    await showSection();
  }
  expect((await new AxeBuilder({ page }).include('[data-testid="mobile-report-cta"]').analyze()).violations).toEqual([]);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: cadence ? 600 : 844 });
    await showSection();
    await expect(page.getByTestId("mobile-report-cta")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const button = page.getByTestId("mobile-report-cta").getByRole("link");
    const bounds = await button.boundingBox();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByTestId("mobile-report-cta").getByRole("link").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByRole("heading", { name: cadence ? "Let’s read yours." : "Let’s see what they see." })).toBeVisible();
});

test("privacy choices remain readable and keyboard-accessible on phone and desktop", async ({ page }) => {
  await page.goto("/");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByTestId("privacy-panel")).toBeVisible();
    expect((await new AxeBuilder({ page }).include('[data-testid="privacy-panel"]').analyze()).violations).toEqual([]);
    const buttons = page.getByTestId("privacy-panel").getByRole("button");
    for (const button of await buttons.all()) {
      const bounds = await button.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    }
  }
  await page.getByRole("button", { name: "Decline analytics", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("privacy-panel")).toHaveCount(0);
  const preferences = page.getByRole("button", { name: "Privacy choices", exact: true });
  await preferences.click();
  await expect(page.getByRole("heading", { name: "Your privacy choices" })).toBeFocused();
  await page.getByTestId("privacy-panel").getByRole("button", { name: "Close", exact: true }).click();
  await expect(preferences).toBeFocused();
});

test("on a phone, the privacy card leaves room to reach the workspace's run button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/workspace");
  const card = page.getByTestId("privacy-panel");
  await expect(card).toBeVisible();
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(Array.from({ length: 8 }, (_, line) => `Line ${line + 1}: led launches across product, operations, and support teams.`).join("\n"));
  const run = page.getByTestId("workspace-run-report");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(async () => {
    const [button, panel] = await Promise.all([run.boundingBox(), card.boundingBox()]);
    return button!.y + button!.height <= panel!.y;
  }, { message: "the run button scrolls clear of the privacy card" }).toBe(true);
  await run.click({ trial: true });
  await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.body).paddingBottom)).toBe("0px");
});
