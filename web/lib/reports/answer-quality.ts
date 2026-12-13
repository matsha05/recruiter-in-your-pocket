// A reader can decline a question. Only act on a whole reply, never on
// words inside a useful answer ("no downtime", "unknown cause", "0").
const nonAnswers = new Set([
  "idk", "i d k", "dunno", "dont know", "dont know yet", "i dont know", "i dont know yet",
  "i do not know", "i do not know yet", "im not sure", "i am not sure", "not sure",
  "not sure yet", "unsure", "no idea", "i have no idea", "i forget", "i forgot",
  "cant remember", "i cant remember", "i cannot remember", "i dont remember", "i do not remember",
  "cant recall", "i cant recall", "i dont recall", "i do not recall", "unknown",
  "n a", "not applicable", "doesnt apply", "not available", "not tracked", "not measured",
  "i dont have a number", "i dont have the number", "i dont have that number",
  "i dont have a metric", "i dont have that information", "i didnt track it",
  "prefer not to say", "id rather not say", "i prefer not to say", "skip", "skip this",
  "tbd", "tba", "todo", "to be determined", "fill this in", "placeholder",
  "confidential", "private", "cant share", "i cant share", "cant share that", "i cant share that",
  "i would rather not say", "i prefer not to answer", "prefer not to answer",
  "no thanks", "no thank you", "leave it as is", "keep the original",
  "nothing to add", "nothing else to add", "nothing more to add", "i have nothing to add",
  "i have nothing else to add", "i have nothing more to add", "i dont have anything else to add",
  "no other details", "no more details", "no additional details", "i have no other details",
  "i dont really know", "im not really sure", "i really dont know", "not really sure", "i dont know what to say",
  "no tengo idea", "i have no clue", "no clue", "not sure honestly", "not relevant", "i cant say",
  "no sé", "no lo sé", "je ne sais pas", "不知道", "我不知道", "わかりません", "não sei", "ich weiß nicht",
  "something", "anything", "stuff", "things", "various things", "whatever",
]);

function normalizedReply(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/['’]/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// A confirmation can answer a question, but it cannot stand alone as a
// resume entry. Do not match part of a statement like “no lost accounts”.
const acknowledgments = new Set([
  "yes", "yeah", "yep", "yup", "no", "nope", "nah", "ok", "okay", "right", "correct", "sure",
  "it is", "it isnt", "it is not", "yes it is", "no it isnt", "no it is not", "yes thats right",
  "thats right", "thats correct", "yes thats correct", "that is right", "that is correct",
  "the date is right", "the date is correct", "the date is wrong", "yes correct",
  "yes please", "no change", "no changes",
]);

export function isAcknowledgment(value: string): boolean {
  return acknowledgments.has(normalizedReply(value));
}

// Treat an entire expression of uncertainty like “idk”. Match the object
// separately so “can’t recall the total” is a pass, while “can’t recall
// the total, but I taught 20 people at a time” keeps the person’s words.
const missingSpecifics = /^(?:numbers?|figures?|metrics?|amounts?|totals?|counts?|percentages?|dates?|class size|group size|team size|size|headcount|results?|outcomes?|impact|details?|data|information|how many|how much|how often|it|that|this)$/u;

function missingFact(reply: string) {
  const plain = reply.replace(/^(?:i am|im|i|we) (?:really )?/u, "");
  const lead = /^(?:cant|cannot|couldnt|dont|do not|didnt|did not) (?:really )?(?:know|recall|remember|have|track|record|measure|share|disclose)\b/u.exec(plain)
    ?? /^(?:never (?:tracked|recorded|measured|had)|forgot|forget|idk|dunno|no idea|not (?:really )?sure|unsure)\b/u.exec(plain);
  if (!lead) return false;
  const rest = plain.slice(lead[0].length).trim().replace(/(?:^| )(?:exactly|for sure)$/u, "");
  if (!rest) return true;
  const detail = rest.replace(/^(?:about|of|on) /u, "").replace(/^(?:a|an|the|any|that|those|these|this|my|our) /u, "")
    .replace(/^(?:exact|specific|precise) /u, "");
  return missingSpecifics.test(detail);
}

export function isNonAnswer(value: string): boolean {
  const reply = normalizedReply(value);
  const plain = reply.replace(/^(?:sorry|honestly|umm*|uhh*) /u, "").replace(/ (?:sorry|honestly|yet)$/u, "");
  // A request for privacy applies to every question, regardless of the
  // blank's label. Keep the match anchored so work involving privacy counts.
  return !reply || nonAnswers.has(reply) || nonAnswers.has(plain) || missingFact(plain)
    || /^(?:(?:id rather|i would rather|i want to|i prefer to|id prefer to|i would prefer to) )?keep (?:it|this|that) private$/u.test(plain)
    || /^(?:im |i am )?not comfortable sharing(?: it| this| that)?$/u.test(plain);
}

/** A bare count can answer “how many?” but cannot name a risk or a topic.
 * Leave ambiguous detail types alone. The writer gets the final say on wording. */
export function missingDetail(label: string, value: string, standalone = false): "unsure" | "description" | null {
  if (!value.trim()) return null;
  if (isNonAnswer(value)) return "unsure";
  const descriptive = standalone || /^(?:(?:renewal )?risks?(?: identified)?|topics?(?: discussed)?|tasks?(?: handled)?|tools?(?: used)?|what (?:changed|you did|you built|you found|happened|you decided)|your (?:work|role|contribution)|technical decisions)$/iu.test(label.trim());
  if (descriptive && isAcknowledgment(value) && (standalone || !/^no changes?$/u.test(normalizedReply(value)))) return "unsure";
  if (descriptive && /^[+$£€~≈\p{N}.,\s%−-]+$/u.test(value.normalize("NFKC"))) return "description";
  return null;
}
