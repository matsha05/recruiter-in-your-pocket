import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { CadencePin } from "@/components/icons/Wordmark";
import { drawNote } from "@/components/report/connect-note";
import { Button } from "@/components/ui/button";
import { QUOTED_KINDS, type WorklistCard } from "@/lib/llm/worklist-schema";
import type { LineContext } from "@/lib/reports/report-context";
import { canFeatureLine, citedWords, endDateCheck, relatedLine } from "@/lib/reports/worklist-cue";
import { blankLabels, type InsertedDetail } from "@/lib/reports/worklist-presentation";
import { useSamplePerson } from "../SamplePerson";
import { CopySuggestion } from "./CopySuggestion";
import styles from "./CadenceNote.module.css";

function Quote({ line, cue, details, active, headline, strong }: {
  headline?: boolean; strong?: string;
  line: string; cue?: string | null; details?: InsertedDetail[]; active?: number;
}) {
  if (strong) {
    // The copied version is two untouched lines, in the order shown.
    return line.split("\n").map((text, i) =>
      <span key={i} className={styles.bullet} data-strong={text === strong ? "" : undefined}>
        {i > 0 && "\n"}<Quote line={text} cue={text === strong ? cue : null} />
      </span>);
  }
  // Typeset a role heading separately. Keep the literal separator in the
  // accessible text and clipboard even on a phone where it would wrap alone.
  const parts = headline && line.match(/^([^|\n]+) \| ([^|\n]+)$/u);
  if (parts) return <>
    <span className={styles.headline}><Quote line={parts[1]} cue={cue} /></span>
    <span className="sr-only"> | </span>
    <Quote line={parts[2]} cue={cue} />
  </>;
  if (details?.length) {
    const selected = details.find(item => item.index === active) ?? details[0];
    const pieces: ReactNode[] = [];
    let start = 0;
    for (const item of details) {
      const text = line.slice(item.start, item.end);
      pieces.push(line.slice(start, item.start), item === selected
        ? <mark key={item.index} data-phrase={text.length <= 21 ? "" : undefined}>{text}</mark>
        : <span key={item.index} className={styles.inserted} data-phrase={text.length <= 21 ? "" : undefined}>{text}</span>);
      start = item.end;
    }
    return <>{pieces}{line.slice(start)}</>;
  }
  const at = cue ? line.indexOf(cue) : -1;
  if (at === -1 || !cue) return line;
  return <>{line.slice(0, at)}<mark data-phrase={cue.length <= 21 ? "" : undefined}>{cue}</mark>{line.slice(at + cue.length)}</>;
}

interface NoteProps {
  card: WorklistCard;
  cue?: string | null;
  position?: string | null;
  context?: LineContext;
  questionId?: string;
  writing?: boolean;
  dateSetAside?: boolean;
  edit?: string | null;
  addedWords?: string | null;
  details?: InsertedDetail[];
  active?: number;
  comparison?: { original: boolean; select: (value: boolean) => void; action?: ReactNode };
  editLabel?: "Draft" | "Your edit" | "Suggestion";
  heading?: string;
  observationOnly?: boolean;
  above?: WorklistCard;
  reason?: string;
  children?: ReactNode;
}

/** The excerpt, question and explanation are one piece. The SVG is decoration:
 * the association stays explicit in reading order and without a visible mark. */
