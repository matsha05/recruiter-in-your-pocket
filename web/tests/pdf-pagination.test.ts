import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import pdfParse from "pdf-parse";
import { normalizeReportForPdf } from "../lib/reports/pdf-export";

async function checkOpeningPage() {
  // The CI browser is installed by Playwright. Use it for the same print path as the PDF route.
  process.env.PUPPETEER_EXECUTABLE_PATH ||= chromium.executablePath();
  const { generatePdfBuffer } = await import("../lib/backend/pdf");
  const sample = JSON.parse(readFileSync("public/sample-report.json", "utf8"));
  const report = normalizeReportForPdf(sample);
  assert.ok(report?.worklist);
  const worklist = report.worklist;
  // The opening review fits on a page by itself, but not below the masthead.
  worklist.write_up = [...worklist.write_up, ...worklist.write_up];
  const pdf = await generatePdfBuffer(report);
  const first = await pdfParse(pdf, { max: 1 });
  assert.ok(first.numpages > 1);
  const text = first.text.replace(/\s+/g, " ");
  assert.ok(text.includes("Resume report"));
  assert.ok(text.includes(String(report.score)), "the score belongs on the first page");
  assert.ok(text.includes(worklist.verdict.split(" ").slice(0, 5).join(" ")), "the first page needs the verdict");
}

checkOpeningPage().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
