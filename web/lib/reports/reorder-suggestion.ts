import type { WorklistCard, WorklistReport } from "../llm/worklist-schema";

// Abstain when a pair might describe a sequence, refer to another bullet,
// or conflict with an explicit instruction in the feedback.
const nonRole = /\b(?:summary|objective|headline|profile|education|skills|certifications|dates|structure|projects|highlights|publications|awards|references|contact|qualifications)\b/iu;
const heading = /^(?:(?:work|professional|relevant|volunteer|employment) )?(?:experience|history|employment|about me)$/iu;
const reference = /\b(?:this|these|that|those|it|its|they|them|their|above|below|former|latter|same|both|also|therefore|thereby|resulting)\b/iu;
const sequence = /\b(?:then|next|earlier|after|before|later|previous|previously|subsequently|finally|following|step|phase)\b/iu;
const continuation = /^(?:first|second|third|and|but|so|as a result|in turn|using|building on|with|which|while|because|from there)\b/iu;
const orderAdvice = /\b(?:move|put|place|lead with|start with|drop|remove|delete|reorder|swap|combine|merge|cut this|leave this|first bullet|first line|keep .{0,30}(?:first|last|here|in place|where it is))\b/iu;

function position(card: WorklistCard) {
  const match = /^(.+), line ([1-9]\d?)$/u.exec(card.where);
  if (!match || nonRole.test(match[1]) || heading.test(match[1])) return null;
  return { role: match[1], number: Number(match[2]) };
}

function independent(card: WorklistCard) {
  const { line } = card;
  if (!/^\p{Lu}/u.test(line) || /[\r\n[\]]|[,:;–—-]$|\.{3}$/u.test(line)) return false;
  if (/^[A-Za-z]+\.?\s+(?:19|20)\d\d\b/u.test(line)) return false;
  return !reference.test(line) && !sequence.test(line) && !continuation.test(line)
    && !orderAdvice.test(card.cannot_tell) && !orderAdvice.test(card.question);
}

/** Offer a different order for two original quotes only. Report order can
 * differ from source order. The private clips must confirm both neighbors. */
export function reorderSuggestion(report: Pick<WorklistReport, "cards" | "display_context">) {
  const { cards, display_context } = report;
  const clips = display_context?.clips;
  if (!clips || clips.length !== cards.length) return null;

  const strongIndex = cards.findIndex(card => card.kind === "keep");
  const above = clips[strongIndex]?.above;
  if (!above || cards.filter(card => card.kind === "keep").length !== 1) return null;
  const strong = cards[strongIndex];
  const firstIndex = cards.findIndex(card => card.kind === "line" && card.line === above);
  const first = cards[firstIndex];
  if (!first || clips[firstIndex]?.below !== strong.line) return null;

  const a = position(first);
  const b = position(strong);
  if (!a || !b || a.role !== b.role || a.number + 1 !== b.number) return null;
  for (const candidate of [first, strong]) {
    if (!independent(candidate)) return null;
    if (cards.filter(card => card.line === candidate.line || card.where === candidate.where).length !== 1) return null;
  }
  return { first, strong };
}
