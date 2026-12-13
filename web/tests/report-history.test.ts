import assert from "node:assert/strict";
import careerBreak from "../public/sample-reports/career-break.json";
import { earlierVersionsLabel, groupReportVersions, revisionProgress, revisionProgressLabel, revisionScoreLabel, lineProgress, lineProgressAnchor, lineProgressLabel, reportVersions, savedPostingRole, savedReportRoleLabel, scoreChangeLabel, scoreChanges, versionChangeLabel } from "../lib/reports/report-history";
import { mergeLineAnswers } from "../lib/reports/line-answers";
import { worklistPatch } from "../lib/reports/worklist-saves";
import { historyBandName } from "../lib/reports/score-band";

const ready = { score: 93, isWorklist: true, isProfile: false };
assert.equal(historyBandName(ready), "Ready to send");
assert.equal(historyBandName({ ...ready, score: 92 }), "Clear and specific");
assert.equal(historyBandName({ ...ready, isWorklist: false }), "Clear and specific");
assert.equal(historyBandName({ ...ready, isProfile: true }), "Nothing left to fix");
const suggestion = { kind: "upgrade", example: "Chose [a decision about the expansion]" };
assert.equal(lineProgress([suggestion], null), null);
const upgraded = mergeLineAnswers({}, worklistPatch(0, suggestion.example, ["two test markets"], false));
assert.deepEqual(lineProgress([suggestion], upgraded), { total: 1, answered: 1 });
assert.equal(lineProgressLabel(lineProgress([suggestion], upgraded)), "1 saved edit");
assert.equal(lineProgressAnchor(lineProgress([suggestion], upgraded)!), null);
const training = { kind: "line", example: "Trained [number] people" };
const trained = mergeLineAnswers({}, worklistPatch(1, training.example, ["eight"], false));
assert.deepEqual(lineProgress([suggestion, training], trained), { total: 1, answered: 1 });

// ---- Finished lines, saved drafts and skipped questions ----
const cards = [
  { kind: "line", example: "Managed renewals by [renewal responsibilities]" },
  { kind: "keep", example: "Managed 32 B2B SaaS accounts with $2.4M in annual recurring revenue" },
  { kind: "line", example: "Introduced reviews covering [review topics] and [follow-up actions]" },
  { kind: "upgrade", example: "Move the portfolio line to the top" }, // no blank, so nothing to answer
  { kind: "line", example: "Worked with [people or teams]" },
];

assert.deepEqual(lineProgress(cards, null), { total: 3, answered: 0 }, "the keep card and a card without a blank ask nothing");
const renewals = mergeLineAnswers({}, worklistPatch(0, cards[0].example, ["running the quarterly calls"], false));
const reviews = mergeLineAnswers(renewals, worklistPatch(2, cards[2].example, ["renewal risks", "customer follow-ups"], false));
const finished = mergeLineAnswers(reviews, worklistPatch(4, cards[4].example, ["account managers"], false));
assert.deepEqual(lineProgress(cards, { ...renewals, ...trained }), { total: 3, answered: 1 }, "only required cards count");
assert.deepEqual(lineProgress(cards, finished), { total: 3, answered: 3 });
assert.deepEqual(
  lineProgress(cards, { 0: { line: renewals[0].line }, 2: { line: reviews[2].line, answers: [] }, 4: { ...finished[4], answers: [] } }),
  { total: 3, answered: 0 },
  "line-only records and empty answer lists cannot be restored, even when the wording looks finished",
);
assert.deepEqual(lineProgress(cards, { "0": { line: "   " } }), { total: 3, answered: 0 }, "an empty line is not an answer");
assert.equal(lineProgress(undefined, finished), null, "an earlier-format report has no cards to count");
assert.equal(lineProgress([{ kind: "keep", example: "x" }], null), null, "a report that asks nothing shows no progress");
assert.equal(lineProgress("not cards", null), null);

assert.equal(lineProgressLabel(undefined), null);
assert.equal(lineProgressLabel(null), null);
assert.equal(lineProgressLabel({ total: 6, answered: 0 }), null);
assert.equal(lineProgressLabel({ total: 6, answered: 0, skipped: 2 }), null);
assert.equal(lineProgressLabel({ total: 6, answered: 3 }), "3 saved edits");
assert.equal(lineProgressLabel({ total: 6, answered: 6 }), "6 saved edits");
assert.equal(lineProgressLabel({ total: 1, answered: 1 }), "1 saved edit");
assert.equal(lineProgressLabel({ total: 2, answered: 1, skipped: 1 }), "1 saved edit");
assert.equal(lineProgressAnchor({ total: 3, answered: 0 }), null);
assert.equal(lineProgressAnchor({ total: 3, answered: 3 }), null);
assert.equal(lineProgressAnchor({ total: 3, answered: 1 }), null, "the other two notes are optional");

