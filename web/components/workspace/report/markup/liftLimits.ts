import { LINE_ANSWER_LIMITS } from "../../../../lib/reports/line-answers";
import type { LiftAnswer } from "../../../../lib/reports/revised-line";

// Match the PATCH parser's whitespace handling without changing what the reader typed.
function excessLength(text: string, limit: number) {
  const length = text.replace(/\s+/gu, " ").trim().length;
  return length > limit ? length : null;
}

/** An answer over its limit blocks the whole card. A long line can still keep its answers. */
export function liftLimits(answers: readonly LiftAnswer[], line?: string) {
  const longAnswers = answers.map((answer) => answer.kind === "answered"
    ? excessLength(answer.value, LINE_ANSWER_LIMITS.text)
    : null);
  const longLine = excessLength(line ?? "", LINE_ANSWER_LIMITS.line);
  const hasLongAnswer = longAnswers.some(Boolean);
  return { longAnswers, hasLongAnswer, longLine, tooLong: hasLongAnswer || longLine !== null };
}
