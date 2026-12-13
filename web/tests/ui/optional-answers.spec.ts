import { expect, test, type Page } from "@playwright/test";
import { cadenceEnabled } from "../../lib/launch/flags";
import { mergeLineAnswers, type StoredLineAnswersByFix } from "../../lib/reports/line-answers";
import { worklistPatch } from "../../lib/reports/worklist-saves";
import jordan from "../../public/sample-report.json";
import wei from "../../public/sample-reports/staff-engineer.json";
import laura from "../../public/sample-reports/career-break.json";
import { answerStore } from "./answer-writes";
import { allowClipboardCheck } from "./clipboard";
import { installSignedInSession } from "./signed-in-session";

const id = "b1c0bd71-4096-4f6c-a2ad-9860bd527827";
const details = "accounts with declining usage";
const sentence = jordan.cards[2].example.replace("[renewal risks identified]", details);

test.use({ viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: "reduce" } });

async function ready(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await expect(page.locator("html")).toHaveAttribute("data-app-hydrated", "true");
  await expect(page.getByTestId("worklist-report")).toBeVisible();
  const decline = page.getByRole("button", { name: "Decline analytics", exact: true });
  if (await decline.isVisible()) await decline.click();
}

async function savedReport(page: Page, initial: StoredLineAnswersByFix, report: object = jordan) {
  const store = answerStore(initial);
  await installSignedInSession(page, { freeUsesLeft: 0 });
  await page.route(`**/api/reports/${id}`, route => route.fulfill({ json: {
    ok: true, report: { ...report, report_id: id }, lineAnswers: store.lineAnswers,
    answerVersions: store.answerVersions, targetRole: null, jdPreview: null,
  } }));
  await page.route(`**/api/reports/${id}/answers`, store.save);
  await ready(page, `/reports/${id}`);
  return store;
}

