import assert from "node:assert/strict";
import { cadenceEnabled } from "../lib/launch/flags";
import { readFileSync, readdirSync } from "node:fs";
import Module from "node:module";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  blankAnswersFromStored,
  blankLabels,
  cardPosition,
  cardsHeading,
  compareWorklists,
  composeExample,
  prepareExample,
  insertedDetails,
  needsAnswerPlacement,
  readySuggestion,
  savedExampleDraft,
  savedExampleLine,
  exampleSegments,
  storedAnswersForCard,
  upgradesLead,
  workCards,
  worklistReadFor,
  worklistTargetRole,
} from "../lib/reports/worklist-presentation";
import { worklistPatch } from "../lib/reports/worklist-saves";
import { lineProgress, lineProgressAnchor, lineProgressLabel, savedPostingRole } from "../lib/reports/report-history";
import { normalizeReportForPdf } from "../lib/reports/pdf-export";
import { renderReportHtml } from "../lib/backend/pdf";
import { canFeatureLine, citedWords, endDateCheck, evidenceParagraph, featuredAdvice, firstNote, firstTakeaway, relatedLine } from "../lib/reports/worklist-cue";
import { splitVerdict } from "../lib/reports/report-opening";
import { WorklistReportSchema, type WorklistReport } from "../lib/llm/worklist-schema";
import { lineAnswerEntry, parseStoredLineAnswers, LINE_ANSWER_LIMITS, parseLineAnswersPatch } from "../lib/reports/line-answers";
import { MOCK_WORKLIST_REPORT } from "../lib/backend/mock-worklist-report";
import { withReportContext } from "../lib/reports/report-context";
import { redactReport } from "../lib/redaction";

// A follow-up should address the topic in the verdict. Never promote an
// optional upgrade to a problem or put a neighboring line under the marker.
{
  const sample = WorklistReportSchema.parse(JSON.parse(readFileSync("public/sample-report.json", "utf8")));
  const picked = firstNote(sample);
  assert.equal(picked?.index, 2);
  for (const value of ["sam@example.test", "720-555-0148", "a".repeat(401)]) assert.equal(canFeatureLine(value), false);
  assert.equal(canFeatureLine("Managed 32 accounts worth $2.4M."), true);
  assert.equal(evidenceParagraph(sample), false);
  const proof = { ...sample, cards: [sample.cards[2]] };
  assert.equal(evidenceParagraph(proof), true);
  assert.equal(evidenceParagraph({ ...proof, document: "linkedin" }), false);
  for (const evidence of [sample.verdict, "Contact sam@example.test", " "]) {
    assert.equal(evidenceParagraph({ ...proof, write_up: ["First", evidence, "Next"] }), false);
  }
  const date = { ...sample.cards[2], kind: "dates" as const, line: "Nothing is dated after February 2025." };
  assert.equal(endDateCheck(date)?.question, "Is February 2025 still the right end date?");
  assert.equal(endDateCheck({ ...date, line: "Time between two roles in 2025." }), null);
  assert.equal(endDateCheck({ ...date, kind: "line" }), null);
  assert.equal(firstTakeaway(sample)?.suggestion, sample.cards[0].example);
  assert.equal(firstTakeaway(sample)?.cue, "$2.4M");
  assert.equal(featuredAdvice(sample)?.kind, "rewrite");
  assert.equal(firstTakeaway({ ...sample, cards: [sample.cards[2]] }), null);
  assert.equal(picked?.cue, "renewal-risk reviews");
  assert.equal(picked?.card, sample.cards[2]);
  assert.equal(firstNote({ ...sample, cards: [] }), null);
  assert.equal(firstNote({ ...sample, cards: [sample.cards[0], { ...sample.cards[2], kind: "upgrade" }] }), null);
  assert.equal(citedWords("Forecasts every week", "A forecast is missing."), null);
  assert.equal(citedWords("Managed $2.4M", "You managed $2.4M."), "Managed $2.4M");
  assert.equal(citedWords("Forecasts improved 12%", "You mention 112%."), null);
  assert.equal(citedWords("Account manager", "Who managed the accounts?"), null);
  const event = { ...sample.cards[2], example: "Led a weekly team meeting about [topic]" };
  assert.equal(relatedLine(event, { above: "Led a weekly team meeting" }), "Led a weekly team meeting");
  assert.equal(relatedLine(event, { above: "Led a weekly team meet" }), undefined);
  assert.equal(citedWords("Worked with the team", "Who was on the team?"), null);
  for (const filename of readdirSync("public/sample-reports").filter(file => file.endsWith(".json"))) {
    const report = WorklistReportSchema.parse(JSON.parse(readFileSync(path.join("public/sample-reports", filename), "utf8")));
    const note = firstNote(report)!;
    assert.equal(report.cards[note.index], note.card);
    const first = firstTakeaway(report)!;
    const advice = featuredAdvice(report)!;
    if (filename === "new-graduate.json") assert.equal(advice.cue, "React and Spring Boot");
    if (filename === "career-change.json") assert.equal(advice.cue, "Python and SQL");
    if (filename === "career-break.json" || filename === "staff-engineer.json") {
      assert.equal(advice.kind, "question");
      assert.equal(advice.card, note.card);
      assert.equal(featuredAdvice(report, true)?.kind, "strength", "leave a decision alone");
    }
    const expected: Record<string, number> = {
      "career-break.json": 0, "career-change.json": 6, "new-graduate.json": 3, "staff-engineer.json": 0,
    };
    if (filename in expected) assert.equal(note.index, expected[filename], filename);
    assert.equal(note.card.kind, filename === "career-break.json" ? "dates" : "line");
    assert.ok(first.card.kind === "keep" || first.suggestion && !/[\[\]]/u.test(first.suggestion));
    assert.ok(blankLabels(note.card.example).length);
    if (note.cue) assert.ok(note.card.line.includes(note.cue));
  }
}

