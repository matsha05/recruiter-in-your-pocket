import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled, isLaunchFlagEnabled } from "../../lib/launch/flags";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";
import { mergeLineAnswers } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import { ResumeFeedbackResponseSchema } from "../../lib/validation/resume-report-schema";
import jordan from "../../public/sample-report.json";
import { schemaValidReport } from "../helpers/report-fidelity-fixture";
import { installSignedInSession, TEST_USER } from "./signed-in-session";

const SOURCE = "Built customer workflows in HubSpot for 120 customers.";
const RESUME = `Alex Rivera\nCustomer Operations\nExperience\n${SOURCE}\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with account managers and kept the checklist current.`;
const V2 = ResumeFeedbackResponseSchema.parse({
  ...schemaValidReport,
  top_fixes: [{
    ...schemaValidReport.top_fixes[0],
    fix: "Put the HubSpot workflow first in the customer bullet.",
    evidence: { excerpt: SOURCE, section: "Experience" },
  }],
  rewrites: [],
});
const ANSWER = "for the onboarding team";
const ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";

async function mockGuest(page: Page, version: "v2" | "v3") {
  let done = false;
  await page.route("**/auth/v1/user", route => route.fulfill({ status: 401, json: { message: "Auth session missing" } }));
  await page.route("**/api/free-status", route => route.fulfill({
    json: { ok: true, free_uses_left: done ? 0 : 1, free_uses_remaining: done ? 0 : 1 },
  }));
  await page.route("**/api/revise-line", route => route.fulfill({ status: 503, body: "" }));
  await page.route("**/api/resume-feedback-stream", route => {
    done = true;
    const completed = {
      type: "complete", ok: true, data: version === "v2" ? V2 : MOCK_WORKLIST_REPORT,
      report_id: null, report_receipt: "mock-receipt", free_uses_remaining: 0,
      operation_id: route.request().postDataJSON().recovery_id,
    };
    return route.fulfill({ contentType: "text/event-stream", body: JSON.stringify(completed) + "\n" });
  });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  await page.getByTestId("workspace-paste-mode").click();
  await page.getByTestId("workspace-resume-text").fill(RESUME);
  await page.getByTestId("workspace-run-report").click();
  if (version === "v2") return page.getByTestId("lift-question").first().locator("input");
  const card = page.locator("#section-card-2");
  if (cadenceEnabled) await card.getByTestId("worklist-add").click();
  return card.getByTestId("worklist-blank").first();
}

test.beforeEach(async ({ page }) => {
  await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/api/auth/**", route => route.abort("blockedbyclient"));
  await page.route("**/api/checkout", route => route.abort("blockedbyclient"));
});

test("a guest can leave checkout and keep editing an unfinished rewrite", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_ENABLE_BILLING_UNLOCK !== "true", "Requires the checkout offer.");
  await page.setViewportSize({ width: 390, height: 844 });
  let requests = 0;
  page.on("request", request => { if (new URL(request.url()).pathname === "/api/checkout") requests++; });
  await mockGuest(page, "v3");
  const card = page.locator("#section-card-2");
  const blanks = card.getByTestId("worklist-blank");
  await blanks.first().fill("There were six of us.");
  await blanks.last().fill("fewer missed steps");
  const draft = "Trained the six-person support team to follow the new onboarding checklist.";
  const wording = card.getByTestId("worklist-wording");
  await wording.fill(draft);
  const offer = page.getByTestId("post-report-purchase-decision").getByRole("button").first();
  await offer.click();
  const guard = page.getByRole("dialog", { name: "Keep your draft?" });
  await expect(guard).toContainText("unsaved answers");
  await guard.getByRole("button", { name: "Continue without saving" }).click();
  await page.keyboard.press("Escape");
  await expect(wording).toHaveValue(draft);
  await offer.click();
  await guard.getByRole("button", { name: "Back to my report" }).click();
  await expect(wording).toHaveValue(draft);
  await card.getByRole("button", { name: "Use this wording" }).click();
  await offer.click();
  await expect(page.getByRole("dialog", { name: "Keep your answers?" })).toBeVisible();
  expect(requests).toBe(0);
});