if (cadenceEnabled) {
  test("the first suggestion works without typing, spending a review or changing a saved answer", async ({ page, context }) => {
    await allowClipboardCheck(context);
    const writes: string[] = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (/\/answers$|\/resume-feedback/u.test(path)) writes.push(path);
    });
    await ready(page, "/sample-report");
    const opening = page.getByTestId("first-note");
    const copy = opening.getByTestId("copy-suggestion");
    await expect(page.getByTestId("worklist-blank")).toHaveCount(0);
    await opening.getByRole("button", { name: "Original", exact: true }).click();
    await expect(copy).toHaveCount(0);
    await expect(opening.locator("blockquote")).toHaveText(jordan.cards[0].line);
    await opening.getByRole("button", { name: "Suggestion", exact: true }).click();
    await copy.click();
    await expect(copy).toHaveAccessibleName("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(jordan.cards[0].example);
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
    await opening.getByRole("link", { name: "What I’d ask next" }).click();
    const note = page.locator("#section-card-3");
    await expect(note.getByRole("heading")).toBeInViewport();
    await expect(note.getByTestId("worklist-blank")).toHaveCount(0);
    await note.getByRole("button", { name: "Try Jordan’s answer" }).click();
    await expect(note.locator("blockquote")).toHaveText(sentence);
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test("checking the original cannot copy an unseen draft, and a custom sentence survives setting it aside", async ({ page, context }) => {
    await allowClipboardCheck(context);
    const store = await savedReport(page, {});
    const note = page.locator("#section-card-3");
    const field = note.getByTestId("worklist-blank");
    const editor = note.getByTestId("worklist-wording");
    const saved = note.getByTestId("worklist-kept");
    const finished = page.getByTestId("finished-line");
    const original = note.getByRole("button", { name: "Original", exact: true });
    const edit = note.getByRole("button", { name: "Edit wording" });
    const copy = note.getByTestId("worklist-copy");
    const custom = "Started monthly reviews to flag declining account usage before renewal.";
    await note.getByTestId("worklist-add").click();
    await field.fill(details);
    await expect(saved).toContainText("Draft saved.");
    await original.click();
    await expect(note.locator("blockquote")).toHaveText(jordan.cards[2].line);
    await expect(copy).toHaveCount(0);
    await expect(note.getByTestId("worklist-use")).toHaveCount(0);
    await expect(edit).toHaveCount(0);
    await note.getByRole("button", { name: "Draft", exact: true }).click();
    await edit.click();
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue(sentence);
    await expect(note.getByRole("button", { name: "Use this wording" })).toBeDisabled();
    await editor.fill(custom);
    await note.getByRole("button", { name: "Discard draft" }).click();
    await expect(copy).toBeFocused();
    await expect(note.locator("blockquote")).toHaveText(sentence);
    await expect(finished).toHaveCount(0);
    expect(JSON.stringify(store.writes)).not.toContain(custom);
    await edit.click();
    await editor.fill(custom);
    await note.getByRole("button", { name: "Use this wording" }).click();
    await expect(finished).toContainText(custom);
    await expect(saved).toContainText("Kept with this report");
    await original.click();
    await note.getByRole("button", { name: "Keep the original" }).click();
    await expect(finished).toHaveCount(0);
    await expect(saved).toContainText("Original kept.");
    expect(store.lineAnswers[2]).toMatchObject({ source: "skipped", line: null, draftWording: custom });
    expect(store.lineAnswers[2]).not.toHaveProperty("approved");
    await ready(page, `/reports/${id}`);
    await expect(note.getByTestId("worklist-left")).toBeVisible();
    await expect(field).toHaveCount(0);
    await note.getByRole("button", { name: "Revisit my answer" }).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(details);
    await expect(saved).toContainText("Draft saved.");
    await ready(page, `/reports/${id}`);
    await expect(note.locator("blockquote")).toHaveText(custom);
    await expect(finished).toHaveCount(0);
    await copy.click();
    await expect(saved).toContainText("Kept with this report");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(custom);
    expect(store.lineAnswers[2]).toMatchObject({ source: "edited", line: custom, approved: true });
    expect(store.lineAnswers[2]).not.toHaveProperty("draftWording");
    await expect(finished).toContainText(custom);
  });

  test("a different order copies two precise original bullets and leaves the wording intact", async ({ page, context }) => {
    await allowClipboardCheck(context);
    const first = {
      kind: "line", where: "Branch Manager, line 1", line: "Managed a branch of 11 employees",
      question: "Which parts of the branch did you manage?", cannot_tell: "I can’t tell what the team handled.",
      example: "Managed a branch of 11 employees responsible for [work]",
    };
    const strong = {
      kind: "keep", where: "Branch Manager, line 2", line: "Grew branch deposits from $48M to $63M over five years",
      cannot_tell: "Keep this line. It shows how deposits changed.", question: "", example: "",
    };
    const store = await savedReport(page, {}, {
      ...jordan, cards: [first, strong], verdict: "Your branch grew. Which work did the team handle?",
      display_context: { elapsed_ms: 1, clips: [{ below: strong.line }, { above: first.line }] },
    });
    const note = page.getByTestId("first-note");
    await expect(note).toHaveAttribute("data-advice", "order");
    await expect(note.getByRole("button", { name: "Try Jordan’s answer" })).toHaveCount(0);
    await note.getByRole("button", { name: "Original", exact: true }).click();
    expect(await note.locator("blockquote").textContent()).toBe(first.line + "\n" + strong.line);
    await note.getByRole("button", { name: "Try this order" }).click();
    await note.getByTestId("copy-suggestion").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(strong.line + "\n" + first.line);
    expect(store.writes).toEqual([]);
  });

  test("an opening leaves long pasted contact information out and links to the assessment in place", async ({ page }) => {
    const contact = "Candidate 720-555-0148 contact@example.test";
    await savedReport(page, {}, { ...jordan, cards: [{ ...jordan.cards[2], line: contact + " Marketing.".repeat(60) }] });
    const opening = page.getByTestId("first-note");
    await expect(opening).toContainText(jordan.cards[2].cannot_tell);
    await expect(opening).not.toContainText(jordan.cards[2].question);
    await expect(opening).not.toContainText(contact);
    await expect(opening.locator("blockquote")).toHaveCount(0);
    await opening.getByRole("link", { name: "What stands out" }).press("Enter");
    const evidence = page.locator("#report-evidence");
    await expect(evidence).toBeFocused();
    await expect(evidence).toHaveText(jordan.write_up[1]);
    await expect(evidence).toBeInViewport();
    await expect(page.getByText(jordan.write_up[1], { exact: true })).toHaveCount(1);
    await expect(page.getByTestId("worklist-blank")).toHaveCount(0);
    const note = page.locator("#section-card-1");
    await note.getByTestId("worklist-add").click();
    await note.getByRole("button", { name: "I don't know yet" }).click();
    await note.getByRole("link", { name: "What stands out" }).press("Enter");
    await expect(evidence).toBeFocused();
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
  });

  test("a line with missing evidence leads with the observation and a way to keep reading", async ({ page }) => {
    await ready(page, "/sample-report/staff-engineer");
    const opening = page.getByTestId("first-note");
    const source = wei.cards[0];
    await expect(opening.locator("blockquote")).toHaveText(source.line);
    await expect(opening.getByText(source.cannot_tell, { exact: true })).toBeVisible();
    await expect(opening).not.toContainText(source.question);
    const keep = opening.getByRole("link").first();
    await expect(keep).toHaveAccessibleName("A line I’d keep");
    await keep.press("Enter");
    const strength = page.locator("#section-card-3");
    await expect(strength).toBeFocused();
    await expect(strength).toContainText(wei.cards[2].cannot_tell);
    await expect(page.getByTestId("worklist-blank")).toHaveCount(0);

    await opening.getByRole("link", { name: "What I’d ask next" }).press("Enter");
    const note = page.locator("#section-card-1");
    const question = note.getByRole("heading", { name: source.question });
    await expect(question).toBeFocused();
    await expect(question).toBeInViewport();
    await expect(note.getByTestId("worklist-blank")).toHaveCount(0);
    await note.getByTestId("worklist-add").press("Enter");
    await expect(note.getByTestId("worklist-blank").first()).toBeFocused();
  });

  test("the date can stand as written and lead straight to the orientation advice", async ({ page }) => {
    await ready(page, "/sample-report/career-break");
    const opening = page.getByTestId("first-note");
    await expect(opening).toContainText("Is June 2025 still the right end date?");
    const note = page.locator("#section-card-1");
    await expect(note).not.toContainText("freelance");
    await expect(note.getByTestId("worklist-blank")).toHaveCount(0);
    await note.getByRole("link", { name: "The date is right" }).press("Enter");
    await expect(note.getByTestId("worklist-left")).toBeVisible();
    await expect(note.getByTestId("worklist-blank")).toHaveCount(0);
    const strength = page.locator("#section-card-3");
    await expect(strength.locator("blockquote")).toBeInViewport();
    await expect(strength.locator("mark")).toHaveText("every two weeks");
    await expect(strength).toContainText(laura.cards[2].cannot_tell);
    await expect(strength).toContainText("What I’d ask Laura");
    await expect(opening.locator("mark")).toHaveText("every two weeks");
    await expect(opening).not.toContainText("What I’d ask Laura");
    await expect(strength).toContainText("How many new hires came each time?");
    await expect(strength).toContainText("organize the day, lead the session, or both?");
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
  });

  test("a date acknowledgment never becomes an activity, even on a return visit", async ({ page }) => {
    const store = await savedReport(page, {}, laura);
    const note = page.locator("#section-card-1");
    await note.getByTestId("worklist-add").click();
    const field = note.getByTestId("worklist-blank");
    for (const text of ["yes", "no", "no change", "that’s right"]) {
      await field.fill(text);
      await expect(note.getByTestId("worklist-copy")).toHaveCount(0);
      await expect(note.getByTestId("worklist-use")).toHaveCount(0);
      await expect(page.getByTestId("finished-line")).toHaveCount(0);
    }
    await expect.poll(() => store.lineAnswers["0"]?.answers[0]).toMatchObject({ kind: "answered", text: "that’s right" });
    expect(store.lineAnswers["0"]?.line).toBeNull();
    await ready(page, `/reports/${id}`);
    await expect(field).toHaveValue("that’s right");
    await expect(note.getByTestId("worklist-use")).toHaveCount(0);
    await expect(note.getByRole("link", { name: "A line I’d keep" })).toBeVisible();
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
  });

  for (const [label, report, index, reply] of [
    ["an activity", laura, 0, "I’d rather keep this private"],
    ["renewal risks", jordan, 2, "nothing else to add"],
    ["an unknown detail", jordan, 2, "idk"],
  ] as const) {
    test(`reopening a saved reply about ${label} doesn't ask again after a decline`, async ({ page }) => {
      const store = await savedReport(page, {}, report);
      const note = page.locator(`#section-card-${index + 1}`);
      const field = note.getByTestId("worklist-blank");
      await note.getByTestId("worklist-add").click();
      await field.fill(reply);
      await expect(note.getByTestId("worklist-kept")).toContainText("Reply saved.");
      await expect(note.getByRole("button", { name: "Save for later" })).toHaveCount(0);
      await expect(note.getByTestId("worklist-copy")).toHaveCount(0);
      await expect(note.getByTestId("worklist-use")).toHaveCount(0);
      expect(store.lineAnswers[String(index)]?.line).toBeNull();
      const writes = store.writes.length;
      await ready(page, `/reports/${id}`);
      await expect(field).toHaveValue(reply);
      const opening = page.getByTestId("first-note");
      await expect(opening).toHaveAttribute("data-advice", index === 0 ? "strength" : "rewrite");
      await expect(opening.getByRole("link", { name: /Add an activity|What I’d ask next/ })).toHaveCount(0);
      await expect(page.getByTestId("finished-line")).toHaveCount(0);
      expect(store.writes).toHaveLength(writes);
      await field.fill(index === 0 ? "Volunteered at school in August 2025" : details);
      await expect(note.getByTestId("worklist-use")).toBeEnabled();
      await expect(page.getByTestId("finished-line")).toHaveCount(0);
    });
  }

  test("a one-month activity never becomes an ongoing job", async ({ page }) => {
    await ready(page, "/sample-report/career-break");
    const opening = page.getByTestId("first-note");
    await expect(opening).toContainText("keep the reason private");
    await opening.getByRole("link", { name: "Add an activity" }).click();
    const note = page.locator("#section-card-1");
    await expect(note.getByRole("heading")).toHaveText("What would you like to add after June 2025?");
    await expect(note.getByTestId("worklist-blank")).toBeFocused();
    const own = "Volunteered at school in August 2025";
    await note.getByTestId("worklist-blank").fill(own);
    await expect(note.getByTestId("worklist-blank")).toHaveAccessibleName("Activity and dates");
    await expect(note.getByTestId("worklist-blank")).toHaveValue(own);
    await expect(note.locator("p:not(:has(textarea))").filter({ hasText: own })).toHaveCount(0);
    await expect(note).not.toContainText("Present");
    await note.getByTestId("worklist-use").click();
    await expect(page.getByTestId("finished-line")).toContainText(own);
    await expect(page.getByTestId("finished-line")).not.toContainText(/June|Present/);
    await expect(note).not.toContainText("still the right end date");
    await expect(opening).not.toContainText("Add an activity");
    await expect(opening).toContainText("Ran new hire orientation");
    await note.getByRole("button", { name: "Set aside" }).click();
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
    await note.getByRole("button", { name: "Revisit my answer" }).click();
    await expect(note.getByTestId("worklist-blank")).toHaveValue(own);
    await expect(page.getByTestId("finished-line")).toHaveCount(0);
  });
}

test("unknown or unrelated replies never finish an edit automatically", async ({ page }) => {
  await ready(page, "/sample-report");
  const note = page.locator("#section-card-3");
  if (cadenceEnabled) await note.getByTestId("worklist-add").click();
  const input = note.getByTestId("worklist-blank");
  for (const value of ["IDK", "I don’t know", "nothing else to add", "I’d rather keep this private", "🤷", "19", "no", "yeah", "no sé", "teal coffee mugs", details]) {
    await input.fill(value);
    await expect(note).toHaveAttribute("data-state", "open");
    await expect(page.getByTestId("finished-lines")).toHaveCount(0);
    await expect(input).toHaveValue(value);
    if (value !== details && value !== "teal coffee mugs") {
      await expect(note.getByTestId("worklist-copy")).toHaveCount(0);
      await expect(note.getByTestId("worklist-use")).toHaveCount(0);
    }
  }
  await note.getByTestId("worklist-use").click();
  await expect(page.getByTestId("finished-line")).toContainText(sentence);
  await input.fill("idk");
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await note.getByRole("button", { name: "Keep the original" }).click();
  await expect(note.getByTestId("worklist-left")).toBeVisible();
  await expect(note.getByTestId("worklist-copy")).toHaveCount(0);
});

test("a failed or stale clipboard operation cannot approve different wording", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.exposeFunction("finishCopy", () => pending);
  await page.addInitScript(() => {
    let count = 0;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: async () => {
        if (++count === 1) throw new Error("Clipboard unavailable");
        await (window as Window & typeof globalThis & { finishCopy: () => Promise<void> }).finishCopy();
      },
    } });
  });
  await ready(page, "/sample-report");
  const note = page.locator("#section-card-3");
  if (cadenceEnabled) await note.getByTestId("worklist-add").click();
  const input = note.getByTestId("worklist-blank");
  const copy = note.getByTestId("worklist-copy");
  await input.fill(details);
  await copy.click();
  await expect(note).toContainText("Couldn't copy");
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await copy.click();
  await expect(copy).toHaveAttribute("aria-busy", "true");
  await input.fill("stalled renewals");
  release();
  await expect(copy).toHaveAccessibleName("Copy and keep");
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await expect(input).toHaveValue("stalled renewals");
});

