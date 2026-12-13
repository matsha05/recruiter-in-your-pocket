import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { WorklistReportSchema } from "../lib/llm/worklist-schema";
import { resolveCardLine } from "../lib/llm/worklist-grounding";
import { withReportContext } from "../lib/reports/report-context";
import { SAMPLE_PREVIEWS } from "../lib/reports/sample-previews";
import { fetchSampleReport, withJordanSampleContext } from "../lib/reports/sample-report";
import { composeExample } from "../lib/reports/worklist-presentation";
import { JORDAN_EXAMPLE, JORDAN_RECHECK, JORDAN_REVIEWS_LINE } from "../lib/marketing/jordan-example";

// The public sample is Jordan's report: real output from the production prompt on a fictional resume
// (tests/fixtures/sample). It must stay real output, in the shape the route writes (the worklist report,
// since November 6, 2026), and it must not promise what reports don't deliver.
const sample = WorklistReportSchema.parse(JSON.parse(readFileSync(
  path.join(process.cwd(), "public/sample-report.json"), "utf8",
)));
const resume = readFileSync(path.join(process.cwd(), "tests/fixtures/sample/jordan-miller-resume.txt"), "utf8");
const generated = JSON.parse(readFileSync(
  path.join(process.cwd(), "tests/fixtures/sample/jordan-miller-report.generated.json"), "utf8",
));

assert.deepEqual(JSON.parse(JSON.stringify(sample)), JSON.parse(JSON.stringify(WorklistReportSchema.parse(generated.payload))),
  "the sample is the generated payload, unedited");
assert.equal(generated.model, "gpt-6.1-terra", "the sample records the production model it was generated with");
assert.match(generated.prompt_sha256, /^[0-9a-f]{64}$/, "the sample records the prompt it was generated with");
assert.equal(generated.prompt_version, "resume_v3", "the sample is generated on the worklist prompt");
assert.match(generated.prompt_sha256, /^2a237565/, "the sample is generated on the shipped worklist prompt");

// Every quoted line is on Jordan's resume, once; every example keeps its facts inside brackets or on the page.
for (const [index, card] of sample.cards.entries()) {
  if (card.kind === "line" || card.kind === "keep") {
    assert.equal(resolveCardLine(card.line, resume).status, "resolved", `card ${index + 1} quotes a line that is on Jordan's resume`);
  }
  if (card.kind !== "keep") {
    assert.ok(card.question, `card ${index + 1} asks the question that fills its blanks`);
  }
}
assert.ok(sample.cards.some((card) => card.kind === "keep"), "the sample shows the line the rest should read like");
assert.ok(!/critical miss|the read\b/iu.test(JSON.stringify(sample)), "the retired names never appear");

// The homepage hero draws Jordan's resume; the lines it shows must be the resume the sample read.
for (const line of [
  "Managed 32 B2B SaaS accounts with $2.4M in annual recurring revenue",
  "Introduced monthly renewal-risk reviews across the portfolio",
  "Ran quarterly business reviews with customer leadership teams",
  "Assisted account managers with various tasks as needed",
]) assert.ok(resume.includes(line), `Jordan's resume includes "${line}"`);

// The homepage and the methodology page quote this report word for word: the verdict, a card's line, that
// card's note, and its question.
assert.equal(sample.verdict, JORDAN_EXAMPLE.verdict, "the homepage's verdict is the sample's");
const quotedCard = sample.cards.find((card) => card.line === JORDAN_EXAMPLE.line);
assert.ok(quotedCard, "the homepage quotes a line the sample cards");
assert.equal(quotedCard?.cannot_tell, JORDAN_EXAMPLE.note, "the homepage's note is the card's own words");
assert.equal(quotedCard?.question, JORDAN_EXAMPLE.asks[0].question, "the methodology page asks the card's question");
assert.equal(JORDAN_RECHECK.before, quotedCard.line, "the example starts with the bullet the recruiter asked about");
assert.equal(composeExample(quotedCard.example, [""]), null, "without an answer there is no finished edit");
assert.equal(composeExample(quotedCard.example, [JORDAN_RECHECK.answer]), JORDAN_RECHECK.after,
  "one illustrative answer to that same question produces the whole edit");
