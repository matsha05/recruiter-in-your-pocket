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
  "id rather keep that private", "i would rather not say", "i prefer not to answer", "prefer not to answer",
  "i dont really know", "im not really sure", "i really dont know", "not really sure", "i dont know what to say",
  "no tengo idea", "i have no clue", "no clue", "not sure honestly", "not relevant", "i cant say",
  "no sé", "no lo sé", "je ne sais pas", "不知道", "我不知道", "わかりません", "não sei", "ich weiß nicht",
  "something", "anything", "stuff", "things", "various things", "whatever",
]);

export function isNonAnswer(value: string): boolean {
  const reply = value.normalize("NFKC").toLowerCase().replace(/['’]/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const plain = reply.replace(/^(?:sorry|honestly|umm*|uhh*) /u, "").replace(/ (?:sorry|honestly|yet)$/u, "");
  return !reply || nonAnswers.has(reply) || nonAnswers.has(plain);
}

/** A bare count can answer “how many?” but cannot name a risk or a topic.
 * Leave ambiguous detail types alone. The writer gets the final say on wording. */
export function missingDetail(label: string, value: string): "unsure" | "description" | null {
  if (!value.trim()) return null;
  if (isNonAnswer(value)) return "unsure";
  if (/^[+$£€~≈\p{N}.,\s%−-]+$/u.test(value.normalize("NFKC")) &&
      /^(?:(?:renewal )?risks?(?: identified)?|topics?(?: discussed)?|tasks?(?: handled)?|tools?(?: used)?|what (?:changed|you did|you built|you found|happened|you decided)|your (?:work|role|contribution)|technical decisions)$/iu.test(label.trim())) {
    return "description";
  }
  return null;
}