test("an older rewrite with a masked client is recoverable without approving it", async ({ page }) => {
  const raw = "I tracked declining usage for [client].";
  const chosen = "Introduced monthly renewal-risk reviews to flag declining customer usage.";
  const store = await savedReport(page, { "2": {
    answers: [{ question: "renewal risks identified", kind: "answered", text: raw }],
    source: "edited", line: chosen, updated_at: "2026-11-24T14:00:00.000Z",
  } });
  const note = page.locator("#section-card-3");
  await expect(note.getByTestId("worklist-blank")).toHaveValue(raw);
  await expect(note).toContainText(chosen);
  await expect(note).toHaveAttribute("data-state", "open");
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  expect(store.writes).toHaveLength(0);
  await note.getByTestId("worklist-use").click();
  await expect.poll(() => store.lineAnswers[2]).toMatchObject({ approved: true, source: "edited", line: chosen });
  await page.reload();
  await expect(note.getByTestId("worklist-blank")).toHaveValue(raw);
  await expect(page.getByTestId("finished-line")).toContainText(chosen);
  await expect(page.getByTestId("finished-line")).not.toContainText("[client]");
});

test("a pre-confirmation save reopens as a draft and keeps an answer without assuming the other", async ({ page }) => {
  const old = mergeLineAnswers({}, worklistPatch(2, jordan.cards[2].example, [details], false));
  delete old[2].approved;
  const store = await savedReport(page, old);
  const original = page.locator("#section-card-3");
  await expect(original.getByTestId("worklist-blank")).toHaveValue(details);
  await expect(original.getByTestId("worklist-kept")).toContainText("Draft saved");
  await expect(original.getByRole("button", { name: "Try Jordan’s answer" })).toHaveCount(0);
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  const second = page.locator("#section-card-2");
  if (cadenceEnabled) await second.getByTestId("worklist-add").click();
  const fields = second.getByTestId("worklist-blank");
  await fields.first().fill("leading renewal calls");
  await second.getByRole("button", { name: "Keep the original" }).click();
  await expect(second.getByTestId("worklist-kept")).toContainText("Original kept");
  await page.reload();
  await expect(fields).toHaveCount(0);
  await second.getByRole("button", { name: "Revisit my answer" }).click();
  await expect(fields.first()).toHaveValue("leading renewal calls");
  await expect(fields.last()).toHaveValue("");
  for (const reply of ["I can’t remember the exact number", "idk"]) {
    await fields.last().fill(reply);
    await expect(second.getByTestId("worklist-use")).toHaveCount(0);
    await expect(second.getByTestId("worklist-revised")).toHaveCount(0);
    await expect(second.getByText("You can use what you remember and leave the rest out.")).toBeVisible();
    await expect(fields.first()).toHaveValue("leading renewal calls");
  }
  await second.getByRole("button", { name: "Write my own line" }).click();
  const own = "Led renewal calls for B2B customers.";
  await second.getByTestId("worklist-wording").fill(own);
  await second.getByRole("button", { name: "Use this wording" }).click();
  await expect(second.getByTestId("worklist-kept")).toHaveText("Kept with this report.");
  expect(store.lineAnswers[1]).toMatchObject({ source: "edited", approved: true, line: own });
  await page.reload();
  await expect(fields.first()).toHaveValue("leading renewal calls");
  await expect(fields.last()).toHaveValue("idk");
  await expect(page.getByTestId("finished-line")).toHaveCount(1);
  await expect(page.getByTestId("finished-line")).toContainText(own);
  await expect(page.getByTestId("finished-line")).not.toContainText("idk");
});

