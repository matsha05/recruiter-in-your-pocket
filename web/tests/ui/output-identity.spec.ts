import { test, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import pdfParse from "pdf-parse";
import { generatePdfBuffer, renderReportHtml } from "../../lib/backend/pdf";
import { cadenceEnabled } from "../../lib/launch/flags";
import { normalizeReportForPdf, type ReportForPdf } from "../../lib/reports/pdf-export";
import { storedAnswersForCard } from "../../lib/reports/worklist-presentation";

// Compare selectable words across line wraps and the ligatures encoded by Chromium.
const compact = (value: string) => value.normalize("NFKC").replace(/[’ʼ]/gu, "'").replace(/\s+/gu, "");

async function printReport(output: string, name: string, report: ReportForPdf) {
  const pdf = await generatePdfBuffer(report);
  await writeFile(path.join(output, `${name}.pdf`), pdf);
  const { text, numpages } = await pdfParse(pdf);
  const fonts = [...pdf.toString("latin1").matchAll(/\/FontName\s+\/([^\s/]+)/gu)].map(match => match[1]).join(" ");
  expect(fonts).toContain(cadenceEnabled ? "SourceSerif4" : "Literata");
  expect(fonts).toContain(cadenceEnabled ? "HankenGrotesk" : "SchibstedGrotesk");
  expect(text).toContain("recruiterinyourpocket.com");
  return { text: compact(text), numpages };
}

test("PDF output embeds the approved type and preserves a real report", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const output = testInfo.outputPath("output-identity");
  await mkdir(output, { recursive: true });
  const sample = JSON.parse(await readFile(path.resolve("public/sample-report.json"), "utf8"));
  const report = normalizeReportForPdf(sample);
  if (!report?.worklist) throw new Error("Invalid public sample report");
  const html = renderReportHtml(report);
  await page.setContent(html);
  await page.evaluate(async () => {
    // An extended Latin face is normally idle on a sample written entirely in English.
    await Promise.all([...document.fonts].map(face => face.load()));
    await document.fonts.ready;
  });
  expect(await page.locator("h1").evaluate(el => getComputedStyle(el).fontFamily)).toContain(cadenceEnabled ? "Source Serif 4" : "Literata");
  expect(await page.locator("body").evaluate(el => getComputedStyle(el).fontFamily)).toContain(cadenceEnabled ? "Hanken Grotesk" : "Schibsted Grotesk");
  expect(await page.locator("body").evaluate(el => getComputedStyle(el).fontSize)).toBe(cadenceEnabled ? "14px" : "14.6667px");
  expect(await page.locator("body").evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await page.evaluate(() => [...document.fonts].every(font => font.status === "loaded"))).toBe(true);
  await writeFile(path.join(output, "sample-report.html"), html);
  const samplePdf = await printReport(output, "sample-report", report);
  expect(samplePdf.text).toContain(compact(report.worklist.verdict));
  for (const { line } of report.worklist.cards) expect(samplePdf.text).toContain(compact(line));

  // The worklist renderer reads its cards, not the legacy summary or rewrite fields.
  const name = "Zoë Łukasz Valentina García-Kowalska";
  const evidence = "Scheduled renewal reviews across the customer portfolio and brought the risks to account leads. ";
  const longWorklist = structuredClone(report.worklist);
  longWorklist.cards[0].line = `${name} • ${evidence.repeat(3)}Final handoff`;
  longWorklist.cards[0].cannot_tell = `${name} • ${evidence.repeat(5)}Last meeting`;
  const longPdf = await printReport(output, "long-fixture-report", { ...report, worklist: longWorklist });
  expect(longPdf.numpages).toBeGreaterThan(1);
  expect(longPdf.text).toContain(compact(longWorklist.cards[0].line));
  expect(longPdf.text).toContain(compact(longWorklist.cards[0].cannot_tell));

  const legacy = normalizeReportForPdf(JSON.parse(await readFile("tests/fixtures/sample/jordan-miller-report.v2.json", "utf8")));
  if (!legacy?.first_impression || legacy.worklist) throw new Error("Invalid archived sample report");
  const v2 = await printReport(output, "legacy-report", legacy);
  expect(v2.text).toContain(compact(legacy.first_impression));
  for (const fix of legacy.top_fixes ?? []) if (fix.line) expect(v2.text).toContain(compact(fix.line));
  for (const step of legacy.next_steps) expect(v2.text).toContain(compact(step));
});

test("the PDF prints complete edits and keeps the original note for a partial answer", async ({}, testInfo) => {
  const output = testInfo.outputPath("output-identity");
  await mkdir(output, { recursive: true });
  const sample = JSON.parse(await readFile("public/sample-reports/staff-engineer.json", "utf8"));
  const cards = normalizeReportForPdf(sample)?.worklist?.cards;
  const card = cards?.findIndex(({ example }) => example.includes("break rate by [amount]"));
  if (!cards || card == null || card < 0) throw new Error("Expected a repeated amount in the staff engineering sample");
  const example = cards[card].example;
  for (const complete of [false, true]) {
    const answers = storedAnswersForCard(example, ["17%", complete ? "9 hours a week" : "", "daily checks"], false);
    const report = normalizeReportForPdf(sample, {
      [card]: { answers, line: null, source: "literal", ...(complete && { approved: true }), updated_at: "2026-11-06T00:00:00.000Z" },
    });
    if (!report) throw new Error("Invalid staff engineering sample");
    const { text } = await printReport(output, complete ? "complete" : "partial", report);
    if (complete) {
      expect(text).toContain(compact("break rate by 17% and manual ops effort by 9 hours a week through daily checks"));
    } else {
      expect(text).toContain(compact(cards[card].line));
      expect(text).toContain(compact(cards[card].cannot_tell));
      expect(text).toContain(compact(cards[card].question));
      expect(text).not.toContain("[amount]");
      expect(text).not.toContain("17%");
      expect(text).not.toContain(compact("daily checks"));
    }
  }
});
