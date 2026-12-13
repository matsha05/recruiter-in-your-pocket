import type { WorklistCard, WorklistReport } from "../llm/worklist-schema";
import type { LineContext } from "./report-context";
import { blankLabels } from "./worklist-presentation";

// Only highlight words the reviewer actually used. Leave the line unmarked
// when there isn't a precise reference, including a similarly spelled word.
export function citedWords(line: string, comment: string): string | null {
  const words = [...line.matchAll(/[\p{L}\p{N}$%]+(?:[.’'-][\p{L}\p{N}]+)*/gu)];
  const text = " " + comment.toLowerCase().replace(/[^\p{L}\p{N}.$%’'-]+/gu, " ").replace(/\.(?=\s|$)/gu, "") + " ";
  const filler = /^(a|the|it|and|or|on|an|of|as|in|by|at|for|to|with|from|this|that|you|your|i|we|what|was|were|is|are|can|did|how|have|which|after|before|about|than|their|our|more|what's|would|work|team|line|role|resume|skills|experience)$/iu;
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

/** Start from a question grounded in the verdict when possible. Never move
 * card positions, infer employer names or present an optional edit as urgent. */
export function firstNote(report: Pick<WorklistReport, "cards" | "verdict">) {
  const choices = report.cards.flatMap((card, index) => {
    if (card.kind !== "line" || !card.question || !blankLabels(card.example).length) return [];
    return [{ card, index, cue: citedWords(card.line, report.verdict) }];
  });
  const picked = choices.find(item => item.cue && /\s/u.test(item.cue))
    ?? choices.find(item => item.cue) ?? choices[0];
  if (!picked) return null;
  return { ...picked, cue: picked.cue ?? noteCue(picked.card) };
}
