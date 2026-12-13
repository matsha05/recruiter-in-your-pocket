/**
 * The answers a signed-in reader gives under a Critical Miss, and the revised line they chose, kept
 * with the saved report (W3: "the answer you can keep"). Stored as `reports.line_answers`, a JSON object
 * keyed by the fix's position ("0", "1", "2"; on the worklist report, the card's position, up to "11", with
 * each blank's label as the question). It holds only what the reader typed and the line built
 * from it; never the resume. It is returned by GET /api/reports/:id, written by PATCH
 * /api/reports/:id/answers, printed by the PDF, and deleted with the report or the account.
 */

import type { LiftAnswer } from "./revised-line";

/** The worklist report (Nov 5, 2026) keeps one entry per card, up to its twelve cards and six blanks each. */
export const LINE_ANSWER_LIMITS = { fixes: 12, answers: 6, question: 300, text: 300, line: 600, body: 16 * 1024 } as const;

export type StoredLineAnswer =
  // V2 only. Two questions can differ in spacing before the API normalizes them.
  | { question: string; lift_position?: number; kind: "answered"; text: string }
  | { question: string; lift_position?: number; kind: "unknown" | "not_mine" };

// A draft keeps the raw answers for another visit. A preview is never
// evidence that someone chose to use the sentence in a finished report.
export type LineSource = "literal" | "polished" | "edited" | "draft" | "skipped";

export interface StoredLineAnswers {
  answers: StoredLineAnswer[];
  /** The revised line as the reader last saw it, or null when they cleared it. */
  line: string | null;
  source: LineSource;
  /** Until this flag existed, a complete template was saved automatically. */
  approved?: true;
  /** Previously chosen custom wording set aside with the original. Never a finished line. */
  draftWording?: string;
  /** ISO time of the last change. */
  updated_at: string;
}

/** `reports.line_answers`: one entry per fix position. */
export type StoredLineAnswersByFix = Record<string, StoredLineAnswers>;

export interface LineAnswersPatch {
  fix_index: number;
  /** Explicit so an accidentally empty request cannot erase a card. */
  clear?: true;
  answers: StoredLineAnswer[];
  line: string | null;
  source: LineSource;
  approved?: true;
  draftWording?: string;
}

const UNDATED_VERSION = "1970-01-01T00:00:00.000Z";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function singleLine(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = singleLine(value);
  return text.length > 0 && text.length <= max ? text : null;
}

function parseAnswer(value: unknown): StoredLineAnswer | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const question = clean(body.question, LINE_ANSWER_LIMITS.question);
  if (!question) return null;
  const position = body.lift_position;
  if (position !== undefined && (typeof position !== "number" || !Number.isInteger(position) || position < 0 || position >= LINE_ANSWER_LIMITS.answers)) return null;
  const prompt = position === undefined ? { question } : { question, lift_position: position };
  if (body.kind === "unknown" || body.kind === "not_mine") return { ...prompt, kind: body.kind };
  if (body.kind === "answered") {
    const text = clean(body.text, LINE_ANSWER_LIMITS.text);
    return text ? { ...prompt, kind: "answered", text } : null;
  }
  return null;
}

/** The request body, or null when any part is out of bounds. */
export function parseLineAnswersPatch(value: unknown): LineAnswersPatch | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const fixIndex = body.fix_index;
  if (typeof fixIndex !== "number" || !Number.isInteger(fixIndex) || fixIndex < 0 || fixIndex >= LINE_ANSWER_LIMITS.fixes) return null;
  if (!Array.isArray(body.answers) || body.answers.length > LINE_ANSWER_LIMITS.answers) return null;
  if (body.approved !== undefined && (body.approved !== true || body.clear ||
    (body.source !== "literal" && body.source !== "edited"))) return null;
  const draftWording = clean(body.draftWording, LINE_ANSWER_LIMITS.line);
  if (body.draftWording !== undefined &&
    (!draftWording || (body.source !== "skipped" && body.source !== "draft"))) return null;
  if (body.clear !== undefined || !body.answers.length) {
    return body.clear === true && !body.answers.length && body.line === null && body.source === "literal"
      ? { fix_index: fixIndex, answers: [], line: null, source: "literal", clear: true }
      : null;
  }
  const answers = body.answers.map(parseAnswer);
  if (answers.some((answer) => answer === null)) return null;
  const line = body.line === null ? null : clean(body.line, LINE_ANSWER_LIMITS.line);
  if (body.line !== null && !line) return null;
  if (body.approved && (!answers.some(answer => answer?.kind === "answered") ||
    (body.source === "edited" && !line))) return null;
  if (body.source === "draft" || body.source === "skipped") {
    if (line !== null || !answers.some(answer => answer?.kind === "answered")) return null;
  } else if (body.source !== "literal" && body.source !== "polished" && body.source !== "edited") return null;
  return { fix_index: fixIndex, answers: answers as StoredLineAnswer[], line, source: body.source, ...(body.approved === true && { approved: true }), ...(draftWording && { draftWording }) };
}