test("personal details can be removed immediately or after autosave, without changing a neighboring note", async ({ page }) => {
  const privateReply = "I was receiving medical treatment.";
  const neighbor = mergeLineAnswers({}, worklistPatch(1, laura.cards[1].example, ["company policies"], false), new Date(0));
  const store = await savedReport(page, neighbor, laura);
  const note = page.locator("#section-card-1");
  const field = note.getByTestId("worklist-blank");
  const trigger = note.getByRole("button", { name: "Remove answer", exact: true });
  const dialog = page.getByRole("dialog", { name: "Remove this answer?" });
  for (const afterAutosave of [false, true]) {
    if (cadenceEnabled) await note.getByTestId("worklist-add").click();
    await expect(note).toContainText("Answers save with this report as you type.");
    if (cadenceEnabled) await expect(field).toHaveAccessibleDescription(/Answers save with this report/);
    await field.fill(privateReply);
    if (afterAutosave) {
      await expect.poll(() => store.lineAnswers[0]?.answers[0]).toMatchObject({ text: privateReply });
      await trigger.press("Enter");
      await dialog.getByRole("button", { name: "Cancel" }).press("Enter");
      await expect(trigger).toBeFocused();
      await expect(field).toHaveValue(privateReply);
    }
    await trigger.click();
    await dialog.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(note.getByTestId("worklist-kept")).toHaveText("Removed from this note.");
    await expect(cadenceEnabled ? note.getByTestId("worklist-add") : field).toBeFocused();
    expect(store.writes.at(-1)).toMatchObject({ fix_index: 0, answers: [], clear: true, line: null });
    expect(store.lineAnswers).toEqual(neighbor);
    await ready(page, `/reports/${id}`);
    await expect(trigger).toHaveCount(0);
    await expect(note).not.toContainText(privateReply);
    if (cadenceEnabled) await expect(field).toHaveCount(0);
    else await expect(field).toHaveValue("");
    const finished = page.getByTestId("finished-line");
    await expect(finished).toHaveCount(1);
    await expect(finished).toContainText("company policies");
    await expect(finished).not.toContainText(privateReply);
  }
});

