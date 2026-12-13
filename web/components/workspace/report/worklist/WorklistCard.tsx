"use client";

import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { noteCue, relatedLine } from "@/lib/reports/worklist-cue";
import { CadenceNote } from "./CadenceNote";
import { PausedAnswerSave } from "@/components/reports/AnswerSaveHelp";
import { ArrowRight, Check, CircleNotch, Copy } from "@phosphor-icons/react";
import { Paper } from "@/components/materials/Paper";
import clip from "@/components/materials/Clipping.module.css";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { useSeen } from "@/hooks/use-seen";
import { useTransientFeedback } from "@/hooks/use-transient-feedback";
import { Analytics } from "@/lib/analytics";
import { QUOTED_KINDS, type WorklistCard as Card } from "@/lib/llm/worklist-schema";
import { worklistPatch, type SaveStatus } from "@/lib/reports/worklist-saves";
import { WordingReview } from "./WordingReview";
import { WorklistSaves } from "./useWorklistSaves";
import { LINE_ANSWER_LIMITS, type StoredLineAnswers } from "@/lib/reports/line-answers";
import {
  blankAnswersFromStored,
  blankLabels,
  cardLabel,
  cardPosition,
  cleanAnswer,
  prepareExample,
  exampleSegments,
  KEEP_SECONDARY_LABEL,
  UPGRADE_LEAVE_LABEL,
  type BlankAnswers, reportWording } from "@/lib/reports/worklist-presentation";
import { neighbours, type LineContext } from "@/lib/reports/report-context";
import { cn } from "@/lib/utils";
import styles from "./Worklist.module.css";

// Keep a long paste intact so the reader can choose what to cut.
function lengthCheck(id: string, value: string) {
  return cleanAnswer(value).length > LINE_ANSWER_LIMITS.text
    ? { "aria-invalid": true, "aria-describedby": id + "-length" }
    : {};
}

// Let a tap scroll to the note without bringing up a phone keyboard. For a
// keyboard or assistive click, resume editing after the native fragment jump.
function focusNextNote(event: MouseEvent<HTMLAnchorElement>) {
  if (event.detail || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const hash = event.currentTarget.hash;
  requestAnimationFrame(() => {
    if (window.location.hash !== hash) return;
    const note = document.getElementById(hash.slice(1));
    if (!note) return;
    const action = note.querySelector<HTMLElement>('textarea, [data-testid="worklist-unplaced"] button, [data-testid="worklist-left"] button');
    const target = action ?? note.querySelector<HTMLElement>("h3, blockquote") ?? note;
    if (!action) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  });
}

/** A blank's field is as wide as what it holds: its name until the person types, then their words. */
function blankWidth(label: string, value: string) {
  return `${Math.min(Math.max(label.length, value.trim().length, 3) + 0.5, 56)}ch`;
}

/** A blank whose name or answer is a phrase: a field that wraps like text and grows to what it holds. */
const LONG_BLANK = 28;

/**
 * One blank: a one-line field for a short answer, a wrapping one for a phrase. The two are different elements, so
 * the kind is held while the person is typing in it and changes only once they leave. Swapping at the 29th
 * character dropped the cursor, and the rest of the answer with it; "led weekly dock safety walkthroughs" was
 * kept as "led weekly dock safety walkth" (new-visitor walk, November 20, 2026).
 */
function BlankField({ id, label, name, value, trailing, onChange }: { id: string; label: string; name: string; value: string; trailing: string; onChange: (value: string) => void }) {
  const wantsLong = Math.max(label.length, value.trim().length) > LONG_BLANK;
  const [long, setLong] = useState(wantsLong);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setLong(wantsLong); }, [wantsLong]);
  const onFocus = () => { focused.current = true; };
  const onBlur = () => { focused.current = false; setLong(wantsLong); };
  return (
    <span className={styles.blankField} data-filled={value.trim() ? "" : undefined} data-long={long ? "" : undefined}>
      {long ? (
        <BlankArea id={id} label={label} name={name} value={value} onChange={onChange} onFocus={onFocus} onBlur={onBlur} />
      ) : (
        <input
          id={id}
          type="text"
          className={styles.blankInput}
          style={{ width: blankWidth(label, value) }}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          placeholder={label}
          aria-label={name}
          autoComplete="off"
          {...lengthCheck(id, value)}
          data-testid="worklist-blank"
        />
      )}{trailing}
    </span>
  );
}

