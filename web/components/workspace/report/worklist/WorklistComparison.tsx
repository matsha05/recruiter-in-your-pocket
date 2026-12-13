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
  const clippings = (cards: WorklistReport["cards"], group: string, caption: string, dim = true) =>
    cards.slice(0, 3).map((card, index) => (
      <Clipping key={`${group}-${index}`} caption={caption} line={card.line} note={card.cannot_tell} dim={dim} />
    ));
  return (
    <section aria-labelledby="read-comparison-title" className={styles.root} data-testid="read-comparison">
      <div className={styles.header}>
        <h2 id="read-comparison-title" className={styles.title}>{comparison.title}</h2>
        <p className={styles.intro}>{comparison.intro}</p>
      </div>
      <div className={styles.reads}>
        <article className={styles.read} aria-label={then}>
          {clippings(comparison.gone, "gone", then)}
          {clippings(comparison.earlierStill, "earlierStill", then)}
          <p className={styles.verdict}>{previous.verdict}</p>
        </article>
        <article className={cn(styles.read, styles.current)} aria-label="Now">
          {clippings(comparison.still, "still", "Now")}
          {clippings(comparison.added, "added", "Now", false)}
          <p className={styles.verdict}>{current.verdict}</p>
        </article>
      </div>
      <p className={styles.sum}>
        {comparison.sum && <span className={styles.delta}>{comparison.sum}</span>}
        <span className={styles.sumQuiet}>{previous.verdict.trim() === current.verdict.trim() ? "The verdict reads the same." : "The verdict changed too."}</span>
      </p>
    </section>
  );
}
