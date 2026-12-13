import { MAX_LINE_LENGTH, type WorklistCard, type WorklistReport } from "../llm/worklist-schema";
import { redactText } from "../redaction";
import type { LineContext } from "./report-context";
import { reorderSuggestion } from "./reorder-suggestion";
import { blankLabels, hasPresetDates, readySuggestion } from "./worklist-presentation";

// Older captures sometimes put the entire pasted document in a single line.
// Never feature contact information as a quote, even in a hidden comparison.
export function canFeatureLine(text: string) {
  return text.length <= MAX_LINE_LENGTH && redactText(text) === text;
}

export function evidenceParagraph(report: WorklistReport) {
  if (report.document || report.write_up.length !== 3 || report.cards.some(item => item.kind === "keep")) return false;
  const evidence = report.write_up[1].trim();
  return Boolean(evidence && redactText(evidence) === evidence &&
    ![report.verdict, report.write_up[0], report.write_up[2]].some(other => other.includes(evidence)));
}

/** A last date can just be out of date. Only name it when it is the
 * reviewer's explicit observation. A gap between roles is different. */
export function endDateCheck(card: WorklistCard, writing = false) {
  if (card.kind !== "dates" || !card.question) return null;
  const month = /^Nothing is dated after ((?:January|February|March|April|May|June|July|August|September|October|November|December) (?:19|20)\d{2})\.?$/u.exec(card.line)?.[1];
  if (!month) return null;
  const activity = hasPresetDates(card.example) && blankLabels(card.example).length === 1;
  if (writing && activity) return {
    activity,
    question: `What would you like to add after ${month}?`,
    reason: "An activity and its dates help me follow the timeline. Leave out anything you’d rather keep private.",
  };
  return {
    activity,
    question: `Is ${month} still the right end date?`,
    reason: "An old end date can make work you’re still doing look finished. If the date is right, you can leave it there. If you took time away, you can keep the reason private.",
  };
}

