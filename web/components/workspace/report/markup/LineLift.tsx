"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Check, CircleNotch, Copy, PencilSimple } from "@phosphor-icons/react";
import { LiftedTrace } from "@/components/shared/LiftedTrace";
import { PausedAnswerSave } from "@/components/reports/AnswerSaveHelp";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Analytics } from "@/lib/analytics";
import { useTransientFeedback } from "@/hooks/use-transient-feedback";
import { LINE_ANSWER_LIMITS, type EarlierLiftAnswer, type LineSource, type UnplacedLiftAnswer } from "@/lib/reports/line-answers";
import {
  answeredValues,
  composeRevisedLine,
  DEFAULT_LIFT_QUESTION,
  liftAnswerOpen,
  liftSourceLine,
  liftState,
  revisedLinePolicy,
  type LiftAnswer,
  type LiftState,
} from "@/lib/reports/revised-line";
import {
  checkPolishedLine,
  fetchPolishedLine,
  POLISH_ALLOWS_JOINERS,
  type RevisedLinePolishRequest,
} from "@/lib/reports/revised-line-polish";
import { guardMessage, guardOffersExactWords, readGuardVerdict } from "./guardCopy";
import { liftLimits } from "./liftLimits";
import type { createLiftSaves } from "../worklist/useWorklistSaves";
import styles from "./MarkedReport.module.css";

const traceItems = [
  { label: "Your line" },
  { label: "What's missing" },
  { label: "Your answers" },
  { label: "Revised line" },
];

export interface LiftChange {
  state: LiftState;
  /** The revised line, once its facts check out. */
  line?: string;
}

/** Answers kept with a saved report, lined up with today's questions by `liftAnswersFromStored`. */
export interface LiftInitial {
  answers: LiftAnswer[];
  unplaced?: UnplacedLiftAnswer[];
  earlier?: EarlierLiftAnswer[];
  line: string | null;
  source: LineSource;
}

/** The question a fix asks when the report gave it none. */
export { DEFAULT_LIFT_QUESTION };

export interface LiftPersist extends LiftInitial {
  /** The questions as shown, in order, so the answers can be matched back by text. */
  questions: string[];
}
export type LiftPersistHandler = ReturnType<typeof createLiftSaves>;

const noChanges = () => () => {};
const noDraft = () => null;

/** Why the full resume line isn't here, so the note under the line can say so accurately. */
export type ResumeSource = "attached" | "recovered" | "saved" | "sample";

const missingSourceNote: Record<Exclude<ResumeSource, "attached">, string> = {
  recovered: "This page was reloaded, so your resume isn't here anymore. The line is built on the part we quoted.",
  saved: "Saved reports don't keep your resume, so the line is built on the part we quoted.",
  sample: "This example only has the part of the line it quotes.",
};

/**
 * Questions under a marked line, and a revised line built from the candidate's
 * line and answers only (plan items 2.2 and 2.3). Copy turns on only when the
 * facts check out against the existing fabrication guard.
 */
