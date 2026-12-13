import fs from "fs";
import path from "path";

import { expect, test, type Page } from "@playwright/test";

import { ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY } from "../../lib/reports/anonymous-report-recovery-client";
import type { UnlockSection } from "../../lib/unlock/unlockContext";
import { ResumeFeedbackResponseSchema } from "../../lib/validation/schemas";
import { schemaValidReport } from "../helpers/report-fidelity-fixture";

type UnlockExpectation = Readonly<{
  title: string;
}>;

// The title is the only thing that changes with the section; the list and price are the same every time.
const EXPECTED_UNLOCK_COPY = {
  evidence_ledger: { title: "Would a recruiter still ask the same question?" },
  bullet_upgrades: { title: "How do your new lines read together?" },
  missing_wins: { title: "What stands out now?" },
  job_alignment: { title: "Have a particular job in mind?" },
  export_pdf: { title: "PDFs are included when you sign in." },
} as const satisfies Record<UnlockSection, UnlockExpectation>;

const UNLOCK_SECTIONS = Object.keys(EXPECTED_UNLOCK_COPY) as UnlockSection[];
const PAYWALL_VIEWPORTS = [
  { label: "desktop", width: 1440, height: 900 },
  { label: "mobile", width: 390, height: 844 },
] as const;

const RESUME_TEXT = `ALEX RIVERA
Senior Program Manager

Led cross-functional launches across product, operations, and support teams.
Built review cadences, clarified ownership, and kept deadlines on track.
Reduced rework by creating clearer launch checklists and decision logs.
Partnered with stakeholders to surface risks, unblock decisions, and drive execution.
`;

const JOB_DESCRIPTION = `We are hiring a Senior Program Manager to run complex B2B SaaS launches.
Coordinate cross-functional teams, manage stakeholder communication, track risks,
and improve launch operations with measurable process improvements.`;

const MOCK_COMPLETE_REPORT = ResumeFeedbackResponseSchema.parse(schemaValidReport);

const PAID_PASS_EXPIRES_AT = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

const MOCK_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "paid-candidate@example.test",
  email_confirmed_at: "2026-07-31T12:00:00.000Z",
  phone: "",
  confirmed_at: "2026-07-31T12:00:00.000Z",
  last_sign_in_at: "2026-07-31T12:00:00.000Z",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  identities: [],
  created_at: "2026-07-31T12:00:00.000Z",
  updated_at: "2026-07-31T12:00:00.000Z",
  is_anonymous: false,
};

function encodeBase64Url(value: string) {
  return Buffer.from(value).toString("base64url");
}

function createMockPaidSession() {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const accessToken = [
    encodeBase64Url(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    encodeBase64Url(JSON.stringify({
      sub: MOCK_USER.id,
      aud: "authenticated",
      role: "authenticated",
      email: MOCK_USER.email,
      iat: nowSeconds,
      exp: nowSeconds + 60 * 60,
      aal: "aal1",
      session_id: "22222222-2222-4222-8222-222222222222",
    })),
    "test-signature",
  ].join(".");

  return {
    access_token: accessToken,
    refresh_token: "mock-refresh-token",
    expires_in: 60 * 60,
    expires_at: nowSeconds + 60 * 60,
    token_type: "bearer",
    user: MOCK_USER,
  };
}

async function fillAnonymousReview(page: Page, forwardedFor = "198.51.100.144") {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": forwardedFor });
  await page.route("**/auth/v1/user", async (route) => {
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ message: "Auth session missing" }),
    });
  });
  await page.goto("/workspace");
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("workspace-paste-mode").click();
  await expect(page.getByTestId("workspace-resume-text")).toBeVisible();
  await page.getByTestId("workspace-resume-text").fill(RESUME_TEXT);
  await page.getByTestId("workspace-role-toggle").click();
  await page.getByTestId("workspace-job-description").fill(JOB_DESCRIPTION);
}

async function runAnonymousReview(page: Page) {
  await fillAnonymousReview(page);
  const run = page.getByTestId("workspace-run-report");
  await expect(run).toHaveAccessibleName("Get your free report");
  await expect(run).toBeEnabled();
  await run.click();
  await expect(page.locator("#section-first-impression h1")).toBeVisible({ timeout: 35_000 });

  const maybeLater = page.getByRole("button", { name: "Maybe later" });
  if (await maybeLater.isVisible()) {
    await maybeLater.click();
  }
}

