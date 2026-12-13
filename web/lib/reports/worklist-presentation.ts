import { isNonAnswer, missingDetail } from "./answer-quality";
import { QUOTED_KINDS, WORK_KINDS, type WorklistCard, type WorklistReport } from "../llm/worklist-schema";
import { canonicalSourceIdentity } from "../llm/source-fidelity";
import { scoreMoved } from "../score-utils";
import { LINE_ANSWER_LIMITS, type StoredLineAnswer, type StoredLineAnswers } from "./line-answers";
import { reportDocumentKind, type ReportDocumentKind } from "./report-document";

/**
 * Resume and LinkedIn reviews can both include a posting. A saved score can carry over to a posting read.
 * A profile names the role a recruiter would see, and has no moment when it's sent.
 */
export interface ReportWording {
  cardsTitle: string;
  cardsLead: string;
  nothingTitle: string;
  unlisted: string;
  upgradesLeadClean: string;
  factsNote: string;
  leftBlank: string;
  readyEnding: string;
  readyNote: string;
  addressed: (count: number) => string;
  firstPassLabel: string;
  roleLabel: string;
  header: string;
  scoreNote: string;
  /** What the source file leaves out, said once under the cards. Only a profile export has one. */
  sourceLimits: string | null;
  /**
   * The one thing the export can't show that we still have a view on (Matt, Nov 10, 2026: the public Open to Work
   * frame isn't helping candidates). Advice, labelled as ours, with no number: recruiters disagree about the
   * frame, and LinkedIn's own figures count messages, not hires.
   */
  sourceAdvice: string | null;
  /** The section after the cards: where the experience points (a resume), or the words a recruiter would search (a profile). */
  fitTitle: string;
  fitListLabel: string;
  /** With a posting: what it asks for that isn't here, and what is here but buried. */
  postingMissingLabel: string;
  postingMissingHow: string;
  postingLeadLabel: string;
  postingLeadHow: string;
}

const RESUME_WORDING: ReportWording = {
  cardsTitle: "Lines that need work.",
  cardsLead: "Use the notes that help. The questions are optional, and you never need to guess.",
  nothingTitle: "No edits needed before you apply.",
  unlisted: "Lines not listed are fine as written.",
  upgradesLeadClean: "These changes are optional. Use the ones that make your experience more relevant to the job.",
  factsNote: "Before you copy it, check that it still says exactly what you did.",
  leftBlank: "Let’s leave this one for now. You can come back to it.",
  readyEnding: "You can send this version.",
  readyNote: "Before you apply, check that the first few lines show the experience this job calls for.",
  addressed: (count) => `${count > 1 ? "Your lines are ready. Drop them" : "Your line is ready. Drop it"} into your resume and see what changed.`,
  firstPassLabel: "How your resume reads",
  roleLabel: "Role your resume points to",
  header: "Your resume report",
  scoreNote: "Your band describes how your resume reads on a first pass. Your score shows where you fall in that band. Neither predicts interviews or offers.",
  sourceLimits: null,
  sourceAdvice: null,
  fitTitle: "Roles your experience points toward.",
  fitListLabel: "Roles to consider",
  postingMissingLabel: "What the posting asks for that your resume doesn't show",
  postingMissingHow: "If you've done it, say where. If you haven't, leave it out.",
  postingLeadLabel: "Move these up for this posting",
  postingLeadHow: "They're already on your resume, further down than this posting needs.",
};