for (const version of ["v2", "v3"] as const) {
  test(`${version} guest checkout protects the draft, supports sign-in, and forgets consent on dismissal`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let checkouts = 0;
    page.on("request", request => { if (new URL(request.url()).pathname === "/api/checkout") checkouts++; });
    const field = await mockGuest(page, version);
    const offer = page.getByTestId("post-report-purchase-decision").getByRole("button").first();
    const guard = page.getByRole("dialog", { name: "Keep your answers?" });
    const checkout = page.getByRole("button", { name: "Continue to checkout" });
    const access = page.getByText("Use an email you can access. You’ll sign in with it to use your pass.", { exact: true });
    await field.fill(ANSWER);
    if (!isLaunchFlagEnabled("billingUnlock")) {
      const ending = page.getByTestId("report-next-step");
      await expect(ending).toContainText("New passes are paused for now.");
      await expect(offer).toHaveCount(0);
      await expect(access).toHaveCount(0);
      await ending.getByRole("button", { name: "Save this report" }).click();
      await page.getByRole("dialog", { name: "Save this report" }).getByRole("button", { name: "Sign in to save" }).click();
      await expect(page.locator("#auth-email")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(field).toHaveValue(ANSWER);
      expect(checkouts).toBe(0);
      return;
    }
    await offer.click();
    await expect(guard).toContainText("Your answers aren’t saved with this report. You’ll lose them if you go to checkout.");
    await expect(checkout).toHaveCount(0);
    await guard.getByRole("button", { name: "Back to my report" }).click();
    await expect(field).toHaveValue(ANSWER);
    await offer.click();
    await guard.getByRole("button", { name: "Continue without saving" }).click();
    await expect(checkout).toBeVisible();
    await expect(access).toBeVisible();
    const email = page.getByRole("textbox", { name: "Your email", exact: true });
    await expect(email).toHaveAccessibleDescription(/You’ll sign in with it to use your pass\. Stripe handles payment\./);
    await page.keyboard.press("Escape");
    await offer.click();
    await guard.getByRole("button", { name: "Sign in to save" }).click();
    await expect(page.getByRole("textbox", { name: "Email address" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue(ANSWER);
    expect(await page.evaluate(value => JSON.stringify([localStorage, sessionStorage]).includes(value), ANSWER)).toBe(false);
    await field.fill("");
    await offer.click();
    await expect(checkout).toBeVisible();
    await expect(guard).toHaveCount(0);
    expect(checkouts).toBe(0);
  });
}

test("a claimed checkout receipt waits for the owner's saved answers and can retry a failed claim", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(url => url.origin !== origin, route => route.abort());
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [] } }));
  let exportRequests = 0;
  await page.route("**/api/export-pdf", route => {
    exportRequests++;
    return route.fulfill({ contentType: "application/pdf", body: "mock" });
  });
  const saved = { ...jordan, report_id: ID };
  const lineAnswers = mergeLineAnswers({}, worklistPatch(1, jordan.cards[1].example, ["contract reviews", "90% retention"], false));
  let attempts = 0;
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/reports", route => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(route.request().headers()["x-riyp-expected-user-id"]).toBe(TEST_USER.id);
    if (++attempts === 1) return route.fulfill({ status: 503, json: { ok: false, message: "We couldn’t save this report." } });
    return route.fulfill({ json: { ok: true, reportId: ID } });
  });
  await page.route(`**/api/reports/${ID}`, async route => {
    await ready;
    await route.fulfill({ json: { ok: true, report: saved, lineAnswers } });
  });
  await page.addInitScript(report => {
    sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
      report, resumeText: "", jobDescription: "", timestamp: Date.now(),
    }));
  }, { ...jordan, report_receipt: "mock-receipt" });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("worklist-card").nth(1);
  const choice = page.getByRole("region", { name: "Save your report here?" });
  await expect(choice).toContainText(TEST_USER.email);
  await expect(card).toHaveCount(0);
  expect(attempts).toBe(0);
  await choice.getByRole("button", { name: "Save to this account" }).click();
  const frozen = page.locator("[inert] [data-testid='worklist-card']");
  await expect(frozen.first()).toBeAttached();
  await expect(page.getByRole("button", { name: "Export report as PDF" })).toHaveCount(0);
  const pending = page.waitForRequest(`**/api/reports/${ID}`);
  await page.getByRole("alert").filter({ hasText: "We couldn’t save this report" }).getByRole("button", { name: "Try again" }).click();
  await pending;
  await expect(frozen.first()).toBeAttached();
  const commands = page.getByRole("dialog", { name: "Commands", exact: true });
  const exportPdf = commands.getByRole("option", { name: "Export PDF", exact: true });
  try {
    await page.keyboard.press("Control+k");
    await expect(commands.getByRole("option", { name: "Upload a resume" })).toBeVisible();
    await expect(exportPdf).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(commands).toBeHidden();
    // A stale palette action must not claim the receipt again or drop the saved answers.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("command-palette:action", { detail: "export-pdf" })));
    await expect(frozen.first()).toBeAttached();
  } finally {
    release();
  }
  await expect(frozen).toHaveCount(0);
  await expect(card.getByTestId("worklist-blank").first()).toHaveValue("contract reviews");
  await expect(card.getByTestId("worklist-blank").last()).toHaveValue("90% retention");
  await expect(card.getByTestId("worklist-add")).toHaveCount(0);
  expect(exportRequests).toBe(0);
  await page.keyboard.press("Control+k");
  await Promise.all([page.waitForEvent("download"), exportPdf.click()]);
  expect(exportRequests).toBe(1);
  expect(attempts).toBe(2);
});