// Only highlight words the reviewer actually used. Leave the line unmarked
// when there isn't a precise reference, including a similarly spelled word.
export function citedWords(line: string, comment: string): string | null {
  const words = [...line.matchAll(/[\p{L}\p{N}$%]+(?:[.’'-][\p{L}\p{N}]+)*/gu)];
  const text = " " + comment.toLowerCase().replace(/[^\p{L}\p{N}.$%’'-]+/gu, " ").replace(/\.(?=\s|$)/gu, "") + " ";
  const filler = /^(a|the|it|and|or|on|an|of|as|in|by|at|for|to|with|from|this|that|you|your|i|we|what|was|were|is|are|can|did|how|have|which|after|before|about|than|their|our|more|what's|would|work|team|line|role|resume|skills|experience|each|under|over|through|via|per|during|between|including|using|within|without)$/iu;
  for (const count of [3, 2, 1]) {
    for (let i = 0; i <= words.length - count; i++) {
      const first = words[i], last = words[i + count - 1];
      const phrase = line.slice(first.index, last.index + last[0].length);
      if (filler.test(first[0]) || filler.test(last[0]) || phrase.length > 33) continue;
      // An isolated generic verb or noun isn't enough evidence for a marker.
      if (count === 1 && !/[$%\d-]/u.test(phrase)) continue;
      if (text.includes(" " + phrase.toLowerCase() + " ")) return phrase;
    }
  }
  return null;
}

/** A suggested rewrite can draw on a neighboring example. Only show it
 * as evidence when it is a verbatim excerpt from the same document. */
export function relatedLine(card: WorklistCard, context?: LineContext) {
  return [context?.above, context?.below].find(text =>
    text && text.split(/\s+/u).length >= 4 && card.example.startsWith(text) &&
    !/[\p{L}\p{N}]/u.test(card.example.slice(text.length, text.length + 1)));
}

export function noteCue(card: WorklistCard) {
  return citedWords(card.line, card.question) ?? citedWords(card.line, card.cannot_tell);
}

/** Give a question in the verdict precedence over the first available
 * field. A date gap may be the point even when a later job has a blank. */
export function firstNote(report: Pick<WorklistReport, "cards" | "verdict">) {
  const focus = report.verdict.split(/(?<=[.!?])\s+/u).at(-1) ?? report.verdict;
  const terms = new Set((focus.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
    .filter(term => !/^(?:that|what|with|from|when|your|would|could|which|they|work|about|before|have|know|where|tell|team|role|after|first|this|were|like|want|look|more|resume)$/u.test(term)));
  const choices = report.cards.flatMap((card, index) => {
    if (!["line", "dates", "structure"].includes(card.kind) || !card.question || !blankLabels(card.example).length) return [];
    const cue = citedWords(card.line, focus);
    const words = new Set((card.line + " " + card.question).toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const shared = [...terms].filter(term => words.has(term)).length;
    return [{ card, index, cue, shared }];
  });
  // Keep report order for ties. Do not make a guess about which
  // unmentioned experience the person should describe.
  const picked = choices.find(item => item.cue && /\s/u.test(item.cue))
    ?? choices.find(item => item.cue)
    ?? choices.filter(item => item.shared).sort((a, b) => b.shared - a.shared)[0]
    ?? choices.find(item => item.card.kind === "line") ?? choices[0];
  if (!picked) return null;
  const { card, index } = picked;
  return { card, index, cue: picked.cue ?? citedWords(card.line, report.verdict) ?? noteCue(card) };
}

// Highlight a short phrase the suggestion brings forward from another
// quoted line. A job title that was already there isn't the change.
function newEvidence(suggestion: string, original: WorklistCard, cards: WorklistCard[]) {
  const quotes = cards.filter(card => card !== original && (card.kind === "keep" || card.kind === "line"));
  const names = suggestion.match(/\b\p{Lu}[\p{L}\p{N}+#.]* (?:and|&) \p{Lu}[\p{L}\p{N}+#]*(?: \p{Lu}\p{Ll}+)?\b/gu) ?? [];
  return names.find(phrase => phrase.length <= 32 && !original.line.includes(phrase) &&
    quotes.some(card => card.line.includes(phrase)));
}

/** The first takeaway must stand on the submitted document. Prefer a
 * complete replacement, then a strong line or a specific observation.
 * Don't move any of the numbered notes or their saved answers. */
export function firstTakeaway(report: Pick<WorklistReport, "cards" | "verdict">) {
  const { cards, verdict } = report;
  const keep = cards.find(card => card.kind === "keep");
  const rewrite = cards.find(card => card.kind === "line" && canFeatureLine(card.line) && canFeatureLine(card.example) && readySuggestion(card));
  const card = rewrite ?? keep ?? cards.find(item =>
    item.kind !== "upgrade" && !blankLabels(item.example).length && item.cannot_tell);
  if (!card) return null;
  const suggestion = readySuggestion(card);
  const source = suggestion ?? card.line;
  const evidence = [keep?.line, verdict, card.cannot_tell].filter(Boolean).join(" ");
  // A figure can anchor a supplied rewrite only when the reviewer also
  // quoted it elsewhere. Never add a number to the line.
  const amount = suggestion?.match(/[$£€]\d[\d,.]*[KMB]?|\b\d+(?:\.\d+)?%/gu)
    ?.find(value => citedWords(value, evidence));
  const cue = amount ?? (suggestion && newEvidence(suggestion, card, cards)) ?? citedWords(source, card.cannot_tell)
    ?? citedWords(source, verdict) ?? (suggestion && keep && citedWords(source, keep.line));
  return { card, suggestion, cue: cue ?? null };
}

type Advice = {
  kind: "rewrite" | "order" | "question" | "strength" | "observation";
  card: WorklistCard;
  cue: string | null;
  suggestion?: string;
  above?: WorklistCard;
};

/** Show a change someone can use immediately when the report supports one.
 * Otherwise pair the question in the verdict with the exact source it refers
 * to. A saved decision takes precedence over reordering or asking again. */
export function featuredAdvice(report: WorklistReport, addressed = false, hasEdits = false): Advice | null {
  const takeaway = firstTakeaway(report);
  const note = addressed || hasEdits ? null : firstNote(report);
  if (note?.card.kind === "dates") return { kind: "question", card: note.card, cue: note.cue };
  if (takeaway?.suggestion) return { ...takeaway, kind: "rewrite", suggestion: takeaway.suggestion };

  const posting = report.fit.posting;
  if (!addressed && !hasEdits && !report.document && !report.screener_text?.length &&
      !posting.summary?.trim() && !posting.missing.length && !posting.lead?.length &&
      !posting.trim?.length && !posting.covered?.length) {
    const pair = reorderSuggestion(report);
    if (pair && canFeatureLine(pair.first.line) && canFeatureLine(pair.strong.line)) return {
      kind: "order", card: pair.strong, above: pair.first,
      suggestion: pair.strong.line + "\n" + pair.first.line, cue: noteCue(pair.strong),
    };
  }
  if (note) return { kind: "question", card: note.card, cue: note.cue };
  if (!takeaway) return null;
  const { card, cue } = takeaway;
  return { kind: card.kind === "keep" ? "strength" : "observation", card, cue };
}
