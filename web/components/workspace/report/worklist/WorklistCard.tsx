"use client";

import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, CircleNotch, Copy } from "@phosphor-icons/react";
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
import type { StoredLineAnswers } from "@/lib/reports/line-answers";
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
          maxLength={300}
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
    area.style.height = `${area.scrollHeight}px`;
  };
  useLayoutEffect(fit, [value]);
  return (
    <textarea
      ref={ref}
      id={id}
      rows={1}
      className={styles.blankArea}
      style={{ width: value.trim() ? `min(${blankWidth(label, value)}, 100%)` : "100%" }}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\r?\n/gu, " "))}
      onFocus={onFocus}
      onBlur={onBlur}
      placeholder={label}
      aria-label={name}
      autoComplete="off"
      maxLength={300}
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
  /** What the report is about; a profile review names the profile in the two notes under a filled line. */
  document?: "resume" | "linkedin";
  /** The sample can be played with, but nothing is kept; a saved report keeps the answers. */
  isSample?: boolean;
  initial?: StoredLineAnswers;
  onStateChange?: (index: number, state: CardState) => void;
  /** The line once every blank is filled, with the answers that filled it; null while it isn't. */
  onLineChange?: (index: number, finished: { line: string; answers: BlankAnswers } | null) => void;
}

/**
 * One entry of the worklist, in reading order: the margin (where the line sits, its place in the list), the
 * line as written on its strip with the marker across it, the recruiter's note (marginalia beside the line
 * from 960px, under it on a phone), then the query and the line with the detail in, set in the document's own
 * face on the strip's left edge so the two lines read as before and after. The blanks are fields inside the
 * sentence, in the candidate's blue; their words go in as written. Nothing outside a bracket was invented:
 * the validator held every fact in the example to the resume. Copy waits until every blank is filled.
 */
export function WorklistCard({ card, index, cards, resumeText, clipContext, document = "resume", isSample = false, initial, onStateChange, onLineChange }: WorklistCardProps) {
  const wording = reportWording(document);
  const labels = useMemo(() => blankLabels(card.example), [card.example]);
  const segments = useMemo(() => exampleSegments(card.example), [card.example]);
  const restored = useMemo(() => blankAnswersFromStored(card.example, initial), [card.example, initial]);
  const [answers, setAnswers] = useState<BlankAnswers>(() => restored?.answers ?? labels.map(() => ""));
  const [edited, setEdited] = useState(initial?.source === "edited" ? initial.line : null);
  const [left, setLeft] = useState(restored?.left ?? false);
  const [unplaced, setUnplaced] = useState(restored?.unplaced ?? []);
  const [kept, setKept] = useState<"idle" | SaveStatus>(initial ? "kept" : "idle");
  const saves = useContext(WorklistSaves);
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

  return (
    <li id={`section-card-${index + 1}`} className={styles.card} data-kind={card.kind} data-state={state} data-sample={isSample || undefined} data-ghost-above={around.above ? "" : undefined} data-testid="worklist-card">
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

      {/* The query, then the line with the detail in. The blanks are the fields. */}
      {card.kind !== "keep" && (card.example || asks) && (
        <div className={styles.answer}>
          {card.question && <p className={styles.question} id={questionId}>{card.question}</p>}
          {card.example && (
            <p
              className={styles.example}
              data-testid="worklist-example"
              role={fillable ? "group" : undefined}
              aria-labelledby={fillable ? questionId : undefined}
            >
              {segments.map((segment, i) => {
                if (segment.kind === "text") {
                  if (review) return null;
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
                const name = labels.indexOf(segment.label) === labels.lastIndexOf(segment.label)
                  ? segment.label
                  : `${segment.label}, blank ${segment.index + 1} of ${labels.length}`;
                const field = `${baseId}-blank-${segment.index}`;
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
          {pending && (
            <div className={styles.note} data-testid="worklist-unplaced">
              <p>We saved “{pending.text}” last time. Which “{pending.label}” blank did you mean?</p>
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
                  ? "Left as it is. It's optional, and the line already works."
                  : wording.leftBlank}{" "}
                <Button type="button" variant="quiet" size="sm" className={styles.quiet} onClick={() => edit(answers)}>Fill it in after all</Button>
              </p>
            ) : (
              <>
                {review && (
                  <WordingReview key={review} draft={review} accepted={composed} onAccept={(line) => edit(answers, false, line)} />
                )}
                {(composed || !answeredAny) && <div className={styles.tools}>
                  {composed && (
                    <Button type="button" variant="secondary" size="sm" onClick={handleCopy} aria-busy={copying || undefined} data-testid="worklist-copy">
                      <ActionFeedback state={copying ? "pending" : copied.active ? "success" : "idle"} states={{
                        idle: { label: "Copy the line", icon: <Copy className="size-4" /> },
                        pending: { label: "Copying", icon: <CircleNotch className="size-4 motion-safe:animate-spin" /> },
                        success: { label: "Copied", icon: <Check className="size-4" weight="bold" /> },
                      }} />
                    </Button>
                  )}
                  {!answeredAny && (
                    <Button type="button" variant="quiet" size="sm" className={styles.quiet} onClick={() => edit(answers, true)}>{card.kind === "upgrade" ? UPGRADE_LEAVE_LABEL : "I don't know yet"}</Button>
                  )}
                </div>}
                {composed && <p className={styles.note}>{wording.factsNote}</p>}
                {copyError && <p role="status" className={styles.note}>Couldn&apos;t copy. Select the text and copy it yourself.</p>}
              </>
            )
          )}
          {saves && !pending && kept !== "idle" && (
            <p className={styles.note} data-testid="worklist-kept" role="status">
              {kept === "saving" ? "Saving…" : kept === "failed" ? (
                <>We couldn’t save that change.{" "}
                  <Button type="button" variant="quiet" size="sm" onClick={() => void saves.flushCard(index)}>Try again</Button>
                </>
              ) : answeredAny || left ? "Kept with this report." : "Answer cleared."}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