const PROFILE_WORDING: ReportWording = {
  cardsTitle: "Parts of your profile that need work.",
  cardsLead: "Use the notes that help. The questions are optional, and you never need to guess.",
  nothingTitle: "Nothing here needs work.",
  unlisted: "Parts not listed are fine as written.",
  upgradesLeadClean: "These changes are optional. Pick the details you want recruiters to find first.",
  factsNote: "Before you copy it, check that it still says exactly what you did.",
  leftBlank: "Let’s leave this one for now. You can come back to it.",
  readyEnding: "Your profile is ready.",
  readyNote: "Check that the words a recruiter would search for appear in your headline and recent roles.",
  addressed: (count) => `${count > 1 ? "Your lines are ready. Paste them" : "Your line is ready. Paste it"} into your profile and see what changed.`,
  firstPassLabel: "How your profile reads",
  roleLabel: "Role your profile points to",
  header: "Your LinkedIn profile review",
  scoreNote: "Your band describes how your profile reads on a first pass. Your score shows where you fall in that band. Neither predicts messages, interviews or offers. Your score can’t tell you how often you appear in search results.",
  sourceLimits: "LinkedIn's PDF leaves out your photo, your banner, your recommendations and your full skills list, so this review says nothing about them.",
  fitTitle: "The words a recruiter would search for.",
  fitListLabel: "Titles on your profile",
  postingMissingLabel: "Words from this posting that aren't on your profile",
  postingMissingHow: "A search for this job can't match a word that isn't there. Add the ones that describe your work, and leave out the rest.",
  postingLeadLabel: "Bring these forward for this posting",
  postingLeadHow: "They're already on your profile, where a recruiter reaches them late.",
  sourceAdvice: "It also can't show whether the green Open to Work frame is on your photo. Our advice: leave the frame off and use the recruiters-only setting. Recruiters who filter for people who are looking will still see you, and your photo won't lead with the search.",
};

export function reportWording(document: ReportDocumentKind): ReportWording {
  return document === "linkedin" ? PROFILE_WORDING : RESUME_WORDING;
}

/** The wording for a report as it stands: fresh, saved or recovered. */
export function wordingFor(report: unknown): ReportWording {
  return reportWording(reportDocumentKind(report));
}

/**
 * What the worklist report shows and says, apart from the model's words: the example's blanks and how
 * the person's answers fill them, the headings, and the re-check comparison. Pure functions, shared by
 * the web report and the PDF so both print the same line.
 */

export type ExampleSegment = { kind: "text"; text: string } | { kind: "blank"; label: string; index: number };

/** The example split into its text and its bracketed blanks, in order. */
export function exampleSegments(example: string): ExampleSegment[] {
  const segments: ExampleSegment[] = [];
  let index = 0;
  let last = 0;
  for (const match of example.matchAll(/\[([^\]]*)\]/gu)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ kind: "text", text: example.slice(last, start) });
    segments.push({ kind: "blank", label: match[1].trim(), index });
    index += 1;
    last = start + match[0].length;
  }
  if (last < example.length) segments.push({ kind: "text", text: example.slice(last) });
  return segments;
}

export function blankLabels(example: string): string[] {
  return exampleSegments(example).flatMap((segment) => (segment.kind === "blank" ? [segment.label] : []));
}

/** An answer per blank, by position; empty strings for blanks left open. */
export type BlankAnswers = string[];

export function cleanAnswer(value: string | undefined) {
  return (value || "").replace(/\s+/gu, " ").trim();
}

/**
 * These fields sit inside a sentence. A complete answer can be right on its
 * own but read as "to identify They stopped logging in" in the joined line.
 * Catch strong signals of a new sentence, not capitals, acronyms or decimals.
 * Keep the answer untouched and leave the rewrite to the reader.
 */
