"use client";

import { ComparedLines } from "./ComparedLines";
import type { WorklistReport } from "@/lib/llm/worklist-schema";
import { compareWorklists } from "@/lib/reports/worklist-presentation";
import { cn } from "@/lib/utils";
import styles from "../ReadComparison.module.css";

/**
 * The re-check for two worklist reports on one resume: which of the lines the person worked on are off the
 * list, which are still there, and how far the score moved. Last time's lines are dimmed clippings, as the
 * homepage shows a re-check. A line off the list is no longer a card; the copy never says it was fixed.
 */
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
      </div>
      <div className={styles.reads}>
        {(hasEarlierNotes || !sameVerdict) && (
          <article className={styles.read} aria-label={then}>
            <h3 className={cn(styles.more, "riyp-type-label")}>{then}</h3>
            <ComparedLines cards={comparison.gone} status="Off the list" />
            <ComparedLines cards={comparison.earlierStill} status="Still on the list" />
            {!sameVerdict && <p className={styles.verdict}>{previous.verdict}</p>}
          </article>
        )}
        {(hasCurrentNotes || !sameVerdict) && (
          <article className={cn(styles.read, styles.current)} aria-label="Now">
            <h3 className={cn(styles.more, "riyp-type-label")}>Now</h3>
            <ComparedLines cards={comparison.still} status="Still on the list" />
            <ComparedLines cards={comparison.added} status="New on the list" />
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
      {(comparison.sum || !sameVerdict) && (
        <p className={styles.sum}>
          {comparison.sum && <span className={styles.delta}>{comparison.sum}</span>}
          {!sameVerdict && <span className={styles.sumQuiet}>The first impression changed.</span>}
        </p>
      )}
    </section>
  );
}
