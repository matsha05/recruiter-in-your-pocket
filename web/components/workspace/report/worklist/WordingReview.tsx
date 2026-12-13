"use client";

import { useId, useRef, useState } from "react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { Button } from "@/components/ui/button";
import { LINE_ANSWER_LIMITS } from "@/lib/reports/line-answers";
import { isAcknowledgment } from "@/lib/reports/answer-quality";
import { canUseWording, cleanAnswer, unfinishedAnswer } from "@/lib/reports/worklist-presentation";
import styles from "./Worklist.module.css";

/** The original answer is already in the save queue. Only a deliberate
 * confirmation changes the line another reader will see in the PDF. */
export function WordingReview({ draft, start, multipleAnswers, accepted, working, onChange, onAccept, onClose, optional = false }: {
  draft: string | null;
  optional?: boolean;
  working: string | null;
  onChange: (value: string | null) => void;
  start: string;
  multipleAnswers: boolean;
  accepted: string | null;
  onAccept: (line: string) => void;
  onClose?: () => void;
}) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(!accepted && !optional);
  const original = accepted || start;
  const value = working ?? original;
  const dirty = working !== null;
  const line = cleanAnswer(value);
  const tooLong = line.length > LINE_ANSWER_LIMITS.line;
  const stillOpen = Boolean(line) && (unfinishedAnswer(line) || isAcknowledgment(line));
  const guidance = tooLong ? `Shorten the line to ${LINE_ANSWER_LIMITS.line} characters.`
     : stillOpen ? "Use the words you’d put on your resume. You can leave this line as it is."
    : !draft && !optional ? "Use the details you remember. You can also come back to this line."
    : dirty ? "Your draft is only in this tab."
    : !accepted ? "Only the wording you choose goes into your finished lines." : null;
  const ready = Boolean((draft || optional) && canUseWording(line, draft ?? "") && line !== accepted && canUseWording(line, start));

  function close() {
    onChange(null);
    setEditing(false);
    if (onClose) onClose();
    else requestAnimationFrame(() => (edit.current ?? area.current)?.focus());
  }

  if ((accepted || optional) && !onClose && !editing && !dirty) {
    return (
      <div className={styles.wording}>
        {!cadenceEnabled && accepted && <>
          <p className={styles.wordingTitle}>Your revised line</p>
          <p className={styles.example} data-testid="worklist-revised">{accepted}</p>
        </>}
        <Button ref={edit} type="button" variant="quiet" size="sm" onClick={() => {
          setEditing(true);
          requestAnimationFrame(() => area.current?.focus());
        }}>{accepted ? "Edit wording" : "Write my own line"}</Button>
      </div>
    );
  }

  return (
    <div className={styles.wording}>
      <label htmlFor={id} className={styles.wordingTitle}>How would you put it in one line?</label>
      <p id={id + "-help"} className={styles.note}>
        {onClose ? "Adjust the sentence here. Your answer above stays as you wrote it."
          : accepted ? "Your last version stays in the report until you choose this one."
          : optional ? "Use just the details you know. It’s fine to leave the rest out."
          : !start ? "Bring the details you want to keep into one sentence."
          : multipleAnswers ? "Work your answers into the line below, or try short phrases in the boxes above."
          : "Work your answer into the line below, or try a short phrase in the first box."}
      </p>
      <textarea id={id} ref={area} rows={4} value={value}
        data-testid="worklist-wording" className={cadenceEnabled ? "riyp-type-input" : undefined}
        aria-describedby={id + "-help " + id + "-status"}
        aria-invalid={tooLong || stillOpen || undefined}
        data-wording-draft={dirty || undefined}
        onChange={event => onChange(event.target.value === original ? null : event.target.value)}
      />
      <p id={id + "-status"} className={guidance ? styles.note : "sr-only"}>
        <span role="status">{guidance}</span>{tooLong && ` It’s ${line.length} now.`}
      </p>
      <div className={styles.tools}>
        <Button type="button" size="sm" disabled={!ready} onClick={() => {
          if (!ready) return;
          onAccept(line);
          close();
        }}>Use this wording</Button>
        {(optional || accepted || dirty || onClose) && (
          <Button type="button" size="sm" variant="quiet" onClick={close}>{dirty ? "Discard draft" : "Cancel"}</Button>
        )}
      </div>
    </div>
  );
}