function startsAnotherSentence(before: string, answer: string) {
  if (!before || /[.!?:“"]$/u.test(before)) return false;
  if (/\b(?:so|because|when|where|that|until|if|while|whether|how|why|after)$/iu.test(before)) return false;
  if (!answer.startsWith("IT ") && /^(?:I|we|they|he|she|it|you)(?:['’](?:d|ll|m|re|s|ve))?\s+\p{L}/iu.test(answer)) return true;
  const sentence = /^(?:\p{Lu}\p{Ll}+|[A-Z]{2,})\s+.+[.!?]$/u.test(answer);
  return sentence && answer.split(" ").length >= 4 && !/(?:\b[A-Z]\.){2,}$/u.test(answer);
}

export function unfinishedAnswer(answer: string) {
  return /[\[\]]/u.test(answer) || isNonAnswer(answer);
}

/** A suggestion the report can offer before the reader types anything. */
export function readySuggestion(card: Pick<WorklistCard, "kind" | "example" | "line">): string | null {
  const text = cleanAnswer(card.example);
  if (card.kind === "keep" || hasPresetDates(text) || unfinishedAnswer(text) || text === cleanAnswer(card.line)) return null;
  return text;
}

export function canUseWording(line: string, draft: string) {
  const words = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ");
  return !unfinishedAnswer(line) && line.length <= LINE_ANSWER_LIMITS.line && words(line) !== words(draft);
}

/** An example can suggest a date range the reader never supplied. Let
 * them write the entry themselves, without adding dates to their answer. */
export function hasPresetDates(example: string): boolean {
  const text = example.replace(/\[[^\]]*\]/gu, " ");
  return /\b(?:19|20)\d{2}\s*(?:[-–—]|to|through)\s*(?:present|now|today|current(?:ly)?|(?:\p{L}+\.?\s+)?(?:19|20)\d{2})\b/iu.test(text);
}

const joinedLine = (text: string) => cleanAnswer(text.replace(/\s+([,.;:])/gu, "$1"));

/** Compute insertion ranges while joining the example. Matching an answer
 * in the final string would mark the wrong number when an amount repeats. */
export type InsertedDetail = { index: number; start: number; end: number };

export function insertedDetails(example: string, answers: BlankAnswers, line: string): InsertedDetail[] {
  const ranges: InsertedDetail[] = [];
  let text = "";
  for (const part of exampleSegments(example)) {
    if (part.kind === "text") {
      text += part.text;
    } else {
      const value = cleanAnswer(answers[part.index]);
      if (!value) return [];
      text += value;
      const end = joinedLine(text).length;
      const start = end - joinedLine(value).length;
      if (start < 0 || line.slice(start, end) !== joinedLine(value)) return [];
      ranges.push({ index: part.index, start, end });
    }
  }
  return joinedLine(text) === line ? ranges : [];
}

export function prepareExample(example: string, answers: BlankAnswers, edited?: string | null, chosen = false) {
  const open = { line: null, draft: null, needsReview: false };
  let text = "";
  let needsReview = false;
  let missing = false;
  let usable = 0;
  for (const segment of exampleSegments(example)) {
    if (segment.kind === "text") {
      text += segment.text;
      continue;
    }
    const answer = cleanAnswer(answers[segment.index]);
    if (answer.length > LINE_ANSWER_LIMITS.text) return open;
    if (!answer || missingDetail(segment.label, answer) || unfinishedAnswer(answer)) {
      missing = true;
      continue;
    }
    usable++;
    if (startsAnotherSentence(text.trimEnd(), answer)) needsReview = true;
    text += answer;
  }
  const wording = cleanAnswer(edited ?? "");
  const dated = hasPresetDates(example);
  const draft = dated && usable === 1 ? cleanAnswer(answers.find(value => value.trim())) : joinedLine(text);
  // An incomplete template has no safe automatic version. A person with
  // one useful fact can still choose a standalone sentence of their own.
  if (missing || (dated && usable !== 1)) {
    return chosen && usable > 0 && canUseWording(wording, draft)
      ? { line: wording, draft: null, needsReview: false } : open;
  }
  if (canUseWording(wording, draft)) return { line: wording, draft, needsReview };
  if (dated) needsReview = false;
  return { line: needsReview ? null : draft, draft, needsReview };
}

/** Return only wording ready to copy. An unanswered or unreviewed line stays open. */
export function composeExample(example: string, answers: BlankAnswers): string | null {
  return prepareExample(example, answers).line;
}

/** Old automatic saves remain editable. Only a confirmed line or a previously
 * chosen rewrite belongs in finished edits, history or a PDF. */
export function savedExampleLine(example: string, stored: StoredLineAnswers | undefined) {
  const restored = blankAnswersFromStored(example, stored);
  if (!stored || !restored || restored.left || restored.unplaced) return null;
  if (stored.source === "edited") {
    if (!stored.line) return null;
    const result = prepareExample(example, restored.answers, stored.line, true);
    return result.line === stored.line ? result.line : null;
  }
  if (stored.source !== "literal" || !stored.approved) return null;
  const result = prepareExample(example, restored.answers);
  // Long accepted sentences are reconstructed from the saved fields.
  return stored.line === null || stored.line === result.line ? result.line : null;
}

/** Whether a card has something for the person to fill in. */
export function cardHasBlanks(card: Pick<WorklistCard, "example">) {
  return blankLabels(card.example).length > 0;
}

/** The cards that need work: not the keep card, and not an upgrade, which is optional (Nov 7, 2026). */
export function workCards(report: Pick<WorklistReport, "cards">) {
  return report.cards.filter((card) => WORK_KINDS.has(card.kind));
}

/** Keep the original indexes because saved answers are keyed by card position. */
export function requiredAnswerIndexes(cards: WorklistReport["cards"]) {
  return cards.flatMap((card, index) =>
    card && WORK_KINDS.has(card.kind) && typeof card.example === "string" && blankLabels(card.example).length ? [index] : [],
  );
}

/** The optional upgrades on a resume that already works. */
export function upgradeCards(report: Pick<WorklistReport, "cards">) {
  return report.cards.filter((card) => card.kind === "upgrade");
}

/**
 * The column is an ordered array. If a label occurs more than once, keep the open
 * places in that group too. Otherwise "20%" in the second [amount] looks exactly
 * like "20%" in the first one. An entirely open card is a clear, not a skip.
 */
export function storedAnswersForCard(example: string, answers: BlankAnswers, left: boolean): StoredLineAnswer[] {
  const labels = blankLabels(example).map(cleanAnswer);
  const answered = new Set(labels.filter((_, index) => cleanAnswer(answers[index])));
  return labels.flatMap<StoredLineAnswer>((question, index) => {
    if (!left && !answered.has(question)) return [];
    const text = cleanAnswer(answers[index]);
    return [!left && text ? { question, kind: "answered", text } : { question, kind: "unknown" }];
  });
}

export interface RestoredCardAnswers {
  answers: BlankAnswers;
  left: boolean;
  /** Older partial entries omitted open places. Let the reader resolve them. */
  unplaced?: Array<{ label: string; text: string }>;
}

/** Match by label across revisions, then by occurrence within a repeated label. */
export function blankAnswersFromStored(example: string, stored: StoredLineAnswers | undefined): RestoredCardAnswers | null {
  if (!stored) return null;
  const labels = blankLabels(example).map(cleanAnswer);
  const answers = labels.map(() => "");
  const unplaced: RestoredCardAnswers["unplaced"] = [];
  let skipped = 0;
  for (const label of new Set(labels)) {
    const positions = labels.flatMap((name, i) => name === label ? [i] : []);
    const matches = stored.answers.filter((answer) => answer.question === label);
    for (const [i, match] of matches.entries()) {
      if (matches.length !== positions.length) {
        if (match.kind === "answered") unplaced.push({ label, text: match.text });
      } else if (match.kind === "answered") {
        answers[positions[i]] = match.text;
      } else if (match.kind === "unknown") {
        skipped++;
      }
    }
  }
  if (unplaced.length) return { answers, left: false, unplaced };
  const left = labels.length > 0 && skipped === labels.length;
  return left || answers.some(Boolean) ? { answers, left } : null;
}

/** The headings over the cards, by how many there are. */
export function cardsHeading(report: Pick<WorklistReport, "cards">): { title: string; lead: string | null } {
  const work = workCards(report).length;
  if (work === 0) {
    return { title: wordingFor(report).nothingTitle, lead: null };
  }
  return { title: wordingFor(report).cardsTitle, lead: wordingFor(report).cardsLead };
}

/** The line under the cards. Only when the page has lines the cards didn't list. */
export const UNLISTED_LINES_NOTE = RESUME_WORDING.unlisted;

/** The label on a card: the model's `where`, with the keep card named as such. */
export function cardLabel(card: Pick<WorklistCard, "kind" | "where">) {
  return card.kind === "keep" ? "Don't touch this one" : card.where;
}

/** "3 of 12": the card's place among the cards that need work, once there are enough to lose count of. */
export function cardPosition(cards: ReadonlyArray<Pick<WorklistCard, "kind">>, index: number): string | null {
  const work = cards.map((card, i) => ({ card, i })).filter(({ card }) => WORK_KINDS.has(card.kind));
  if (work.length < 3 || !WORK_KINDS.has(cards[index]?.kind)) return null;
  const position = work.findIndex(({ i }) => i === index);
  return position === -1 ? null : `${position + 1} of ${work.length}`;
}

export const KEEP_SECONDARY_LABEL = "Write the others like it.";
/** Suggestions stay separate from the lines that need work. */
export const UPGRADES_HEADING = "Ways to make it even better.";
export function upgradesLead(report: Pick<WorklistReport, "cards">) {
  return workCards(report).length === 0
    ? wordingFor(report).upgradesLeadClean
    : "If you have a detail that helps tell the story, here’s where I’d put it.";
}
/** An upgrade's way out: the fact may simply not exist, and that's an answer, not a gap. */
export const UPGRADE_LEAVE_LABEL = "Not true for me";

/** The role the header row names for a worklist report: the first fit role. */
export function worklistTargetRole(report: Pick<WorklistReport, "fit">) {
  return report.fit.roles[0]?.trim() || null;
}

function hasJobPosting(report: Pick<WorklistReport, "fit">) {
  return Boolean(report.fit.posting.summary?.trim());
}

/**
 * Whether the report keeps a fit section after the cards: only without a posting, for where else the experience
 * points. With a posting, its fit is in the first pass (Nov 7, 2026).
 */
export function hasRoleSection(report: Pick<WorklistReport, "fit">) {
  return !hasJobPosting(report) && Boolean(report.fit.note || fitListRoles(report).length > 0);
}

/**
 * The titles listed in the fit section. A resume's first title is the job it was read for, which the first pass
 * already names, so a list of one says nothing new and is left out; two or more are the directions the resume
 * points. A profile's list is the titles on the profile, shown whatever their number.
 */
export function fitListRoles(report: Pick<WorklistReport, "fit">): string[] {
  const roles = [...new Set(report.fit.roles.map((role) => role.trim()).filter(Boolean))].slice(0, 4);
  if (reportDocumentKind(report) === "linkedin") return roles;
  return roles.length > 1 ? roles : [];
}

/** A resume's fit section with no titles listed under it holds the note alone, so its heading promises no roles. */
export const FIT_NOTE_TITLE = "Where your experience points.";

/** Headings for the fit section, with and without a posting. */
export function fitHeading(report: Pick<WorklistReport, "fit">) {
  if (hasJobPosting(report)) return "How your experience fits this role.";
  if (reportDocumentKind(report) !== "linkedin" && fitListRoles(report).length === 0) return FIT_NOTE_TITLE;
  return wordingFor(report).fitTitle;
}

/**
 * The finished lines (components/workspace/report/worklist/FinishedLines.tsx): every line the person filled in,
 * as written and as it reads now, with one button to copy them all.
 */
export function finishedLinesWording(document: "resume" | "linkedin" = "resume") {
  const profile = document === "linkedin";
  return {
    title: "Your finished lines.",
    lead: profile
      ? "Paste the lines you want to keep into LinkedIn. Your profile hasn’t changed."
      : "Copy the lines you want to keep into the resume you’ll send. Your original file hasn’t changed.",
    copyOne: "Copy the line",
    copyAll: (count: number) => `Copy all ${count} lines`,
  };
}

/** The requirements table on a posting read: what the posting asks for, and the resume line that answers each. */
export const POSTING_TABLE_LABEL = "What this posting asks for";
export const POSTING_COVERED_LABEL = "Your resume answers it here";
export const POSTING_NOT_COVERED = "Not on your resume";

/** The profile's parts and how each stands (lib/llm/worklist-schema.ts, ProfilePartSchema). */
export const PARTS_LABEL = "Your whole profile, part by part";
export const PART_STATUS_LABEL: Record<"fine" | "needs_work" | "empty", string> = {
  fine: "Fine as written",
  needs_work: "Needs work",
  empty: "Nothing here yet",
};

export const POSTING_MISSING_LABEL = "What the posting asks for that your resume doesn't show";
/**
 * Under the missing list (the first-read wave, Nov 7, 2026): recruiters read a resume that mirrors a posting's
 * words as generic or worse, so the list is questions to answer, never keywords to paste.
 */
export const POSTING_MISSING_HOW = "If you've done it, say where. If you haven't, leave it out.";

/**
 * Tailoring to the posting (Nov 10, 2026): lines already on the resume that answer it and sit too low, and lines
 * it doesn't ask about, when the resume needs the room. Both are for this posting only, and neither changes a
 * word: the person moves or trims in their own file.
 */
export const POSTING_LEAD_LABEL = "Move these up for this posting";
export const POSTING_LEAD_HOW = "They're already on your resume, further down than this posting needs.";
export const POSTING_TRIM_LABEL = "Trim these first if you need the room";
export const POSTING_TRIM_HOW = "Good lines this posting doesn't ask about. Keep them for the next one.";

export const POSTING_ROLE_LABEL = "Your posting";
export const POSTING_TITLE_UNAVAILABLE = "Title unavailable";

/**
 * FIT assigns positions. The first title belongs to the resume or profile. The second names the
 * posting only when a posting was supplied. Never move another title into an empty position.
 */
export function worklistReadFor(report: Pick<WorklistReport, "fit">) {
  const hasPosting = hasJobPosting(report);
  return {
    role: worklistTargetRole(report),
    level: report.fit.level?.trim() || null,
    postingRole: hasPosting ? report.fit.roles[1]?.trim() || null : null,
    hasPosting,
  };
}

/**
 * The level as the first pass shows it: the level itself, then the fact on the resume that sets it. The prompt
 * writes "senior, leads projects, no direct reports", so the first clause (to a comma or a semicolon) is the answer
 * and the rest the reason. When the answer only repeats the job ("Data analyst" for a Data Analyst), the cell says
 * nothing a reader can use, so it isn't shown (three reviewers, Nov 7, 2026).
 */
export function worklistLevelParts(level: string | null, role?: string | null) {
  const text = (level || "").trim();
  if (!text) return null;
  const cut = text.search(/[,;]/u);
  const head = (cut === -1 ? text : text.slice(0, cut)).trim();
  const rest = cut === -1 ? "" : text.slice(cut + 1).trim();
  const plain = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (!head || (role && plain(head) === plain(role))) return null;
  const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
  return { level: cap(head), because: rest ? `${cap(rest).replace(/[.;,]+$/u, "")}.` : null };
}

/** The posting's missing list as first shown: all of a short list; the first two of a long one (the must-haves lead). */
export function postingMissingShown(missing: string[]) {
  return missing.length > 3 ? missing.slice(0, 2) : missing;
}

// ---- Text written to screening software (lib/reports/screener-text.ts) ----

type ScreenerKind = NonNullable<WorklistReport["screener_text"]>[number]["kind"];

/** The label over lines written to screening software: the action first (three reviewers, Nov 7, 2026). */
export function screenerTitle(many: boolean) {
  return many ? "Take these lines out before you send it." : "Take this line out before you send it.";
}
const SCREENER_WHAT: Record<ScreenerKind, string> = {
  instruction: "an instruction written to AI screening software",
  score: "a score written for screening software to read back",
  posting_copy: "the posting's own text, pasted into your resume",
  keyword_repeat: "a keyword list repeated for a scanner",
};
const ORDINALS = ["first", "second", "third"];

/**
 * What each finding is, in its own sentence, then why it matters, claiming only what's true: the line may be set in
 * white, software reads it as text, and it can show up when the file is opened or copied. "Often" is the
 * practitioners' account (Peditto, Sharghi, Altman), not a measured rate.
 */
export function screenerNote(findings: ReadonlyArray<{ kind: ScreenerKind }>) {
  if (findings.length === 0) return "";
  if (findings.length === 1) {
    return `This is ${SCREENER_WHAT[findings[0].kind]}. It may be set in white, where you won't see it; software still reads it as text, and a recruiter can see it too. Recruiters who find a line like this often stop reading there.`;
  }
  const what = findings.map((finding, index) => `The ${ORDINALS[index] ?? "next"} is ${SCREENER_WHAT[finding.kind]}.`).join(" ");
  return `${what} Lines like these may be set in white, where you won't see them; software still reads them as text, and a recruiter can see them too. Recruiters who find one often stop reading there.`;
}

// ---- The re-check (two worklist reports on the same resume) ----

export interface WorklistComparison {
  /** Lines carded last time and not this time. */
  gone: WorklistCard[];
  /** Matched lines in the earlier report’s order, each with its own wording and note. */
  earlierStill: WorklistCard[];
  still: WorklistCard[];
  /** Lines carded this time that weren't last time. */
  added: WorklistCard[];
  delta: number | null;
  title: string;
  intro: string;
  sum: string | null;
}

function cardKey(card: WorklistCard) {
  return QUOTED_KINDS.has(card.kind) ? canonicalSourceIdentity(card.line) : `${card.kind}:${canonicalSourceIdentity(card.line)}`;
}

/**
 * Compares two worklist reports on one resume the way a person would: which of the lines they worked on
 * are off the list, which are still there, and how far the score moved. A line that left the list is no
 * longer a card; that doesn't prove it's fixed, so the copy never says so. The score is said only when it moved
 * by more than two reads of an unchanged page do (scoreMoved): "Down 3" after a good rewrite would be the model's
 * wobble passed off as a result.
 */
export function compareWorklists(previous: Pick<WorklistReport, "cards" | "score">, current: Pick<WorklistReport, "cards" | "score">, since = "last time"): WorklistComparison {
  const before = workCards(previous);
  const unmatched = workCards(current).map(card => ({ card, key: cardKey(card) }));
  const matches = new Map<number, WorklistCard>();
  // Identical lines can appear under different jobs. Reserve exact locations first,
  // then allow a changed heading. Each current note belongs to only one pair.
  for (const sameLocation of [true, false]) {
    before.forEach((card, index) => {
      if (matches.has(index)) return;
      const key = cardKey(card);
      const match = unmatched.findIndex(item => item.key === key && (!sameLocation || item.card.where === card.where));
      if (match !== -1) matches.set(index, unmatched.splice(match, 1)[0].card);
    });
  }
  const gone = before.filter((_, index) => !matches.has(index));
  const earlierStill = before.filter((_, index) => matches.has(index));
  const still = before.flatMap((_, index) => matches.get(index) ?? []);
  const added = unmatched.map(item => item.card);
  const delta = current.score - previous.score;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  let title: string;
  let intro: string;
  if (before.length === 0 && added.length === 0) {
    title = "Still nothing that needs work.";
    intro = "Both versions came back clean.";
  } else if (gone.length === 0 && added.length > 0) {
    title = count(added.length, "new line came up.", "new lines came up.");
    intro = still.length === 0 ? "The earlier report had no lines to revisit."
      : still.length === 1 ? "The earlier line is still on the list."
      : `${still.length} earlier lines are still on the list.`;
  } else if (gone.length === 0) {
    title = still.length === 1 ? "The same line is on the list." : "The same lines are on the list.";
    intro = still.length === 1 ? "Compare the two notes below." : "Start with the first line and compare the notes below.";
  } else if (still.length === 0 && added.length === 0) {
    title = before.length === 1 ? "The line you worked on is off the list." : "Every line you worked on is off the list.";
    intro = "Nothing in this version needs work now.";
  } else {
    title = `${count(gone.length, "line is", "lines are")} off the list.`;
    intro = [
      still.length > 0 ? `${count(still.length, "is", "are")} still there.` : null,
      added.length > 0 ? `${count(added.length, "new one came", "new ones came")} up.` : null,
    ].filter(Boolean).join(" ");
  }
  // One earned exclamation point on a real win (Matt, November 6, 2026); never on a drop.
  const sum = !scoreMoved(delta) ? null : delta > 0 ? `Up ${delta} since ${since}. That's the right direction!` : `Down ${Math.abs(delta)} since ${since}.`;
  return { gone, earlierStill, still, added, delta, title, intro, sum };
}

// ---- An older report beside a worklist report (live test, November 12, 2026) ----
// A report saved before November 6, 2026 names its top one to three problems; a worklist report lists every
// line that needs work, and its score is worked out differently. So the two can be compared on one thing only:
// whether the lines the older report led with are still on the list. The longer list and the score are said
// to be what they are, a different report, never a change in the resume.

/** One of an older report's top problems: the resume line it quoted, and its note. */
export interface EarlierProblem {
  line: string;
  note: string;
}

export interface AcrossShapesComparison {
  /** The older report's problems whose line is no longer on the list. */
  gone: EarlierProblem[];
  /** The older report's problems whose line is still on the list. */
  still: EarlierProblem[];
  /** Every line that needs work now, in reading order. */
  now: WorklistCard[];
  title: string;
  intro: string;
  /** Why the list is longer and the scores aren't compared. */
  note: string;
}

export const ACROSS_SHAPES_NOTE = "The earlier report named only its top problems and scored your resume differently. This one lists every line that needs work, so a longer list or a different score doesn't mean a weaker resume.";

export function compareAcrossShapes(earlier: readonly EarlierProblem[], current: Pick<WorklistReport, "cards">): AcrossShapesComparison {
  const now = workCards(current);
  const identities = now.map((card) => canonicalSourceIdentity(card.line).toLocaleLowerCase()).filter(Boolean);
  const onList = (problem: EarlierProblem) => {
    const identity = canonicalSourceIdentity(problem.line).toLocaleLowerCase();
    return Boolean(identity) && identities.some((line) => line === identity || line.includes(identity) || identity.includes(line));
  };
  const problems = earlier.filter((problem) => problem.line.trim());
  const still = problems.filter(onList);
  const gone = problems.filter((problem) => !onList(problem));
  const needWorkClause = now.length === 0
    ? "nothing in this version needs work"
    : `${now.length} ${now.length === 1 ? "line needs" : "lines need"} work in this version`;
  const needWork = `${needWorkClause[0].toUpperCase()}${needWorkClause.slice(1)}.`;
  let title: string;
  let intro: string;
  if (problems.length === 0) {
    title = needWork;
    intro = "";
  } else if (gone.length === 0) {
    title = problems.length === 1 ? "The line the earlier report led with is still on the list." : "The lines the earlier report led with are still on the list.";
    intro = needWork;
  } else if (still.length === 0) {
    title = problems.length === 1 ? "The line the earlier report led with is off the list." : "The lines the earlier report led with are off the list.";
    intro = needWork;
  } else {
    title = `${gone.length} of the ${problems.length} lines the earlier report led with ${gone.length === 1 ? "is" : "are"} off the list.`;
    intro = `${still.length === 1 ? "One is" : `${still.length} are`} still there, and ${needWorkClause}.`;
  }
  return { gone, still, now, title, intro, note: ACROSS_SHAPES_NOTE };
}