// The private opening and card excerpts survive normalization. Shared views have neither.
{
  const original = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  const index = original.cards.findIndex((card) => card.kind === "line");
  const line = original.cards[index].line;
  const role = "Acme | 2019–2025";
  const source = ["Riley Morgan", "riley@example.test", "EXPERIENCE", role, line, "555-123-4567", "Other private text"].join("\n");
  const saved = withReportContext(original, source, 34000);
  assert.equal(saved.display_context?.name, "Riley Morgan");
  assert.equal(saved.display_context?.elapsed_ms, 34000);
  assert.deepEqual(saved.display_context?.clips[index], { above: role });
  assert.doesNotMatch(JSON.stringify(saved), /riley@|555-123|Other private text/);
  assert.deepEqual(WorklistReportSchema.parse(saved), saved);
  assert.equal("display_context" in redactReport(saved), false);
  assert.equal("display_context" in original, false);
  assert.deepEqual(withReportContext(original, source + "\n" + line, 5000).display_context?.clips[index], {});
  assert.deepEqual(withReportContext(original, ["Riley Morgan", "riley@example.test", line, "x".repeat(201)].join("\n"), 5000).display_context?.clips[index], {});
  const profile = { ...original, document: "linkedin" as const };
  assert.equal(withReportContext(profile, source, 5000), profile);
  const legacy = { contract_version: "v2" };
  assert.equal(withReportContext(legacy, source, 5000), legacy);
}

// The example's blanks, and the person's answers in them.
{
  const example = "Wrote and built the monthly member newsletter in [tool], sent to [number] members.";
  assert.deepEqual(blankLabels(example), ["tool", "number"]);
  assert.deepEqual(exampleSegments(example).map((segment) => segment.kind), ["text", "blank", "text", "blank", "text"]);
  assert.equal(composeExample(example, ["Mailchimp", ""]), null, "an open blank leaves the line unfinished");
  assert.equal(composeExample(example, ["Mailchimp", "4,000"]), "Wrote and built the monthly member newsletter in Mailchimp, sent to 4,000 members.");
  assert.equal(composeExample("[June 2024 - Present]  [Job search and marketing coursework]", ["June 2024 - Present", "Job search"]), "June 2024 - Present Job search");
  assert.equal(composeExample("No blanks here.", []), "No blanks here.");
}

// Stored answers keep each blank by its label, so a saved report reopened elsewhere fills the same blanks.
{
  const example = "Trained [number] new employees in [tasks]";
  const stored = storedAnswersForCard(example, ["12", ""], false);
  assert.deepEqual(stored, [{ question: "number", kind: "answered", text: "12" }]);
  const restored = blankAnswersFromStored(example, { answers: stored, line: null, source: "literal", updated_at: "2026-11-06T00:00:00.000Z" });
  assert.deepEqual(restored, { answers: ["12", ""], left: false });
  const left = storedAnswersForCard(example, ["", ""], true);
  assert.deepEqual(left, [{ question: "number", kind: "unknown" }, { question: "tasks", kind: "unknown" }]);
  assert.deepEqual(blankAnswersFromStored(example, { answers: left, line: null, source: "literal", updated_at: "x" }), { answers: ["", ""], left: true });
  assert.equal(blankAnswersFromStored(example, undefined), null);
  // The stored column takes a card per line, up to twelve, and the route's patch parser agrees.
  assert.equal(LINE_ANSWER_LIMITS.fixes, 12);
  assert.ok(parseLineAnswersPatch({ fix_index: 11, answers: stored, line: null, source: "literal" }));
  assert.equal(parseLineAnswersPatch({ fix_index: 12, answers: stored, line: null, source: "literal" }), null);
  const column = parseStoredLineAnswers({ "7": { answers: stored, line: "Trained 12 new employees in [tasks]", source: "literal", updated_at: "2026-11-06T00:00:00.000Z" } });
  assert.ok(column?.["7"]);
}

// Every possible subset of answers on every sample must survive the actual request and column
// parsers. In particular, never complete a line by reusing one amount in two different places.
{
  const files = ["public/sample-report.json", ...readdirSync("public/sample-reports").filter((name) => name.endsWith(".json")).map((name) => `public/sample-reports/${name}`)];
  for (const file of files) {
    const report = WorklistReportSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    report.cards.forEach(({ example }, index) => {
      const labels = blankLabels(example);
      for (let mask = 1; mask < 2 ** labels.length; mask++) {
        const answers = labels.map((_, i) => (mask & (1 << i)) ? `value${i}` : "");
        const line = composeExample(example, answers);
        const patch = parseLineAnswersPatch(worklistPatch(index, example, answers, false));
        assert.ok(patch);
        const column = JSON.parse(JSON.stringify({ [index]: lineAnswerEntry(patch) }));
        const stored = parseStoredLineAnswers(column)?.[index];
        assert.deepEqual(blankAnswersFromStored(example, stored), { answers, left: false }, example);
        const pdf = normalizeReportForPdf(report, column);
        assert.ok(pdf?.worklist);
        assert.equal(pdf.worklist.cards[index].filled ?? null, line);
        const printed = renderReportHtml(pdf).match(/<span class="blank-filled">[^<]*value\d[^<]*<\/span>/gu) ?? [];
        assert.deepEqual(printed, line ? [`<span class="blank-filled">${line}</span>`] : []);
      }
    });
  }
}