function BlankArea({ id, label, name, value, onChange, onFocus, onBlur }: { id: string; label: string; name: string; value: string; onChange: (value: string) => void; onFocus?: () => void; onBlur?: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const area = ref.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  return (
    <textarea
      ref={ref}
      id={id}
      rows={cadenceEnabled ? 2 : 1}
      className={cadenceEnabled ? "riyp-type-input" : styles.blankArea}
      style={cadenceEnabled ? undefined : { width: value.trim() ? `min(${blankWidth(label, value)}, 100%)` : "100%" }}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\r?\n/gu, " "))}
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder={label}
      aria-label={name}
      autoComplete="off"
      {...lengthCheck(id, value)}
      data-testid="worklist-blank"
    />
  );
}

/** Punctuation that follows a blank stays on the blank's line, so a comma never opens the next line alone. */
const TRAILING_PUNCTUATION = /^[,.;:!?)]+/u;

export type CardState = "open" | "filled" | "left";

export interface WorklistCardProps {
  card: Card;
  index: number;
  /** Every card, so the label can say where this one sits among the ones that need work. */
  cards: ReadonlyArray<Card>;
  resumeText?: string;
  clipContext?: LineContext;
  featuredCue?: string | null;
  nextIndex?: number;
  /** What the report is about; a profile review names the profile in the two notes under a filled line. */
  document?: "resume" | "linkedin";
  /** The sample can be played with, but nothing is kept; a saved report keeps the answers. */
  isSample?: boolean;
  initial?: StoredLineAnswers;
  onStateChange?: (index: number, state: CardState) => void;
  /** The line once every blank is filled, with the answers that filled it; null while it isn't. */
  onLineChange?: (index: number, finished: { line: string; answers: BlankAnswers } | null) => void;
}

/** Both layouts keep the same answers and copies. Cadence shows the resulting line on the sheet.
 * The original report keeps the fields inline in the example. */