test("a date reply saved for later is recoverable and removal waits for the server", async ({ page }) => {
  const reply = "Helped with the school library in March 2026";
  const store = await savedReport(page, {}, laura);
  const note = page.locator("#section-card-1");
  if (cadenceEnabled) await note.getByTestId("worklist-add").click();
  await note.getByTestId("worklist-blank").fill(reply);
  await note.getByRole("button", { name: "Save for later" }).click();
  await expect.poll(() => store.lineAnswers[0]).toMatchObject({ source: "skipped", line: null });
  await ready(page, `/reports/${id}`);
  await expect(note.getByTestId("worklist-blank")).toHaveCount(0);
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await note.getByRole("button", { name: "Revisit my answer" }).click();
  await expect(note.getByTestId("worklist-blank")).toHaveValue(reply);
  await expect(note.getByTestId("worklist-kept")).not.toContainText("Saving");
  await page.route(`**/api/reports/${id}/answers`, route => route.fulfill({ status: 503, json: { ok: false } }), { times: 1 });
  await note.getByRole("button", { name: "Remove answer", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  const status = note.getByTestId("worklist-kept");
  await expect(status).toContainText("Your answer may still be saved.");
  expect(store.lineAnswers[0]?.answers[0]).toMatchObject({ text: reply });
  await status.getByRole("button", { name: "Try again" }).press("Enter");
  await expect(status).toHaveText("Removed from this note.");
  await expect(status).toBeFocused();
  expect(store.lineAnswers[0]).toBeUndefined();
});

test("skipping returns focus to a button that explains the decision for that note", async ({ page }) => {
  await savedReport(page, {});
  const ids = new Set<string>();
  for (const index of [2, 3]) {
    const note = page.locator(`#section-card-${index}`);
    if (cadenceEnabled) await note.getByTestId("worklist-add").click();
    await note.getByRole("button", { name: "I don't know yet" }).press("Enter");
    const left = note.getByTestId("worklist-left");
    const reopen = left.getByRole("button", { name: "Add an answer" });
    await expect(reopen).toBeFocused();
    await expect(reopen).toHaveAccessibleDescription("Let’s leave this one for now. You can come back to it.");
    const description = await left.locator("p").getAttribute("id");
    expect(description).toBeTruthy();
    await expect(reopen).toHaveAttribute("aria-describedby", description!);
    ids.add(description!);
  }
  expect(ids.size).toBe(2);
});

test("a legacy decline without a position can be reviewed and removed without being assigned a blank", async ({ page }) => {
  const text = "I’d rather keep this private";
  const report = { ...jordan, cards: [{ ...jordan.cards[2], example: "Led [amount] sessions for [amount] new hires" }] };
  const store = await savedReport(page, { 0: {
    answers: [{ question: "amount", kind: "answered", text }],
    updated_at: "2026-11-24T14:00:00.000Z", line: null, source: "literal",
  } }, report);
  const note = page.locator("#section-card-1");
  await expect(note).toHaveAttribute("data-state", "declined");
  await expect(note).not.toContainText(/Where does it belong|question has changed|Use in blank/);
  await expect(note.getByTestId("worklist-example")).toHaveCount(0);
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  await expect(page.getByTestId("first-note").getByRole("link", { name: "Review earlier answer" })).toHaveCount(0);
  const reply = note.getByText(text, { exact: false }).last();
  await expect(reply).toBeHidden();
  await note.getByText("View earlier answer").click();
  await expect(reply).toBeVisible();
  expect(store.writes).toHaveLength(0);
  await note.getByRole("button", { name: "Remove answer", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(note.getByTestId("worklist-kept")).toHaveText("Removed from this note.");
  expect(store.lineAnswers).toEqual({});
});

test("an old refusal cannot hide a second detail or silently disappear when that detail is placed", async ({ page }) => {
  const report = { ...jordan, cards: [{ ...jordan.cards[2], example: "Cut costs by [amount], delays by [amount] and errors by [amount]" }] };
  const store = await savedReport(page, { 0: {
    answers: [{ question: "amount", kind: "answered", text: "idk" }, { question: "amount", kind: "answered", text: "15%" }],
    updated_at: "2026-11-24T14:00:00.000Z", line: null, source: "literal",
  } }, report);
  const note = page.locator("#section-card-1");
  const pending = note.getByTestId("worklist-unplaced");
  await expect(pending).toContainText("You wrote “15%”");
  await expect(pending.getByText("amount — idk")).toBeHidden();
  await pending.getByRole("button", { name: "Use in blank 2" }).click();
  await expect(pending).not.toContainText(/Where does it belong|Use in blank/);
  await expect(pending.getByRole("status")).toContainText("in this tab");
  await pending.getByText("View earlier answer").click();
  await expect(pending.getByText("amount — idk")).toBeVisible();
  expect(store.writes).toHaveLength(0);
  await pending.getByRole("button", { name: "Remove earlier reply" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(note.getByTestId("worklist-kept")).toContainText("Draft saved");
  await ready(page, `/reports/${id}`);
  await expect(pending).toHaveCount(0);
  const fields = note.getByTestId("worklist-blank");
  await expect(fields.nth(1)).toHaveValue("15%");
  await expect(fields.first()).toHaveValue("");
  await expect(fields.last()).toHaveValue("");
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
});

test("a renamed question keeps the old answer private and removable without a silent write", async ({ page }) => {
  const text = "My earlier private answer";
  const store = await savedReport(page, { 0: {
    answers: [{ question: "previous activity", kind: "answered", text }],
    updated_at: "2026-11-24T14:00:00.000Z", line: null, source: "draft",
  } }, laura);
  const note = page.locator("#section-card-1");
  await expect(note).toContainText("An earlier answer is saved");
  await expect(note.getByText(text, { exact: false }).last()).toBeHidden();
  await expect(note.getByTestId("worklist-blank")).toHaveCount(0);
  await expect(note.getByText("The date is right", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("finished-line")).toHaveCount(0);
  if (cadenceEnabled) {
    await page.getByTestId("first-note").getByRole("link", { name: "Review earlier answer" }).press("Enter");
    await expect(note.getByText("View earlier answer")).toBeFocused();
  }
  await note.getByText("View earlier answer").click();
  await expect(note.getByText(text, { exact: false }).last()).toBeVisible();
  expect(store.writes).toHaveLength(0);
  await note.getByRole("button", { name: "Remove answer", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(note.getByTestId("worklist-kept")).toHaveText("Removed from this note.");
  expect(store.lineAnswers).toEqual({});
});