async function installPaidAuthMocks(page: Page) {
  const requests = { verifiedUser: 0, passes: 0 };
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is required for the paid-decision UI test");
  }

  const session = createMockPaidSession();
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  const cookieName = `sb-${projectRef}-auth-token`;
  const cookieValue = `base64-${encodeBase64Url(JSON.stringify(session))}`;

  await page.addInitScript(({ name, value }) => {
    document.cookie = `${name}=${value}; Path=/; SameSite=Lax`;
  }, { name: cookieName, value: cookieValue });

  await page.route("**/auth/v1/user", async (route) => {
    requests.verifiedUser += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_USER),
    });
  });
  await page.route("**/auth/v1/token*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(session),
    });
  });
  await page.route("**/api/passes", async (route) => {
    requests.passes += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        passes: [{
          id: "pass_test_job_search",
          tier: "30d",
          uses_remaining: 5,
          expires_at: PAID_PASS_EXPIRES_AT,
          revoked_at: null,
        }],
      }),
    });
  });
  await page.route("**/api/free-status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, free_uses_left: 0, free_uses_remaining: 0 }),
    });
  });
  return Object.assign(requests, { cookieName, cookieValue, session });
}

test.describe("paid decision boundary", () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(() => {
    expect(process.env.NEXT_PUBLIC_ENABLE_BILLING_UNLOCK).toBe("true");
  });

  test.beforeEach(async ({ page, baseURL }) => {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL is required for the paid-decision UI test");
    // Later endpoint-specific routes fulfill the expected auth calls. Any
    // unexpected provider request must stay local to this mocked UI contract.
    const origin = new URL(supabaseUrl).origin;
    // A same-origin test proxy also serves Next. Block provider requests
    // there without intercepting application pages, scripts or styles.
    if (baseURL && origin === new URL(baseURL).origin) {
      await page.route(`${origin}/{auth,rest,storage,functions,realtime}/v1/**`, route => route.abort("blockedbyclient"));
    } else {
      await page.route(`${origin}/**`, route => route.abort("blockedbyclient"));
    }
  });

  test("every retained unlock context renders its unique complete-report decision", async ({ page }) => {
    expect(new Set(UNLOCK_SECTIONS.map((section) => EXPECTED_UNLOCK_COPY[section].title)).size).toBe(UNLOCK_SECTIONS.length);

    let reportCompleted = false;
    let streamRequests = 0;
    let submittedRecoveryId: string | null = null;
    let submittedOperationId: string | null = null;
    const freeStatusResponses: number[] = [];

    await page.route("**/api/free-status", async (route) => {
      const remaining = reportCompleted ? 0 : 1;
      freeStatusResponses.push(remaining);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, free_uses_left: remaining, free_uses_remaining: remaining }),
      });
    });

    await page.route("**/api/resume-feedback-stream", async (route) => {
      streamRequests += 1;
      const requestBody = route.request().postDataJSON() as { recovery_id?: unknown; operation_id?: unknown };
      submittedRecoveryId = typeof requestBody.recovery_id === "string" ? requestBody.recovery_id : null;
      submittedOperationId = typeof requestBody.operation_id === "string" ? requestBody.operation_id : null;
      const recoveryId = submittedRecoveryId;
      reportCompleted = true;

      await route.fulfill({
        status: 200,
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          "x-request-id": "paid-decision-ui-test",
          "x-riyp-recovery-id": recoveryId || "",
        },
        body: [
          JSON.stringify({
            type: "meta",
            request_id: "paid-decision-ui-test",
            access: "free_full",
            access_tier: "free_full",
            user: null,
            has_job_description: true,
            bypass: false,
            attempt_consumed: false,
            attempt_disposition: "pending",
            recovery_id: recoveryId,
          }),
          JSON.stringify({
            type: "complete",
            ok: true,
            data: MOCK_COMPLETE_REPORT,
            report_id: null,
            report_receipt: null,
            recovery_id: recoveryId,
            operation_id: null,
            free_run_index: 1,
            free_uses_remaining: 0,
          }),
          "",
        ].join("\n"),
      });
    });

    const checkoutRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/checkout") {
        checkoutRequests.push(request.url());
      }
    });

    await runAnonymousReview(page);
    expect(streamRequests).toBe(1);
    expect(submittedRecoveryId).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/i);
    expect(submittedOperationId).toBe(submittedRecoveryId);
    expect(freeStatusResponses).toContain(1);
    await expect.poll(() => freeStatusResponses.includes(0)).toBe(true);
    expect(await page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw).recoveryId : null;
    }, ANONYMOUS_REPORT_RECOVERY_STORAGE_KEY)).toBe(submittedRecoveryId);

    const purchaseButton = page
      .getByTestId("post-report-purchase-decision")
      .getByRole("button", { name: /Get 5 more reports · \$29/ });

    for (const viewport of PAYWALL_VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      for (const section of UNLOCK_SECTIONS) {
        const expected = EXPECTED_UNLOCK_COPY[section];
        await page.evaluate((unlockSection) => {
          localStorage.setItem("riyp_unlock_context", JSON.stringify({
            section: unlockSection,
            timestamp: Date.now(),
          }));
        }, section);

        await purchaseButton.click();
        const dialog = page.getByRole("dialog", { name: expected.title });
        await expect(dialog, `${viewport.label}/${section}: unique modal opens`).toBeVisible();
        await expect(dialog.getByRole("heading", { name: expected.title, exact: true })).toBeVisible();
        await expect(dialog).toContainText("Your free report is complete. Nothing is held back.");
        await expect(dialog).toContainText("Use a Job Search Pass to review your edits or tailor your resume to another job.");
        await expect(dialog).toContainText("5 more complete reports");
        await expect(dialog).toContainText("$29");
        await expect(dialog).toContainText("90 days");
        await expect(dialog).toContainText("no automatic renewal", { ignoreCase: true });

        const dialogText = await dialog.innerText();
        expect(dialogText).not.toMatch(/rest of|see all|full role|remaining (?:evidence|rewrites|questions)|anything looks locked/i);
        expect(checkoutRequests, `${viewport.label}/${section}: no checkout before submission`).toHaveLength(0);

        if (viewport.label === "mobile") {
          const scrollState = await dialog.evaluate((element) => {
            element.scrollTop = element.scrollHeight;
            return {
              canScroll: element.scrollHeight > element.clientHeight,
              atBottom: Math.abs(element.scrollHeight - element.clientHeight - element.scrollTop) <= 1,
            };
          });
          // The dialog may fit without scrolling; either way its last controls must be reachable.
          expect(scrollState.atBottom, `${section}: mobile dialog reaches legal controls (scrolls: ${scrollState.canScroll})`).toBe(true);
          await expect(dialog.getByRole("button", { name: "Restore access" })).toBeVisible();
          await expect(dialog.getByText(/Stripe handles payment. You can request a full refund within 14 calendar days of purchase if you haven’t used a paid report/)).toBeVisible();
        }

        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
    }

    expect(checkoutRequests).toHaveLength(0);
  });

  test("a repeated identity handshake gives one definite no-use message", async ({ page }) => {
    let handshakeRequests = 0;
    await page.route("**/api/resume-feedback-stream", async (route) => {
      handshakeRequests += 1;
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          type: "error",
          errorCode: "ANONYMOUS_IDENTITY_REQUIRED",
          message: "Your browser identity could not be confirmed.",
          access_consumed: false,
        }),
      });
    });

    await fillAnonymousReview(page, "198.51.100.145");
    await page.getByTestId("workspace-run-report").click();

    const failureToast = page.locator("[data-sonner-toast]").filter({ hasText: "We couldn’t finish your report" });
    await expect(failureToast).toHaveCount(1);
    // A signed-out visitor only has the free report, and hears the outcome once.
    await expect(failureToast).toContainText("This didn't use your free report.");
    expect((await failureToast.innerText()).split("didn't use").length - 1).toBe(1);
    await expect(failureToast).not.toContainText("couldn't tell whether this used", { ignoreCase: true });
    expect(handshakeRequests).toBe(2);
  });

  test("an identity handshake followed by a limit response opens the pass decision", async ({ page }) => {
    let requests = 0;
    await page.route("**/api/resume-feedback-stream", async (route) => {
      requests += 1;
      const requestBody = route.request().postDataJSON() as { operation_id?: string };
      if (requests === 1) {
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            type: "error",
            errorCode: "ANONYMOUS_IDENTITY_REQUIRED",
            message: "Your browser identity is ready.",
            access_consumed: false,
          }),
        });
        return;
      }
      await route.fulfill({
        status: 402,
        contentType: "application/json",
        body: JSON.stringify({
          type: "error",
          errorCode: "PAYWALL_REQUIRED",
          message: "You've used your free report.",
          access_consumed: false,
          operation_id: requestBody.operation_id,
        }),
      });
    });

    await fillAnonymousReview(page, "198.51.100.146");
    await page.getByTestId("workspace-run-report").click();

    // Check eligibility before asking a visitor on a shared network to pay.
    const paywall = page.getByRole("dialog", { name: "You may still have a free report" });
    await expect(paywall).toBeVisible();
    await expect(paywall).toContainText("Someone else may have started a free report on this device or network.");
    await expect(paywall.getByTestId("paywall-free-sign-in").getByRole("button", { name: "Sign in to check" })).toBeVisible();
    await expect(paywall.getByRole("button", { name: "Continue to checkout" })).toBeVisible();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: "We couldn’t finish your report" })).toHaveCount(0);
    expect(requests).toBe(2);
  });

  for (const tier of ["monthly", "lifetime"] as const) {
    test(`${tier} access replaces an open guest checkout after retry`, async ({ page }) => {
      const attempts: string[] = [];
      await page.route(/\/api\/(?:checkout|resume-feedback-stream)$/, route => {
        attempts.push(route.request().url());
        return route.abort();
      });
      await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 0, free_uses_remaining: 0 } }));
      await fillAnonymousReview(page);
      await expect(page.locator("#workspace-run-hint")).toContainText("Sign in to check for a free report");
      await page.getByTestId("workspace-run-report").click();
      const checkout = page.getByRole("button", { name: "Continue to checkout" });
      await expect(checkout).toBeVisible();

      // Simulate signing in on a second tab while this tab still shows the guest offer.
      const { cookieName, cookieValue, session } = await installPaidAuthMocks(page);
      let passLookups = 0;
      await page.route("**/api/reports*", route => route.fulfill({ json: { ok: true, reports: [] } }));
      await page.route("**/api/passes", route => {
        passLookups += 1;
        if (passLookups === 1) return route.fulfill({ status: 503, json: { ok: false } });
        return route.fulfill({ json: { ok: true, passes: [{ tier, expires_at: PAID_PASS_EXPIRES_AT }] } });
      });
      await page.evaluate(({ cookieName, cookieValue, session }) => {
        document.cookie = [cookieName + "=" + cookieValue, "Path=/", "SameSite=Lax"].join("; ");
        const channel = new BroadcastChannel(cookieName);
        channel.postMessage({ event: "SIGNED_IN", session });
        channel.close();
      }, { cookieName, cookieValue, session });
      await expect.poll(() => passLookups).toBe(1);
      await expect(checkout).toHaveCount(0);
      await page.getByRole("dialog").getByRole("button", { name: "Check my account again" }).click();
      const included = page.getByRole("dialog", { name: "Your next review is included." });
      await expect(included).toBeVisible();
      await expect(included).toContainText(tier === "lifetime" ? "You have lifetime access." : "Your monthly plan is active.");
      await expect(checkout).toHaveCount(0);
      await included.getByRole("button", { name: "Back to my resume" }).click();
      await expect(page.getByTestId("workspace-resume-text")).toHaveValue(RESUME_TEXT);
      await expect(page.getByTestId("workspace-run-report")).toBeEnabled();
      expect(attempts).toHaveLength(0);
    });
  }

  for (const saveTiming of ["while visible", "after dismissal"] as const) {
    test(`mocked paid confirmation preserves the report and pass notice when receipt save finishes ${saveTiming}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const accountRequests = await installPaidAuthMocks(page);

      const sampleReport = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", "sample", "jordan-miller-report.v2.json"), "utf8"));
      const existingReport = {
        ...sampleReport,
        // Exercise actual receipt-save restoration, even if the sample gains an ID.
        id: undefined,
        report_id: undefined,
        recovery_id: undefined,
        report_receipt: "synthetic-checkout-report-receipt",
        score: 73,
        first_impression: "Existing report marker: the checkout round trip kept this recruiter read unchanged.",
        first_impression_takeaway: "Existing report takeaway marker: checkout preserved this exact opening read.",
        top_fixes: [
          {
            ...sampleReport.top_fixes[0],
            fix: "Existing report fix marker: preserve this exact recommendation after confirmation.",
          },
          ...sampleReport.top_fixes.slice(1),
        ],
      };

      const initialDismissalMemory = saveTiming === "while visible" ? "{invalid-json" : JSON.stringify({ current: true });
      await page.addInitScript(({ workspaceState, dismissalMemory }) => {
        sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify(workspaceState));
        // Corrupt memory or the retired shared "current" key cannot suppress a new notice.
        localStorage.setItem("riyp_dismissed_unlock_banners:v1", dismissalMemory);
      }, {
        workspaceState: {
          report: existingReport,
          resumeText: "Synthetic existing resume text",
          jobDescription: "Synthetic existing job description",
          timestamp: Date.now(),
        },
        dismissalMemory: initialDismissalMemory,
      });

      const storedReportId = "123e4567-e89b-42d3-a456-426614174000";
      let finishReceiptSave!: () => void;
      const receiptSaveReleased = new Promise<void>((resolve) => { finishReceiptSave = resolve; });
      let receiptSaveRequests = 0;
      let receiptSaveBody: unknown;
      await page.route("**/api/reports", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        receiptSaveRequests += 1;
        receiptSaveBody = route.request().postDataJSON();
        await receiptSaveReleased;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true, reportId: storedReportId }),
        });
      });

      await page.route(`**/api/reports/${storedReportId}`, (route) => route.fulfill({
        json: { ok: true, report: { ...existingReport, report_id: storedReportId }, lineAnswers: null },
      }));

      const dismissalFor = (reportId: string) => page.evaluate((id) => {
        const stored = JSON.parse(localStorage.getItem("riyp_dismissed_unlock_banners:v1") || "{}");
        return stored[id] === true;
      }, reportId);

      let confirmationRequests = 0;
      let checkoutRequests = 0;
      let generationRequests = 0;
      page.on("request", (request) => {
        const pathname = new URL(request.url()).pathname;
        if (pathname === "/api/billing/confirm") confirmationRequests += 1;
        if (pathname === "/api/checkout") checkoutRequests += 1;
        if (pathname === "/api/resume-feedback" || pathname === "/api/resume-feedback-stream") {
          generationRequests += 1;
        }
      });

      await page.route("**/api/billing/confirm", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            state: "unlocked",
            pending: false,
            status: "complete",
            message: "Access unlocked.",
            pass: {
              id: "pass_test_job_search",
              tier: "30d",
              expires_at: PAID_PASS_EXPIRES_AT,
              uses_remaining: 5,
              active: true,
            },
          }),
        });
      });

      await page.goto("/purchase/confirmed?session_id=cs_test_mocked_confirmation&tier=30d&source=paywall&unlock=job_alignment");
      await expect(page.getByRole("heading", { name: "Your purchase is confirmed." })).toBeVisible();
      await expect.poll(() => accountRequests.verifiedUser).toBeGreaterThan(0);
      await expect.poll(() => accountRequests.passes).toBeGreaterThan(0);
      await expect(page.getByText("You can run a report on this account. Check Billing to see purchases linked to your sign-in email.", { exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => {
        const stored = localStorage.getItem("riyp_unlock_context");
        return stored ? JSON.parse(stored).section : null;
      })).toBe("job_alignment");

      const openStudio = page.getByRole("link", { name: "Open workspace", exact: true });
      await expect(openStudio).toBeVisible({ timeout: 15_000 });
      await Promise.all([
        page.waitForURL(/\/workspace$/, { timeout: 30_000 }),
        openStudio.click(),
      ]);
      const destination = page.getByRole("region", { name: "Save your report here?" });
      await expect(destination).toContainText(MOCK_USER.email);
      expect(receiptSaveRequests).toBe(0);
      await expect(page.locator("#section-first-impression h1")).toHaveCount(0);
      await destination.getByRole("button", { name: "Save to this account" }).click();
      await expect(page.getByText("Your report is back", { exact: true })).toBeVisible();
      await expect(page.getByTestId("score-band")).toContainText("Mostly clear");
      await expect(page.locator("#section-first-impression h1")).toHaveText(existingReport.first_impression);
      await expect(page.getByTestId("sample-start-report")).toHaveCount(0);
      await expect(page.getByTestId("sample-terminal-cta")).toHaveCount(0);
      await expect(page.locator("#section-fix-1")).toContainText(existingReport.top_fixes[0].fix);
      await expect(page.getByRole("navigation", { name: "Resume report sections" })
        .getByRole("button", { name: "Role fit", exact: true })).toHaveAttribute("aria-current", "location");

      const banner = page.getByTestId("pass-ready-banner");
      await expect(banner).toBeVisible({ timeout: 10_000 });
      const downloadPdf = banner.getByRole("button", { name: "Download PDF", exact: true });
      await expect(downloadPdf).toBeDisabled();
      await expect(downloadPdf).toHaveAccessibleDescription("Checking for saved answers…");
      await expect(banner.getByRole("heading", { name: "Your Job Search Pass is ready." })).toBeVisible();
      // The report markers above and zero generation requests below verify
      // restoration. The banner describes the purchased report allowance.
      await expect(banner).toContainText("Five more reports, good for 90 days.");
      await expect(banner).not.toContainText("Full report unlocked");
      await expect(banner).not.toContainText(/(?:unlock|locked|see the rest|remaining content)/i);
      const bannerShell = page.getByTestId("pass-ready-banner-shell");
      await expect(bannerShell).toBeVisible();
      await expect(bannerShell).toHaveAttribute("data-report-id", "unsaved");
      expect(await bannerShell.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);

      await expect.poll(() => page.evaluate(() => localStorage.getItem("riyp_unlock_context"))).toBeNull();
      await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("riyp_checkout_workspace") ?? "{}").accountId)).toBe(MOCK_USER.id);
      expect(confirmationRequests).toBe(1);
      expect(checkoutRequests).toBe(0);
      expect(generationRequests).toBe(0);

      await expect.poll(() => receiptSaveRequests).toBe(1);
      expect(receiptSaveBody).toMatchObject({ report: { report_receipt: existingReport.report_receipt, score: 73 } });
      if (saveTiming === "while visible") {
        const originalNotice = await bannerShell.elementHandle();
        const originalHeight = await bannerShell.evaluate((element) => element.getBoundingClientRect().height);
        finishReceiptSave();
        await expect(bannerShell).toHaveAttribute("data-report-id", storedReportId);
        await expect(bannerShell).toHaveCount(1);
        // Saving changes persistence identity, never the visible notice or its height.
        expect(await originalNotice!.evaluate((element) => element === document.querySelector('[data-testid="pass-ready-banner-shell"]'))).toBe(true);
        expect(await bannerShell.evaluate((element) => element.getBoundingClientRect().height)).toBeCloseTo(originalHeight, 1);
        await expect(page.getByRole("navigation", { name: "Resume report sections" })
          .getByRole("button", { name: "Role fit", exact: true })).toHaveAttribute("aria-current", "location");
        await expect(downloadPdf).toBeEnabled();
        await expect(downloadPdf).toHaveAccessibleDescription("");
        await page.route("**/api/export-pdf", route => route.fulfill({ contentType: "application/pdf", body: "mock" }));
        const [exportRequest] = await Promise.all([
          page.waitForRequest("**/api/export-pdf"), page.waitForEvent("download"), downloadPdf.click(),
        ]);
        expect(exportRequest.postDataJSON()).toEqual({ report_id: storedReportId });
        await banner.getByRole("button", { name: "Dismiss banner", exact: true }).click();
      } else {
        await banner.getByRole("button", { name: "Dismiss banner", exact: true }).click();
        await expect(bannerShell).toHaveCount(0);
        // An unsaved report's dismissal stays local until its stable identity arrives.
        expect(await page.evaluate(() => localStorage.getItem("riyp_dismissed_unlock_banners:v1"))).toBe(initialDismissalMemory);
        finishReceiptSave();
      }
      // The completed save must retain a prior dismissal under the real report ID.
      await expect.poll(() => dismissalFor(storedReportId)).toBe(true);
      await expect(bannerShell).toHaveCount(0);
      await expect(page.getByTestId("score-band")).toContainText("Mostly clear");
      await expect(page.locator("#section-first-impression h1")).toHaveText(existingReport.first_impression);
      await expect.poll(() => page.evaluate(() => sessionStorage.getItem("riyp_checkout_workspace"))).toBeNull();
      expect(receiptSaveRequests).toBe(1);
      expect(generationRequests).toBe(0);
    });
  }
});