export function LineLift({
  excerpt,
  resumeText,
  source,
  questions,
  onChange,
  onReattach,
  polishContext,
  initial: stored,
  onPersist,
}: {
  excerpt: string;
  /** The resume, when this visit has it (or the candidate pasted it back). */
  resumeText?: string;
  source: ResumeSource;
  /** From `liftQuestions`; with none, one open question stands in for the fix. */
  questions: string[];
  onChange?: (change: LiftChange) => void;
  /** Paste the resume back in to work on the whole line. Returns an error to show, if any. */
  onReattach?: (text: string) => string | null;
  /** The report this line belongs to, so the server can offer a smoother line. Absent on the sample. */
  polishContext?: RevisedLinePolishRequest["context"];
  /** Answers kept with a saved report (W3). */
  initial?: LiftInitial;
  /** Keeps the answers and the chosen line with the saved report. Absent when there is nowhere to keep them. */
  onPersist?: LiftPersistHandler;
}) {
  // Newlines inside a question must not create an extra answer slot.
  const askedKey = JSON.stringify(questions.length ? questions : [DEFAULT_LIFT_QUESTION]);
  const asked = useMemo<string[]>(() => JSON.parse(askedKey), [askedKey]);
  const latest = useSyncExternalStore(onPersist?.subscribe ?? noChanges, onPersist?.getSnapshot ?? noDraft, noDraft);
  const [restored, setRestored] = useState<LiftPersist | null | undefined>(() => latest ? latest.draft : stored && { ...stored, questions: asked });
  // Answers are kept by question, so a report still streaming in can add questions without losing any.
  const [byQuestion, setByQuestion] = useState<Record<string, LiftAnswer>>(() => {
    if (!restored) return {};
    return Object.fromEntries(restored.questions.map((question, index) => [question, restored.answers[index] ?? { kind: "open" }]).filter(([, answer]) => (answer as LiftAnswer).kind !== "open"));
  });
  const answers = useMemo<LiftAnswer[]>(
    () => asked.map((question) => byQuestion[question] ?? { kind: "open" }),
    [byQuestion, asked],
  );
  const [unplaced, setUnplaced] = useState(restored?.unplaced ?? []);
  const pending = unplaced[0];
  const earlier = stored?.earlier;
  const labels = asked.map((question) => question.replace(/\s+/gu, " ").trim());
  const [edited, setEdited] = useState<string | null>(restored?.source === "edited" ? restored.line : null);
  const [working, setLocalWording] = useState(() => onPersist?.getDraftWording());
  const dirty = working !== undefined;
  const [editing, setEditing] = useState(dirty);
  const setWorking = (value: string | undefined) => {
    setLocalWording(value);
    onPersist?.setDraftWording(value);
  };
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [reattaching, setReattaching] = useState(false);
  const [pasted, setPasted] = useState("");
  const [reattachError, setReattachError] = useState<string | null>(null);
  const copied = useTransientFeedback();
  const baseId = useId();
  const editRef = useRef<HTMLTextAreaElement>(null);

  const sourceLine = useMemo(() => liftSourceLine(excerpt, resumeText), [excerpt, resumeText]);
  const composed = useMemo(() => composeRevisedLine(sourceLine.line, answers), [answers, sourceLine.line]);
  const allResolved = !answers.some(liftAnswerOpen);

  // Guarded polish: the literal line shows at once; a smoother one replaces it only if it passes the guard.
  const [polished, setPolished] = useState<{ literal: string; line: string } | null>(null);
  const [useExact, setUseExact] = useState(restored?.source === "literal");
  // A saved choice or a hidden row's draft is already the line the reader chose.
  // In a saved report the excerpt can be shorter than the original resume line.
  // Old automatic lines may contain replies like “idk”.
  // Keep their input and any wording they chose, without reviving that suggestion.
  const polishedLine = !composed ? null : restored?.source === "polished" ? restored.line
    : polished && polished.literal === composed ? polished.line : null;
  const literalLine = composed && restored?.source === "literal" ? restored.line ?? composed : composed;
  const showPolished = edited === null && Boolean(polishedLine) && !useExact;
  const committed = pending ? undefined : edited ?? (showPolished ? polishedLine! : literalLine);
  const line = working ?? committed;
  const { longAnswers, hasLongAnswer, longLine, tooLong } = useMemo(() => liftLimits(answers, line), [answers, line]);
  const reportId = polishContext?.reportId;
  const recoveryId = polishContext?.recoveryId;
  const wordingNote = reportId || recoveryId
    ? "We may send this line and your answers to OpenAI for a suggested edit."
    : null;
  useEffect(() => {
    if (pending || restored || editing || (!reportId && !recoveryId) || !composed || edited !== null || !allResolved || tooLong) return;
    if (polished?.literal === composed) return;
    const values = answeredValues(answers);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const proposal = await fetchPolishedLine({ context: { reportId, recoveryId }, excerpt, line: sourceLine.line, answers: values }, controller.signal);
      if (!proposal || controller.signal.aborted) return;
      const check = checkPolishedLine(
        { sourceLine: sourceLine.line, answers: values, literal: composed, polished: proposal },
        { allowJoiners: POLISH_ALLOWS_JOINERS },
      );
      if (check.ok) setPolished({ literal: composed, line: proposal.trim() });
    }, 1200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [allResolved, answers, composed, edited, editing, excerpt, pending, polished?.literal, recoveryId, reportId, restored, sourceLine.line, tooLong]);

  const policy = useMemo(() => {
    if (!committed || liftLimits(answers, committed).tooLong) return undefined;
    if (showPolished && composed) {
      const check = checkPolishedLine(
        { sourceLine: sourceLine.line, answers: answeredValues(answers), literal: composed, polished: committed },
        { allowJoiners: POLISH_ALLOWS_JOINERS },
      );
      return { copyable: check.ok, newFacts: [] as string[], refusal: undefined };
    }
    return revisedLinePolicy({ resumeText, excerpt, line: committed, answers });
  }, [answers, composed, excerpt, committed, resumeText, showPolished, sourceLine.line]);
  const copyableLine = policy?.copyable ? committed : undefined;
  const state = pending ? "open" : liftState(answers, copyableLine);
  const preview = dirty && !tooLong ? revisedLinePolicy({ resumeText, excerpt, line: working, answers }) : undefined;
  const canFinish = !dirty || Boolean(preview?.copyable && composed);
  const verdict = readGuardVerdict(dirty ? preview : policy);
  const guardNote = line ? guardMessage(verdict) : null;

  useEffect(() => { onChange?.({ state, line: copyableLine }); }, [copyableLine, onChange, state]);

  useEffect(() => { if (editing) editRef.current?.focus(); }, [editing]);

  // Stage before the next click can export the report, start checkout or hide
  // this editor. The report queue owns the debounce and flushes on navigation.
  const kept = latest?.status ?? (restored ? "kept" : "idle");
  const lineSource: LineSource = edited !== null ? "edited" : showPolished ? "polished" : "literal";
  const savedLine = copyableLine?.replace(/\s+/gu, " ").trim() ?? null;
  const persistKey = JSON.stringify({ answers, savedLine, lineSource });
  const lastStaged = useRef(persistKey);
  const changedByReader = useRef<LiftPersistHandler | undefined>(undefined);
  useLayoutEffect(() => {
    if (!onPersist || changedByReader.current !== onPersist || lastStaged.current === persistKey) return;
    lastStaged.current = persistKey;
    // A historical question can have disappeared from this report. Keep its
    // answer under its own label, outside the inputs that compose new wording.
    onPersist.stage({
      questions: earlier ? asked.concat(earlier.map((entry) => entry.question)) : asked,
      answers: earlier ? answers.concat(earlier.map((entry) => entry.answer)) : answers,
      line: savedLine, source: lineSource,
    });
  }, [answers, asked, earlier, lineSource, onPersist, persistKey, savedLine]);

  const setAnswer = (index: number, next: LiftAnswer) => {
    changedByReader.current = onPersist;
    setByQuestion((current) => ({ ...current, [asked[index]]: next }));
    // A new answer rebuilds the line from the resume and the answers.
    setRestored(null);
    setEdited(null);
    if (!dirty) setEditing(false);
    copied.reset();
  };

  const toggleEditing = () => {
    if (dirty) {
      if (!canFinish) return;
      changedByReader.current = onPersist;
      setEdited(working.replace(/\s+/gu, " ").trim());
      setWorking(undefined);
      copied.reset();
    }
    setEditing(!editing);
  };

  const handleCopy = async () => {
    if (!copyableLine || dirty || copying) return;
    setCopying(true);
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(copyableLine);
      copied.trigger();
      Analytics.track("sm1_fix_copied");
    } catch {
      setCopyError(true);
    } finally {
      setCopying(false);
    }
  };

  const handleReattach = () => {
    const error = onReattach?.(pasted) ?? null;
    setReattachError(error);
    if (!error) {
      setReattaching(false);
      setPasted("");
      if (!restored) setEdited(null);
    }
  };

  if (pending) {
    const place = (position?: number) => {
      if (position !== undefined) {
        setByQuestion((current) => ({ ...current, [asked[position]]: pending.answer }));
      } else {
        setRestored(null);
        setEdited(null);
        setEditing(false);
      }
      // Until every old answer has a place, the original row stays intact.
      if (unplaced.length === 1) {
        changedByReader.current = onPersist;
        lastStaged.current = "";
      }
      setUnplaced(unplaced.slice(1));
    };
    const saved = pending.answer.kind === "answered" ? pending.answer.value
      : pending.answer.kind === "not_mine" ? "I didn’t do this" : "I don’t know";
    return (
      <div className={styles.lift} data-testid="line-lift" data-state="open">
        <p className={styles.liftQuestionText}>{asked[pending.positions[0]]}</p>
        <p className={styles.liftLead} role="status">You answered “{saved}” last time. This question appears more than once. Where does your answer belong?</p>
        <div className={styles.liftSkips}>
          {pending.positions.map((i) => answers[i]?.kind === "open" && (
            <Button key={i} type="button" variant="secondary" size="sm" onClick={() => place(i)}>Use for question {i + 1}</Button>
          ))}
          <Button type="button" variant="quiet" size="sm" onClick={() => place()}>Remove this answer</Button>
        </div>
      </div>
    );
  }

  const completeSteps = 2 + (allResolved ? 1 : 0) + (copyableLine && allResolved ? 1 : 0);
  const progress = (completeSteps / traceItems.length) * 100 + (completeSteps < traceItems.length ? 100 / traceItems.length / 2 : 0);
  const written = answeredValues(answers);

  return (
    <div className={styles.lift} data-testid="line-lift" data-state={state} data-kept={onPersist ? typeof kept === "object" ? "paused" : kept : undefined}>
      <LiftedTrace items={traceItems} progress={progress} ariaLabel="From your line to a revised line" className={styles.liftTrace} compact />

      <p className={styles.liftLead} id={`${baseId}-wording`}>
        {wordingNote ?? "We’ll add the details you give us to your line."}
        <span className={styles.liftLeadQuiet}>It’s fine to skip a question if you’re unsure.</span>
      </p>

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
                  <Button type="button" variant="quiet" size="sm" onClick={() => setAnswer(index, { kind: "open" })}>Answer it</Button>
                </p>
              ) : (
                <>
                  <input
                    id={inputId}
                    type="text"
                    className={styles.liftInput}
                    value={answer.kind === "answered" ? answer.value : ""}
                    onChange={(event) => setAnswer(index, { kind: "answered", value: event.target.value })}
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
                    <Button type="button" variant="quiet" size="sm" aria-describedby={`${inputId}-label`} onClick={() => setAnswer(index, { kind: "unknown" })}>I don&apos;t know</Button>
                    <Button type="button" variant="quiet" size="sm" aria-describedby={`${inputId}-label`} onClick={() => setAnswer(index, { kind: "not_mine" })}>I didn&apos;t do this</Button>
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

      <div className={styles.revised} data-ready={copyableLine ? true : undefined}>
        {/* The label waits for a line, or for the answer that there is none to write. */}
        {(line || editing || state === "not_mine" || state === "unknown") && (
        <div className={styles.revisedHead}>
          <p className={styles.revisedLabel}>{edited !== null ? "Your wording" : "Revised line"}</p>
          {(line || editing) && (
            <div className={styles.revisedActions}>
              <Button type="button" variant="quiet" size="sm" disabled={!canFinish} onClick={toggleEditing} aria-pressed={editing}>
                {editing ? <Check className="size-4" aria-hidden="true" /> : <PencilSimple className="size-4" aria-hidden="true" />}
                {editing ? "Done" : "Edit"}
              </Button>
              <Button type="button" variant="quiet" size="sm" onClick={handleCopy} disabled={!copyableLine || dirty} aria-disabled={!copyableLine || dirty || copying} aria-busy={copying || undefined}>
                {!copyableLine ? <><Copy className="size-4" aria-hidden="true" />Copy</> : (
                  <ActionFeedback state={copying ? "pending" : copied.active ? "success" : "idle"} states={{
                    idle: { label: "Copy", icon: <Copy className="size-4" /> },
                    pending: { label: "Copying", icon: <CircleNotch className="size-4 motion-safe:animate-spin" /> },
                    success: { label: "Copied", icon: <Check className="size-4" weight="bold" /> },
                  }} />
                )}
              </Button>
            </div>
          )}
        </div>
        )}

        {!line && !editing ? (
          (state === "not_mine" || state === "unknown") && (
            <p className={styles.revisedEmpty}>
              {state === "not_mine"
                ? "Then this one isn't yours to fix. Keep the line as it is."
                : "Keep the line as it is for now. If you can find out, it's worth adding."}
            </p>
          )
        ) : editing ? (
          <textarea
            ref={editRef}
            className={styles.revisedInput}
            value={line ?? ""}
            onChange={(event) => { setWorking(event.target.value === committed ? undefined : event.target.value); copied.reset(); }}
            data-wording-draft={dirty || undefined}
            aria-label="Edit your revised line"
            aria-invalid={longLine || (dirty && !canFinish) ? true : undefined}
            aria-describedby={longLine ? `${baseId}-line-length` : undefined}
            rows={4}
          />
        ) : (
          <p className={styles.revisedText} data-testid="revised-line">
            {edited === null && composed && line === composed && !showPolished ? (
              <>
                {sourceLine.line.replace(/[.;,:\s]+$/u, "")}:{" "}
                {written.map((value, index) => (
                  <span key={`${index}-${value}`}>
                    <span className={styles.yours}>{value}</span>{index < written.length - 1 ? "; " : "."}
                  </span>
                ))}
              </>
            ) : line}
          </p>
        )}

        {longLine && (!hasLongAnswer || editing) && (
          <p id={`${baseId}-line-length`} className={styles.reattachError} role="status">
            This line is {longLine} characters. Shorten it to {LINE_ANSWER_LIMITS.line} to save it.
          </p>
        )}
        {line && !tooLong && (
          <p className={styles.revisedNote} aria-live="polite">
            {dirty ? guardNote || (!canFinish
              ? "Use the details in your answers to write a line you can keep."
              : "Choose Done to keep this wording.")
              : copyableLine
              ? edited === null
                ? "Every word is from your resume or your answers."
                : "The facts all come from your line or your answers."
              : guardNote}
          </p>
        )}
        {dirty && (
          <div className={styles.liftSkips}>
            <Button type="button" variant="quiet" size="sm" onClick={() => { setWorking(undefined); setEditing(false); }}>Discard draft</Button>
          </div>
        )}
        {onPersist && kept !== "idle" && (!hasLongAnswer || kept === "conflict") && (
          <p className={styles.revisedNote} data-testid="line-kept" role="status">
            {typeof kept === "object" ? <PausedAnswerSave retryAt={kept.retryAt} onRetry={() => void onPersist.retry()} />
              : kept === "conflict" ? "This line changed elsewhere. Copy your answer here before you reload to see the saved version."
              : kept === "saving" ? "Saving…" : kept === "failed" ? (
              <>We couldn’t save that change.{" "}
                <Button type="button" variant="quiet" size="sm" onClick={() => void onPersist.retry()}>Try again</Button>
              </>
            ) : dirty ? "Your draft is only in this tab."
              : latest?.draft === null ? "Answer cleared."
              : (line || edited !== null) && !copyableLine ? "Your answers are saved. Your edit still needs a change."
                : "Kept with this report."}
          </p>
        )}
        {line && (dirty || (!copyableLine && edited !== null)) && guardOffersExactWords(verdict) && (
          <div className={styles.liftSkips}>
            <Button type="button" variant="quiet" size="sm" onClick={() => { changedByReader.current = onPersist; setEdited(null); setWorking(undefined); setEditing(false); copied.reset(); }}>Use my exact words</Button>
          </div>
        )}
        {!editing && edited === null && polishedLine && (
          <div className={styles.liftSkips}>
            <Button type="button" variant="quiet" size="sm" onClick={() => { changedByReader.current = onPersist; setUseExact(!useExact); copied.reset(); }} aria-pressed={useExact}>
              {showPolished ? "Use my exact words" : "Use the smoothed line"}
            </Button>
          </div>
        )}
        {copyError && <p role="status" className={styles.revisedNote}>Couldn&apos;t copy. Select the text and copy it manually.</p>}

        {!sourceLine.full && source !== "attached" && (
          reattaching ? (
            <div className={styles.reattach}>
              <label htmlFor={`${baseId}-resume`} className={styles.revisedLabel}>Paste the resume you ran this report on</label>
              <p id={`${baseId}-paste-note`} className={styles.revisedNote}>
                We’ll look for the full line in the text you paste.{wordingNote && ` ${wordingNote}`}
              </p>
              <textarea id={`${baseId}-resume`} className={styles.reattachInput} value={pasted} onChange={(event) => setPasted(event.target.value)} rows={5}
                aria-describedby={`${baseId}-paste-note`} />
              {reattachError && <p role="alert" className={styles.reattachError}>{reattachError}</p>}
              <div className={styles.liftSkips}>
                <Button type="button" variant="secondary" size="sm" onClick={handleReattach} disabled={!pasted.trim()}>Use this resume</Button>
                <Button type="button" variant="quiet" size="sm" onClick={() => { setReattaching(false); setReattachError(null); }}>Cancel</Button>
              </div>
            </div>
          ) : (
            <p className={styles.revisedNote}>
              {missingSourceNote[source]}{" "}
              {source !== "sample" && onReattach && (
                <Button type="button" variant="quiet" size="sm" onClick={() => setReattaching(true)}>Paste your resume to work on the whole line</Button>
              )}
            </p>
          )
        )}
      </div>
    </div>
  );
}
