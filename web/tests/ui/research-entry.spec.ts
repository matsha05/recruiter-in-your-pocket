import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled, launchFlags } from "../../lib/launch/flags";
import { ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY } from "../../lib/reports/anonymous-report-recovery-client";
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

test("the LinkedIn article sends a phone visitor to the document it offers and back", async ({ page }) => {
  const profile = launchFlags.linkedInReview;
  const unexpected: string[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1 } }));
  await page.route(url => url.pathname.startsWith("/api/resume-feedback") || url.pathname === "/api/reports/recovery", route => {
    unexpected.push(new URL(route.request().url()).pathname);
    return route.abort();
  });
  await page.goto("/research/linkedin-visibility");
  const close = page.locator("#research-close-title");
  await expect(close).toHaveText(profile ? "See how your LinkedIn profile reads." : "See how your resume reads.");
  await expect(page.getByText(/Save your profile as a PDF on LinkedIn/)).toHaveCount(profile ? 1 : 0);
  if (!profile) {
    await expect(page.getByText("Does your resume show where you used those skills?")).toBeVisible();
    await expect(page.locator('a[href*="mode=linkedin"]')).toHaveCount(0);
  }

  for (const cta of ["research_bridge", "research_close"]) {
    await expectEntry(page, cta, "Get your free report", profile ? "/workspace?new=1&mode=linkedin" : "/workspace");
    if (profile) {
      // An older guest report stays recoverable, but cannot displace the requested upload.
      await page.evaluate(key => {
        localStorage.setItem(key, JSON.stringify({ version: 1, recoveryId: "33333333-3333-4333-8333-333333333333", createdAt: Date.now() }));
        sessionStorage.setItem("pending_resume_text", "An earlier resume. ".repeat(60));
        sessionStorage.setItem("pending_auto_run", "true");
      }, ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY);
    }
    await page.locator(`a[data-analytics-cta="${cta}"]`).click();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(page.getByRole("region", { name: profile ? "LinkedIn profile input" : "Resume input" })).toBeVisible();
    if (profile) {
      await expect(page.getByTestId("workspace-linkedin-help")).toContainText("Save to PDF");
      await expect(page.getByTestId("workspace-run-report")).toContainText("Choose your LinkedIn PDF to begin");
      expect(await page.evaluate(key => localStorage.getItem(key), ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY)).toContain("33333333-3333-4333-8333-333333333333");
    } else {
      await expect(page.getByTestId("workspace-linkedin-help")).toHaveCount(0);
    }
    await page.goBack();
    await expect(page).toHaveURL(/\/research\/linkedin-visibility$/);
    await expect(close).toBeAttached();
    expect(unexpected).toEqual([]);
  }
});

test("after the free report, research and comparisons reopen saved work without losing topic links", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.goto("/research");
  await expectEntry(page, "research_report", "My reports", "/reports");
  if (cadenceEnabled) await expectEntry(page, "header_report", "My reports", "/reports");
  await page.goto("/research/impact");
  await expectEntry(page, "research_pillar_impact", "My reports", "/reports");
  await page.goto("/research/how-recruiters-read");
  for (const cta of ["research_bridge", "research_close"]) {
    await expectEntry(page, cta, "My reports", "/reports");
  }
  await page.goto("/compare/jobscan");
  await expectEntry(page, "compare_bridge", "My reports", "/reports");
  await expectEntry(page, "compare_close", "My reports", "/reports");
  await page.goto("/research/referrals");
  await expectEntry(page, "research_pillar_referrals", "How to ask for a referral", "/research/asking-for-a-referral");
  await page.goto("/research/linkedin-visibility");
  for (const cta of ["research_bridge", "research_close"]) {
    if (launchFlags.linkedInReview) await expectEntry(page, cta, "New report", "/workspace?new=1&mode=linkedin");
    else await expectEntry(page, cta, "My reports", "/reports");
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
    await expectEntry(page, cta, "New report", launchFlags.linkedInReview ? "/workspace?new=1&mode=linkedin" : "/workspace?new=1");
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
