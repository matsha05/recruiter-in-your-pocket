import { expect, test, type Page } from "@playwright/test";
import { launchFlags } from "../../lib/launch/flags";
import { installSignedInSession } from "./signed-in-session";

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(url => url.origin !== origin, route => route.abort());
});

async function expectEntry(page: Page, cta: string, name: string, href: string) {
  const link = page.locator(`a[data-analytics-cta="${cta}"]`);
  await expect(link).toHaveAccessibleName(name);
  await expect(link).toHaveAttribute("href", href);
}

test("a guest can recover a report from either article link", async ({ page }) => {
  await page.goto("/research/how-recruiters-read");
  for (const cta of ["research_bridge", "research_close"]) {
    await expectEntry(page, cta, "Get your free report", "/workspace");
  }
});

test("a pass holder sees the same action from the hub, topics and both article links", async ({ page }) => {
  await installSignedInSession(page, {
    freeUsesLeft: 0,
    passes: [{ tier: "30d", uses_remaining: 3, expires_at: new Date(Date.now() + 86_400_000).toISOString() }],
  });
  await page.goto("/research");
  await expectEntry(page, "research_report", "New report", "/workspace?new=1");
  await page.goto("/research/impact");
  await expectEntry(page, "research_pillar_impact", "New report", "/workspace?new=1");

  await page.goto("/research/how-recruiters-read");
  for (const cta of ["research_bridge", "research_close"]) {
    await expectEntry(page, cta, "New report", "/workspace?new=1");
  }
  await page.goto("/compare");
  await expectEntry(page, "compare_hub_close", "New report", "/workspace?new=1");
  await page.goto("/compare/jobscan");
  for (const cta of ["compare_bridge", "compare_close"]) {
    await expectEntry(page, cta, "New report", "/workspace?new=1");
  }
  await page.goto("/research/linkedin-visibility");
  for (const cta of ["research_bridge", "research_close"]) {
    await expectEntry(page, cta, "New report", "/workspace?mode=linkedin");
  }
});

test.describe("server-rendered research and help", () => {
  test.use({ javaScriptEnabled: false });

  test("the article and both links work before the account is known", async ({ page }) => {
    await page.goto("/research/how-recruiters-read");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    for (const cta of ["research_bridge", "research_close"]) {
      await expectEntry(page, cta, "Open workspace", "/workspace");
    }
  });

  test("guide topics keep their own next step", async ({ page }) => {
    await page.goto("/research/referrals");
    await expectEntry(page, "research_pillar_referrals", "How to ask for a referral", "/research/asking-for-a-referral");
    await page.goto("/research/offer");
    await expectEntry(page, "research_pillar_offer", "Read the negotiation guide", "/resources/offer-negotiation");
  });

  test("Help links to available recovery routes and indexes the visible answer", async ({ page }) => {
    await page.goto("/help");
    const question = "How do I restore access and get receipts?";
    const answer = page.getByRole("heading", { name: question }).locator("..").locator("p");
    await expect(answer.getByRole("link", { name: "Restore access" })).toHaveAttribute("href", "/purchase/restore");
    const billing = answer.getByRole("link", { name: "Billing" });
    if (launchFlags.billingUnlock) await expect(billing).toHaveAttribute("href", "/settings/billing");
    else await expect(billing).toHaveCount(0);

    const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const faq = scripts.map(raw => JSON.parse(raw)).find(data => data["@type"] === "FAQPage");
    expect(faq?.mainEntity).toContainEqual({
      "@type": "Question", name: question, acceptedAnswer: { "@type": "Answer", text: await answer.textContent() },
    });
  });
});

test("a referral draft needs one example and keeps the contact list on the reader’s device", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => { document.documentElement.dataset.copied = text; } },
    });
  });
  await page.goto("/research/asking-for-a-referral");
  const prompt = page.getByRole("figure", { name: "Our prompt" });
  await expect(page.getByText(/Keep the spreadsheet, email addresses and full resume out of the chat/i)).toBeVisible();
  const visible = await prompt.locator("pre").innerText();
  await prompt.getByRole("button", { name: "Copy the prompt" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-copied", visible);
  expect(visible).toContain("[initials]");
  expect(visible).toContain("[a specific piece of work]");
  expect(visible).not.toMatch(/connections\.csv|attach|contact list|email address|my resume/i);
});

test("the advice on gaps leaves personal disclosure up to the reader", async ({ page }) => {
  await page.goto("/research/gaps-and-pivots");
  await expect(page.getByText(/you can keep the reason private/i)).toBeVisible();
  await expect(page.getByText(/every gap, pivot, or short stint raises a question/i)).toHaveCount(0);
});
