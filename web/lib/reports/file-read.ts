/**
 * Compare the extracted text with the original before using a report. Date ranges may refer to
 * projects or other activities. A missing match may mean the detail was deliberately left out.
 * These are local checks of the text, independent of any screening system.
 */

export type FileReadFinding = {
  id: "email" | "phone" | "experience" | "education" | "skills" | "dates" | "garbled";
  /** `found`: it came through. `missing`: the text didn’t match this check. `problem`: something came out wrong. */
  state: "found" | "missing" | "problem";
  label: string;
  /** A short excerpt for a problem, so the person can find it in their file. */
  excerpt?: string;
};

/** The upload tip already asks the reader to check dates and lines. Explain how to correct them here. */
export const FILE_READ_NOTE = "Choose “Fix the text” below to correct what we read. Your original file stays the same.";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu;
// Ten or more digits with the usual separators; a year range or a zip code doesn't match.
const PHONE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}\b/u;
const HEADING = (words: string) => new RegExp(`^\\s*(?:${words})\\s*:?\\s*$`, "imu");
const EXPERIENCE = HEADING("(?:work |professional |relevant |employment )?experience|employment(?: history)?|work history|career history");
const EDUCATION = HEADING("education(?: (?:and|&) (?:training|certifications?))?|academic background");
const SKILLS = HEADING("(?:technical |core |key )?skills(?: (?:and|&) (?:tools|technologies|certifications?))?|core competencies|technologies");

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const POINT = `(?:${MONTH}\\s+\\d{4}|\\d{1,2}/\\d{4}|\\d{4})`;
const DATE_RANGE = new RegExp(`${POINT}\\s*(?:-|–|—|to)\\s*(?:${POINT}|present|current|now)`, "giu");

// Text that came out of the file wrong: the replacement character, a font's unmapped glyphs, or a word spelled
// out one letter at a time (a spaced-out heading), which no search matches.
const REPLACEMENT = /�/u;
const UNMAPPED = /\(cid:\d+\)/u;
const SPACED_WORD = /(?:^|\s)((?:[A-Za-z]\s){5,}[A-Za-z])(?=\s|$)/u;

function excerptAround(text: string, index: number, length: number) {
  const start = Math.max(0, index - 20);
  return text.slice(start, Math.min(text.length, index + length + 20)).replace(/\s+/gu, " ").trim();
}

export function fileReadFindings(text: string): FileReadFinding[] {
  const source = text ?? "";
  const findings: FileReadFinding[] = [];
  const has = (pattern: RegExp) => pattern.test(source);

  findings.push(has(EMAIL) ? { id: "email", state: "found", label: "An email address" } : { id: "email", state: "missing", label: "No email address" });
  findings.push(has(PHONE) ? { id: "phone", state: "found", label: "A phone number" } : { id: "phone", state: "missing", label: "No phone number" });
  findings.push(has(EXPERIENCE) ? { id: "experience", state: "found", label: "An Experience section" } : { id: "experience", state: "missing", label: "No Experience heading" });
  findings.push(has(EDUCATION) ? { id: "education", state: "found", label: "An Education section" } : { id: "education", state: "missing", label: "No Education heading" });
  findings.push(has(SKILLS) ? { id: "skills", state: "found", label: "A Skills section" } : { id: "skills", state: "missing", label: "No Skills heading" });

  const ranges = source.match(DATE_RANGE)?.length ?? 0;
  findings.push(ranges > 0
    ? { id: "dates", state: "found", label: ranges === 1 ? "1 date range" : `${ranges} date ranges` }
    : { id: "dates", state: "missing", label: "No date ranges" });

  const replacement = source.match(REPLACEMENT);
  const unmapped = source.match(UNMAPPED);
  const spaced = source.match(SPACED_WORD);
  if (replacement?.index !== undefined) findings.push({ id: "garbled", state: "problem", label: "Some characters didn't come through", excerpt: excerptAround(source, replacement.index, 1) });
  else if (unmapped?.index !== undefined) findings.push({ id: "garbled", state: "problem", label: "Some characters didn't come through", excerpt: excerptAround(source, unmapped.index, unmapped[0].length) });
  else if (spaced?.index !== undefined) findings.push({ id: "garbled", state: "problem", label: "A word came out one letter at a time", excerpt: spaced[1].trim() });

  return findings;
}