const homepage = readFileSync(path.join(process.cwd(), "lib/marketing/jordan-example.ts"), "utf8");
for (const quote of [JORDAN_EXAMPLE.verdict, JORDAN_EXAMPLE.line, JORDAN_EXAMPLE.note, JORDAN_EXAMPLE.asks[0].question]) {
  assert.ok(JSON.stringify(sample).includes(quote.replace(/"/g, '\\"')), `the sample report says "${quote}"`);
  assert.ok(homepage.includes(quote.replace(/"/g, '\\"')), `the homepage example quotes "${quote}"`);
}

for (const preview of SAMPLE_PREVIEWS) {
  const original = readFileSync(path.join(process.cwd(), `tests/fixtures/sample/${preview.fixture}-resume.txt`), "utf8");
  const published = JSON.parse(readFileSync(path.join(process.cwd(), preview.slug
    ? `public/sample-reports/${preview.slug}.json` : "public/sample-report.json"), "utf8"));
  assert.equal(preview.score, published.score, `${preview.person}'s score matches the report`);
  assert.ok(original.includes(preview.line), `${preview.person}'s preview quotes the actual resume`);
  assert.ok(preview.line.includes(preview.cue), "the highlighted words belong to the quoted line");

  const report = WorklistReportSchema.parse(published);
  if (/\bhesitate\b/iu.test(report.verdict)) {
    assert.match(preview.verdict, /\b(?:hesitate|pause)\b/iu,
      "the preview should preserve the full report’s hesitation");
  }
  assert.ok(report.cards.some(card => card.line === preview.line ||
    (card.kind === "dates" && card.line.includes(preview.cue))),
    `${preview.person}'s preview points to a note in the full report`);

  // Only show a neighbour when the example actually builds on that line.
  const source = withReportContext(report, original, 0).display_context!.clips;
  const expected = source.map((clip, index) => Object.fromEntries(
    Object.entries(clip).filter(([, line]) => report.cards[index].example.startsWith(`${line} `)),
  ));
  const displayed = withJordanSampleContext(report);
  if (preview.slug) assert.equal(displayed, report, "other samples never inherit Jordan's clip");
  assert.deepEqual(displayed.display_context?.clips ?? report.cards.map(() => ({})), expected,
    `${preview.person}'s context matches the adjacent source lines used by the examples`);
}

{
  const target = sample.cards.find((card) => card.line === "Team player with excellent communication skills");
  assert.ok(target);
  const { display_context, ...unchanged } = withJordanSampleContext(sample);
  assert.deepEqual(unchanged, sample, "the generated report stays intact");
  assert.deepEqual(display_context?.clips[sample.cards.indexOf(target)], { above: JORDAN_REVIEWS_LINE });
  assert.ok(resume.includes(`- ${JORDAN_REVIEWS_LINE}\n- ${target.line}`), "the two bullets are consecutive in the same job");
  for (const cards of [[target, target], [{ ...target, example: "A different example" }], [{ ...target, line: "A different line" }]]) {
    assert.equal(withJordanSampleContext({ ...sample, cards }).display_context, undefined, "no clip on an ambiguous or changed pair");
  }
}

// ---- The samples by situation (Nov 11, 2026): each is real output on its own fictional resume, unedited ----
{
  const { SAMPLE_REPORTS, samplePath, sampleBySlug } = require("../lib/reports/sample-reports");
  const { PUBLIC_PAGES } = require("../lib/seo/public-pages");
  assert.equal(SAMPLE_REPORTS[0].slug, null, "Jordan's report stays at /sample-report");
  assert.equal(sampleBySlug("no-such-sample"), undefined);
  const REAL_ORGANIZATIONS = /ohio state|cardinal health|lake travis|kipp|general assembly|coursera|texas state|oracle|university of washington|jiao tong|st\. thomas/iu;
  for (const entry of SAMPLE_REPORTS.slice(1)) {
    const published = WorklistReportSchema.parse(JSON.parse(readFileSync(path.join(process.cwd(), `public/sample-reports/${entry.slug}.json`), "utf8")));
    const record = JSON.parse(readFileSync(path.join(process.cwd(), `tests/fixtures/sample/${entry.fixture}-report.generated.json`), "utf8"));
    const text = readFileSync(path.join(process.cwd(), `tests/fixtures/sample/${entry.fixture}-resume.txt`), "utf8");
    assert.deepEqual(JSON.parse(JSON.stringify(published)), JSON.parse(JSON.stringify(WorklistReportSchema.parse(record.payload))), `${entry.slug} is the generated payload, unedited`);
    assert.equal(record.model, "gpt-6.1-terra");
    assert.equal(record.prompt_version, "resume_v3");
    for (const [index, card] of published.cards.entries()) {
      if (card.kind === "line" || card.kind === "keep" || card.kind === "upgrade") {
        assert.equal(resolveCardLine(card.line, text).status, "resolved", `${entry.slug} card ${index + 1} quotes a line that is on the resume`);
      }
    }
    assert.ok(text.startsWith(entry.person.toUpperCase()) || text.startsWith(entry.person), `${entry.slug} is ${entry.person}'s resume`);
    assert.match(text, /@example\.com/u, `${entry.slug} uses a reserved example address`);
    assert.doesNotMatch(text + JSON.stringify(published), REAL_ORGANIZATIONS, `${entry.slug} names no real employer or school`);
    assert.ok(!/critical miss/iu.test(JSON.stringify(published)));
    assert.ok(PUBLIC_PAGES.some((page: { path: string }) => page.path === samplePath(entry)), `${samplePath(entry)} is listed as a public page`);
    assert.ok(entry.description.includes(entry.person) && /fictional/u.test(entry.description), `${entry.slug}'s description says the person is fictional`);
  }
}

async function checkSampleFetch() {
  const current = JSON.parse(readFileSync("public/sample-report.json", "utf8"));
  const legacy = JSON.parse(readFileSync("tests/fixtures/sample/jordan-miller-report.v2.json", "utf8"));
  assert.deepEqual(await fetchSampleReport(async () => Response.json(current)), withJordanSampleContext(current));
  assert.deepEqual(await fetchSampleReport(async () => Response.json(legacy)), legacy);
  await assert.rejects(fetchSampleReport(async () => Response.json({ ...current, cards: [{}] })), /report contract/);
}

checkSampleFetch().then(() => console.log("Sample report content contracts passed")).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
