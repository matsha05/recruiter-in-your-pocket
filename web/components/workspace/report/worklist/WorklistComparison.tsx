"use client";

import { Clipping } from "@/components/materials/Clipping";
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
  const clippings = (cards: WorklistReport["cards"], group: string, dim = true) =>
    cards.slice(0, 3).map((card, index) => (
      <Clipping key={`${group}-${index}`} caption={card.where} line={card.line} note={card.cannot_tell} dim={dim} />
    ));
  return (
    <section aria-labelledby="read-comparison-title" className={styles.root} data-testid="read-comparison">
      <div className={styles.header}>
        <h2 id="read-comparison-title" className={styles.title}>{comparison.title}</h2>
        <p className={styles.intro}>{comparison.intro}</p>
      </div>
      <div className={styles.reads}>
        {(hasEarlierNotes || !sameVerdict) && (
          <article className={styles.read} aria-label={then}>
            <h3 className={styles.more}>{then}</h3>
            {clippings(comparison.gone, "gone")}
            {clippings(comparison.earlierStill, "earlierStill")}
            {!sameVerdict && <p className={styles.verdict}>{previous.verdict}</p>}
          </article>
        )}
        {(hasCurrentNotes || !sameVerdict) && (
          <article className={cn(styles.read, styles.current)} aria-label="Now">
            <h3 className={styles.more}>Now</h3>
            {clippings(comparison.still, "still")}
            {clippings(comparison.added, "added", false)}
            {!sameVerdict && <p className={styles.verdict}>{current.verdict}</p>}
          </article>
        )}
        {sameVerdict && (
          <div>
            <h3 className={styles.more}>Verdict for both versions</h3>
            <p className={styles.verdict}>{current.verdict}</p>
          </div>
        )}
      </div>
      {(comparison.sum || !sameVerdict) && (
        <p className={styles.sum}>
          {comparison.sum && <span className={styles.delta}>{comparison.sum}</span>}
          {!sameVerdict && <span className={styles.sumQuiet}>The verdict changed.</span>}
        </p>
      )}
    </section>
  );
}