// Old reports omitted unanswered blanks. A single older amount is evidence without a position.
// Keep it for the reader to place, and keep restoring any other unambiguous answers.
{
  const example = "Cut costs by [amount] and delays by [amount] using [tool].";
  const old = { line: null, source: "literal" as const, updated_at: "2026-11-06" };
  const amount = { question: "amount", kind: "answered" as const, text: "15%" };
  const tool = { question: "tool", kind: "answered" as const, text: "Excel" };
  const earlier = { ...amount, question: "old label" };
  const renamed = { ...old, answers: [earlier, tool], source: "edited" as const, line: "Private wording", approved: true as const };
  assert.equal(blankAnswersFromStored(example, renamed), null);
  assert.deepEqual(blankAnswersFromStored(example, renamed, "review"), {
    answers: ["", "", "Excel"], left: false, unplaced: [{ label: "old label", text: "15%" }],
  });
  assert.equal(savedExampleLine(example, renamed), null);
  assert.equal(savedExampleDraft(example, renamed), null);
  assert.deepEqual(blankAnswersFromStored(example, { ...old, answers: [amount, tool] }), {
    answers: ["", "", "Excel"], left: false, unplaced: [{ label: "amount", text: "15%" }],
  });
  assert.deepEqual(blankAnswersFromStored(example, { ...old, answers: [tool, amount, { ...amount, text: "one day" }] }), {
    answers: ["15%", "one day", "Excel"], left: false,
  });
  assert.deepEqual(blankAnswersFromStored(example, { ...old, answers: [amount, amount] }), { answers: ["15%", "15%", ""], left: false });
  assert.deepEqual(blankAnswersFromStored(example, { ...old, answers: storedAnswersForCard(example, [], true) }), { answers: ["", "", ""], left: true });
  assert.deepEqual(storedAnswersForCard(example, [" ", "", ""], false), []);
  assert.equal(blankAnswersFromStored(example, { ...old, answers: [{ ...amount, question: "unrelated" }] }), null);
  assert.deepEqual(blankAnswersFromStored(example, { ...old, answers: [{ ...amount, question: "unrelated" }] }, "review"), {
    answers: ["", "", ""], left: false, unplaced: [{ label: "unrelated", text: "15%" }],
  }, "a retired answer can be removed, but cannot populate a current field");

  const repeated = "Cut costs by [amount], delays by [amount] and errors by [amount].";
  const labels = blankLabels(repeated);
  for (const text of ["idk", "I’d rather keep this private"]) {
    const decline = { ...amount, text };
    const mixed = { ...old, answers: [earlier, decline, amount] };
    const restored = blankAnswersFromStored(repeated, mixed, "review")!;
    assert.deepEqual(restored.unplaced, [
      { label: "old label", text: "15%" }, { label: "amount", text }, { label: "amount", text: "15%" },
    ], "keep even the replies that don't need placement");
    assert.deepEqual(restored.unplaced?.filter(answer => needsAnswerPlacement(labels, answer)),
      [{ label: "amount", text: "15%" }], "only a usable reply for a current field needs placement");
    assert.equal(savedExampleLine(repeated, mixed), null);
  }
  assert.equal(needsAnswerPlacement(labels, { label: "amount", text: "0" }), true);
}

// Load the report components with the test runner's TS loader and the app's import alias.
function loadWorklistComponents() {
  const runtime = Module as typeof Module & { _load: (request: string, parent: NodeModule | null, main: boolean) => unknown };
  const original = runtime._load;
  const tsx = require.extensions[".tsx"];
  try {
    require.extensions[".tsx"] = require.extensions[".ts"];
    runtime._load = (request, parent, main) => {
      if (request.endsWith(".module.css")) return {};
      // These assertions compare the two reports’ words. Decorative icons
      // ship as ES modules and are covered by the browser tests.
      if (request === "@phosphor-icons/react") return new Proxy({}, { get: () => () => null });
      return original(request.startsWith("@/") ? path.join(process.cwd(), request.slice(2)) : request, parent, main);
    };
    return {
      FirstPass: (require("../components/workspace/report/worklist/FirstPass") as typeof import("../components/workspace/report/worklist/FirstPass")).FirstPass,
      ReadComparison: (require("../components/workspace/report/ReadComparison") as typeof import("../components/workspace/report/ReadComparison")).ReadComparison,
      AcrossShapesComparison: (require("../components/workspace/report/worklist/AcrossShapesComparison") as typeof import("../components/workspace/report/worklist/AcrossShapesComparison")).AcrossShapesComparison,
      WorklistComparison: (require("../components/workspace/report/worklist/WorklistComparison") as typeof import("../components/workspace/report/worklist/WorklistComparison")).WorklistComparison,
    };
  } finally {
    runtime._load = original;
    if (tsx) require.extensions[".tsx"] = tsx;
    else delete require.extensions[".tsx"];
  }
}

// A career change makes the difference visible. The posted job must never become the scored role.
{
  const { FirstPass } = loadWorklistComponents();
  const sample = WorklistReportSchema.parse(JSON.parse(readFileSync("public/sample-reports/career-change.json", "utf8")));
  const posting = { summary: "Build reporting dashboards.", missing: ["Tableau dashboards"] };
  const fresh = WorklistReportSchema.parse({
    ...sample, fit: { ...sample.fit, roles: ["Mathematics Teacher", "Data Analyst"], posting },
  });
  const saved = WorklistReportSchema.parse(JSON.parse(JSON.stringify(fresh)));
  const views = (report: WorklistReport) => {
    const { hasPosting, postingRole, role } = worklistReadFor(report);
    assert.equal(worklistTargetRole(report), role);
    assert.deepEqual(savedPostingRole(report.fit.posting.summary, report.fit.roles), { hasPosting, postingRole });
    const pdf = normalizeReportForPdf(report);
    assert.ok(pdf?.worklist);
    assert.equal(pdf.score, report.score);
    assert.deepEqual(pdf.worklist.fit, report.fit);
    return [renderToStaticMarkup(createElement(FirstPass, { report })), renderReportHtml(pdf)]
      .map((html) => html.replace(/<style>[\s\S]*?<\/style>/gu, "").replace(/<[^>]+>/gu, " ").replace(/\s+/gu, " "));
  };
  for (const text of [...views(fresh), ...views(saved)]) {
    assert.match(text, /Role your resume points to Mathematics Teacher/u);
    assert.match(text, /Your posting Data Analyst/u);
    assert.doesNotMatch(text, /Build reporting dashboards/u);
  }
  for (const text of views({ ...fresh, document: "linkedin" })) {
    assert.match(text, /Role your profile points to Mathematics Teacher/u);
    assert.match(text, /Your posting Data Analyst/u);
  }
  for (const text of views({ ...sample, fit: { ...sample.fit, roles: fresh.fit.roles } })) {
    assert.match(text, /Role your resume points to Mathematics Teacher/u);
    assert.doesNotMatch(text, /Your posting/u, "a second title alone is another possible role");
  }

  const noTitle = WorklistReportSchema.parse({ ...sample, fit: { ...sample.fit, posting, level: "" } });
  for (const text of views(noTitle)) {
    assert.match(text, /Role your resume points to Mathematics Teacher/u);
    assert.match(text, /Your posting Title unavailable/u);
    assert.doesNotMatch(text, /What level\?/u);
  }
  const levelOnly = WorklistReportSchema.parse({ ...sample, fit: { ...sample.fit, roles: [], why: undefined } });
  for (const text of views(levelOnly)) {
    assert.match(text, /What level\? Mid-level/u);
    assert.doesNotMatch(text, /Role your resume points to|Your posting/u);
  }

  // The schema permits an empty role list and level. A missing role must not hide posting details.
  const withoutRoles = WorklistReportSchema.parse({ ...fresh, fit: { ...fresh.fit, roles: [], level: "" } });
  for (const text of views(withoutRoles)) {
    assert.doesNotMatch(text, /Role your resume points to|What level\?/u);
    assert.match(text, /Your posting Title unavailable/u);
    assert.match(text, /Tableau dashboards/u);
  }
  const dashboard = sample.cards.find((card) => card.line.includes("Excel dashboard"));
  assert.ok(dashboard);
  const coveredOnly = WorklistReportSchema.parse({
    ...fresh, fit: { ...fresh.fit, note: "", posting: {
      summary: posting.summary, missing: [], covered: [{ requirement: "Excel dashboard design", line: dashboard.line }],
    } },
  });
  for (const text of views(coveredOnly)) {
    assert.match(text, /Excel dashboard design/u, "covered requirements stand alone when nothing is missing");
  }
  // A blank slot fails fresh validation. Defend against it in a previously stored object too.
  const blankFirst = { ...withoutRoles, fit: { ...withoutRoles.fit, roles: ["", "Data Analyst"] } };
  assert.equal(WorklistReportSchema.safeParse(blankFirst).success, false);
  for (const text of views(blankFirst)) {
    assert.doesNotMatch(text, /Role your resume points to/u);
    assert.match(text, /Your posting Data Analyst/u);
  }
  const blankSecond = { ...fresh, fit: { ...fresh.fit, roles: ["Mathematics Teacher", " ", "Other title"] } };
  assert.equal(worklistReadFor(blankSecond).postingRole, null);
}

