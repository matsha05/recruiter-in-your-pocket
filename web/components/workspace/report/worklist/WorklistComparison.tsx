"use client";

import { ComparedLines } from "./ComparedLines";
import type { WorklistReport } from "@/lib/llm/worklist-schema";
import { compareWorklists } from "@/lib/reports/worklist-presentation";
import { cn } from "@/lib/utils";
import styles from "../ReadComparison.module.css";

/** `earlier` names the older report when it isn't simply the last one ("Version 1"). */
export function WorklistComparison({ previous, current, earlier }: { previous: WorklistReport; current: WorklistReport; earlier?: string }) {
  const comparison = compareWorklists(previous, current, earlier ? earlier[0].toLowerCase() + earlier.slice(1) : undefined);
  const then = earlier ?? "Last time";
  const sameVerdict = previous.verdict.trim() === current.verdict.trim();
  const hasEarlierNotes = comparison.gone.length > 0 || comparison.earlierStill.length > 0;
  const hasCurrentNotes = comparison.still.length > 0 || comparison.added.length > 0;
  return (
    <section aria-labelledby="read-comparison-title" className={styles.root} data-testid="read-comparison">
      <div className={styles.header}>
        <h2 id="read-comparison-title" className={styles.title}>{comparison.title}</h2>
        <p className={styles.intro}>{comparison.intro}</p>
        {comparison.gone.length > 0 && comparison.added.length > 0 && (
          <p className={styles.intro}>We only pair lines with the same wording and location. A rewrite can appear separately in each report.</p>
        )}
      </div>
      <div className={styles.reads}>
        {(hasEarlierNotes || !sameVerdict) && (
          <article className={styles.read} aria-label={then}>
            <h3 className={cn(styles.more, "riyp-type-label")}>{then}</h3>
            <ComparedLines cards={comparison.gone} status="Only in the earlier report" />
            <ComparedLines cards={comparison.earlierStill} status="In both reports" />
            {!sameVerdict && <p className={styles.verdict}>{previous.verdict}</p>}
          </article>
        )}
        {(hasCurrentNotes || !sameVerdict) && (
          <article className={cn(styles.read, styles.current)} aria-label="Now">
            <h3 className={cn(styles.more, "riyp-type-label")}>Now</h3>
            <ComparedLines cards={comparison.still} status="In both reports" />
            <ComparedLines cards={comparison.added} status="Only in the later report" />
            {!sameVerdict && <p className={styles.verdict}>{current.verdict}</p>}
          </article>
        )}
        {sameVerdict && (
          <div>
            <h3 className={cn(styles.more, "riyp-type-label")}>First impression for both versions</h3>
            <p className={styles.verdict}>{current.verdict}</p>
          </div>
        )}
      </div>
      {comparison.sum && (
        <p className={styles.sum}>
          <span className={styles.delta}>{comparison.sum}</span>
        </p>
      )}
    </section>
  );
}