{
  const notes = careerBreak.cards;
  const kept = mergeLineAnswers({}, worklistPatch(1, notes[1].example, ["interviewing witnesses"], false));
  for (const reply of ["idk", "I’d rather keep this private", "🤷", ""]) {
    const declined = mergeLineAnswers(kept, worklistPatch(0, notes[0].example, [reply], false, null, "draft"));
    const result = lineProgress(notes, declined)!;
    assert.equal(lineProgressLabel(result), "1 saved edit", reply);
    assert.equal(lineProgressAnchor(result), null, reply);
  }
  const active = mergeLineAnswers(kept, worklistPatch(0, notes[0].example, ["Volunteered in August 2025"], false, null, "draft"));
  assert.equal(lineProgressAnchor(lineProgress(notes, active)!), "#section-card-1");
}

const partial = mergeLineAnswers({}, worklistPatch(2, cards[2].example, ["renewal risks", ""], false));
const started = lineProgress(cards, partial)!;
assert.deepEqual(started, { total: 3, answered: 0, drafts: { count: 1, firstIndex: 2 } });
assert.equal(lineProgressLabel(started), "1 line in progress");
assert.equal(lineProgressAnchor(started), "#section-card-3", "skip keep cards without renumbering the destination");
const twoDrafts = mergeLineAnswers(partial, worklistPatch(0, cards[0].example, ["They stopped logging in."], false));
const drafts = lineProgress(cards, twoDrafts)!;
assert.deepEqual(drafts.drafts, { count: 2, firstIndex: 0 }, "a full answer needing wording is still a draft");
assert.equal(lineProgressLabel(drafts), "2 lines in progress");
assert.equal(lineProgressAnchor(drafts), "#section-card-1", "resume in report order, regardless of save order");
const edited = mergeLineAnswers(twoDrafts, worklistPatch(0, cards[0].example, ["They stopped logging in."], false, "Followed up on renewals when customers stopped logging in."));
const mixed = lineProgress(cards, mergeLineAnswers(edited, worklistPatch(4, cards[4].example, [], true)))!;
assert.deepEqual(mixed, { total: 3, answered: 1, drafts: { count: 1, firstIndex: 2 }, skipped: 1 });
assert.equal(lineProgressLabel(mixed), "1 saved edit · 1 line in progress");
assert.equal(lineProgressAnchor(mixed), "#section-card-3");
const skipped = lineProgress([cards[0]], mergeLineAnswers({}, worklistPatch(0, cards[0].example, [], true)))!;
assert.equal(lineProgressLabel(skipped), null);
assert.equal(lineProgressAnchor(skipped), null, "a skip alone is not a draft");
assert.equal(lineProgressAnchor({ total: 2, answered: 1, skipped: 1 }), null, "only skipped lines are left");
assert.deepEqual(lineProgress(cards, mergeLineAnswers(partial, worklistPatch(2, cards[2].example, [], false))), { total: 3, answered: 0 });

const repeated = [{ kind: "line", example: "Managed [amount] before the change and [amount] after it." }];
const laterAmount = mergeLineAnswers({}, worklistPatch(0, repeated[0].example, ["", "eight accounts"], false));
assert.equal(lineProgressLabel(lineProgress(repeated, laterAmount)!), "1 line in progress", "a placeholder for the first amount is not a skip");
const unplaced = { "0": { source: "literal", line: "Managed eight accounts before the change and eight accounts after it.", answers: [
  { question: "amount", kind: "answered", text: "eight accounts" },
] } };
assert.equal(lineProgressLabel(lineProgress(repeated, unplaced)!), "1 line in progress", "an older ambiguous answer must be placed before it is finished");
assert.equal(lineProgressAnchor(lineProgress(repeated, unplaced)!), "#section-card-1");
for (const text of ["idk", "I’d rather keep this private"]) {
  const declined = { 0: { ...unplaced[0], line: null, answers: [{ ...unplaced[0].answers[0], text }] } };
  const legacy = lineProgress(repeated, declined)!;
  assert.equal(lineProgressLabel(legacy), null);
  assert.equal(lineProgressAnchor(legacy), null);
}
assert.deepEqual(lineProgress(cards, unplaced), { total: 3, answered: 0 }, "a question from a different card is not restored");
assert.deepEqual(lineProgress([suggestion, ...cards], { 0: partial[2], 1: { updated_at: "2026-12-10T12:00:00.000Z" } }), { total: 3, answered: 0 }, "optional drafts and clear markers are ignored");
assert.deepEqual(lineProgress(cards, { 0: { line: "Old wording", answers: [null] } }), { total: 3, answered: 0 }, "a malformed row is not a finished line");