// Headings follow the card set.
{
  const mock = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  assert.equal(cardsHeading(mock).title, "Notes on your resume.");
  assert.equal(cardsHeading({ cards: mock.cards.filter((card) => card.kind === "keep") }).title, "No edits needed before you apply.");
  assert.equal(worklistTargetRole(mock), "Customer Operations");

  // A strong resume's upgrades (Nov 7, 2026): the same list, optional, never counted as work.
  const keep = mock.cards.filter((card) => card.kind === "keep");
  const upgrade = { ...mock.cards.find((card) => card.kind === "line")!, kind: "upgrade" as const };
  assert.equal(cardsHeading({ cards: [...keep, upgrade] }).title, "No edits needed before you apply.", "a strong resume keeps its heading; upgrades are their own group");
  assert.match(upgradesLead({ cards: [...keep, upgrade] }), /These changes are optional/u, "upgrades are explicitly optional");
  assert.equal(upgradesLead({ cards: [...mock.cards, upgrade] }), "If you have a detail that helps tell the story, here’s where I’d put it.");
  assert.equal(cardsHeading({ cards: [...mock.cards, upgrade] }).title, "Notes on your resume.", "notes keep their heading when upgrades follow");
  assert.equal(workCards({ cards: [...keep, upgrade] }).length, 0, "an upgrade is not a line that needs work");
  assert.equal(cardPosition([upgrade, upgrade, upgrade, upgrade], 0), null, "upgrades carry no count");
  const normalized = normalizeReportForPdf({ ...mock, score: 93, cards: [...keep, upgrade] })!;
  assert.equal(normalized.score_label, "Ready to send");
  const pdf = renderReportHtml(normalized);
  assert.ok(pdf.includes("Ways to make it even better.") && pdf.includes("No edits needed before you apply."), "the PDF prints the list, then the upgrades under their own heading");
  assert.ok(pdf.indexOf("No edits needed before you apply.") < pdf.indexOf("Ways to make it even better."), "the upgrades follow the list");
  assert.equal((pdf.match(/<section/gu) || []).length, (pdf.match(/<\/section>/gu) || []).length, "every PDF section closes");
  const plain = renderReportHtml(normalizeReportForPdf(mock)!);
  assert.equal((plain.match(/<section/gu) || []).length, (plain.match(/<\/section>/gu) || []).length, "a PDF with no upgrades closes every section too");
  assert.ok(!pdf.includes(`<span class="miss-mark">${upgrade.line}`), "an upgrade's line carries no marker in the PDF");
}

// The re-check counts each report’s entries and shows only score movements beyond the re-read spread.
{
  const mock = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  const later: WorklistReport = { ...mock, score: 74, cards: mock.cards.filter((card) => card.kind !== "structure") };
  const comparison = compareWorklists(mock, later);
  assert.equal(comparison.gone.length, 1);
  assert.equal(comparison.still.length, 1);
  assert.equal(comparison.added.length, 0);
  assert.equal(comparison.title, "What each report flagged.");
  assert.equal(comparison.intro, "1 line in both reports. 1 line only in the earlier report.");
  assert.equal(comparison.sum, "Score up 8 since last time.");
  const same = compareWorklists(mock, mock);
  assert.equal(same.intro, "2 lines in both reports.");
  assert.equal(same.sum, null);
  // A page read twice lands up to 5 apart, so the score is said only past that: never "Down 3" on the model's wobble.
  for (const wobble of [-5, -3, 1, 4, 5]) {
    const reread = compareWorklists(mock, { ...later, score: mock.score + wobble });
    assert.equal(reread.sum, null, `${wobble} is within a re-read`);
    assert.equal(reread.intro, comparison.intro, "the counts are independent of the score");
  }
  assert.equal(compareWorklists(mock, { ...later, score: mock.score + 6 }).sum, "Score up 6 since last time.");
  assert.equal(compareWorklists(mock, { ...later, score: mock.score - 6 }).sum, "Score down 6 since last time.");
  const clean = compareWorklists(mock, { ...mock, score: 90, cards: [] });
  assert.equal(clean.intro, "2 lines only in the earlier report.");
}