/** What a stored column should look like; anything else reads as empty rather than breaking the report. */
export function parseStoredLineAnswers(value: unknown): StoredLineAnswersByFix | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const out: StoredLineAnswersByFix = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!/^(?:[0-9]|1[01])$/u.test(key) || !entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const parsed = parseLineAnswersPatch({ fix_index: Number(key), answers: record.answers, line: record.line ?? null, source: record.source, approved: record.approved, draftWording: record.draftWording });
    if (!parsed) continue;
    const updatedAt = typeof record.updated_at === "string" ? record.updated_at : UNDATED_VERSION;
    out[key] = { answers: parsed.answers, line: parsed.line, source: parsed.source, ...(parsed.approved && { approved: true }), ...(parsed.draftWording && { draftWording: parsed.draftWording }), updated_at: updatedAt };
  }
  return Object.keys(out).length ? out : null;
}

/** One card's stored entry, as PATCH /api/reports/:id/answers keeps it under the card's position. */
export function lineAnswerEntry(patch: LineAnswersPatch, now = new Date()): StoredLineAnswers {
  return { answers: patch.answers, line: patch.line, source: patch.source, ...(patch.approved && { approved: true }), ...(patch.draftWording && { draftWording: patch.draftWording }), updated_at: now.toISOString() };
}

export function mergeLineAnswers(existing: unknown, patch: LineAnswersPatch, now = new Date()): StoredLineAnswersByFix {
  const current = parseStoredLineAnswers(existing) || {};
  if (patch.clear) {
    delete current[String(patch.fix_index)];
    return current;
  }
  return { ...current, [String(patch.fix_index)]: lineAnswerEntry(patch, now) };
}

type KeptLiftAnswer = Exclude<LiftAnswer, { kind: "open" }>;
export type UnplacedLiftAnswer = { positions: number[]; answer: KeptLiftAnswer };
export type EarlierLiftAnswer = { question: string; answer: KeptLiftAnswer };

function asLiftAnswer(match: StoredLineAnswer): KeptLiftAnswer {
  return match.kind === "answered" ? { kind: match.kind, value: match.text } : { kind: match.kind };
}

/** Old V2 saves omitted open questions. Only a full repeated group proves their order. */
export function liftAnswersFromStored(stored: StoredLineAnswers | undefined, questions: readonly string[]): {
  answers: LiftAnswer[];
  unplaced?: UnplacedLiftAnswer[];
  earlier?: EarlierLiftAnswer[];
  line: string | null;
  source: LineSource;
} | null {
  if (!stored) return null;
  const labels = questions.map(singleLine);
  const answers: LiftAnswer[] = labels.map(() => ({ kind: "open" }));
  const unplaced: UnplacedLiftAnswer[] = [];
  const earlier = stored.answers.filter((entry) => !labels.includes(singleLine(entry.question)))
    .map((entry) => ({ question: entry.question, answer: asLiftAnswer(entry) }));
  for (const label of new Set(labels)) {
    const positions = labels.flatMap((name, i) => name === label ? [i] : []);
    const matches = stored.answers.filter((answer) => singleLine(answer.question) === label);
    const ordered = matches.length === positions.length && matches.every((match) => match.lift_position === undefined);
    for (const [i, match] of matches.entries()) {
      const answer = asLiftAnswer(match);
      const position = ordered ? positions[i] : match.lift_position;
      if (position !== undefined && positions.includes(position) && answers[position].kind === "open") answers[position] = answer;
      else unplaced.push({ positions, answer });
    }
  }
  if (!unplaced.length && answers.every((answer) => answer.kind === "open")) {
    return earlier.length ? { answers, earlier, line: null, source: "literal" } : null;
  }
  return { answers, ...(unplaced.length && { unplaced }), ...(earlier.length && { earlier }), line: stored.line, source: stored.source };
}

