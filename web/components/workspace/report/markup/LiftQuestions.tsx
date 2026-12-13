import { Button } from "@/components/ui/button";
import { LINE_ANSWER_LIMITS, type EarlierLiftAnswer } from "@/lib/reports/line-answers";
import { liftAnswerOpen, type LiftAnswer } from "@/lib/reports/revised-line";
import styles from "./MarkedReport.module.css";

interface LiftQuestionsProps {
  baseId: string;
  asked: readonly string[];
  answers: readonly LiftAnswer[];
  longAnswers: readonly (number | null)[];
  earlier?: readonly EarlierLiftAnswer[];
  onAnswer: (index: number, next: LiftAnswer) => void;
}

/** Only active questions can be edited. Previous questions stay visible for reference. */
export function LiftQuestions({ baseId, asked, answers, longAnswers, earlier, onAnswer }: LiftQuestionsProps) {
  const labels = asked.map((question) => question.replace(/\s+/gu, " ").trim());

  return (
    <>
      <ol className={styles.liftQuestions}>
        {asked.map((question, index) => {
          const answer = answers[index];
          const inputId = `${baseId}-q${index + 1}`;
          const longAnswer = longAnswers[index];
          const unsure = answer.kind === "answered" && answer.value.trim() && liftAnswerOpen(answer) && !longAnswer;
          const skipped = answer.kind === "unknown" || answer.kind === "not_mine";
          return (
            <li key={question} className={styles.liftQuestion} data-testid="lift-question" data-skipped={skipped || undefined}>
              <label id={`${inputId}-label`} htmlFor={inputId} className={styles.liftQuestionText}>
                {labels.indexOf(labels[index]) !== labels.lastIndexOf(labels[index]) && <>Question {index + 1}. </>}{question}
              </label>
              {skipped ? (
                <p className={styles.liftSkipped}>
                  {answer.kind === "unknown" ? "Left out for now." : "Left out. It's not your work."}
                  <Button type="button" variant="quiet" size="sm" onClick={() => onAnswer(index, { kind: "open" })}>Answer it</Button>
                </p>
              ) : (
                <>
                  <input
                    id={inputId}
                    type="text"
                    className={styles.liftInput}
                    value={answer.kind === "answered" ? answer.value : ""}
                    onChange={(event) => onAnswer(index, { kind: "answered", value: event.target.value })}
                    aria-invalid={longAnswer ? true : undefined}
                    aria-describedby={longAnswer || unsure ? `${inputId}-help ${baseId}-wording` : `${baseId}-wording`}
                    autoComplete="off"
                  />
                  {unsure && (
                    <p id={`${inputId}-help`} className={styles.revisedNote} role="status">
                      You can skip this one. Choose “I don’t know” and we’ll use only the details you’re sure of.
                    </p>
                  )}
                  {longAnswer && (
                    <p id={`${inputId}-help`} className={styles.reattachError} role="status">
                      This answer is {longAnswer} characters. Shorten it to {LINE_ANSWER_LIMITS.text} to save it.
                    </p>
                  )}
                  <div className={styles.liftSkips}>
                    <Button type="button" variant="quiet" size="sm" aria-describedby={`${inputId}-label`} onClick={() => onAnswer(index, { kind: "unknown" })}>I don&apos;t know</Button>
                    <Button type="button" variant="quiet" size="sm" aria-describedby={`${inputId}-label`} onClick={() => onAnswer(index, { kind: "not_mine" })}>I didn&apos;t do this</Button>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ol>

      {earlier && (
        <details className={styles.liftQuestion} data-testid="earlier-answers">
          <summary className={styles.liftQuestionText}>Earlier questions</summary>
          <p className={styles.revisedNote}>Your earlier answers are still here. We’ll use the questions above for new edits.</p>
          {earlier.map(({ question, answer }, index) => (
            <p key={index} className={styles.liftLead}>{question}{" "}
              {answer.kind === "answered" ? answer.value : answer.kind === "not_mine" ? "I didn’t do this" : "I don’t know"}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
