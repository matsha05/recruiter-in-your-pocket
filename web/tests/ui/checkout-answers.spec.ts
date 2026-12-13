import { expect, test } from "@playwright/test";
import { purchasesEnabled } from "./purchase-availability";
import { mergeLineAnswers } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import jordan from "../../public/sample-report.json";
import { installSignedInSession, TEST_USER } from "./signed-in-session";
import { answerStore } from "./answer-writes";

const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
const report = { ...jordan, report_id: id };

for (const saved of [true, false]) {
  test(saved ? "the paywall keeps a verified comparison through checkout and restore"
    : "the paywall ignores a supplied return path without a saved comparison", async ({ page }) => {
    test.skip(!purchasesEnabled, "Requires the checkout offer.");
    await page.setViewportSize({ width: 390, height: 844 });
    await installSignedInSession(page, { freeUsesLeft: 0 });
    const revision = `/workspace?revision=${id}`;
    const resume = "Jordan Lee\nCustomer Success Manager\nManaged 32 accounts at Northwind Analytics. " +
      "Led quarterly renewal reviews with customer teams. Tracked upcoming decisions and shared renewal risks with account managers before each review.";
    await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: { ok: true, report } }));
    await page.route("**/api/generation-status", route => route.fulfill({ json: { paused: false } }));
    await page.route("**/api/resume-feedback*", route => route.abort("blockedbyclient"));
    let checkout: unknown;
    await page.route("**/api/checkout", route => {
      checkout = route.request().postDataJSON();
      return route.fulfill({ status: 503, json: { ok: false, message: "Checkout stopped before purchase." } });
    });

    if (saved) {
      await page.goto(`/reports/${id}`);
      await expect(page.getByTestId("worklist-report")).toBeVisible();
      await page.getByRole("link", { name: "Compare my revision", exact: true }).click();
      await expect(page).toHaveURL(revision);
    } else {
      await page.goto(`/workspace?revision=1&returnTo=${encodeURIComponent(revision)}`);
    }
    await page.getByTestId("workspace-paste-mode").click();
    await page.getByTestId("workspace-resume-text").fill(resume);
    await expect(page.getByText("Another report needs a Job Search Pass", { exact: true })).toBeVisible();
    await page.getByTestId("workspace-run-report").click();
    const paywall = page.getByRole("dialog").filter({ hasText: "Continue to checkout" });
    await expect(paywall).toBeVisible();
    await expect(paywall.getByText(/upload or paste your revised resume again/)).toHaveCount(saved ? 1 : 0);
    await paywall.getByRole("button", { name: "Continue to checkout" }).click();
    await expect(paywall).toContainText("Checkout stopped before purchase.");
    expect(checkout).toEqual({
      tier: "30d", source: "paywall", email: TEST_USER.email, idempotencyKey: expect.any(String), unlockSection: null,
      ...(saved ? { returnTo: revision } : {}),
    });
    await paywall.getByRole("button", { name: "Restore access" }).click();
    await expect(page).toHaveURL(saved ? `/purchase/restore?returnTo=${encodeURIComponent(revision)}` : "/purchase/restore");
    await expect(page.getByRole("link", { name: saved ? "Back to my comparison" : "Back to workspace", exact: true }))
      .toHaveAttribute("href", saved ? revision : "/workspace");
  });
}

test("a checkout return loads the saved answers before accepting edits to the card", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const answers = ["contract reviews", "90% retention"];
  const stored = answerStore(mergeLineAnswers({}, worklistPatch(1, report.cards[1].example, answers, false)));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/reports/${id}`, async route => {
    await gate;
    await route.fulfill({ json: { ok: true, report, lineAnswers: stored.lineAnswers, answerVersions: stored.answerVersions } });
  });
  await page.route(`**/api/reports/${id}/answers`, stored.save);
  await page.addInitScript(report => {
    sessionStorage.setItem("riyp_checkout_workspace", JSON.stringify({
      report, resumeText: "", jobDescription: "", timestamp: Date.now(),
    }));
  }, report);
  const request = page.waitForRequest(`**/api/reports/${id}`);
  await page.goto("/workspace", { waitUntil: "domcontentloaded" });
  await request;
  await expect(page.getByTestId("worklist-card")).toHaveCount(0);
  release();
  const card = page.getByTestId("worklist-card").nth(1);
  const fields = card.getByTestId("worklist-blank");
  await expect(fields.first()).toHaveValue(answers[0]);
  await expect(fields.last()).toHaveValue(answers[1]);
  await expect(card.getByTestId("worklist-add")).toHaveCount(0);
  expect(stored.writes).toHaveLength(0);
  await fields.first().fill("quarterly reviews");
  const updated = [{ text: "quarterly reviews" }, { text: answers[1] }];
  await expect.poll(() => stored.writes.at(-1)).toMatchObject({
    fix_index: 1, answers: updated, source: "draft", line: null,
  });
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await card.getByTestId("worklist-use").click();
  await expect.poll(() => stored.writes.at(-1)).toMatchObject({
    fix_index: 1, answers: updated, source: "literal", approved: true, line: expect.stringContaining("quarterly reviews"),
  });
  await expect(card.getByTestId("worklist-kept")).toContainText("Kept");
  expect(await page.evaluate(() => sessionStorage.getItem("riyp_checkout_workspace"))).toBeNull();
});
