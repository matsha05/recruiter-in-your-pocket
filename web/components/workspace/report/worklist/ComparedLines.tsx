import { Clipping } from "@/components/materials/Clipping";
import type { WorklistReport } from "@/lib/llm/worklist-schema";
import styles from "../ReadComparison.module.css";

const PREVIEW_COUNT = 3;

type Status = "Off the list" | "Still on the list" | "New on the list" | "Now";

/** Keep the first few notes in view without dropping any of the lines in the count. */
export function ComparedLines({ cards, status }: { cards: WorklistReport["cards"]; status: Status }) {
  if (!cards.length) return null;
  const notes = cards.map((card, index) => (
    <Clipping
      key={index}
      caption={`${card.where} · ${status}`}
      line={card.line}
      note={card.cannot_tell}
      dim={status === "Off the list" || status === "Still on the list"}
      wrap
    />
  ));
  const rest = notes.length - PREVIEW_COUNT;
  if (rest <= 0) return <>{notes}</>;

  const noun = rest === 1 ? "line" : "lines";
  const label = status === "New on the list" ? `new ${noun}`
    : status === "Now" ? `${noun} in this version` : `${noun} ${status.toLowerCase()}`;
  return (
    <>
      {notes.slice(0, PREVIEW_COUNT)}
      <details className={styles.extra}>
        <summary className="riyp-type-action focus-ring">
          <span className={styles.expand}>Show {rest} more {label}</span>
          <span className={styles.collapse}>Show fewer lines</span>
        </summary>
        <div className={styles.read}>{notes.slice(PREVIEW_COUNT)}</div>
      </details>
    </>
  );
}