/** The one-line summary for the upload screen: what to look at first, or that it all came through. */
export function fileReadSummary(findings: readonly FileReadFinding[]): { tone: "ok" | "look"; text: string } {
  const problem = findings.find((finding) => finding.state === "problem");
  if (problem) return { tone: "look", text: `${problem.label}. Check the text below.` };
  const missing = findings.filter((finding) => finding.state === "missing");
  // Past two, a sentence listing them all is harder to read than the list it sits above.
  if (missing.length > 2) return { tone: "look", text: `We didn’t find ${missing.length} items. Check the ones you included.` };
  if (missing.length > 0) {
    const names = missing.map(({ id, label }) => {
      if (id === "dates") return "any date ranges";
      const name = label.replace(/^No /u, "");
      return `${/^[aeiou]/iu.test(name) ? "an" : "a"} ${name}`;
    });
    const check = missing.length === 2
      ? "Check the ones you included."
      : missing[0].id === "dates" ? "If you included dates, check the text below." : "If you included it, check the text below.";
    return { tone: "look", text: `We didn’t find ${names.join(" or ")}. ${check}` };
  }
  return { tone: "ok", text: "Everything we looked for came through." };
}

/** A file the server couldn’t read: most often a scan or a photo, which has no text to copy either (live walk, November 17, 2026). */
export const FILE_UNREADABLE_MESSAGE = "We couldn’t find text we can read in this file. If it’s a scan or a photo, upload the Word or PDF file you made it from, or paste the text.";

/** Mirror the parser and report limits. A long paste stays intact for the reader to shorten. */
export const MAX_RESUME_CHARS = 30_000;

export type FileReadFailure = { message: string; retry?: true; retryAt?: number };

/** Keep service failures separate from problems with the selected file.
 * Never display raw response bodies, which can also be proxy error pages. */
export function fileReadFailure(
  { status, errorCode, retryAfter }: { status?: number; errorCode?: string; retryAfter?: string | null },
  profile = false,
): FileReadFailure {
  if (status === 429 || errorCode === "RATE_LIMITED") {
    const now = Date.now();
    const at = retryAfter && /^\d+$/u.test(retryAfter) ? now + Number(retryAfter) * 1000
      : retryAfter?.endsWith(" GMT") ? Date.parse(retryAfter) : NaN;
    if (at > now && at - now <= 2_147_483_647) {
      return { message: `Too many uploads. Try again after ${new Date(at).toLocaleTimeString()}.`, retry: true, retryAt: at };
    }
    return { message: "Too many uploads. Try again in a little while.", retry: true };
  }
  if (errorCode === "NETWORK") {
    return { message: "We couldn’t finish the upload. Check your connection and try again.", retry: true };
  }
  if (status === 413 || errorCode === "FILE_TOO_LARGE") {
    return { message: "This file is too large. Choose a file of 4 MB or less." };
  }
  if ((status ?? 0) >= 500 || errorCode === "PARSE_ERROR") {
    return { message: "Our bad. We couldn’t read the file this time. Try again with the same file.", retry: true };
  }
  if (errorCode === "EXTRACTED_TEXT_TOO_LARGE") {
    return { message: "This file contains more than 30,000 characters. Choose a shorter file." };
  }
  if (profile) return { message: "We couldn’t read this file. Save a fresh PDF from your LinkedIn profile and upload it." };
  if (errorCode === "EXTRACTION_EMPTY") return { message: FILE_UNREADABLE_MESSAGE };
  if (errorCode === "UNREADABLE_FILE" || status === 422 || errorCode === "UNSUPPORTED_FILE_TYPE") {
    return { message: "We couldn’t open this file. Choose another PDF or DOCX, or paste the text." };
  }
  return { message: "We couldn’t finish reading the file. Try again or choose another file.", retry: true };
}

/** Quote the first line and an immediately following date range. Don't infer a title or surface a contact line. */
export function experienceExcerpt(text: string): string | null {
  const lines = text.split(/\r?\n/u);
  const heading = lines.findIndex(line => EXPERIENCE.test(line));
  if (heading < 0) return null;
  const index = lines.findIndex((line, i) => i > heading && line.trim());
  const line = lines[index]?.trim();
  if (!line || line.length > 120 || EMAIL.test(line) || PHONE.test(line) || EDUCATION.test(line) || SKILLS.test(line)) return null;
  const dates = lines[index + 1]?.trim();
  return dates && dates.match(DATE_RANGE)?.[0] === dates ? [line, dates].join("\n") : line;
}
