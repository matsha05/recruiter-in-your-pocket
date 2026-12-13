import { expect, test, type Page } from "@playwright/test";
import { JOB_SEARCH_PASS_DECISION } from "../../lib/billing/pricing";
import jordan from "../../public/sample-report.json";
import { installSignedInSession } from "./signed-in-session";

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(url => url.origin !== origin || url.pathname.startsWith("/api/"), route => route.abort());
  await page.route(url => url.pathname === "/api/reports", route => route.fulfill({ json: { ok: true, reports: [] } }));
  await page.route("**/api/generation-status", route => route.fulfill({ json: { ok: true, paused: false } }));
});

async function openSample(page: Page) {
  await page.goto("/sample-report", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
}

async function expectOffer(page: Page, label: string, compact = label) {
  const cadence = await page.locator("html").getAttribute("data-identity") === "cadence";
  const narrow = (page.viewportSize()?.width ?? 1440) <= 960;
  await expect(page.getByTestId("sample-start-report")).toHaveAccessibleName(cadence && narrow ? compact : label);
  await expect(page.getByTestId("sample-terminal-cta").getByRole("button")).toHaveAccessibleName(label);
}

test("both sample actions wait for the guest allowance before offering a free report", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/free-status", async route => {
    await gate;
    await route.fulfill({ json: { ok: true, free_uses_left: 1, free_uses_remaining: 1 } });
  });
  try {
    await openSample(page);
    await expectOffer(page, "Open workspace", "Workspace");
  } finally {
    release();
  }
  await expectOffer(page, "Get your free report", "Free report");
  await page.getByTestId("sample-start-report").click();
  await expect(page).toHaveURL(/\/workspace$/);
});

for (const remaining of [0, null]) {
  test("the sample does not promise a free report with a " + (remaining === null ? "failed" : "spent") + " guest allowance", async ({ page }) => {
    await page.route("**/api/free-status", route => route.fulfill(remaining === null
      ? { status: 503, json: { ok: false } }
      : { json: { ok: true, free_uses_left: remaining, free_uses_remaining: remaining } }));
    const status = page.waitForResponse("**/api/free-status");
    await openSample(page);
    await status;
    if (remaining === null) await expectOffer(page, "Open workspace", "Workspace");
    else await expectOffer(page, "New report");
  });
}

for (const tier of ["free", "30d", "lifetime", "unavailable"]) {
  test("the sample waits for a signed-in pass check with an unused free report and " + tier + " access", async ({ page }) => {
    const passes = tier === "free" ? [] : [{ tier, uses_remaining: 2, expires_at: "2099-01-01T00:00:00Z" }];
    await installSignedInSession(page, { freeUsesLeft: 1, passes });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/passes", async route => {
      await gate;
      if (tier === "unavailable") await route.fulfill({ status: 503, json: { ok: false } });
      else await route.fallback();
    });
    const status = page.waitForRequest("**/api/passes");
    try {
      await openSample(page);
      await status;
      await expectOffer(page, "Open workspace", "Workspace");
    } finally {
      release();
    }
    if (tier === "unavailable") {
      await expectOffer(page, "Open workspace", "Workspace");
      await page.getByTestId("sample-start-report").click();
      await expect(page).toHaveURL(/\/workspace$/);
      if (await page.locator("html").getAttribute("data-identity") === "cadence") {
        await page.getByTestId("workspace-paste-mode").click();
      }
      await expect(page.getByRole("button", { name: "Check my account again" })).toBeVisible();
    } else if (tier === "free") await expectOffer(page, "Get your free report", "Free report");
    else await expectOffer(page, "New report");
  });
}

test("a verified owner can download a restored workspace report even if the pass check failed", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route("**/api/passes", route => route.fulfill({ status: 503, json: { ok: false } }));
  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const report = { ...jordan, report_id: id };
  await page.route("**/api/reports/" + id, route => route.fulfill({ json: {
    ok: true, report, lineAnswers: null, answerVersions: {},
  } }));
  await page.addInitScript(report => {
    sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
      report, resumeText: "", jobDescription: "", timestamp: Date.now(),
    }));
  }, report);
  await page.route("**/api/export-pdf", route => {
    expect(route.request().postDataJSON()).toEqual({ report_id: id });
    return route.fulfill({ contentType: "application/pdf", body: "mock" });
  });

  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  const header = page.getByRole("button", { name: "Export report as PDF", exact: true });
  await expect(header).toBeEnabled();
  await expect(page).toHaveURL(/\/workspace$/);
  const ending = page.getByTestId("report-next-step");
  await expect(ending).toBeVisible();
  await expect(ending).not.toContainText(JOB_SEARCH_PASS_DECISION.freeBoundary);
  await expect(ending).not.toContainText(JOB_SEARCH_PASS_DECISION.terms);
  await Promise.all([page.waitForEvent("download"), header.click()]);
  await expect(header).toBeEnabled();
  await page.keyboard.press("Control+k");
  const command = page.getByRole("dialog", { name: "Commands" }).getByRole("option", { name: "Export PDF", exact: true });
  await expect(command).toBeVisible();
  await Promise.all([page.waitForEvent("download"), command.click()]);
});