export function WorklistCard({ card, index, cards, resumeText, clipContext, featuredCue, nextIndex, document = "resume", isSample = false, initial, onStateChange, onLineChange }: WorklistCardProps) {
  const wording = reportWording(document);
  const labels = useMemo(() => blankLabels(card.example), [card.example]);
  const segments = useMemo(() => exampleSegments(card.example), [card.example]);
  // Two “amount” fields are indistinguishable on their own. Reuse the
  // exact words beside each one, keeping the original labels for storage.
  const prompts = useMemo(() => segments.flatMap((segment, i) => {
    if (segment.kind !== "blank") return [];
    const previous = segments[i - 1];
    return previous?.kind === "text" ? [cleanAnswer(previous.text)] : [""];
  }), [segments]);
  const restored = useMemo(() => blankAnswersFromStored(card.example, initial), [card.example, initial]);
  const [answers, setAnswers] = useState<BlankAnswers>(() => restored?.answers ?? labels.map(() => ""));
  const [edited, setEdited] = useState(initial?.source === "edited" ? initial.line : null);
  // Keep the draft on the card. Editing an answer can replace the example
  // or make it incomplete while the writer is still working on a sentence.
  const [working, setWorking] = useState<string | null>(null);
  const dirty = working !== null;
  const [left, setLeft] = useState(restored?.left ?? false);
  const [unplaced, setUnplaced] = useState(restored?.unplaced ?? []);
  const [kept, setKept] = useState<"idle" | SaveStatus>(initial ? "kept" : "idle");
  const saves = useContext(WorklistSaves);
  useLayoutEffect(() => {
    if (!saves || isSample || !dirty) return;
    saves.markDraft(index, true);
    return () => saves.markDraft(index, false);
  }, [dirty, index, isSample, saves]);
  const pending = unplaced[0];
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copied = useTransientFeedback();
  const baseId = useId();
  const { ref: lineRef, seen } = useSeen<HTMLQuoteElement>(0.6);

  const quoted = QUOTED_KINDS.has(card.kind);
  const around = quoted ? clipContext ?? neighbours(resumeText, card.line) : {};
  const prepared = useMemo(() => left || pending ? null : prepareExample(card.example, answers, edited),
    [answers, card.example, edited, left, pending]);
  const composed = prepared?.line ?? null;
  const review = prepared && (prepared.needsReview || prepared.line !== prepared.draft) ? prepared.draft : null;
  const state: CardState = left ? "left" : composed && labels.length > 0 ? "filled" : "open";
  const tooLong = answers.some(answer => cleanAnswer(answer).length > LINE_ANSWER_LIMITS.text);
  const unsupported = labels.length > LINE_ANSWER_LIMITS.answers || labels.some(label =>
    !cleanAnswer(label) || cleanAnswer(label).length > LINE_ANSWER_LIMITS.question);
  const answeredAny = answers.some((answer) => answer.trim());
  const asks = card.kind !== "keep" && Boolean(card.question) && labels.length > 0;
  const fillable = asks && !left && !pending;

  useEffect(() => { onStateChange?.(index, state); }, [index, onStateChange, state]);
  useEffect(() => { onLineChange?.(index, composed && labels.length > 0 ? { line: composed, answers } : null); }, [answers, composed, index, labels.length, onLineChange]);

  const edit = (next: BlankAnswers, skip = false, wording: string | null = null) => {
    setEdited(wording);
    setAnswers(next);
    setLeft(skip);
    copied.reset();
    setCopyError(false);
    if (saves && !isSample) saves.stage(worklistPatch(index, card.example, next, skip, wording), setKept);
  };

  const setAnswer = (position: number, value: string) => {
    const next = answers.map((answer, i) => (i === position ? value : answer));
    if (cleanAnswer(answers[position]) === cleanAnswer(value)) {
      // Let people type a space without discarding an approved sentence.
      setAnswers(next);
      return;
    }
    edit(next);
  };

  const resolveAnswer = (position?: number) => {
    const next = answers.map((answer, i) => (i === position ? pending.text : answer));
    setUnplaced(unplaced.slice(1));
    // Don't overwrite a second ambiguous answer while the reader is still placing the first.
    if (unplaced.length > 1) setAnswers(next);
    else edit(next);
  };

  const handleCopy = async () => {
    if (!composed || copying) return;
    setCopying(true);
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(composed);
      copied.trigger();
      Analytics.track("worklist_line_copied", { kind: card.kind });
    } catch {
      setCopyError(true);
    } finally {
      setCopying(false);
    }
  };

  const position = cardPosition(cards, index);
  const questionId = `${baseId}-question`;
  const reopen = useRef<HTMLButtonElement>(null);
  const changeSkip = (skip: boolean) => {
    edit(answers, skip);
    requestAnimationFrame(() => {
      if (skip) reopen.current?.focus({ preventScroll: true });
      else window.document.getElementById(baseId + "-blank-0")?.focus();
    });
  };
  const draftStart = quoted ? relatedLine(card, around) ?? card.line : "";
  const nextNote = cadenceEnabled && nextIndex !== undefined ? (
    <Button asChild variant="quiet" size="sm">
      <a href={`#section-card-${nextIndex + 1}`} onClick={focusNextNote}>Next note <ArrowRight aria-hidden="true" /></a>
    </Button>
  ) : null;

  const controls = card.kind !== "keep" && (card.example || asks) && (
    <div className={styles.answer}>
      {!cadenceEnabled && card.question && <p className={styles.question} id={questionId}>{card.question}</p>}
      {cadenceEnabled && card.example && !labels.length && <p className="riyp-type-label">One way to write it</p>}
      {card.example && (!cadenceEnabled || !left) && (
        <p
          className={cn(styles.example, cadenceEnabled && (fillable ? styles.fields : "riyp-type-excerpt"))}
          data-testid="worklist-example"
          role={fillable ? "group" : undefined}
          aria-labelledby={fillable ? questionId : undefined}
        >
          {segments.map((segment, i) => {
            if (segment.kind === "text") {
              if (review || (cadenceEnabled && fillable)) return null;
              const previous = segments[i - 1];
              const text = previous?.kind === "blank" && fillable ? segment.text.replace(TRAILING_PUNCTUATION, "") : segment.text;
              return text ? <span key={i}>{text}</span> : null;
            }
            const answer = answers[segment.index] ?? "";
            const next = segments[i + 1];
            const trailing = next?.kind === "text" ? (next.text.match(TRAILING_PUNCTUATION)?.[0] ?? "") : "";
            if (!fillable) {
              return answer.trim()
                ? <span key={i} className={styles.blankFilled}>{answer.trim()}</span>
                : <span key={i} className={styles.blank} data-open="">[{segment.label}{pending ? ` ${segment.index + 1}` : ""}]</span>;
            }
            const name = !segment.label ? `Detail ${segment.index + 1}` : labels.indexOf(segment.label) === labels.lastIndexOf(segment.label)
              ? segment.label
              : `${segment.label}, blank ${segment.index + 1} of ${labels.length}`;
            const field = `${baseId}-blank-${segment.index}`;
            if (cadenceEnabled) {
              const phrase = prompts[segment.index];
              const repeat = labels.indexOf(segment.label) !== labels.lastIndexOf(segment.label);
              const contextual = repeat && phrase && phrase.length <= 80
                && prompts.indexOf(phrase) === prompts.lastIndexOf(phrase);
              const prompt = contextual ? phrase : name;
              const length = cleanAnswer(answer).length;
              const over = length > LINE_ANSWER_LIMITS.text;
              return (
                <span key={i} className={styles.rawAnswer}>
                  <label className={labels.length === 1 ? "sr-only" : "riyp-type-label"} htmlFor={field}>{prompt}</label>
                  <BlankArea id={field} label={labels.length === 1 || repeat ? segment.label : ""}
                    name={contextual ? `${prompt} (${segment.label})` : name} value={answer}
                    onChange={(value) => setAnswer(segment.index, value)} />
                  {/* Keep the count in the field description. Only the limit
                      belongs in the live region as the reader trims their answer. */}
                  <span id={field + "-length"} className={over ? styles.note : "sr-only"}>
                    {over && <>{labels.length > 1 ? `Answer ${segment.index + 1} has` : "Your answer has"} {length} characters.{" "}</>}
                    <span role="status">{over && `Shorten it to ${LINE_ANSWER_LIMITS.text} so it fits.`}</span>
                  </span>
                </span>
              );
            }
            return (
              <span key={i} className={review ? styles.rawAnswer : undefined}>
                {review && <label className={styles.rawAnswerName} htmlFor={field}>{labels.length === 1 ? "Your answer" : name}</label>}
                <BlankField id={field} label={segment.label} name={name} value={answer} trailing={review ? "" : trailing}
                  onChange={(value) => setAnswer(segment.index, value)} />
              </span>
            );
          })}
        </p>
      )}
      {!cadenceEnabled && tooLong && answers.map((answer, field) => {
        const length = cleanAnswer(answer).length;
        if (length <= LINE_ANSWER_LIMITS.text) return null;
        return (
          <p key={field} role="status" id={baseId + "-blank-" + field + "-length"} className={styles.note}>
            {labels.length > 1 ? `Answer ${field + 1} has` : "Your answer has"} {length} characters. Shorten it to {LINE_ANSWER_LIMITS.text} so it fits.
          </p>
        );
      })}
      {unsupported && (answeredAny || left) && <p role="status" className={styles.note}>
        This older suggestion can’t save every detail. Copy any wording you want to keep before you leave.
      </p>}
      {pending && (
        <div className={styles.note} data-testid="worklist-unplaced">
          <p>You wrote “{pending.text}” last time. Where does it belong in this line?</p>
          <div className={styles.tools}>
            {labels.map((label, i) => label.replace(/\s+/gu, " ") === pending.label && !answers[i] && (
              <Button key={i} type="button" variant="secondary" size="sm" onClick={() => resolveAnswer(i)}>
                Use in blank {i + 1}
              </Button>
            ))}
            <Button type="button" variant="quiet" size="sm" onClick={() => resolveAnswer()}>Remove this answer</Button>
          </div>
        </div>
      )}
      {asks && !pending && (
        left ? (
          <p className={styles.note} data-testid="worklist-left">
            {card.kind === "upgrade"
              ? "We’ll leave the original line as it is."
              : wording.leftBlank}{" "}
            <Button ref={reopen} type="button" variant="quiet" size="sm" className={styles.quiet} onClick={() => changeSkip(false)}>
              {card.kind === "upgrade" ? "Revisit this suggestion" : "Add an answer"}
            </Button>
          </p>
        ) : (
          <>
            {(review || dirty) && (
              <WordingReview draft={prepared?.draft ?? null} start={draftStart} multipleAnswers={labels.length > 1}
                working={working} onChange={setWorking}
                accepted={composed} onAccept={(line) => edit(answers, false, line)} />
            )}
            {!dirty && (composed || !answeredAny) && <div className={styles.tools}>
              {composed && (
                <Button type="button" variant={cadenceEnabled ? "primary" : "secondary"} size={cadenceEnabled ? "lg" : "sm"} onClick={handleCopy} aria-busy={copying || undefined} data-testid="worklist-copy">
                  <ActionFeedback state={copying ? "pending" : copied.active ? "success" : "idle"} states={{
                    idle: { label: cadenceEnabled ? "Copy your edit" : "Copy the line", icon: <Copy className="size-4" /> },
                    pending: { label: "Copying", icon: <CircleNotch className="size-4 motion-safe:animate-spin" /> },
                    success: { label: "Copied", icon: <Check className="size-4" weight="bold" /> },
                  }} />
                </Button>
              )}
              {!answeredAny && (
                <Button type="button" variant="quiet" size="sm" className={styles.quiet} onClick={() => changeSkip(true)}>{card.kind === "upgrade" ? UPGRADE_LEAVE_LABEL : "I don't know yet"}</Button>
              )}
              {composed && nextNote}
            </div>}
            {!dirty && answeredAny && !tooLong && !unsupported && !review && !composed && <p className={styles.note}>Add the remaining details when you’re ready to put the line together.</p>}
            {tooLong || unsupported ? null : answeredAny && isSample ? (
              <p className={styles.note}>This is a sample. Copy any wording you want to keep before you leave.</p>
            ) : answeredAny && kept === "idle" ? (
              <p className={styles.note}>
                {composed && !dirty && <>{wording.factsNote}{" "}</>}
                Your answers stay in this tab until you save the report.
              </p>
            ) : composed && !dirty ? <p className={styles.note}>{wording.factsNote}</p> : null}
            {copyError && <p role="status" className={styles.note}>Couldn&apos;t copy. Select the text and copy it yourself.</p>}
          </>
        )
      )}
      {saves && !pending && !tooLong && !unsupported && kept !== "idle" && !(dirty && kept === "kept") && (
        <p className={styles.note} data-testid="worklist-kept" role="status">
          {typeof kept === "object" ? (
            <PausedAnswerSave retryAt={kept.retryAt} onRetry={() => void saves.flushCard(index)} />
          ) : kept === "saving" ? "Saving…" : kept === "conflict" ? (
            "This line changed elsewhere. Copy your answer before you reload to see the saved version."
          ) : kept === "failed" ? (
            <>We couldn’t save that change.{" "}
              <Button type="button" variant="quiet" size="sm" onClick={() => void saves.flushCard(index)}>Try again</Button>
            </>
          ) : review && !composed ? "Your answer is saved. The wording is still a draft." : answeredAny || left ? "Kept with this report." : "Answer cleared."}
        </p>
      )}
    </div>
  );

  return (
    <li id={`section-card-${index + 1}`} className={styles.card} data-kind={card.kind} data-state={state} data-sample={isSample || undefined} data-ghost-above={around.above ? "" : undefined} data-testid="worklist-card">
      {cadenceEnabled ? (
        <CadenceNote
          card={card}
          cue={card.kind === "line" ? featuredCue ?? noteCue(card) : null}
          position={position}
          context={around}
          questionId={questionId}
          edit={asks ? composed : null}
          addedWords={composed && !edited ? answers.map(cleanAnswer).find(value => value && composed.includes(value)) : null}
        >
          {controls}
        </CadenceNote>
      ) : (
        <>
          {/* The margin: where the line sits on the page, and how far along the list this is. */}
          <div className={styles.margin}>
            <p className={styles.where}>
              {card.kind === "keep" && <Check className={styles.keepTick} weight="bold" aria-hidden="true" />}
              {cardLabel(card)}
            </p>
            {position && <p className={styles.whereQuiet}>{position}</p>}
            {card.kind === "keep" && cards.some((other) => other.kind !== "keep") && <p className={styles.whereQuiet}>{KEEP_SECONDARY_LABEL}</p>}
            {state === "filled" && <p className={styles.filled}><Check className="size-3.5" weight="bold" aria-hidden="true" />Filled in</p>}
          </div>

          {/* The line as written: the site's clipping, the neighbours fading off the cut edges, the marker across it
              (the keep entry's line carries no marker: nothing on it needs work). A structural item is the recruiter's
              statement about the page. */}
          <div className={styles.evidence}>
            {quoted ? (
              <Paper kind="strip" className={styles.strip}>
                {around.above && <p className={cn(clip.ghost, clip.ghostTop)} aria-hidden="true">{around.above}</p>}
                <blockquote ref={lineRef} className={styles.quote}>
                  {card.kind !== "line"
                    ? card.line
                    : <span className={cn(styles.mark, seen && styles.markOn)}>{card.line}</span>}
                </blockquote>
                {around.below && <p className={cn(clip.ghost, clip.ghostBottom)} aria-hidden="true">{around.below}</p>}
              </Paper>
            ) : (
              <p className={styles.statement}>{card.line}</p>
            )}
          </div>

          {/* What a recruiter can't tell: the pen's note, as marginalia. */}
          <p className={styles.cannot}>{card.cannot_tell}</p>
          {controls}
        </>
      )}
    </li>
  );
}
