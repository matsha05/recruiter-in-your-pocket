import { expect, test } from "@playwright/test";
import { mergeLineAnswers, parseLineAnswersPatch, type StoredLineAnswersByFix } from "../../lib/reports/line-answers";
import jordan from "../../public/sample-report.json";
import { installSignedInSession } from "./signed-in-session";

test("a sentence in a phrase blank stays a draft until accepted, and a new answer replaces the wording", async ({ page, context }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
  const index = 2;
  const answer = "They stopped logging in after the first week.";
  const accepted = "Introduced monthly renewal-risk reviews across the portfolio to identify customers who stopped logging in after the first week.";
  const fragment = "accounts with declining usage";
  const replacement = "Introduced monthly renewal-risk reviews across the portfolio to identify accounts with declining usage";

  // Reopening reads only the answers the signed-in report actually sent.
  let saved: StoredLineAnswersByFix = {};
  let latest: unknown;
  await page.route(`**/api/reports/${id}`, (route) => route.fulfill({ json: {
    ok: true, report: { ...jordan, report_id: id }, lineAnswers: saved, jdPreview: null, targetRole: jordan.fit.roles[0],
  } }));
  await page.route(`**/api/reports/${id}/answers`, async (route) => {
    expect(route.request().method()).toBe("PATCH");
    latest = route.request().postDataJSON();
    const patch = parseLineAnswersPatch(latest);
    if (!patch) return route.fulfill({ status: 400, json: { ok: false } });
    saved = mergeLineAnswers(saved, patch);
    await route.fulfill({ json: { ok: true, lineAnswers: saved } });
  });
  await page.goto(`/reports/${id}`, { waitUntil: "domcontentloaded" });
  const card = page.getByTestId("worklist-card").nth(index);
  const blank = card.getByTestId("worklist-blank");
  const copy = card.getByTestId("worklist-copy");
  const finished = page.getByTestId("finished-line");
  const expectSave = async (text: string, source: "literal" | "edited", line: string | null) => {
    await expect.poll(() => latest).toEqual({
      fix_index: index, source, line,
      answers: [{ question: "renewal risks identified", kind: "answered", text }],
    });
    await expect(card.getByTestId("worklist-kept")).toContainText("Kept");
  };

  await expect(card).toBeVisible({ timeout: 30_000 });
  await blank.fill(answer);
  await expectSave(answer, "literal", null);
  await expect(copy).toHaveCount(0);
  await expect(finished).toHaveCount(0);

  await card.getByTestId("worklist-wording").fill(accepted);
  await expect(copy).toHaveCount(0);
  await expect(finished).toHaveCount(0);
  await card.getByRole("button", { name: "Use this wording", exact: true }).click();
  await expectSave(answer, "edited", accepted);
  await expect(finished).toContainText(accepted);
  await expect(copy).toHaveAccessibleName("Copy the line");
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(accepted);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(blank).toHaveValue(answer);
  await expect(finished).toContainText(accepted);
  await expect(copy).toBeVisible();
  await blank.fill(answer + " ");
  await expect(finished).toContainText(accepted);
  await blank.fill(fragment);
  await expectSave(fragment, "literal", replacement);
  await expect(finished).toContainText(replacement);
  await expect(finished).not.toContainText(accepted);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(blank).toHaveValue(fragment);
  await expect(finished).toContainText(replacement);
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(replacement);
});