// A repeat under a second job must not borrow the first job’s feedback.
{
  const { WorklistComparison } = loadWorklistComponents();
  const mock = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  const line = mock.cards.find(card => card.kind === "line")!;
  const sales = { ...line, where: "Sales", cannot_tell: "Who did you train?" };
  const support = { ...line, where: "Support", cannot_tell: "How many people did you train?" };
  const revised = { ...support, line: `•  ${line.line}`, cannot_tell: "How did the training change onboarding?" };
  const previous = { ...mock, cards: [sales, support] };
  const current = { ...mock, cards: [revised] };
  const result = compareWorklists(previous, current);
  assert.deepEqual(result.gone, [sales]);
  assert.deepEqual(result.earlierStill, [support]);
  assert.deepEqual(result.still, [revised]);
  assert.deepEqual(result.added, []);

  const html = renderToStaticMarkup(createElement(WorklistComparison, { previous, current, earlier: "Version 1" }));
  const [then, now] = html.split("</article>");
  assert.ok(then.includes("Version 1") && then.includes(support.cannot_tell) && !then.includes(revised.cannot_tell));
  assert.ok(now.includes("Now") && now.includes(revised.line) && now.includes(revised.cannot_tell));
  assert.ok(!now.includes(sales.cannot_tell) && !now.includes(support.cannot_tell));

  assert.match(then, /<h3[^>]*>Version 1<\/h3>/);
  assert.match(now, /<h3[^>]*>Now<\/h3>/);
  assert.match(then, /<figcaption[^>]*>Sales · Only in the earlier report<\/figcaption>/);
  assert.match(now, /<figcaption[^>]*>Support · In both reports<\/figcaption>/);

  assert.match(then, /Support · In both reports/);
  assert.doesNotMatch(html, /<details/);

  const renamed = { ...sales, where: "Sales operations" };
  const both = compareWorklists(previous, { ...current, cards: [revised, renamed] });
  assert.deepEqual(both.earlierStill, [support]);
  assert.deepEqual(both.still, [revised]);
  assert.deepEqual(both.gone, [sales]);
  assert.deepEqual(both.added, [renamed], "don't borrow feedback from a different heading");
  assert.equal(compareWorklists(current, current).intro, "1 line in both reports.");
  const extra = compareWorklists(current, previous);
  assert.deepEqual(extra.added, [sales]);
  assert.equal(extra.intro, "1 line in both reports. 1 line only in the later report.");
  const firstNotes = compareWorklists({ score: 70, cards: [] }, previous);
  assert.equal(firstNotes.intro, "2 lines only in the later report.");

  const before = { ...previous, cards: [{ ...sales, example: "Trained the sales team." }] };
  for (const changed of [support, { ...sales, line: before.cards[0].example }, { ...sales, kind: "structure" as const }]) {
    const after = { ...current, cards: [changed] };
    const pair = compareWorklists(before, after);
    assert.deepEqual(pair.still, [], "require matching wording, location and kind, never a suggested rewrite");
    assert.deepEqual(pair.gone, before.cards);
    assert.deepEqual(pair.added, after.cards);
    const view = renderToStaticMarkup(createElement(WorklistComparison, { previous: before, current: after }));
    assert.match(view, /1 line only in the earlier report\. 1 line only in the later report\./);
    assert.match(view, /A rewrite can appear separately in each report/);
    assert.doesNotMatch(view, /off the list|new line|improved|fixed|right direction/i);
  }
}

// Every line in the count stays accessible, including repeated text in different jobs.
{
  const { WorklistComparison } = loadWorklistComponents();
  const mock = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  const line = mock.cards.find(card => card.kind === "line")!;
  const group = (name: string, length: number) => Array.from({ length }, (_, i) => ({
    ...line, where: `${name} ${i + 1}`, line: `${name} training`, cannot_tell: `Question for ${name} ${i + 1}?`,
  }));
  const kept = group("Support", 4);
  const previous = { ...mock, cards: [...group("Sales", 4), ...kept] };
  const current = { ...mock, cards: [...kept, ...group("Product", 5)] };
  const html = renderToStaticMarkup(createElement(WorklistComparison, { previous, current }));
  const [then, now] = html.split("</article>");
  assert.equal(html.match(/<details/g)?.length, 4);
  assert.equal(html.match(/<summary/g)?.length, 4);
  assert.equal(then.match(/<figure/g)?.length, 8);
  assert.equal(now.match(/<figure/g)?.length, 9);
  assert.match(then, /Show 1 more line only in the earlier report[\s\S]*Question for Sales 4\?/);
  assert.match(now, /Show 1 more line in both reports[\s\S]*Question for Support 4\?/);
  assert.match(now, /Show 2 more lines only in the later report[\s\S]*Product 5 · Only in the later report[\s\S]*Question for Product 5\?/);
  assert.doesNotMatch(then, /Question for Product/);
  assert.doesNotMatch(now, /Question for Sales/);
}

// The same verdict belongs to both versions, even when only one has notes.
{
  const { WorklistComparison } = loadWorklistComponents();
  const mock = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  const previous = { ...mock, cards: [], verdict: "Your work in sales comes through." };
  const current = { ...previous, verdict: ` ${previous.verdict} `, score: previous.score + 6 };
  const render = (report: WorklistReport) => renderToStaticMarkup(createElement(WorklistComparison, { previous, current: report }));
  const clean = render(current);
  assert.doesNotMatch(clean, /<article/);
  assert.match(clean, /First impression for both versions/);
  assert.equal(clean.split(previous.verdict).length - 1, 1);
  assert.match(clean, /Score up 6 since last time/);

  const added = render({ ...current, cards: mock.cards });
  assert.doesNotMatch(added, /aria-label="Last time"/);
  assert.match(added, /aria-label="Now"/);
  assert.equal(added.split(previous.verdict).length - 1, 1);
  assert.ok(added.indexOf(previous.verdict) > added.lastIndexOf("</article>"));

  const changed = render({ ...previous, verdict: "Training stands out first." });
  assert.match(changed, /Last time[\s\S]*Your work in sales comes through\.[\s\S]*Now[\s\S]*Training stands out first\./);
  assert.doesNotMatch(changed, /First impression for both versions|The first impression changed/);
  const reworded = render({ ...previous, verdict: "Your sales work comes through." });
  assert.match(reworded, /Your work in sales comes through\.[\s\S]*Your sales work comes through\./);
  assert.doesNotMatch(reworded, /changed|improved|fixed/i);
}

