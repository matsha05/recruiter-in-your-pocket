import { expect, test, type Page } from "@playwright/test";
import { isLaunchFlagEnabled } from "../../lib/launch/flags";
import { allowClipboardCheck } from "./clipboard";
import sampleReport from "../../public/sample-report.json";
import { scoreBandFor, worklistBandFor } from "../../lib/reports/score-band";
import { blankLabels } from "../../lib/reports/worklist-presentation";

// The sample's first card that needs work, read the way the report reads it, so these checks follow the sample's content.
const sampleCards = sampleReport.cards as Array<{ kind: string; line: string; cannot_tell: string; example: string; question: string }>;
const sampleFirstWork = sampleCards.find((card) => card.kind !== "keep" && blankLabels(card.example).length > 0)!;
const sampleFirstWorkIndex = sampleCards.indexOf(sampleFirstWork);

const RESUME_TEXT = `MATT SHAW
Senior Program Manager

Led cross-functional launches across product, operations, and support teams.
Built review cadences, clarified ownership, and kept deadlines on track.
Reduced rework by creating clearer launch checklists and decision logs.
Partnered with stakeholders to surface risks, unblock decisions, and drive execution.
`;

const JOB_DESCRIPTION = `We are hiring a Senior Program Manager to run complex B2B SaaS launches.
You will coordinate cross-functional teams, manage stakeholder communication, track risks,
and improve launch operations with measurable process improvements.`;

// A real anonymous report needs the free-report ledger. Playwright's own server is a production build with
// Redis blanked, where the ledger fails closed on purpose (lib/billing/anonymousAccessFallback.ts), so the
// three journeys that write a real anonymous report run through `npm run test:redteam-journeys`, which
// serves Next dev and sets PLAYWRIGHT_SKIP_WEB_SERVER.
const anonymousLedgerUnavailable = process.env.PLAYWRIGHT_SKIP_WEB_SERVER !== "1";
const ANONYMOUS_LEDGER_SKIP = "Needs the local anonymous ledger: run npm run test:redteam-journeys";

async function openPasteMode(page: Page) {
  await page.goto("/workspace");
  await page.getByTestId("workspace-paste-mode").click();
  await expect(page.getByTestId("workspace-resume-text")).toBeVisible();
}

async function runAnonymousReview(page: Page, testIp: string, resume = RESUME_TEXT) {
  // Production Vercel requests receive a platform-controlled X-Forwarded-For.
  // Give each local browser journey its own documented test-net identity so
  // the shared anonymous-access ledger does not couple independent tests.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp });
  const initialized = page.waitForResponse("**/api/free-status");
  await openPasteMode(page);
  expect((await initialized).status()).toBe(200);
  await page.getByTestId("workspace-resume-text").fill(resume);
  await page.getByTestId("workspace-role-toggle").click();
  await page.getByTestId("workspace-job-description").fill(JOB_DESCRIPTION);
  await page.getByTestId("workspace-run-report").click();
  await expect(page.locator("#section-first-impression h1")).toBeVisible({ timeout: 35_000 });
  await expect(page.locator("#section-fixes")).toBeVisible({ timeout: 35_000 });
}