export function CadenceNote({ card, cue, position, context, questionId, writing, dateSetAside, edit, addedWords, details, active: activeDetail, comparison, editLabel = "Your edit", heading, observationOnly, above, reason, children }: NoteProps) {
  const root = useRef<HTMLDivElement>(null);
  const [viewSource, setViewSource] = useState(false);
  const { original, select: setOriginal } = comparison ?? { original: viewSource, select: setViewSource };
  const safeSource = Boolean(questionId) || canFeatureLine(card.line);
  const quoted = safeSource && QUOTED_KINDS.has(card.kind);
  const date = endDateCheck(card, writing);
  const question = observationOnly ? null : date?.question ?? card.question;
  const edited = Boolean(edit && !original);
  const sourceLine = above ? above.line + "\n" + card.line : card.line;
  const line = edited && edit ? edit : sourceLine;
  const suggested = editLabel === "Suggestion";
  const strong = above && card.line;
  const explanation = date?.reason ?? reason ?? card.cannot_tell;
  // Show the original feedback in both places. The example's follow-up
  // belongs beside Laura's line and is separate from the generated report.
  const orientation = useSamplePerson().person === "Laura" && card.kind === "keep" && card.line === "Ran new hire orientation every two weeks";
  const mark = edited ? addedWords : orientation ? "every two weeks" : cue;
  const quoteId = useId();
  const asks = Boolean(questionId && card.question && blankLabels(card.example).length);
  // When a vague line can be replaced by a concrete example, the reviewer
  // may be asking about a neighboring line. Only quote a supplied excerpt.
  const related = relatedLine(card, context);
  const detail = related && !edited ? related : undefined;
  const detailCue = detail && (citedWords(detail, card.cannot_tell) ?? citedWords(detail, card.question));

  useLayoutEffect(() => {
    const frame = root.current;
    if (!frame || !quoted) return;
    const sheet = frame.querySelector("[data-sheet]")!;
    const source = sheet.querySelector("[data-related]") ?? sheet.querySelector("blockquote")!;
    const layout = () => drawNote(frame, sheet, source.querySelector("mark") ?? source.querySelector("[data-strong]") ?? source);
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(frame);
    observer.observe(sheet);
    observer.observe(source);
    let active = true;
    document.fonts.ready.then(() => { if (active) layout(); });
    return () => { active = false; observer.disconnect(); };
  }, [line, mark, quoted, detail, activeDetail, details, edited]);

  return (
    <div ref={root} className={styles.pair} data-editor={questionId ? "" : undefined}
      onInputCapture={() => { if (original) setOriginal(false); }}>
      {quoted ? (
        <div data-sheet="" className={styles.sheet}>
          {edit && (
            <div className={styles.compare} role="group" aria-label={above ? "Compare order" : "Compare wording"}>
              <Button type="button" variant="quiet" size="sm" aria-pressed={!edited} aria-controls={quoteId} onClick={() => setOriginal(true)}>Original</Button>
              <Button type="button" variant="quiet" size="sm" aria-pressed={edited} aria-controls={quoteId} onClick={() => setOriginal(false)}>{above ? "Try this order" : editLabel}</Button>
              {suggested && edited && <CopySuggestion text={edit} compact />}
              {comparison?.action}
            </div>
          )}
          <div className={styles.source}>
            <p className="riyp-type-label">{above ? card.where.replace(/, line \d+$/u, "") : card.where}</p>
            {position && <p className="riyp-type-caption">{position}</p>}
          </div>
          {context?.above && context.above !== related && <p className={`${styles.context} riyp-type-caption`}>{context.above}</p>}
          {/* One grid cell reserves the taller wording. Switching versions
              never moves the text field, and only one version is exposed. */}
          <div className={styles.versions} id={quoteId}>
            <div>
              <blockquote className="riyp-type-quote"><Quote line={line} strong={strong} headline={suggested && edited} cue={mark} details={edited ? details : undefined} active={activeDetail} /></blockquote>
              {detail && <p className={`${styles.related} riyp-type-excerpt`} data-related="">
                <span className="riyp-type-label">A related line</span>
                <Quote line={detail} cue={detailCue} />
              </p>}
            </div>
            {edit && <div aria-hidden="true">
              <p className="riyp-type-quote"><Quote line={edited ? sourceLine : edit} strong={strong} headline={suggested && !edited} cue={edited ? cue : addedWords} details={edited ? undefined : details} active={activeDetail} /></p>
              {edited && related && <p className={`${styles.related} riyp-type-excerpt`}>
                <span className="riyp-type-label">A related line</span>{related}
              </p>}
            </div>}
          </div>
          {context?.below && context.below !== related && <p className={`${styles.context} riyp-type-caption`}>{context.below}</p>}
        </div>
      ) : (
        <div>
          <p className="riyp-type-label">{[card.where, position].filter(Boolean).join(" · ")}</p>
          {safeSource && <p className="riyp-type-figure-title">{card.line}</p>}
          {edit && <div className={styles.result}>
            <p className="riyp-type-label">{editLabel}</p>
            <p className="riyp-type-quote"><Quote line={edit} cue={addedWords} details={details} active={activeDetail} /></p>
          </div>}
        </div>
      )}
      {quoted && (
        <svg className={styles.thread} data-connector="" aria-hidden="true" width="100%" height="100%">
          <path /><circle r="3.2" />
        </svg>
      )}
      <div className={styles.note}>
        {!dateSetAside && (
          <>
            <p className={`${styles.label} riyp-type-label`}>
              <span className={styles.pin} data-pin="" aria-hidden="true"><CadencePin /></span>
              {above ? "Recruiter’s note" : card.kind === "keep" ? "Keep this line" :
                edited && asks && editLabel === "Draft" ? "Does your draft answer this?" :
                edited && asks ? "What you answered" : asks ? "Recruiter’s question" : "Recruiter’s note"}
            </p>
            {heading ? <h2 className="riyp-type-question">{heading}</h2> : question && (questionId
              ? <h3 id={questionId} className="riyp-type-question">{question}</h3>
              : <h2 className="riyp-type-question">{question}</h2>)}
            {edit && asks ? (
              <details className={styles.why}>
                <summary className="riyp-type-navigation">Why we asked <CaretDown aria-hidden="true" /></summary>
                <p className={`${styles.reason} riyp-type-explanation`}>{explanation}</p>
              </details>
            ) : <p className={`${observationOnly ? "text-pretty" : styles.reason} riyp-type-explanation`}>{explanation}</p>}
            {orientation && questionId && (
              <p className={`${styles.reason} riyp-type-explanation`}>
                <strong>What I’d ask Laura</strong><br />
                I can picture two different jobs when I read “ran.” Did you organize the day, lead the session, or both? How many new hires came each time?
              </p>
            )}
          </>
        )}
        {children}
      </div>
    </div>
  );
}