// Older reports can repeat advice about different quotes. Never infer a failed revision from that.
{
  const { ReadComparison, AcrossShapesComparison } = loadWorklistComponents();
  const mock = WorklistReportSchema.parse(MOCK_WORKLIST_REPORT);
  const line = mock.cards.find(card => card.kind === "line")!;
  const previous = { score: 70, first_impression: "Training stands out.", top_fixes: [{ fix: "Name the team.", evidence: line.line }] };
  const current = { ...previous, score: 75, top_fixes: [{ fix: "Name the team.", evidence: "Managed onboarding." }] };
  const html = renderToStaticMarkup(createElement(ReadComparison, { previous, current }));
  assert.match(html, /What each report flagged\./);
  assert.match(html, /Managed onboarding\./);
  assert.equal(html.split("Name the team.").length - 1, 2);
  assert.doesNotMatch(html, /Your revision|Same problem|Score up|right direction|problem changed/i);
  const moved = renderToStaticMarkup(createElement(ReadComparison, { previous, current: { ...current, score: 76 } }));
  assert.match(moved, /Score up 6 since last time/);
  assert.doesNotMatch(moved, /right direction/i);
  const renderMixed = (cards: WorklistReport["cards"]) =>
    renderToStaticMarkup(createElement(AcrossShapesComparison, { previous, current: { ...mock, cards } }));
  assert.match(renderMixed([line]), /Same wording in both reports/);
  const repeated = renderMixed(["Sales", "Support", "Hiring", "Operations"].map(where => ({ ...line, where })));
  assert.match(repeated, /No unique match/);
  assert.match(repeated, /Show 1 more line in this version/);
  assert.doesNotMatch(repeated, /Same wording in both reports|off the list|Score up|Score down/);
}

// A decline stays editable but never becomes a suggested line or a task
// on return, even for a free-standing activity or an unfamiliar label.
for (const [file, index] of [
  ["sample-report.json", 2],
  ["sample-reports/career-break.json", 0],
  ["sample-reports/new-graduate.json", 3],
] as const) {
  const report = WorklistReportSchema.parse(JSON.parse(readFileSync(path.join("public", file), "utf8")));
  const { example } = report.cards[index];
  for (const reply of [
    "nothing to add", "Nothing else to add.", "I have nothing else to add", "no other details",
    "I’d rather keep this private", "I’d rather keep that private", "I want to keep that private",
    "I prefer to keep that private", "I’m not comfortable sharing that.", "prefer not to say",
    "I would prefer to keep it private.", "No thanks", "Leave it as is",
  ]) {
    const context = `${file}: ${reply}`;
    assert.deepEqual(prepareExample(example, [reply]), { line: null, draft: null, needsReview: false }, context);
    const patch = worklistPatch(index, example, [reply], false, null, "draft");
    const entry = lineAnswerEntry(parseLineAnswersPatch(patch)!);
    const saved = { [index]: entry };
    assert.deepEqual(blankAnswersFromStored(example, entry)?.answers, [reply], context);
    assert.equal(savedExampleLine(example, entry), null, context);
    const progress = lineProgress(report.cards, saved)!;
    assert.equal(lineProgressLabel(progress), null, context);
    assert.equal(lineProgressAnchor(progress), null, context);
    assert.equal(normalizeReportForPdf(report, saved)!.worklist!.cards[index].filled, undefined, context);
  }
}
for (const detail of ["no downtime", "no other outages", "no other details leaked"]) {
  assert.equal(composeExample("Reported [result]", [detail]), `Reported ${detail}`);
}
assert.equal(composeExample("Covered [topic]", ["SQL"]), "Covered SQL");
assert.equal(composeExample("Developed [feature]", ["search"]), "Developed search");