// ---- Change since the previous report for the same role ----
const reports = [
  { id: "d", score: 88, targetRole: "Customer Success Manager", createdAt: "2026-11-09T12:00:00.000Z", isProfile: false },
  { id: "c", score: 81, targetRole: "customer success  manager", createdAt: "2026-11-05T12:00:00.000Z", isProfile: false },
  { id: "b", score: 60, targetRole: "Technical Recruiter", createdAt: "2026-11-03T12:00:00.000Z", isProfile: false },
  { id: "a", score: 77, targetRole: "Customer Success Manager", createdAt: "2026-11-01T12:00:00.000Z", isProfile: false },
  { id: "p", score: 70, targetRole: "Customer Success Manager", createdAt: "2026-11-02T12:00:00.000Z", isProfile: true },
  { id: "n", score: 90, targetRole: null, createdAt: "2026-11-10T12:00:00.000Z", isProfile: false },
  { id: "x", score: null, targetRole: "Customer Success Manager", createdAt: "2026-11-06T12:00:00.000Z", isProfile: false },
];
const changes = scoreChanges(reports);
assert.deepEqual(changes.get("c"), { delta: 4, since: "2026-11-01T12:00:00.000Z" }, "the role matches whatever its case or spacing");
assert.deepEqual(changes.get("d"), { delta: 7, since: "2026-11-05T12:00:00.000Z" }, "each report is measured against the one just before it, not the first");
assert.equal(changes.has("a"), false, "the first report for a role has nothing to compare with");
assert.equal(changes.has("b"), false, "a different role is a different comparison");
assert.equal(changes.has("p"), false, "a profile review is never compared with a resume report");
assert.equal(changes.has("n"), false, "a report with no role is not compared");
assert.equal(changes.has("x"), false, "a report with no score is skipped, and doesn't break the chain");

// A read against a posting is the same resume read again (the live walk of November 12, 2026: "Up 2", "Down 2").
const withPostings = scoreChanges([
  { id: "r1", score: 80, targetRole: "Technical Recruiter", createdAt: "2026-11-05T12:00:00.000Z", isProfile: false },
  { id: "p1", score: 82, targetRole: "Technical Recruiter", createdAt: "2026-11-12T12:00:00.000Z", isProfile: false, hasPosting: true },
  { id: "p2", score: 84, targetRole: "Technical Recruiter", createdAt: "2026-11-12T13:00:00.000Z", isProfile: false, hasPosting: true },
  { id: "r2", score: 86, targetRole: "Technical Recruiter", createdAt: "2026-11-13T12:00:00.000Z", isProfile: false },
]);
assert.equal(withPostings.has("p1"), false, "a posting read is not set against the report before it");
assert.equal(withPostings.has("p2"), false, "nor against another posting read");
assert.deepEqual(withPostings.get("r2"), { delta: 6, since: "2026-11-05T12:00:00.000Z" }, "the next resume report is measured against the last resume report, past the posting reads");

assert.deepEqual(savedPostingRole("A close match for the security desk.", ["Senior Technical Recruiter", "Technical Recruiter, Security"]), { hasPosting: true, postingRole: "Technical Recruiter, Security" });
assert.deepEqual(savedPostingRole("A close match.", ["Senior Technical Recruiter"]), { hasPosting: true, postingRole: null }, "a posting read that names no second role still says it was one");
assert.deepEqual(savedPostingRole("", ["Senior Technical Recruiter", "Recruiter"]), { hasPosting: false, postingRole: null }, "without a posting the second role is only another job the resume points to");
assert.deepEqual(savedPostingRole(null, null), { hasPosting: false, postingRole: null }, "an earlier kind of report has neither");

const teacher = { isProfile: false, targetRole: "Mathematics Teacher" };
const posted = { ...teacher, ...savedPostingRole("Build reporting dashboards.", ["Mathematics Teacher", "Data Analyst"]) };
assert.equal(savedReportRoleLabel(teacher), "Resume · Mathematics Teacher");
assert.equal(savedReportRoleLabel(posted), "Resume against a posting · Data Analyst");
assert.equal(savedReportRoleLabel({ ...posted, postingRole: null }), "Resume against a posting", "never substitute the scored role for the posting");
assert.equal(savedReportRoleLabel({ ...posted, isProfile: true }), "LinkedIn profile against a posting · Data Analyst");
assert.equal(savedReportRoleLabel({ ...posted, isProfile: true, postingRole: null }), "LinkedIn profile against a posting");

