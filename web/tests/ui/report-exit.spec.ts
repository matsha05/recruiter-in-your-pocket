import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { MOCK_WORKLIST_REPORT } from "../../lib/backend/mock-worklist-report";
import { installSignedInSession } from "./signed-in-session";
import { answerWrite } from "./answer-writes";

const ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const ANSWER = "four regional teams";
const RESUME = "Alex Rivera\nCustomer Operations\nExperience\nBuilt customer workflows in HubSpot for 120 customers.\nDocumented the workflow and trained the support team on customer onboarding.\nRan weekly onboarding reviews with account managers and kept the checklist current.";

test.beforeEach(async ({ page }) => {
  await page.route("**/auth/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/rest/v1/**", route => route.abort("blockedbyclient"));
  await page.route("**/api/checkout", route => route.abort("blockedbyclient"));
  await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [] } }));
  await page.route(`**/api/reports/${ID}`, route => route.fulfill({
    json: { ok: true, report: { ...MOCK_WORKLIST_REPORT, report_id: ID }, lineAnswers: null, answerVersions: {} },
  }));
});

async function openFirstAnswer(page: Page) {
  const field = page.getByTestId("worklist-blank").first();
  if (cadenceEnabled) {
    // Back and Forward can restore an already expanded card.
    const add = page.getByTestId("worklist-add").first();
    await expect(add.or(field).first()).toBeVisible();
    if (!await field.isVisible()) await add.click();
  }
  await expect(field).toBeVisible();
  return field;
}