// Typing can supply useful evidence. Only a deliberate choice includes
// a sentence in finished edits. The same rule holds after a round trip.
{
  const report = WorklistReportSchema.parse(JSON.parse(readFileSync("public/sample-report.json", "utf8")));
  const example = report.cards[2].example;
  const roundTrip = (patch: ReturnType<typeof worklistPatch>) =>
    parseStoredLineAnswers({ 2: lineAnswerEntry(parseLineAnswersPatch(patch)!) })![2];
  for (const reply of [
    "Can’t remember the exact number.", "I don’t remember how many", "I forgot the class size", "No idea how much",
    "Sorry, I can't recall the exact dates.", "I don't know the numbers", "We didn't track that", "I’m not sure about the total",
    "I don't have those figures", "I can’t share those numbers", "I can’t remember exactly", "We never tracked the results",
    "yes", "no", "yes, that’s right", "idk", "I.D.K.", "I don't know", "I DON’T KNOW!", "Dunno", "not sure", "🤷", "???", "N/A",
    "Sorry, I don’t know.", "idk yet", "Honestly, no idea", "I really don't know", "I’d rather not say", "confidential", "no sé", "不知道", "TBD", "[risk]", "stuff", "12", "0",
  ]) {
    const patch = worklistPatch(2, example, [reply], false);
    const stored = roundTrip(patch);
    assert.equal(savedExampleLine(example, stored), null, reply);
    assert.deepEqual(blankAnswersFromStored(example, stored)?.answers, [reply]);
    assert.deepEqual(lineProgress(report.cards, { 2: stored }), { total: 5, answered: 0 }, reply);
    assert.equal(normalizeReportForPdf(report, { 2: stored })!.worklist!.cards[2].filled, undefined);
  }
  for (const value of ["about 20 people", "0", "10 to 15", "no downtime", "tracked the exact number", "We didn't track that until April"]) {
    assert.ok(prepareExample("Led orientation for [class size]", [value]).draft?.includes(value), value);
  }
  for (const reply of ["teal coffee mugs", "usage dropped", "customer issues", "zero outages", "unknown cause", "no downtime"]) {
    const pending = worklistPatch(2, example, [reply], false, null, "draft");
    assert.equal(pending.source, "draft");
    assert.equal(pending.line, null);
    const stored = roundTrip(pending);
    assert.equal(savedExampleLine(example, stored), null);
    assert.equal(lineProgress(report.cards, { 2: stored })?.answered, 0);
    assert.ok(!renderReportHtml(normalizeReportForPdf(report, { 2: stored })!).includes(reply));
    assert.equal(parseLineAnswersPatch({ ...pending, approved: true }), null);
    assert.equal(parseLineAnswersPatch({ ...pending, line: "Auto-approved" }), null);
    assert.equal(parseLineAnswersPatch({ ...pending, approved: "true", source: "literal" }), null);
  }
  const values = ["a drop in weekly usage"];
  const kept = roundTrip(worklistPatch(2, example, values, false));
  const result = example.replace("[renewal risks identified]", values[0]);
  assert.equal(kept.approved, true);
  assert.equal(savedExampleLine(example, kept), result);
  assert.equal(savedExampleLine(example, { ...kept, line: "Earlier wording" }), null);
  const historical = { ...kept, approved: undefined };
  assert.deepEqual(blankAnswersFromStored(example, historical)?.answers, values);
  assert.equal(savedExampleLine(example, historical), null);
  assert.equal(savedExampleLine(example, { ...historical, source: "edited", line: "Reviewed usage weekly." }), "Reviewed usage weekly.");
  assert.equal(composeExample("Flagged [number] outages", ["0"]), "Flagged 0 outages");
  for (const label of ["what you did", "what changed", "what you found", "your work", "technical decisions"]) {
    assert.equal(composeExample(`Explained [${label}]`, ["19"]), null, label);
    assert.equal(composeExample(`Explained [${label}]`, ["19 renewals"]), "Explained 19 renewals");
  }
  assert.equal(composeExample("Cut delays by [amount]", ["19%"]), "Cut delays by 19%");
  assert.equal(composeExample("Saw [result]", ["no downtime yet"]), "Saw no downtime yet");
  assert.equal(readySuggestion(report.cards[0]), report.cards[0].example);
  assert.equal(readySuggestion(report.cards[2]), null);
  assert.equal(readySuggestion({ kind: "line", line: "X", example: "Ran [thing" }), null);

  const redaction = "I tracked declining usage for [client].";
  const rewrite = "Introduced monthly renewal-risk reviews to flag declining customer usage.";
  const older = { source: "edited" as const, line: rewrite, updated_at: "2026-11-24T14:00:00.000Z",
    answers: [{ question: "renewal risks identified", kind: "answered" as const, text: redaction }] };
  assert.equal(composeExample(example, [redaction]), null);
  assert.equal(savedExampleLine(example, older), null);
  assert.equal(savedExampleDraft(example, older), rewrite);
  assert.equal(savedExampleDraft("Reviewed [another question]", older), null);
  assert.equal(savedExampleDraft(example, { ...older, line: "Draft for [client]" }), null);
  assert.equal(savedExampleDraft(example, { ...older, source: "literal" }), null);
  assert.equal(lineProgress(report.cards, { 2: older })?.drafts?.firstIndex, 2);
  assert.equal(normalizeReportForPdf(report, { 2: older })!.worklist!.cards[2].filled, undefined);
  const accepted = roundTrip(worklistPatch(2, example, [redaction], false, rewrite));
  assert.equal(savedExampleLine(example, accepted), rewrite);
  assert.equal(normalizeReportForPdf(report, { 2: accepted })!.worklist!.cards[2].filled, rewrite);
  assert.equal(savedExampleLine(example, roundTrip(worklistPatch(2, example, ["idk [client]"], false, rewrite))), null);

  const group = "Prepared [topic] using [tool] for the [audience].";
  const partial = ["idk", "Excel", ""];
  const custom = "Used Excel to prepare reports.";
  assert.equal(prepareExample(group, partial).line, null);
  const authored = roundTrip(worklistPatch(2, group, partial, false, custom));
  assert.equal(savedExampleLine(group, authored), custom);
  assert.deepEqual(blankAnswersFromStored(group, authored)?.answers, partial);
  assert.equal(worklistPatch(2, group, ["idk", "", ""], false, custom).line, null);

  // Keeping the original must be reversible, without leaving the old
  // approved line in history or a PDF. Reopening alone is not consent.
  for (const wording of [null, "Reviewed accounts with a drop in weekly usage."]) {
    const skip = worklistPatch(2, example, values, true, wording);
    const original = roundTrip(skip);
    assert.deepEqual(blankAnswersFromStored(example, original), { answers: values, left: true });
    assert.equal(original.source, "skipped");
    assert.equal(original.approved, undefined);
    assert.equal(original.line, null);
    assert.equal(original.draftWording ?? null, wording);
    assert.equal(savedExampleLine(example, original), null);
    assert.deepEqual(lineProgress(report.cards, { 2: original }), { total: 5, answered: 0, skipped: 1 });
    assert.equal(normalizeReportForPdf(report, { 2: original })!.worklist!.cards[2].filled, undefined);
    const draft = roundTrip(worklistPatch(2, example, values, false, original.draftWording, "draft"));
    assert.equal(draft.source, "draft");
    assert.equal(draft.draftWording ?? null, wording);
    assert.equal(savedExampleLine(example, draft), null);
    assert.equal(savedExampleLine(example, roundTrip(worklistPatch(2, example, values, false, draft.draftWording))), wording ?? result);
    for (const illegal of [{ approved: true }, { line: result }, { clear: true }, { answers: [] },
      { source: "literal", draftWording: result }, { draftWording: "x".repeat(601) }]) {
      assert.equal(parseLineAnswersPatch({ ...skip, ...illegal }), null);
    }
  }
  const twice = "Cut costs by [amount] and delays by [amount]";
  const putAside = roundTrip(worklistPatch(2, twice, ["", "one day"], true));
  assert.deepEqual(blankAnswersFromStored(twice, putAside), { answers: ["", "one day"], left: true });
  assert.equal(blankAnswersFromStored("Built [thing]", putAside), null);
  const skippedPartial = roundTrip(worklistPatch(2, group, partial, true, custom));
  assert.equal(skippedPartial.draftWording, custom);
  assert.equal(savedExampleLine(group, skippedPartial), null);

  const dates = "June 2025 - Present [what you did]";
  for (const activity of ["Volunteered at school", "August 2025 – October 2025, school volunteer", "June 2025 – Present, school volunteer"]) {
    assert.equal(composeExample(dates, [activity]), activity);
    assert.equal(savedExampleLine(dates, roundTrip(worklistPatch(2, dates, [activity], false))), activity);
  }
  const breakReport = WorklistReportSchema.parse(JSON.parse(readFileSync("public/sample-reports/career-break.json", "utf8")));
  assert.equal(breakReport.cards[0].example, dates);
  for (const reply of ["prefer not to say", "yes", "No!", "No change.", "That’s right", "yes it is", "the date is correct"]) {
    const stored = roundTrip(worklistPatch(0, dates, [reply], false));
    assert.equal(composeExample(dates, [reply]), null);
    assert.equal(stored.line, null);
    assert.equal(savedExampleLine(dates, stored), null);
    assert.equal(lineProgress(breakReport.cards, { 0: stored })?.drafts, undefined);
    assert.equal(normalizeReportForPdf(breakReport, { 0: stored })!.worklist!.cards[0].filled, undefined);
  }
  assert.equal(composeExample("Recorded [what changed]", ["no change"]), "Recorded no change");
  assert.equal(composeExample("Facilitated [topic]", ["Yes, and exercises"]), "Facilitated Yes, and exercises");
  const activity = "Volunteered at school in August 2025";
  const completed = roundTrip(worklistPatch(0, dates, [activity], false));
  const pdf = renderReportHtml(normalizeReportForPdf(breakReport, { 0: completed })!);
  assert.ok(pdf.includes(activity));
  if (cadenceEnabled) {
    assert.ok(pdf.includes("What would you like to add after June 2025?"));
    assert.ok(!pdf.includes("Is June 2025 still the right end date?"));
  }
  assert.equal(readySuggestion({ kind: "dates", line: "Gap", example: "June 2025 – Present, volunteer" }), null);
  assert.deepEqual(insertedDetails("5 to [amount], then [amount] .", ["5", "5"], "5 to 5, then 5."), [
    { index: 0, start: 5, end: 6 }, { index: 1, start: 13, end: 14 },
  ]);
  assert.deepEqual(insertedDetails("5 to [amount]", ["5"], "5 to 6"), []);
}