assert.equal(scoreChangeLabel({ delta: 6, since: "x" }, "Nov 1, 2026"), "Up 6 since Nov 1, 2026");
assert.equal(scoreChangeLabel({ delta: -8, since: "x" }, "Nov 1, 2026"), "Down 8 since Nov 1, 2026");
// Two reads of one page land up to 5 apart (ten resumes read four times each, November 13, 2026), so a difference
// that size is not called a change, in either direction.
assert.equal(scoreChangeLabel({ delta: -3, since: "x" }, "Nov 1, 2026"), "About the same score as Nov 1, 2026");
assert.equal(scoreChangeLabel({ delta: 5, since: "x" }, "Nov 1, 2026"), "About the same score as Nov 1, 2026");
assert.equal(scoreChangeLabel({ delta: 0, since: "x" }, "Nov 1, 2026"), "Same score as Nov 1, 2026");
// Two reports for the same role on one day: "since" that date would read as if nothing came before it.
assert.equal(scoreChangeLabel({ delta: -7, since: "x" }, "Nov 5, 2026", "Nov 5, 2026"), "Down 7 from your earlier report that day");
assert.equal(scoreChangeLabel({ delta: 6, since: "x" }, "Nov 5, 2026", "Nov 5, 2026"), "Up 6 from your earlier report that day");
assert.equal(scoreChangeLabel({ delta: -2, since: "x" }, "Nov 5, 2026", "Nov 5, 2026"), "About the same score as your earlier report that day");
assert.equal(scoreChangeLabel({ delta: 0, since: "x" }, "Nov 5, 2026", "Nov 5, 2026"), "Same score as your earlier report that day");
assert.equal(scoreChangeLabel({ delta: -9, since: "x" }, "Nov 1, 2026", "Nov 5, 2026"), "Down 9 since Nov 1, 2026");

// ---- Versions of one resume ----
const linked = [
  { id: "v3", score: 88, createdAt: "2026-11-09T12:00:00.000Z", revises: "v2" },
  { id: "solo", score: 60, createdAt: "2026-11-08T12:00:00.000Z", revises: null },
  { id: "v2", score: 81, createdAt: "2026-11-05T12:00:00.000Z", revises: "v1" },
  { id: "orphan", score: 70, createdAt: "2026-11-04T12:00:00.000Z", revises: "deleted" },
  { id: "v1", score: 77, createdAt: "2026-11-01T12:00:00.000Z" },
  { id: "branch", score: null, createdAt: "2026-11-03T12:00:00.000Z", revises: "v1" },
];
const groups = groupReportVersions(linked);
assert.deepEqual(groups.map((group) => group.map((report) => report.id)), [["v3", "v2", "branch", "v1"], ["solo"], ["orphan"]], "one group per resume, newest first, ordered by their newest report");
assert.deepEqual(groupReportVersions([...linked].reverse()).map((group) => group[0].id), ["v3", "solo", "orphan"], "the order the reports arrive in doesn't matter");
assert.deepEqual(groupReportVersions([]), []);

const versions = reportVersions(groups);
assert.deepEqual(versions.get("v3"), { number: 4, of: 4, change: { delta: 7, from: 3 } }, "measured against the version it revises");
assert.deepEqual(versions.get("v2"), { number: 3, of: 4, change: { delta: 4, from: 1 } }, "a re-check of the first version is measured against the first, not the one dated just before it");
assert.deepEqual(versions.get("branch"), { number: 2, of: 4, change: null }, "no score, no change");
assert.deepEqual(versions.get("v1"), { number: 1, of: 4, change: null });
assert.equal(versions.has("solo"), false, "a resume with one report has no versions to number");
assert.equal(versions.has("orphan"), false, "a link to a report that isn't here starts its own resume");

// A loop can't be written by the app, and must not hang the page if one ever exists.
const loop = groupReportVersions([{ id: "a", score: 1, createdAt: "2026-11-01T00:00:00.000Z", revises: "b" }, { id: "b", score: 2, createdAt: "2026-11-02T00:00:00.000Z", revises: "a" }]);
assert.deepEqual(loop.map((group) => group.map((report) => report.id)), [["b", "a"]]);

