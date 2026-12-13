import { expect, test } from "@playwright/test";
import { mergeLineAnswers, parseLineAnswersPatch } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import jordan from "../../public/sample-report.json";
import { installSignedInSession } from "./signed-in-session";

const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
const report = { ...jordan, report_id: id };

test("a checkout return loads the saved answers before accepting edits to the card", async ({ page }) => {
  await installSignedInSession(page, { freeUsesLeft: 0 });
  const answers = ["contract reviews", "90% retention"];
  const stored = mergeLineAnswers({}, worklistPatch(1, report.cards[1].example, answers, false));
  let latest: unknown;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/reports/${id}`, async route => {
    await gate;
    await route.fulfill({ json: { ok: true, report, lineAnswers: stored } });
  });
  await page.route(`**/api/reports/${id}/answers`, async route => {
    latest = route.request().postDataJSON();
    const patch = parseLineAnswersPatch(latest);
    if (!patch) return route.fulfill({ status: 400, json: { ok: false } });
    await route.fulfill({ json: { ok: true, lineAnswers: mergeLineAnswers(stored, patch) } });
  });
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
  await fields.first().fill("quarterly reviews");
  await expect.poll(() => latest).toMatchObject({
    fix_index: 1, answers: [{ text: "quarterly reviews" }, { text: answers[1] }],
  });
  await expect(card.getByTestId("worklist-kept")).toContainText("Kept");
  expect(await page.evaluate(() => sessionStorage.getItem("riyp_checkout_workspace"))).toBeNull();
});