export function storedAnswersFromLift(questions: readonly string[], answers: readonly LiftAnswer[]): StoredLineAnswer[] {
  const out: StoredLineAnswer[] = [];
  const labels = questions.map(singleLine);
  labels.forEach((question, index) => {
    const answer = answers[index];
    if (!answer || answer.kind === "open") return;
    const prompt = labels.indexOf(question) === labels.lastIndexOf(question) ? { question } : { question, lift_position: index };
    if (answer.kind === "answered") {
      const text = singleLine(answer.value);
      if (text) out.push({ ...prompt, kind: "answered", text });
      return;
    }
    out.push({ ...prompt, kind: answer.kind });
  });
  return out;
}

export function isAnswerVersion(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/u.test(value)) return false;
  // Validate the calendar date without rounding the database's microseconds.
  const seconds = value.slice(0, 19);
  const time = Date.parse(seconds + "Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === seconds;
}

/** A cleared answer has no content. Its version still prevents a late save
 * from bringing it back. Only pass the timestamps across the API boundary. */
export function parseAnswerVersions(value: unknown): Record<string, string> {
  return readVersions(value, "provided");
}

/** Match migration 028 on the owner's raw column. Even a line without
 * usable answers occupies its slot. A null slot has no predecessor. Never
 * supply a missing timestamp on behalf of a request or PDF header. */
export function storedAnswerVersions(column: unknown): Record<string, string> {
  return readVersions(column, "stored");
}

function readVersions(value: unknown, source: "provided" | "stored"): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const versions: Record<string, string> = {};
  for (const [key, row] of Object.entries(value)) {
    if (!/^(?:[0-9]|1[01])$/u.test(key) || row == null) continue;
    const timestamp = source === "stored" ? row.updated_at ?? UNDATED_VERSION
      : typeof row === "object" ? row.updated_at : row;
    if (isAnswerVersion(timestamp)) versions[key] = timestamp;
  }
  return versions;
}

export function isReportId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

type LineAnswersRequest = { patch: LineAnswersPatch; previous: string | null; operation: string };

/** A nested patch cannot be mistaken for an unchecked write by an older API. */
export function parseLineAnswersRequest(value: unknown): LineAnswersRequest | "legacy" | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  if (!("patch" in body)) return parseLineAnswersPatch(body) ? "legacy" : null;
  const { previous, operation } = body;
  if (Object.keys(body).length !== 3 || (previous !== null && !isAnswerVersion(previous)) || !isReportId(operation)) return null;
  const patch = parseLineAnswersPatch(body.patch);
  return patch && { patch, previous, operation };
}

export type AnswerSavePause = { retryAt: number | null };

// Our API returns delay seconds. A proxy can also send an HTTP date.
function savePause(header: string | null): AnswerSavePause {
  const now = Date.now();
  if (!header) return { retryAt: null };
  const retryAt = /^\d+$/u.test(header) ? now + Number(header) * 1000
    : header.endsWith(" GMT") ? Date.parse(header) : NaN;
  // An invalid header must not lock the editor or overflow a browser timer.
  return { retryAt: retryAt > now && retryAt - now <= 2_147_483_647 ? retryAt : null };
}

/** A success response must confirm the exact revision to use in the next edit. */
export async function sendLineAnswers(
  reportId: string, patch: LineAnswersPatch, fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal, previous: string | null = null, operation: string = crypto.randomUUID(),
): Promise<boolean | "conflict" | { version: string } | AnswerSavePause> {
  if (!isReportId(reportId) || (previous !== null && !isAnswerVersion(previous)) || !isReportId(operation)) return false;
  try {
    const response = await fetchImpl(`/api/reports/${encodeURIComponent(reportId)}/answers`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ patch, previous, operation } satisfies LineAnswersRequest),
      keepalive: true,
      signal,
    });
    if (response.status === 409 || response.status === 428) return "conflict";
    if (response.status === 429) return savePause(response.headers.get("retry-after"));
    if (!response.ok) return false;
    const result = await response.json();
    if (result?.ok !== true || !isAnswerVersion(result.version)) return false;
    return { version: result.version };
  } catch {
    return false;
  }
}
