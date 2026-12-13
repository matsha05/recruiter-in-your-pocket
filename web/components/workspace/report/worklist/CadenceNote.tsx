import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { CadencePin } from "@/components/icons/Wordmark";
import { drawNote } from "@/components/report/connect-note";
import { Button } from "@/components/ui/button";
import { QUOTED_KINDS, type WorklistCard } from "@/lib/llm/worklist-schema";
import type { LineContext } from "@/lib/reports/report-context";
import { citedWords, relatedLine } from "@/lib/reports/worklist-cue";
import { blankLabels } from "@/lib/reports/worklist-presentation";
import styles from "./CadenceNote.module.css";

function Quote({ line, cue }: { line: string; cue?: string | null }) {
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
  edit?: string | null;
  addedWords?: string | null;
  children?: ReactNode;
}

/** The excerpt, question and explanation are one piece. The SVG is decoration:
 * the association stays explicit in reading order and without a visible mark. */
export function CadenceNote({ card, cue, position, context, questionId, edit, addedWords, children }: NoteProps) {
  const root = useRef<HTMLDivElement>(null);
  const [original, setOriginal] = useState(false);
  const quoted = QUOTED_KINDS.has(card.kind);
  const edited = Boolean(edit && !original);
  const line = edited && edit ? edit : card.line;
  const mark = edited ? addedWords : cue;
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
    const layout = () => drawNote(frame, sheet, source.querySelector("mark") ?? source);
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(frame);
    observer.observe(sheet);
    observer.observe(source);
    let active = true;
    document.fonts.ready.then(() => { if (active) layout(); });
    return () => { active = false; observer.disconnect(); };
  }, [line, mark, quoted, detail]);

  return (
    <div ref={root} className={styles.pair} data-editor={questionId ? "" : undefined}
      onInputCapture={() => { if (original) setOriginal(false); }}>
      {quoted ? (
        <div data-sheet="" className={styles.sheet}>
          {edit && (
            <div className={styles.compare} role="group" aria-label="Compare wording">
              <Button type="button" variant="quiet" size="sm" aria-pressed={!edited} aria-controls={quoteId} onClick={() => setOriginal(true)}>Original</Button>
              <Button type="button" variant="quiet" size="sm" aria-pressed={edited} aria-controls={quoteId} onClick={() => setOriginal(false)}>Your edit</Button>
            </div>
          )}
          <div className={styles.source}>
            <p className="riyp-type-label">{card.where}</p>
            {position && <p className="riyp-type-caption">{position}</p>}
          </div>
          {context?.above && context.above !== related && <p className={`${styles.context} riyp-type-caption`}>{context.above}</p>}
          {/* One grid cell reserves the taller wording. Switching versions
              never moves the text field, and only one version is exposed. */}
          <div className={styles.versions} id={quoteId}>
            <div>
              <blockquote className="riyp-type-quote"><Quote line={line} cue={mark} /></blockquote>
              {detail && <p className={`${styles.related} riyp-type-excerpt`} data-related="">
                <span className="riyp-type-label">A related line</span>
                <Quote line={detail} cue={detailCue} />
              </p>}
            </div>
            {edit && <div aria-hidden="true">
              <p className="riyp-type-quote"><Quote line={edited ? card.line : edit} cue={edited ? cue : addedWords} /></p>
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
          <p className="riyp-type-figure-title">{card.line}</p>
          {edit && <div className={styles.result}>
            <p className="riyp-type-label">Your edit</p>
            <p className="riyp-type-quote"><Quote line={edit} cue={addedWords} /></p>
          </div>}
        </div>
      )}
      {quoted && (
        <svg className={styles.thread} data-connector="" aria-hidden="true" width="100%" height="100%">
          <path /><circle r="3.2" />
        </svg>
      )}
      <div className={styles.note}>
        <p className={`${styles.label} riyp-type-label`}>
          <span className={styles.pin} data-pin="" aria-hidden="true"><CadencePin /></span>
          {card.kind === "keep" ? "Keep this line" : edited && asks ? "Question about the original" : asks ? "Recruiter’s question" : "Recruiter’s note"}
        </p>
        {card.question && (questionId
          ? <h3 id={questionId} className="riyp-type-question">{card.question}</h3>
          : <h2 className="riyp-type-question">{card.question}</h2>)}
        {edit && asks ? (
          <details className={styles.why}>
            <summary className="riyp-type-navigation">Why we asked <CaretDown aria-hidden="true" /></summary>
            <p className={`${styles.reason} riyp-type-explanation`}>{card.cannot_tell}</p>
          </details>
        ) : <p className={`${styles.reason} riyp-type-explanation`}>{card.cannot_tell}</p>}
        {children}
      </div>
    </div>
  );
}
