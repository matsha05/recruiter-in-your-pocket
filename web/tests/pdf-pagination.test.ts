import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import pdfParse from "pdf-parse";
import { normalizeReportForPdf } from "../lib/reports/pdf-export";

async function checkOpeningPage() {
  // Only the web job installs Playwright browsers. The launch job has system Chrome.
  // Leave Puppeteer's own browser discovery intact if neither is installed.
  const browser = [chromium.executablePath(), "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
  if (browser) process.env.PUPPETEER_EXECUTABLE_PATH ||= browser;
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