for (const accountId of [undefined, "22222222-2222-4222-8222-222222222222"]) {
  test(`a ${accountId ? "different account’s" : "guest"} report stays private until the reader chooses where it belongs`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const origin = new URL(baseURL!).origin;
    await page.route(url => url.origin !== origin, route => route.abort());
    await installSignedInSession(page, { freeUsesLeft: 0 });
    await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [] } }));
    const attempts: string[] = [];
    await page.route(/\/api\/reports(?:\/recovery)?$/, route => {
      if (route.request().method() === "POST") attempts.push(route.request().url());
      return route.abort();
    });
    await page.addInitScript(({ report, accountId }) => {
      if (sessionStorage.getItem("checkout-return-seeded")) return;
      sessionStorage.setItem("checkout-return-seeded", "yes");
      sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
        report, accountId, resumeText: "private resume from another tab", jobDescription: "", timestamp: Date.now(),
      }));
    }, { report: { ...jordan, report_receipt: "mock-receipt" }, accountId });
    await page.goto("/workspace", { waitUntil: "domcontentloaded" });
    const prompt = page.getByRole("region", { name: accountId ? "This report belongs to another account." : "Save your report here?" });
    await expect(prompt).toBeVisible();
    await page.reload();
    await expect(prompt).toBeVisible();
    if (accountId) await expect(prompt.getByRole("button", { name: "Save to this account" })).toHaveCount(0);
    else await expect(prompt).toContainText(TEST_USER.email);
    await expect(page.getByTestId("worklist-report")).toHaveCount(0);
    await expect(page.getByText("private resume from another tab")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const fresh = prompt.getByRole("button", { name: "Start fresh" });
    await expect(fresh).toHaveAccessibleDescription("Starting fresh closes the earlier report in this tab.");
    await fresh.press("Enter");
    await expect(prompt).toHaveCount(0);
    await expect(page.locator('[data-visual-anchor="workspace-shell"] h1').first()).toBeFocused();
    await expect(page.getByTestId("worklist-report")).toHaveCount(0);
    expect(await page.evaluate(() => sessionStorage.getItem("riyp_checkout_workspace"))).toBeNull();
    expect(attempts).toEqual([]);
  });
}

test("a failed save keeps the checkout report with the chosen account through a refresh", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(url => url.origin !== origin, route => route.abort());
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [] } }));
  const owners: Array<string | undefined> = [];
  await page.route("**/api/reports", route => {
    if (route.request().method() !== "POST") return route.fallback();
    owners.push(route.request().headers()["x-riyp-expected-user-id"]);
    return owners.length === 1
      ? route.fulfill({ status: 409, json: { ok: false, errorCode: "ACCOUNT_CHANGED", message: "Your account changed. Please try again." } })
      : route.fulfill({ json: { ok: true, reportId: ID } });
  });
  await page.route(`**/api/reports/${ID}`, route => route.fulfill({ json: {
    ok: true, report: { ...jordan, report_id: ID }, lineAnswers: null,
  } }));
  await page.addInitScript(report => {
    if (sessionStorage.getItem("checkout-return-seeded")) return;
    sessionStorage.setItem("checkout-return-seeded", "yes");
    sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
      report, resumeText: "Fictional resume", jobDescription: "", timestamp: Date.now() - 2000,
    }));
  }, { ...jordan, report_receipt: "retry-receipt" });
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  const handoff = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("riyp_checkout_workspace") ?? "null"));
  const save = page.getByRole("button", { name: "Save to this account" });
  await expect(save).toBeVisible();
  const original = await handoff();
  await expect(save).toHaveAccessibleDescription(/candidate@example\.test/u);
  await save.press("Enter");
  const alert = page.getByRole("alert").filter({ hasText: "Your account changed" });
  await expect(alert).toBeVisible();
  await expect(alert).toBeFocused();
  expect(await handoff()).toEqual({ ...original, accountId: TEST_USER.id });
  await page.reload();
  await expect(save).toBeVisible();
  expect(owners).toEqual([TEST_USER.id]);
  await expect(page.getByTestId("worklist-report")).toHaveCount(0);
  await save.press("Enter");
  await expect(page.getByTestId("worklist-report")).toBeVisible();
  await expect(page.locator("#section-first-impression h1")).toBeFocused();
  await expect(page.getByRole("button", { name: "Export report as PDF" })).toBeEnabled();
  expect(owners).toEqual([TEST_USER.id, TEST_USER.id]);
  expect(await handoff()).toBeNull();
});
