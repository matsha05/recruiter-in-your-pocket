"use client";

import { useId, useRef, useState } from "react";
import { cadenceEnabled } from "@/lib/launch/flags";
import { Button } from "@/components/ui/button";
import { LINE_ANSWER_LIMITS } from "@/lib/reports/line-answers";
import { canUseWording, cleanAnswer, unfinishedAnswer } from "@/lib/reports/worklist-presentation";
import styles from "./Worklist.module.css";

/** The original answer is already in the save queue. Only a deliberate
 * confirmation changes the line another reader will see in the PDF. */
export function WordingReview({ draft, start, multipleAnswers, accepted, onAccept }: {
  draft: string;
  start: string;
  multipleAnswers: boolean;
  accepted: string | null;
  onAccept: (line: string) => void;
}) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(!accepted);
  const [value, setValue] = useState(accepted || start);
  const line = cleanAnswer(value);
  const tooLong = line.length > LINE_ANSWER_LIMITS.line;
  const stillOpen = Boolean(line) && unfinishedAnswer(line);
  const guidance = tooLong ? `Shorten the line to ${LINE_ANSWER_LIMITS.line} characters.`
    : stillOpen ? "Write out the line in your own words and remove any brackets."
    : !accepted ? "Only the wording you choose goes into your finished lines." : null;
  const ready = canUseWording(line, draft) && line !== accepted && canUseWording(line, start);

  function close() {
    setEditing(false);
    requestAnimationFrame(() => edit.current?.focus());
  }

  if (accepted && !editing) {
    return (
      <div className={styles.wording}>
        {!cadenceEnabled && <>
          <p className={styles.wordingTitle}>Your revised line</p>
          <p className={styles.example} data-testid="worklist-revised">{accepted}</p>
        </>}
        <Button ref={edit} type="button" variant="quiet" size="sm" onClick={() => {
          setValue(accepted);
          setEditing(true);
          requestAnimationFrame(() => area.current?.focus());
        }}>Edit wording</Button>
      </div>
    );
  }

  return (
    <div className={styles.wording}>
      <label htmlFor={id} className={styles.wordingTitle}>How would you put it in one line?</label>
      <p id={id + "-help"} className={styles.note}>
        {accepted ? "Your last version stays in the report until you choose this one."
          : !start ? "Bring the details you want to keep into one sentence."
          : multipleAnswers ? "Work your answers into the line below, or try short phrases in the boxes above."
          : "Work your answer into the line below, or try a short phrase in the first box."}
      </p>
      <textarea id={id} ref={area} rows={4} value={value}
        data-testid="worklist-wording" className={cadenceEnabled ? "riyp-type-input" : undefined}
        aria-describedby={id + "-help " + id + "-status"}
        aria-invalid={tooLong || stillOpen || undefined}
        onChange={event => setValue(event.target.value)}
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
        {accepted && <Button type="button" size="sm" variant="quiet" onClick={close}>Cancel</Button>}
      </div>
    </div>
  );
}