async function editReport(page: Page, source: "workspace" | "saved" | "guest" | "unclaimed") {
  if (source === "guest") {
    await page.route("**/api/free-status", route => route.fulfill({
      json: { ok: true, free_uses_left: 1, free_uses_remaining: 1 },
    }));
  } else await installSignedInSession(page, { freeUsesLeft: 1 });
  await page.route("**/api/resume-feedback-stream", route => route.fulfill({
    contentType: "text/event-stream",
    body: JSON.stringify({
      type: "complete", ok: true, data: MOCK_WORKLIST_REPORT,
      ...(source === "workspace" ? { report_id: ID } : { report_id: null, report_receipt: "mock-receipt" }),
      operation_id: route.request().postDataJSON().recovery_id, free_uses_remaining: 0,
    }) + "\n",
  }));
  await page.goto(source === "saved" ? `/reports/${ID}` : "/workspace", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true", { timeout: 30_000 });
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
  if (source !== "saved") {
    await page.getByTestId("workspace-paste-mode").click();
    await page.getByTestId("workspace-resume-text").fill(RESUME);
    await page.getByTestId("workspace-run-report").click();
  }
  const field = await openFirstAnswer(page);
  await field.fill(ANSWER);
  return field;
}

test("a failed save keeps Compare on the saved report until the reader chooses to leave", async ({ page }) => {
  let attempts = 0;
  await page.route(`**/api/reports/${ID}/answers`, route => {
    attempts++;
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  const field = await editReport(page, "saved");
  const guard = page.getByRole("dialog", { name: "We couldn’t save your changes" });
  const compare = page.getByRole("link", { name: "Compare my revision", exact: true });
  await compare.click();
  await expect(guard).toBeVisible();
  await expect(guard.getByRole("button", { name: "Stay on this report" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(compare).toBeFocused();
  await page.keyboard.press("Enter");
  await guard.getByRole("button", { name: "Stay on this report" }).click();
  await expect(compare).toBeFocused();
  await expect(field).toHaveValue(ANSWER);
  await page.getByTestId("report-next-step").getByRole("button", { name: /Compare my revision/ }).click();
  await expect(guard).toBeVisible();
  const beforeDiscard = attempts;
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(new RegExp(`/workspace\\?revision=${ID}$`));
  await expect(page.getByTestId("workspace-run-report")).toBeVisible();
  expect(attempts).toBe(beforeDiscard);
});

test("choosing to stay after a conflict returns to the answer with the text selected", async ({ page }) => {
  await page.route(`**/api/reports/${ID}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  const field = await editReport(page, "saved");
  const compare = page.getByRole("link", { name: "Compare my revision", exact: true });
  await compare.click();
  const guard = page.getByRole("dialog", { name: "We couldn’t save your changes" });
  await guard.getByRole("button", { name: "Stay on this report" }).click();
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
  expect(await field.evaluate((input: HTMLTextAreaElement) => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(ANSWER);
  await expect(page).toHaveURL(new RegExp(`/reports/${ID}$`));
});

test("a posting link waits for a pending save before leaving the saved report", async ({ page }) => {
  let release!: () => void;
  const saved = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/reports/${ID}/answers`, async route => {
    await saved;
    await route.fulfill({ json: { ok: true, version: "2026-12-13T01:00:00.000Z" } });
  });
  const field = await editReport(page, "saved");
  const request = page.waitForRequest(`**/api/reports/${ID}/answers`);
  await page.getByTestId("bar-read-against-posting").click();
  const { previous, patch } = answerWrite(await request);
  expect(previous).toBeNull();
  expect(patch.answers[0]).toMatchObject({ kind: "answered", text: ANSWER });
  await expect(field).toHaveValue(ANSWER);
  await expect(page).toHaveURL(new RegExp(`/reports/${ID}$`));
  release();
  await expect(page).toHaveURL(new RegExp(`/workspace\\?posting=${ID}$`));
});

test("workspace posting, revision and home links keep a conflicted draft available to copy", async ({ page }) => {
  await page.route(`**/api/reports/${ID}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  const field = await editReport(page, "workspace");
  const guard = page.getByRole("dialog", { name: "We couldn’t save your changes" });
  for (const button of [
    page.getByTestId("read-against-posting"),
    page.getByTestId("report-next-step").getByRole("button", { name: /Compare my revision/ }),
    page.getByRole("link", { name: "Recruiter in Your Pocket home" }),
  ]) {
    await button.click();
    await guard.getByRole("button", { name: "Stay on this report" }).click();
    await expect(field).toHaveValue(ANSWER);
    await expect(page).toHaveURL(/\/workspace$/);
  }
  await page.getByTestId("read-against-posting").click();
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.getByTestId("workspace-resume-text")).toHaveValue(RESUME);
});

test("a replacement upload waits until parsing succeeds and staying keeps the current report", async ({ page }) => {
  await page.route(`**/api/reports/${ID}/answers`, route => route.fulfill({ status: 503, json: { ok: false } }));
  let readable = false;
  await page.route("**/api/parse-resume", route => route.fulfill({
    json: readable ? { ok: true, text: RESUME + " New experience." } : { ok: false, message: "Unreadable PDF." },
  }));
  const field = await editReport(page, "workspace");
  const guard = page.getByRole("dialog", { name: "We couldn’t save your changes" });
  const pick = async () => {
    await page.keyboard.press("Control+k");
    const commands = page.getByRole("dialog", { name: "Commands", exact: true });
    const chooser = page.waitForEvent("filechooser");
    await commands.locator('[cmdk-group][data-value="Actions"]').getByRole("option", { name: /Upload a resume/ }).click();
    await (await chooser).setFiles({ name: "replacement.pdf", mimeType: "application/pdf", buffer: Buffer.from("mock") });
  };
  await pick();
  await expect(page.getByText("We couldn’t read this resume", { exact: true })).toBeVisible();
  await expect(guard).toHaveCount(0);
  await expect(field).toHaveValue(ANSWER);
  readable = true;
  await pick();
  await guard.getByRole("button", { name: "Stay on this report" }).click();
  await expect(field).toHaveValue(ANSWER);
  await pick();
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page.getByText("replacement.pdf", { exact: true })).toBeVisible();
  await expect(field).toHaveCount(0);
});

test("a drawer link can wait for a save and sign out can be canceled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let signOuts = 0;
  await page.route("**/api/auth/sign-out", route => {
    signOuts++;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route(`**/api/reports/${ID}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  const field = await editReport(page, "workspace");
  const drawer = page.getByRole("button", { name: "Open navigation" });
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  const guard = page.getByRole("dialog", { name: "We couldn’t save your changes" });
  await drawer.click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await guard.getByRole("button", { name: "Stay on this report" }).click();
  await expect(field).toHaveValue(ANSWER);
  expect(signOuts).toBe(0);

  await drawer.click();
  await mobile.getByRole("link", { name: "New report" }).click();
  await guard.getByRole("button", { name: "Stay on this report" }).click();
  await expect(guard).toBeHidden();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(field).toHaveValue(ANSWER);
  await mobile.getByRole("link", { name: "Settings" }).click();
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
});

test("keyboard navigation and the privacy link ask before leaving unsaved edits", async ({ page }) => {
  await page.route(`**/api/reports/${ID}/answers`, route => route.fulfill({ status: 409, json: { ok: false } }));
  const field = await editReport(page, "saved");
  const guard = page.getByRole("dialog", { name: "We couldn’t save your changes" });
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog", { name: "Commands", exact: true }).getByRole("option", { name: "Go to research" }).click();
  await guard.getByRole("button", { name: "Stay on this report" }).click();
  await expect(field).toHaveValue(ANSWER);
  await expect(page).toHaveURL(new RegExp(`/reports/${ID}$`));
  await page.evaluate(() => window.dispatchEvent(new Event("riyp:privacy-open")));
  await page.getByTestId("privacy-panel").getByRole("link", { name: "Privacy" }).click();
  await guard.getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
});

function wouldWarnOnRefresh(page: Page) {
  return page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
}

for (const source of ["guest", "unclaimed"] as const) {
  test(`${source} report protects answers in this tab without writing them anywhere`, async ({ page }) => {
    let requests = 0;
    await page.route("**/api/reports/*/answers", route => {
      requests++;
      return route.abort("blockedbyclient");
    });
    const field = await editReport(page, source);
    const guard = page.getByRole("dialog", { name: "Leave without your answers?" });
    expect(await wouldWarnOnRefresh(page)).toBe(true);
    await page.getByRole("link", { name: "Recruiter in Your Pocket home" }).click();
    await expect(guard).toContainText("Your answers aren’t saved with this report.");
    await guard.getByRole("button", { name: "Stay on this report" }).click();
    await expect(field).toHaveValue(ANSWER);
    await field.fill("");
    expect(await wouldWarnOnRefresh(page)).toBe(false);
    await field.fill(ANSWER);
    if (source === "guest") await page.getByTestId("read-against-posting").click();
    else await page.getByTestId("report-save-version").getByRole("button", { name: /Compare my revision/ }).click();
    await guard.getByRole("button", { name: "Leave without saving" }).click();
    await expect(field).toHaveCount(0);
    await expect(page.getByTestId("workspace-run-report")).toBeVisible();
    expect(await wouldWarnOnRefresh(page)).toBe(false);
    expect(await page.evaluate(value => JSON.stringify([localStorage, sessionStorage]).includes(value), ANSWER)).toBe(false);
    expect(requests).toBe(0);
  });
}

test("trying an answer in a fictional sample leaves navigation alone", async ({ page }) => {
  await page.route("**/api/free-status", route => route.fulfill({ json: { ok: true, free_uses_left: 1 } }));
  await page.goto("/workspace?sample=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
  const field = await openFirstAnswer(page);
  await field.fill(ANSWER);
  expect(await wouldWarnOnRefresh(page)).toBe(false);
  await page.getByRole("link", { name: "Recruiter in Your Pocket home" }).click();
  await expect(page).toHaveURL("/");
});

for (const [direction, status] of [["back", 409], ["back", 503], ["forward", 409], ["forward", 503]] as const) {
  test(`browser ${direction} preserves the draft and destination after a ${status}`, async ({ page }) => {
    await installSignedInSession(page, { freeUsesLeft: 1 });
    await page.route("**/api/reports?limit=1", route => route.fulfill({ json: { ok: true, reports: [{ id: ID }] } }));
    await page.route(`**/api/reports/${ID}/answers`, route => route.fulfill({ status, json: { ok: false } }));
    await page.goto("/");
    test.skip(!await page.evaluate(() => "navigation" in window), "Navigation events are unavailable in this browser.");
    const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
    if (await decline.isVisible()) await decline.click();
    await page.getByTestId("landing-primary-cta").first().click();
    await page.getByTestId("workspace-open-last-report").click();
    const field = await openFirstAnswer(page);
    const reportUrl = new RegExp(`/reports/${ID}$`);
    if (direction === "forward") {
      await page.getByRole("link", { name: "Recruiter in Your Pocket home" }).click();
      await expect(page).toHaveURL("/");
      await expect(page.getByTestId("landing-primary-cta").first()).toBeVisible();
      await page.goBack({ waitUntil: "commit" });
      await expect(page).toHaveURL(reportUrl);
      await openFirstAnswer(page);
    }
    await field.fill(ANSWER);
    await expect(page.getByTestId("worklist-kept").first()).toContainText(status === 409 ? "changed elsewhere" : "couldn’t save");
    const historyLength = await page.evaluate(() => history.length);

    // A single canceled Back in WebKit can leave the URL unchanged yet
    // skip the previous page next time. Check both decisions and the return.
    const attempt = async (leave: boolean) => {
      const dialog = page.waitForEvent("dialog", { timeout: 8000 });
      const move = direction === "back" ? page.goBack.bind(page) : page.goForward.bind(page);
      // A deliberately canceled browser traversal has no commit to wait for.
      const result = move({ waitUntil: "commit", timeout: leave ? 8000 : 1250 })
        .then(() => null, (error: Error) => error);
      const warning = await dialog;
      const message = warning.message();
      if (leave) await warning.accept();
      else await warning.dismiss();
      const error = await result;
      if (error && (leave || error.name !== "TimeoutError")) throw error;
      expect(message).toContain("Leave this report?");
    };
    for (let i = 0; i < 2; i++) {
      await attempt(false);
      await expect(field).toHaveValue(ANSWER);
      await expect(page).toHaveURL(reportUrl);
    }
    await attempt(true);
    await expect(page).toHaveURL(direction === "back" ? /\/workspace$/ : "/");
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    if (direction === "back") await page.goForward();
    else await page.goBack();
    await expect(page).toHaveURL(reportUrl);
    await openFirstAnswer(page);
    await expect(field).toHaveValue("");
  });
}