assert.equal(versionChangeLabel({ delta: 6, from: 2 }), "Up 6 from version 2");
assert.equal(versionChangeLabel({ delta: -6, from: 1 }), "Down 6 from version 1");
assert.equal(versionChangeLabel({ delta: -3, from: 1 }), "About the same score as version 1");
assert.equal(versionChangeLabel({ delta: 5, from: 2 }), "About the same score as version 2");
assert.equal(versionChangeLabel({ delta: 0, from: 1 }), "Same score as version 1");
assert.equal(earlierVersionsLabel(1), "1 earlier version");
assert.equal(earlierVersionsLabel(2), "2 earlier versions");

// ---- What a resume's revisions did ----
const line = (text: string) => ({ kind: "line", where: "Sales", line: text, example: `${text} [detail]` });
const first = [line("Managed renewals"), line("Worked with teams"), line("Ran reviews"), { kind: "keep", line: "Managed 32 accounts", example: "x" }];
const now = [line("Worked  with teams"), line("Led onboarding"), { kind: "keep", line: "Managed 32 accounts", example: "x" }];
assert.deepEqual(revisionProgress(first, now), { gone: 2, still: 1, added: 1 }, "the kept line is never on the list; spacing doesn't make a line new");
assert.deepEqual(revisionProgress(first, [first[3]]), { gone: 3, still: 0, added: 0 });
assert.deepEqual(revisionProgress([first[1], first[1]], [now[0]]), { gone: 1, still: 1, added: 0 }, "each repeated line counts once");
assert.deepEqual(revisionProgress([first[1]], [now[0], now[0]]), { gone: 0, still: 1, added: 1 }, "a new occurrence counts as an addition");
assert.equal(revisionProgress(undefined, now), null, "an earlier-format report has no list to compare");
assert.equal(revisionProgress(first, [{ kind: "line" }]), null, "a card without its line is not compared");

assert.deepEqual(revisionProgress([first[1]], [{ ...now[0], where: "Support" }]), { gone: 1, still: 0, added: 1 });
assert.deepEqual(revisionProgress([{ ...first[1], where: undefined }], [{ ...now[0], where: undefined }]), { gone: 1, still: 0, added: 1 });
assert.equal(revisionProgressLabel({ gone: 4, still: 2, added: 1 }), "2 lines in both reports. 4 lines only in the earlier report. 1 line only in the later report.");
assert.equal(revisionProgressLabel({ gone: 1, still: 1, added: 0 }), "1 line in both reports. 1 line only in the earlier report.");
assert.equal(revisionProgressLabel({ gone: 3, still: 0, added: 0 }), "3 lines only in the earlier report.");
assert.equal(revisionProgressLabel({ gone: 1, still: 0, added: 0 }), "1 line only in the earlier report.");
assert.equal(revisionProgressLabel({ gone: 2, still: 0, added: 2 }), "2 lines only in the earlier report. 2 lines only in the later report.");
assert.equal(revisionProgressLabel({ gone: 0, still: 3, added: 0 }), "3 lines in both reports.");
assert.equal(revisionProgressLabel({ gone: 0, still: 1, added: 2 }), "1 line in both reports. 2 lines only in the later report.");
assert.equal(revisionProgressLabel({ gone: 0, still: 0, added: 0 }), "Neither report flagged a line.");
assert.equal(revisionProgressLabel({ gone: 0, still: 0, added: 1 }), "1 line only in the later report.");
for (const label of [{ gone: 4, still: 2, added: 1 }, { gone: 3, still: 0, added: 0 }].map(revisionProgressLabel)) assert.doesNotMatch(label, /fixed|off the list|new one|improved/i);

assert.equal(revisionScoreLabel(17, "Not ready yet", "Mostly clear"), "Up 17, from Not ready yet to Mostly clear.");
assert.equal(revisionScoreLabel(7, "Mostly clear", "Mostly clear"), "Up 7.");
assert.equal(revisionScoreLabel(-6, "Mostly clear", "Mostly clear"), "Down 6.");
assert.equal(revisionScoreLabel(4, "Mostly clear", "Mostly clear"), "About the same score.");
assert.equal(revisionScoreLabel(-3, "Mostly clear", "Mostly clear"), "About the same score.");
// 82 and 86 are one resume read twice (the live reads of November 13, 2026), and they sit in two bands.
assert.equal(revisionScoreLabel(4, "Mostly clear", "Clear and specific"), "About the same score.", "a band's edge crossed by a re-read's worth is not a move between bands");
assert.equal(revisionScoreLabel(0, "Mostly clear", "Mostly clear"), "Same score.");

console.log("report history: finished lines, drafts, skips, score changes, versions and what the revisions did");