test.describe("launch red-team journeys", () => {
  test("1. landing page drives users toward the workspace", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
    const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
    const start = page.getByTestId("landing-primary-cta");
    await expect(start).toBeVisible();
    if (cadence) {
      await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
      await expect(page.getByTestId("privacy-panel")).toBeHidden();
    }
    // The full example sits one step from the opening, and the way back still leads to a report.
    await page.getByRole("link", { name: cadence ? "Read sample report" : "See Jordan’s report", exact: true }).click();
    await expect(page).toHaveURL(/\/sample-report$/, { timeout: 45_000 });
    await expect(page.getByTestId("worklist-report")).toBeVisible();
    await page.goBack();
    if (cadence) await expect(start).toHaveAccessibleName("Free report");
    else await expect(start).toHaveText("Get your free report");
    await expect(start).toHaveAttribute("href", "/workspace");
    await start.click();
    await expect(page).toHaveURL(/\/workspace$/, { timeout: 45_000 });
    await expect(page.getByRole("heading", { level: 1, name: cadence ? "Let’s read yours." : /Let’s see what they see/i })).toBeVisible();
  });

  test("2. public trust surfaces publish readiness and disclosure details", async ({ page, request }) => {
    const homepageResponse = await request.get("/");
    expect(homepageResponse.ok()).toBeTruthy();
    const contentSecurityPolicy = homepageResponse.headers()["content-security-policy"];
    expect(contentSecurityPolicy).toContain("default-src 'self'");
    expect(contentSecurityPolicy).toContain("object-src 'none'");
    expect(contentSecurityPolicy).toContain("frame-ancestors 'none'");

    const statusResponse = await request.get("/api/status");
    expect(statusResponse.ok()).toBeTruthy();
    const statusJson = await statusResponse.json();
    expect(Array.isArray(statusJson.services)).toBe(true);
    expect(Array.isArray(statusJson.incidents)).toBe(true);

    const hasLimitedService = statusJson.services.some(
      (service: { status: string }) => service.status === "limited"
    );
    const expectedOk = !hasLimitedService && statusJson.incidents.length === 0;

    expect(statusJson.ok).toBe(expectedOk);
    expect(statusJson.summary.status).toBe(expectedOk ? "configured" : "limited");

    const securityTxt = await request.get("/.well-known/security.txt");
    expect(securityTxt.ok()).toBeTruthy();
    const securityText = await securityTxt.text();
    expect(securityText).toContain("Contact: mailto:support@recruiterinyourpocket.com");
    expect(securityText).toContain("Policy: https://recruiterinyourpocket.com/privacy");

    await page.goto("/status");
    await expect(page.getByRole("heading", { name: "Checks by feature", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Get help", exact: true })).toBeVisible();
  });

  test("3. example report path feels complete and returns users to a fresh run", async ({ page }) => {
    // The approved workspace reference deliberately keeps its empty state focused
    // on starting a real review. Public sample CTAs deep-link into this mode.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/sample-report");
    const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
    await page.getByRole("button", { name: "Decline analytics", exact: true }).click();
    await expect(page.getByTestId("privacy-panel")).toBeHidden();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://www.recruiterinyourpocket.com/sample-report",
    );
    await expect(page.locator("[data-visual-anchor='workspace-resume-empty']")).toHaveCount(0);
    await expect(page.getByText("Sample report · Jordan is fictional", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("#section-first-impression h1")).toBeVisible();

    const sampleCta = page.getByTestId("sample-start-report");
    if (cadence) {
      await expect(page.locator("header.site-header #report-controls").getByTestId("sample-start-report")).toHaveAccessibleName("Free report");
    } else {
      await expect(sampleCta).toHaveText(/Get your free report/i);
    }
    expect(await sampleCta.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    })).toBe(true);

    // The first screen: the score and its rung, the verdict and the write-up; never the retired name.
    const firstRead = page.locator("#section-first-impression");
    const band = cadence ? worklistBandFor(sampleReport.score) : scoreBandFor(sampleReport.score);
    await expect(firstRead.getByTestId("score-band")).toContainText(band.name);
    await expect(firstRead).not.toContainText("/100");
    await expect(page.getByTestId("worklist-report")).not.toContainText("Critical Miss");
    await expect(firstRead.getByTestId("worklist-write-up")).toContainText(sampleReport.write_up[0].slice(0, 40));
    await expect(page.getByText("Not a prediction of interviews or offers.", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("score-basis")).toContainText("Neither predicts interviews or offers.");
    await expect(page.getByRole("heading", { name: "Notes on your resume.", exact: true })).toHaveCount(1);

    // The compact Cadence header keeps the tabs in a second row from the start.
    const reportNavigation = page.getByRole("navigation", { name: "Resume report sections" });
    if (cadence) await expect(reportNavigation).toBeInViewport({ ratio: 1 });
    else await expect(reportNavigation).toBeHidden();
    await page.locator("#section-fixes").evaluate((section) => {
      window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY, behavior: "instant" });
    });
    await expect(reportNavigation).toBeVisible();
    const navigationBoxes = await reportNavigation.getByRole("button").evaluateAll((buttons) => buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: Math.round(rect.top), height: rect.height };
    }));
    const headerBottom = await page.locator("header.site-header").evaluate((header) => (
      Math.round(header.getBoundingClientRect().bottom)
    ));
    const ctaBottom = cadence ? await sampleCta.evaluate((button) => Math.floor(button.getBoundingClientRect().bottom)) : 0;
    expect(navigationBoxes).toHaveLength(3);
    expect(new Set(navigationBoxes.map((box) => box.top)).size).toBe(1);
    for (const box of navigationBoxes) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(390);
      if (cadence) {
        expect(box.top).toBeGreaterThanOrEqual(ctaBottom);
        expect(box.top + box.height).toBeLessThanOrEqual(headerBottom + 1);
      } else {
        expect(box.top).toBeGreaterThanOrEqual(headerBottom);
      }
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    // The sample's cards work like a real one: the answers fill the blanks, word for word, and the line can be copied.
    const card = page.getByTestId("worklist-card").nth(sampleFirstWorkIndex);
    await expect(card).toContainText(sampleFirstWork.cannot_tell);
    if (cadence) await card.getByTestId("worklist-add").click();
    await expect(card).toContainText(sampleFirstWork.question);
    const blanks = card.getByTestId("worklist-blank");
    const labels = blankLabels(sampleFirstWork.example);
    await expect(blanks).toHaveCount(labels.length);
    for (let index = 0; index < labels.length; index += 1) await blanks.nth(index).fill(`answer ${index + 1}`);
    await expect(card.getByTestId("worklist-copy")).toBeVisible();
    await expect(blanks.first()).toHaveValue("answer 1");
    await expect(card).toContainText("This is a sample. Copy any wording you want to keep before you leave.");
    await expect(card).not.toContainText("Kept with this report.");
    if (cadence) await expect(card.locator("blockquote")).toContainText("answer 1");
    await allowClipboardCheck(page.context());
    await expect(card.getByTestId("worklist-copy")).toHaveAccessibleName("Copy and keep");
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
    await card.getByTestId("worklist-copy").click();
    await expect(card).toHaveAttribute("data-state", "filled");
    await expect(page.getByTestId("finished-line")).toContainText("answer 1");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    for (const [index] of labels.entries()) expect(copied).toContain(`answer ${index + 1}`);
    expect(copied).not.toContain("[");
    // Brackets on the page are the person's blanks, never a draft presented as writing.
    await expect(page.locator("#section-fixes")).not.toContainText("These are drafts.");
    await expect(page.locator("#section-independent-advice button")).toHaveCount(0);

    const terminalCta = page.getByTestId("sample-terminal-cta");
    await expect(terminalCta).toContainText("That’s Jordan’s. Yours is next.");
    await terminalCta.getByRole("button", { name: "Get your free report", exact: true }).click();
    await expect(page).toHaveURL(/\/workspace$/, { timeout: 45_000 });
    if (cadence) {
      await expect(page.getByRole("button", { name: "Choose a file", exact: true })).toBeEnabled();
      await expect(page.getByTestId("workspace-paste-mode")).toBeEnabled();
      await expect(page.getByTestId("workspace-run-report")).toHaveCount(0);
    } else {
      await expect(page.getByTestId("workspace-run-report")).toBeVisible();
    }
  });

  test("4. anonymous pasted resume report with a JD produces a usable result", async ({ page }) => {
    test.skip(anonymousLedgerUnavailable, ANONYMOUS_LEDGER_SKIP);
    await runAnonymousReview(page, "198.51.100.4");
    await expect(page.locator("#section-role")).toBeVisible();
    await expect(page.locator("#section-first-impression h1")).toBeVisible();
    await expect(page.getByRole("button", { name: /Share report/i })).toHaveCount(0);
    await expect(page.getByTestId("sample-start-report")).toHaveCount(0);
    await expect(page.getByTestId("sample-terminal-cta")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Get your free report", exact: true })).toHaveCount(0);
    await expect(page.getByText("Not a prediction of interviews or offers.", { exact: true })).toHaveCount(0);

    const purchaseDecision = page.getByTestId("post-report-purchase-decision");
    if (isLaunchFlagEnabled("billingUnlock")) {
      await expect(purchaseDecision).toContainText("Your free report is complete. Nothing is held back.");
      await expect(purchaseDecision).toContainText("Use a Job Search Pass to review your edits or tailor your resume to another job.");
      await expect(purchaseDecision.getByRole("button")).toHaveText(/Get 5 more reports · \$29/);
      await expect(purchaseDecision).toContainText("5 more reports, good for 90 days. No automatic renewal.");
      await purchaseDecision.getByRole("button").click();
      await expect(page.getByRole("dialog").getByRole("button", { name: "Continue to checkout" })).toBeVisible();
    } else {
      const ending = page.getByTestId("report-next-step");
      await expect(ending).toContainText("New passes are paused for now.");
      await expect(purchaseDecision).toHaveCount(0);
      await expect(ending).not.toContainText("$29");
      await ending.getByRole("button", { name: "Save this report" }).click();
      await expect(page.getByRole("dialog", { name: "Save this report" })).toBeVisible();
    }
    await page.keyboard.press("Escape");

    // The worklist report: no Critical Miss, nothing called "the read", one card per line with the line quoted.
    const report = page.getByTestId("worklist-report");
    await expect(report).not.toContainText("Critical Miss");
    await expect(report).not.toContainText(/\bthe read\b/);
    // (The mock model writes a fixed report, so the quoted lines are the validator's job on the live route, not this spec's.)
    const cards = page.getByTestId("worklist-card");
    expect(await cards.count()).toBeGreaterThan(0);

    // The example composes from the candidate's answers only: Copy appears once every blank is filled, and
    // the composed line is the example with the answers in its blanks, word for word.
    if (await page.locator("html").getAttribute("data-identity") === "cadence") {
      await page.getByTestId("worklist-add").first().click();
    }
    const card = cards.filter({ has: page.getByTestId("worklist-blank") }).first();
    const blanks = card.getByTestId("worklist-blank");
    await expect(blanks.first()).toBeVisible();
    const blankCount = await blanks.count();
    expect(blankCount).toBeGreaterThan(0);
    await expect(card.getByTestId("worklist-copy")).toHaveCount(0);
    await blanks.first().fill("3 launch teams");
    await expect(blanks.first()).toHaveValue("3 launch teams");
    if (blankCount > 1) await expect(card.getByTestId("worklist-copy")).toHaveCount(0);
    for (let index = 1; index < blankCount; index += 1) await blanks.nth(index).fill(`answer ${index}`);
    await expect(card.getByTestId("worklist-copy")).toBeVisible();
    await expect(card.getByTestId("worklist-copy")).toHaveAccessibleName("Copy and keep");
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
    await card.getByTestId("worklist-use").click();
    await expect(page.getByTestId("finished-line")).toContainText("3 launch teams");
    await expect(card).toContainText("Before you copy it, check that it still says exactly what you did.");

    // Report recovery does not include the answers typed into this tab.
    await expect(card).toContainText("Your answers stay in this tab until you save the report.");
    await expect(card.getByTestId("worklist-kept")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Send feedback", exact: true })).toHaveCount(0);
  });

  test("5. guest save prompt opens only after Save this version and requires verified sign-in", async ({ page }) => {
    test.skip(anonymousLedgerUnavailable, ANONYMOUS_LEDGER_SKIP);
    await runAnonymousReview(page, "198.51.100.5");
    const saveDialog = page.getByRole("dialog", { name: /Save this report/i });
    const keepReport = page.getByTestId("workspace-keep-report");
    await expect(keepReport).toBeVisible();
    await page.waitForTimeout(5_500);
    await expect(saveDialog).toHaveCount(0);
    await keepReport.click();
    await expect(saveDialog.getByRole("heading", { name: "Save this report" })).toBeVisible({ timeout: 15_000 });
    await expect(saveDialog.getByText("Saving keeps the report, quoted resume excerpts, a short resume preview, and any job description you added in your account. You can delete the saved report at any time.", { exact: true })).toBeVisible();
    await saveDialog.getByRole("button", { name: /Sign in to save/i }).click();
    // The sign-in dialog is named for what the visitor is doing.
    const authDialog = page.getByRole("dialog").filter({ has: page.locator("#auth-email") });
    await expect(authDialog).toBeVisible();
    await expect(authDialog).toHaveAccessibleName("Save this report");
    await expect(authDialog).toHaveAccessibleDescription("Use your email to receive a secure one-time sign-in code.");
    await expect(authDialog.locator("#auth-email")).toBeVisible();
    await expect(authDialog.getByRole("button", { name: /Send sign-in code/i })).toBeVisible();
  });

  test("6. extension deep links land on the real auth flow with the intended next path", async ({ page }) => {
    await page.goto("/auth?from=extension&next=/jobs");
    await expect(page).toHaveURL(/\/auth\?from=extension&next=\/jobs/);
    // The sign-in form is client-rendered; before hydration settles a dev server can briefly show it twice.
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
    await expect(page.locator("#auth-email")).toHaveCount(1);
    await expect(page.locator("#auth-email")).toBeVisible();
    await expect(page.getByRole("button", { name: /Send sign-in code/i })).toBeVisible();
  });

  test("7. report history sends anonymous users into an auth-protected flow", async ({ page }) => {
    await page.goto("/reports");
    await expect(page).toHaveURL(/\/auth\?from=reports&next=\/reports/);
    await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
    await expect(page.locator("#auth-email")).toHaveCount(1);
    await expect(page.locator("#auth-email")).toBeVisible();
  });

  test("8. jobs tracker stays outside the public preview", async ({ request }) => {
    const [jobsResponse, jobDetailResponse] = await Promise.all([
      request.get("/jobs"),
      request.get("/jobs/sample-job-id"),
    ]);
    expect(jobsResponse.status()).toBe(404);
    expect(jobDetailResponse.status()).toBe(404);
  });

  test("9. settings keeps sensitive controls behind a sign-in gate", async ({ page }) => {
    await page.goto("/settings/account");
    await expect(page.getByRole("heading", { name: "Settings", exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Sign in to open settings/i })).toBeVisible();
    // The header carries its own Sign in link; the gate's action lives in the page body.
    const gate = page.locator("#main-content");
    await expect(gate.getByRole("link", { name: /^Sign in$/i })).toHaveAttribute("href", /next=%2Fsettings%2Faccount/);
    await expect(gate.getByRole("link", { name: /Back to workspace/i })).toBeVisible();
  });

  test("10. anonymous attack paths are blocked cleanly by save and checkout APIs", async ({ request }) => {
    const saveResponse = await request.post("/api/reports", {
      data: {
        report: {
          score: 86,
          summary: "mock",
        },
      },
    });
    expect(saveResponse.status()).toBe(401);
    const saveJson = await saveResponse.json();
    expect(saveJson.errorCode).toBe("AUTH_REQUIRED");
    expect(saveJson.message).toMatch(/sign-in/i);

    const checkoutResponse = await request.post("/api/checkout", {
      data: {
        tier: "30d",
        source: "pricing",
        email: "test@example.com",
      },
    });
    expect(checkoutResponse.status()).toBe(503);
    const checkoutJson = await checkoutResponse.json();
    expect(checkoutJson.ok).toBe(false);
    expect(checkoutJson.message).toMatch(/temporarily unavailable/i);
  });

  test("11. an exhausted anonymous allowance offers an account check before payment", async ({ page }) => {
    await page.route("**/api/free-status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          free_uses_left: 0,
          free_uses_remaining: 0,
          source: "test",
        }),
      });
    });

    await openPasteMode(page);
    // A shared network says nothing about this visitor’s account balance.
    await expect(page.getByText("Sign in to check for a free report")).toBeVisible();
    await page.getByTestId("workspace-resume-text").fill(RESUME_TEXT);
    await page.getByTestId("workspace-role-toggle").click();
    await page.getByTestId("workspace-job-description").fill(JOB_DESCRIPTION);
    await page.getByTestId("workspace-run-report").click();

    const paywall = page.getByRole("dialog", { name: "You may still have a free report" });
    await expect(paywall).toBeVisible();
    await expect(paywall).not.toContainText("Your existing report stays available");
    await expect(paywall).toContainText("Someone else may have started a free report on this device or network.");
    await expect(paywall.getByRole("button", { name: "Back to my resume" })).toBeVisible();
    await expect(paywall.getByRole("button", { name: "Back to my report" })).toHaveCount(0);

    await paywall.getByRole("button", { name: "Sign in to check" }).click();
    const signIn = page.getByRole("dialog", { name: "Check for a free report" });
    await expect(signIn).toBeVisible();
    await expect(signIn.getByLabel("Email address", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(signIn).toHaveCount(0);
    await expect(page.getByTestId("workspace-resume-text")).toHaveValue(RESUME_TEXT);
  });

  test("12. the original anonymous report survives reload, sign-in and a second session", async ({ page, baseURL }) => {
    test.skip(anonymousLedgerUnavailable, ANONYMOUS_LEDGER_SKIP);
    test.setTimeout(120_000);
    const fixture = process.env.RIYP_HISTORY_FIXTURE;
    expect(fixture, "Run with npm run launch:redteam to start isolated account storage").toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(baseURL).toMatch(/^http:\/\/localhost:\d+$/);
    const browserErrors: string[] = [];
    page.on("pageerror", error => browserErrors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error") browserErrors.push(message.text());
    });

    // Permit the local auth provider only in this browser, without changing the app's CSP.
    await page.route(url => url.origin === baseURL && url.pathname !== "/", async route => {
      if (route.request().resourceType() !== "document") return route.fallback();
      const response = await route.fetch({ maxRedirects: 0 });
      const headers = response.headers();
      headers["content-security-policy"] = headers["content-security-policy"].replace("connect-src ", `connect-src ${fixture} `);
      await route.fulfill({ response, headers });
    });
    // Relay browser identity reads to the same loopback service as the server.
    await page.route(`${fixture}/auth/v1/user`, async route => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), "access-control-allow-origin": baseURL! } });
    });
    // No outbound email. Both code verifications and sign-out use the real Next routes.
    await page.route("**/api/auth/send-code", route => route.fulfill({ json: { ok: true } }));
    async function signIn() {
      await expect(page.locator("#auth-email")).toHaveCount(1);
      await page.locator("#auth-email").fill("history@example.test");
      await page.getByRole("button", { name: /Send sign-in code/i }).click();
      const verified = page.waitForResponse("**/api/auth/verify-code");
      await page.locator("#auth-code").fill("12345678");
      expect((await verified).status()).toBe(200);
    }

    let generations = 0;
    page.on("request", request => {
      if (request.method() === "POST" && /^\/api\/resume-feedback(?:-stream)?$/.test(new URL(request.url()).pathname)) generations++;
    });
    // Chromium can discard a consumed streaming body. Inspect the actual Next
    // response once and forward it unchanged, including its recovery cookie.
    let stream = "";
    await page.route("**/api/resume-feedback-stream", async route => {
      const response = await route.fetch();
      stream = await response.text();
      await route.fulfill({ response });
    });
    const employer = "Northlight Cooperative | Operations Manager | 2022–Present";
    const previousEmployer = "Pine Bridge Workshop | Coordinator | 2019–2022";
    const quote = "Documented the workflow and trained the support team on customer onboarding.";
    const secondQuote = "Ran weekly onboarding reviews with account managers and kept the checklist current.";
    await runAnonymousReview(page, "198.51.100.12", [
      "Riley Morgan", "Customer Operations", "riley@example.test", "EXPERIENCE",
      employer, quote, secondQuote, previousEmployer,
      "Coordinated client visits, tracked orders and reconciled invoices.",
    ].join("\n"));
    const original = stream.trim().split("\n").map(line => JSON.parse(line))
      .find(event => event.type === "complete");
    expect(original).toBeDefined();
    expect(original.recovery_id).toEqual(expect.any(String));
    expect(original.report_id).toBeNull();
    expect(original.data.score).toEqual(expect.any(Number));
    const opening = page.locator("#section-first-impression");
    expect(original.data.verdict).toBeTruthy();
    expect(original.data.display_context.name).toBe("Riley Morgan");
    expect(JSON.stringify(original.data.display_context)).not.toContain("riley@example.test");
    const checkOriginal = async () => {
      const article = page.getByRole("article");
      await expect(article.getByText("Riley Morgan", { exact: true })).toBeVisible();
      // The opening can repeat one line. Check the quote and its neighbor on the cards themselves.
      const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
      const evidence = cadence ? article.getByTestId("worklist-card") : article;
      await expect(evidence.getByText(employer, { exact: true })).toBeVisible();
      await expect(evidence.getByText(previousEmployer, { exact: true })).toBeVisible();
      for (const line of [quote, secondQuote]) {
        await expect(evidence.getByText(line, { exact: true })).toHaveCount(2);
      }
      await expect(opening.getByTestId("worklist-score")).toHaveText(String(original.data.score));
      const verdict = await opening.locator("h1, [data-testid=worklist-verdict-rest]").allTextContents();
      expect(verdict.join(" ").replace(/\s+/g, " ").trim()).toBe(original.data.verdict.replace(/\s+/g, " ").trim());
    };
    await checkOriginal();

    const restored = page.waitForResponse(response =>
      response.url().includes("/api/reports/recovery?") && response.status() === 200, { timeout: 20_000 });
    await page.reload();
    expect(await (await restored).json()).toMatchObject({ recovery_id: original.recovery_id, report: original.data });
    await checkOriginal();
    await page.getByTestId("workspace-keep-report").click();
    await page.getByRole("button", { name: /Sign in to save/i }).click();
    const saved = page.waitForResponse(response =>
      response.url().endsWith("/api/reports/recovery") && response.request().method() === "POST");
    await signIn();
    const claim = await saved;
    expect(claim.request().postDataJSON()).toEqual({ recovery_id: original.recovery_id });
    expect(claim.status()).toBe(200);
    const { reportId, recovery_id } = await claim.json();
    expect(recovery_id).toBe(original.recovery_id);
    expect(reportId).toEqual(expect.any(String));
    await checkOriginal();

    async function openOriginal() {
      await expect(page).toHaveURL("/reports");
      await expect(page.getByRole("button", { name: "Open account menu" })).toBeVisible();
      const latest = page.getByRole("region", { name: "Your latest report" });
      await expect(latest).toContainText(worklistBandFor(original.data.score).name);
      const open = page.locator('a[href^="/reports/"]');
      await expect(open).toHaveCount(1);
      await expect(open).toHaveAttribute("href", `/reports/${reportId}`);
      const [detail] = await Promise.all([
        page.waitForResponse(`**/api/reports/${reportId}`, { timeout: 20_000 }),
        open.click(),
      ]);
      expect(detail.status()).toBe(200);
      await expect(page).toHaveURL(`/reports/${reportId}`);
      await checkOriginal();
      expect((await detail.json()).report).toEqual({ ...original.data, report_id: reportId });
    }
    await page.goto("/reports");
    await openOriginal();
    // On a Cadence report the report tabs take the account menu's place.
    // Both the signed-in desktop menu and the report drawer must sign out.
    const inDrawer = await page.locator("html").getAttribute("data-identity") === "cadence";
    await page.getByRole("button", { name: inDrawer ? "Open navigation" : "Open account menu" }).click();
    const [signedOut] = await Promise.all([
      page.waitForResponse("**/api/auth/sign-out"),
      page.getByRole(inDrawer ? "button" : "menuitem", { name: /Sign out/i }).click(),
    ]);
    expect(signedOut.status()).toBe(200);
    // Development can recompile the landing page after the report routes.
    await page.waitForURL("/", { waitUntil: "commit", timeout: 45_000 });
    expect((await page.request.get(`/api/reports/${reportId}`)).status()).toBe(401);
    await page.goto("/reports");
    await expect(page).toHaveURL(/\/auth\?from=reports&next=\/reports/);
    await signIn();
    await openOriginal();
    const absent = await page.request.get("/api/reports/00000000-0000-4000-8000-000000000001");
    expect(absent.status()).toBe(404);
    expect((await absent.json()).errorCode).toBe("REPORT_NOT_FOUND");
    expect(generations).toBe(1);
    expect(browserErrors).toEqual([]);
  });
});
