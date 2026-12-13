import { expect, test } from "@playwright/test";
import { mergeLineAnswers } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import jordan from "../../public/sample-report.json";
import { installSignedInSession } from "./signed-in-session";
import { answerStore } from "./answer-writes";

const id = "651c4d88-3c20-4ac3-a47b-24364cdc8e76";
const report = { ...jordan, report_id: id };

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