// A sentence pasted into a phrase blank needs a reader's choice. No invisible
// rewrite, premature credit, stale cache, or disagreement with the exported line.
{
  const report = WorklistReportSchema.parse(JSON.parse(readFileSync("public/sample-report.json", "utf8")));
  const index = report.cards.findIndex(card => card.example.includes("[renewal risks identified]"));
  assert.ok(index >= 0);
  const { example } = report.cards[index];
  const answer = "They stopped logging in after the first week.";
  const draft = example.replace("[renewal risks identified]", answer);
  const start = worklistPatch(index, example, [answer], false);
  assert.equal(start.line, null);
  assert.equal(start.source, "literal");
  assert.deepEqual(prepareExample(example, [answer]), { line: null, draft, needsReview: true });
  assert.equal(composeExample(example, [answer]), null);
  const before = { [index]: { ...lineAnswerEntry(start), line: draft } };
  assert.equal(lineProgress(report.cards, before)?.answered, 0);
  const pdf = normalizeReportForPdf(report, before)!;
  assert.equal(pdf.worklist?.cards[index].filled, undefined);
  assert.ok(!renderReportHtml(pdf).includes(answer));
  for (const unchanged of [draft, "  " + draft, draft + "!", "Used [what", "[put this in your words]", "?", " ", "x".repeat(601)]) {
    assert.equal(worklistPatch(index, example, [answer], false, unchanged).line, null);
  }
  for (const incomplete of ["?", "[risk", "pending]", "[type here]"]) {
    assert.equal(composeExample(example, [incomplete]), null);
  }
  const chosen = "Introduced monthly renewal-risk reviews to identify accounts that stopped logging in after week one.";
  const change = worklistPatch(index, example, [answer], false, chosen);
  assert.equal(change.line, chosen);
  assert.equal(change.source, "edited");
  assert.deepEqual(change.answers, start.answers);
  const saved = { [index]: lineAnswerEntry(parseLineAnswersPatch(change)!) };
  assert.equal(savedExampleLine(example, saved[index]), chosen);
  assert.equal(lineProgress(report.cards, saved)?.answered, 1);
  assert.ok(renderReportHtml(normalizeReportForPdf(report, saved)!).includes(chosen));
  assert.equal(worklistPatch(index, example, ["missed logins"], false).source, "literal");
  assert.equal(worklistPatch(index, example, [""], false, chosen).clear, true);
  assert.equal(worklistPatch(index, example, [answer], true, chosen).line, null);
  assert.equal(prepareExample("Managed [what] and [what]", [answer, ""], chosen).line, null);
  assert.equal(prepareExample("[outcome]", [answer]).line, answer);
  for (const phrase of ["SQL and Python", "IT support", "New York City", "3.5 seconds", "U.S. accounts", "$2.4M"]) {
    assert.equal(composeExample("Used [what]", [phrase]), "Used " + phrase);
  }
  assert.equal(composeExample("Set alerts so [outcome]", ["we could act earlier"]), "Set alerts so we could act earlier");
}

// The PDF keeps the verdict, write-up, evidence and finished wording without printing open blanks.
{
  const sample = JSON.parse(readFileSync(path.join(process.cwd(), "public/sample-report.json"), "utf8"));
  const report = WorklistReportSchema.parse(sample);
  // The first line card whose example has a blank: a card can carry a finished example with nothing to fill.
  const filledIndex = report.cards.findIndex((card) => card.kind === "line" && blankLabels(card.example).length > 0);
  // Every blank answered, the first with the text the PDF must show: a line prints filled once it is complete.
  const answers = blankLabels(report.cards[filledIndex].example).map((label, index) => ({ question: label, kind: "answered" as const, text: index === 0 ? "the renewal checklist" : `answer ${index + 1}` }));
  const normalized = normalizeReportForPdf(sample, { [String(filledIndex)]: { answers, line: null, source: "literal", approved: true, updated_at: "2026-11-06T00:00:00.000Z" } });
  assert.ok(normalized?.worklist, "a worklist report normalizes with its worklist content");
  assert.equal(normalized?.worklist?.cards.length, report.cards.length);
  const html = renderReportHtml(normalized!);
  // The verdict's first sentence is the heading and the rest reads on under it, so the PDF holds each part.
  const verdictParts = splitVerdict(report.verdict);
  for (const part of [verdictParts.lead, verdictParts.rest].filter((value): value is string => Boolean(value))) {
    assert.ok(html.includes(part.replace(/'/g, "&#39;")) || html.includes(part), "the verdict is the PDF's h1, and the rest of it follows");
  }
  for (const paragraph of report.write_up) assert.ok(html.includes(paragraph.slice(0, 40)), "every write-up paragraph prints");
  // A citation can wrap a few words. Compare every complete line in its printed order.
  const printedLines = Array.from(html.matchAll(/<div class="card-(?:line(?: ink)?|statement)">([\s\S]*?)<\/div>/gu),
    ([, line]) => line.replace(/<span class="miss-mark">([^<]+)<\/span>/gu, "$1")
      .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  assert.deepEqual(printedLines, report.cards.map(card => card.line));
  assert.ok(!html.includes('class="blank"'), "open blanks stay out of the PDF");
  assert.ok(html.includes("the renewal checklist"), "a stored answer prints in its blank");
  assert.ok(!/Critical Miss/u.test(html), "the retired name never prints");
  assert.ok(html.includes("Don't touch this one"), "the keep card is labelled");
}

console.log("worklist-presentation tests passed");
