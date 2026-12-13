import assert from "node:assert/strict";
import { WorklistReportSchema, type WorklistCard, type WorklistReport } from "../lib/llm/worklist-schema";
import { featuredAdvice } from "../lib/reports/worklist-cue";
import { MOCK_WORKLIST_REPORT } from "../lib/backend/mock-worklist-report";
import { reorderSuggestion } from "../lib/reports/reorder-suggestion";

const first: WorklistCard = {
  kind: "line", where: "Branch Manager, line 1", line: "Managed a branch of 11 employees",
  cannot_tell: "I can’t tell what the team handled.", question: "What did the team handle?",
  example: "Managed a branch of 11 employees responsible for [work]",
};
const strong: WorklistCard = {
  kind: "keep", where: "Branch Manager, line 2", line: "Grew branch deposits from $48M to $63M over five years",
  cannot_tell: "Keep this line. It shows how deposits changed.", example: "", question: "",
};

function pair(a = first, b = strong): Pick<WorklistReport, "cards" | "display_context"> {
  return { cards: [a, b], display_context: { elapsed_ms: 0, clips: [{ below: b.line }, { above: a.line }] } };
}

// The editor needs both untouched quotes, never a filled example or a merged claim.
const original = pair();
const snapshot = structuredClone(original);
const result = reorderSuggestion(original)!;
assert.equal(result.first, first);
assert.equal(result.strong, strong);
assert.deepEqual(original, snapshot);
const reversed = pair();
reversed.cards.reverse();
reversed.display_context!.clips.reverse();
assert.deepEqual(reorderSuggestion(reversed), { first, strong }, "source order comes from the clips");
assert.ok(reorderSuggestion(pair(
  { ...first, where: "Director, Operations, line 2" }, { ...strong, where: "Director, Operations, line 3" },
)));

assert.equal(reorderSuggestion({ cards: [] }), null);
assert.equal(reorderSuggestion({ cards: [first, strong] }), null, "older and shared reports");
for (const clips of [
  [], [{ below: strong.line }], [{}, { above: first.line }], [{ below: strong.line }, {}],
  [{ below: strong.line }, { above: first.line.slice(0, -1) }],
  [{ below: strong.line.replace("$63M", "$60M") }, { above: first.line }],
  [{ above: strong.line }, { below: first.line }],
]) {
  assert.equal(reorderSuggestion({ cards: [first, strong], display_context: { elapsed_ms: 1, clips } }), null);
}

for (const where of ["Branch Manager, line 3", "Area Manager, line 2", "Branch Manager, deposits", "Branch Manager", "Branch Manager, line 1"]) {
  assert.equal(reorderSuggestion(pair(first, { ...strong, where })), null, where);
}
for (const role of ["Summary", "Headline", "Dates", "Education", "Work Experience", "Projects", "Skills"]) {
  assert.equal(reorderSuggestion(pair({ ...first, where: `${role}, line 1` }, { ...strong, where: `${role}, line 2` })), null, role);
}
for (const kind of ["upgrade", "structure", "dates", "keep"] as const) {
  assert.equal(reorderSuggestion(pair({ ...first, kind })), null, kind);
}
assert.equal(reorderSuggestion(pair(first, { ...strong, kind: "line" })), null);
for (const extra of [first, strong, { ...first, where: "Sales, line 4" }, { ...first, line: "Covered another branch" }]) {
  const report = pair();
  report.cards.push(extra);
  report.display_context!.clips.push({});
  assert.equal(reorderSuggestion(report), null, "ambiguous quote, location or keep");
}
for (const line of [
  "Scaled this across six offices", "Introduced it to the branch", "Then trained the team",
  "Cut errors in the next phase", "Moved those accounts to a new system", "Trained the same team",
  "Step 1. Reviewed files", "First, reconciled all accounts", "Following the rollout, trained managers",
  "March 2023 to Present", "2012–2017", "Led regional work including:", "Managed [number] branches", "with branch managers", "Led teams\nTrained staff",
]) {
  assert.equal(reorderSuggestion(pair({ ...first, line })), null, line);
  assert.equal(reorderSuggestion(pair(first, { ...strong, line })), null, line);
}
for (const cannot_tell of ["Keep this first.", "Move this lower.", "Remove this line.", "Lead with the branch size."]) {
  assert.equal(reorderSuggestion(pair({ ...first, question: cannot_tell })), null, cannot_tell);
  assert.equal(reorderSuggestion(pair({ ...first, cannot_tell })), null, cannot_tell);
  assert.equal(reorderSuggestion(pair(first, { ...strong, cannot_tell })), null, cannot_tell);
}

const report = WorklistReportSchema.parse({
  ...MOCK_WORKLIST_REPORT, ...original,
  fit: { ...MOCK_WORKLIST_REPORT.fit, posting: { summary: "", missing: [] } },
});
const advice = featuredAdvice(report);
assert.equal(advice?.kind, "order");
assert.equal(advice?.suggestion, strong.line + "\n" + first.line);
assert.deepEqual(advice?.above, first);
assert.equal(featuredAdvice(report, true)?.kind, "strength");
assert.equal(featuredAdvice(report, false, true)?.kind, "strength");
assert.deepEqual(featuredAdvice({ ...report, display_context: undefined })?.card, first);
assert.equal(featuredAdvice({ ...report, document: "linkedin" })?.kind, "question");
assert.equal(featuredAdvice({ ...report, screener_text: [{ kind: "keyword_repeat", excerpt: "Branch" }] })?.kind, "question");
assert.equal(featuredAdvice({ ...report, fit: { ...report.fit, posting: { summary: "Build a team", missing: [] } } })?.kind, "question");

console.log("reorder suggestion: exact same-role quotes and independent wording");
